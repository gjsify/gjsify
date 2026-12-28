# 156. `@gjsify/peer` connects one person's devices: pinned identities, a QR pairing, a framed channel over mutual TLS

- Status: **Accepted** (2026-12-12)
- Date: 2026-12-12, § 7 amended 2026-12-25
- Deciders: Pascal Garber
- Related: [ADR 0152](0152-app-owned-secrets-get-their-own-seam.md) (where an app keeps a secret),
  `packages/node/tls`, `packages/node/ws`, `packages/node/dgram`, `packages/node/crypto`,
  `packages/web/webrtc`, `packages/gjs/ipc-channel` (framing precedent),
  [Lotsman](https://github.com/JumpLink/lotsman) `docs/plans/devices.md`,
  [Steuererklärung](https://github.com/JumpLink/steuererklaerung) ADR 0006

## Context

Two apps want the same thing below their own logic: instances of one app on one person's devices
(desktop, laptop, headless server, phone, VM) that find each other, trust each other without a
certificate authority, and talk over the fastest path they share.

- **Lotsman** wants remote execution: a question asked on one device is answered on another, a
  session runs on the device that owns it while others watch and steer it. Peers, no star.
- **Steuererklärung** wants a primary that syncs encrypted state to secondaries. Its sync model is
  its own; the identity, pairing and channel beneath it are the same.

Each writing its own would mean two pairing protocols to get wrong. The pieces exist in the
workspace: a TLS server with client certificates and a post-handshake peer certificate
(`@gjsify/tls`, Gio is told to accept every peer and verification runs in JS after the handshake),
WebSocket over TLS (`@gjsify/ws`), Ed25519, X25519, HKDF, HMAC and AES-GCM (`@gjsify/crypto`), UDP
broadcast and multicast (`@gjsify/dgram`), `X509Certificate` parsing with `fingerprint256`, and an
ASN.1 DER encoder for keys (`node/crypto/src/asn1.ts`). Missing: building an X.509 certificate,
mDNS/DNS-SD, and a `minVersion`/`ciphers` that has an effect (it has one since #2831).

## Decision

A new package `@gjsify/peer` under `packages/gjs/peer`, headless, runtimes `gjs` and `node`
native-through-the-polyfills (it only imports `node:*` and `@gjsify/*`), `browser` and
`nativescript` none for now. It knows devices, not apps: what a right *means* and what a message
*does* belong to the app.

### 1. Identity

- One **device key file** per app instance, JSON, mode `0600` in a `0700` directory; the app passes
  the path. It holds an Ed25519 key (signing, TLS), an X25519 key (for an app that encrypts at
  rest, e.g. age recipients) and a self-signed certificate. Never read from an environment
  variable. An app may keep the file's content in `@gjsify/secret-store` instead (ADR 0152).
- The certificate is **X.509 v3, Ed25519, self-signed**, subject `CN=<device id>`, valid 100 years
  (expiry is meaningless for a pinned key; rotation is re-pairing). `@gjsify/peer` builds it with
  the DER encoder in `@gjsify/crypto` (exported as `@gjsify/crypto/asn1`, extended with SET, BOOLEAN,
  UTF8String, dotted OID, Time and explicit context tags) — a missing *certificate builder* is the one gap this
  package closes itself, as an internal module, since `node:crypto` has no public API for it.
- **Fingerprint** = SHA-256 over the certificate DER (`X509Certificate.fingerprint256`). The
  **device id** = the first 16 bytes of SHA-256 over the raw Ed25519 public key, base32, lower
  case. Pinning the certificate, not the SPKI, is enough because the certificate never changes
  while the key lives; SPKI pinning stays an optional later refinement.

### 2. Pairing

One device shows a QR code (or a copyable string), the other scans it.

```
gjsify-peer:1?app=<app id>&id=<device id>&fp=<cert fp hex>&s=<secret b64url>&n=<name>&a=<host:port>,…
```

- `s` is a **single-use 128-bit secret**, valid five minutes, three failed attempts burn it. It
  never crosses the wire.
- The scanner dials one of `a`, accepts the server certificate **only if its fingerprint equals
  `fp`**, and presents its own certificate as the TLS client. Both now know both fingerprints from
  the handshake, not from a claim.
- Scanner sends `pair` with its name and `mac1 = HMAC-SHA256(s, "gjsify-peer pair 1" ‖ app ‖
  fp_shower ‖ fp_scanner)`; the shower checks it against the fingerprint it *observed*, answers
  with `mac2` over `"… pair 2"` and its name; the scanner checks `mac2`. Constant-time compare.
  `mac2 = HMAC-SHA256(s, "gjsify-peer pair 2" ‖ app ‖ fp_shower ‖ fp_scanner ‖ shower name)`.
  A man in the middle would need the secret to forge either MAC, and a relayed handshake changes a
  fingerprint the MAC covers.
- Both sides add the other to their **device list**. Pairing grants **no right**; the person sets
  rights on each side afterwards. A right is never granted silently.

### 3. Device list

Pure data plus pure functions, testable without a network: `{ id, name, fingerprint, publicKey,
rights: string[], addedAt, lastSeen?, addresses: string[], revokedAt? }`. Rights are opaque strings
the app defines; the package only refuses a device that is unknown or revoked, before the first
frame. **Revocation** keeps the entry (so a beacon from it is recognised and ignored) and closes
any open channel. The app persists the list (one JSON file, `0600`); the package serialises it.

### 4. Discovery

- **Signed UDP beacon**, port 47616, IPv4 broadcast and the IPv6 all-nodes multicast group, every
  five seconds and on network change: `{ v: 1, port, ts, nonce, sig }` with `sig` = Ed25519 over
  the rest. **No device id in the clear** — a stable id in every LAN packet would be a tracker. A
  receiver verifies against each paired key (a handful, cheap), drops a `ts` older than 30 s and
  a repeated nonce. Unknown senders are ignored, not answered.
- The signature covers `"gjsify-peer beacon 1" | app | port | ts | nonce`: the app id is signed but
  not sent, so a device of another app cannot verify it and the packet names neither app nor
  device. A nonce is cached only after its signature verified, for twice the window, so unsigned
  junk cannot flush real ones. Destinations: the limited broadcast and each interface's directed
  broadcast, and `ff02::1%<iface>` for each interface with a link-local IPv6 address. The sender
  never answers a beacon; the receiver just learns `host:port` as a candidate (`CandidateBook`).
- **Manual addresses** (from the QR code, or typed: an IP, a host name, a VPN address) are always
  candidates; this covers WireGuard and Tailscale without anything special.
- **mDNS/DNS-SD** via Avahi over D-Bus comes later as one more candidate source (own issue).

### 5. Channel

- **WebSocket over mutual TLS**, path `/gjsify-peer/1/<app id>`. The listener requests a client
  certificate; after the handshake both sides look the peer fingerprint up in the device list and
  close on a miss. Every node that can listen, listens; both sides may dial.
- The WebSocket framing is **owned by `@gjsify/peer`** for now (`src/websocket.ts`, `src/frames.ts`:
  RFC 6455 text messages plus ping/pong/close, over a `@gjsify/tls` socket). This duplicates what
  `@gjsify/ws` does, and is justified only by a gap: `@gjsify/ws` rides on libsoup, whose server is
  plain text and whose client cannot present a certificate, while this channel *is* mutual TLS with
  pinned certificates, so there is no way to reuse it. Dropping the check, or using TLS-less `ws`,
  is not an option. The duplicate is small (no extensions, no sub-protocols, text only) and is
  tracked in gjsify/gjsify#2838 ("feat(ws): TLS server and client certificates"); when that lands
  the peer channel moves onto `@gjsify/ws` and the two files go, with `channel.spec.ts` as the
  acceptance suite. Pairing uses two more frames on a connection that is still unpaired:
  `{t:"pair", name, mac1}` and the answer `{t:"paired", name, mac2}` (or `{t:"err", e}`); a dialler
  absent from the device list is admitted only while a pairing is open.
- **Frames**, one JSON object per text message, at most 1 MiB:
  `{t:"req", id, m, p}` · `{t:"res", id, r}` · `{t:"err", id, e:{code, message}}` ·
  `{t:"evt", topic, d}` · `{t:"ping", n}` / `{t:"pong", n}`. Request ids multiplex any number of
  calls on one connection. A heartbeat every 15 s; 45 s without a frame closes the channel.
- **What a channel holds is bounded.** Beyond 32 MiB of requests not answered and messages not sent it
  closes with `overloaded`, and one pong waits at most. Pausing the reading instead would stop both
  devices for good once each waits for the other.
- **One channel per device pair.** When both dial at once, the connection dialled by the
  **lower device id** survives, the other closes. A channel dialled more than 5 s after the old one
  opened replaces it, whoever dialled: that device has lost the old one, even if this side still reads
  what was on its way. A direct channel beats a relayed one first (§ 7).

### 6. Path choice

All known candidates (beacon source, manual addresses, last good address) are dialled in parallel,
staggered by 250 ms in RFC 8305 order (last good first, then IPv6/IPv4 alternating). The first
channel that finishes TLS and the device-list check wins; the others close. Ping round trips keep
an RTT per path. On `Gio.NetworkMonitor::network-changed` (or the Node equivalent: a failed
heartbeat) the race runs again; a faster path replaces the current one without losing in-flight
requests only if the app retries them — requests are not replayed by the package.

Implemented as `PeerEndpoint.connectDevice` (race: first candidate stays first, the rest alternate
IPv6/IPv4; a failed attempt starts the next at once) and `PeerLink` (one channel per device: on
close, dead heartbeat or `network-changed` it races again, backoff 1 s doubling to 60 s with up to
25 % jitter). Deviation: the RTT kept per path is the handshake time of each attempt that finished,
plus the channel's ping RTT afterwards; a faster path does not replace a healthy channel, a network
change drops it and races again. A relayed channel is the exception to both (§ 7).

### 7. Internet: a relay

*Amended 2026-12-24: a relay of one's own instead of a WebRTC DataChannel with STUN and TURN, after
[Lotsman](https://github.com/JumpLink/lotsman) ADR 0059. Amended 2026-12-25: the relay speaks
WebSocket, keeps public keys only and is a program anybody can run. The raw TCP relay of 0.64.75 and
0.65.0 had no user and is gone.*

Two devices behind NATs meet at a small server the person runs, `RelayServer`. It joins two
connections that named the same room and passes their bytes on. The devices run the mutual TLS of § 5
through it, so it can neither read nor change anything. It holds no device list and opens no
connection.

- **One way in: WebSocket over plain HTTP**, one port (47617). Behind a reverse proxy it is `wss://` on 443,
  which hotel and office networks let through; without a domain `ws://address:port` is as safe, because
  the TLS that counts runs inside. There is no default address and no hosted service.
- **Text controls, binary carries.** The relay greets with `hello {v, nonce, beat}`; the device answers
  with one `join` or `enrol`; the relay says `waiting`, `joined`, `enrolled` or `err`. From `joined` on
  only binary messages count, and they pass unread. The message type separates the two, so the first
  TLS byte may follow `joined` in the same packet. An empty binary message ends one direction; a
  connection that closes without it was cut off.
- **TLS over any Duplex.** `@gjsify/tls` runs on a WebSocket through a private Unix socket pair. A
  `Gio.IOStream` written in JS cannot do it: glib-networking uses its base stream on a thread of its own.
- **Access key**: Ed25519, made by the device for this relay alone. The relay stores the public half, so
  a copy of its state lets nobody in. The device signs nonce, room, side and mode, and names its key as
  `SHA-256(nonce, key)`, by which nobody on the way can recognise it. To enrol, it proves a one-time code
  (80 bits, 15 min, stored as a digest) with an HMAC over nonce and key; the code is never sent. Secrets
  are never in a URL, because proxies log those. One file per device, so the running relay and its
  commands need no lock; revoking deletes the file and closes the device's connections within 2 s.
- **Room** = `HMAC-SHA256(secret, UTC date)`. The lower id makes the 32-byte secret and sends it as
  `relay.room` on every **direct** channel; it is refused on a relayed one. A device waits in today's room
  and dials today's, yesterday's and tomorrow's.
- **The relay learns no identity, even a dishonest one.** It could answer the handshake itself, and the
  TLS server shows its certificate first. So a relayed path uses a certificate of its own, whose
  fingerprint `relay.room` exchanges along with the secret. `RelayRooms` keeps both in a `0600` file.
- **Limits** per key, per address (IPv6: /64) and in total, for connections and waiting ones; bytes per
  connection; 64 KiB per message, and a slow receiver stops the sender. Connections without a proven key
  have a pool of their own. When it is full the oldest one goes, of the same address or of the network
  (IPv4 address, IPv6 /48) that has the most: refusing the newest would let a flood keep the devices
  out. `X-Forwarded-For` counts only from configured proxies.
- **What a peer that never reads can hold** is bounded too: one pong waits, for the latest ping; fragments
  are joined as they come; nothing is kept after a malformed frame.
- **Heartbeat** 50 s, sent by the relay, configurable. nginx cuts a silent WebSocket after 60.0 s with its
  defaults, Caddy 2 and Traefik 3 did not within 200 s (measured 2026-12-25). Mobile carriers' TCP
  timeouts are minutes (Wang et al., SIGCOMM 2011), and every ping wakes a phone. Both sides give up
  after 2.5 missed beats.
- **Shipped** as `ghcr.io/gjsify/relay` and as one file per release. Node on Alpine, copied into an empty
  image: 76 MB, against 84 MB and three times the packages for GJS.
- **When.** The relay is dialled when every direct attempt failed, or after 3 s; the direct attempts go
  on. Any attempt, TLS included, ends after 10 s.
- **Direct beats relayed**, whoever dialled; the lower-id rule of § 5 decides only between two of a
  kind. The replaced channel takes no new request, finishes its requests and blob transfers, tells the
  other side `{t:"drained"}`, and closes when both have. A beacon or a network change makes `PeerLink`
  try the direct paths again; after a failed try, beacons with the same candidates wait a minute.
- **No pairing over the relay.** A relayed path is checked against the device list only.

A direct channel may be dead without this side knowing for up to 45 s, exactly when the other
device changed networks and comes back through the relay. So a relayed path that meets a direct
channel pings it first and is refused only if it answers within 4 s.

WebRTC stays possible as one more candidate, if the relay's bandwidth ever becomes the limit.

## Consequences

- Two apps share one pairing protocol and one audit surface.
- The package sets neither `minVersion` nor `ciphers`: it relies on the TLS 1.2 minimum of `@gjsify/tls` and
  on the pinned fingerprints, not on cipher choice.
- No CA, no account, and no server except the relay a person may run: losing every device's key file means pairing again.
- The device id is visible to a peer that already paired, never to the LAN.

## Implementation

1. Identity + certificate builder + key file.
2. Pairing payload, MACs, device list (pure).
3. Channel: listener, dialler, frames, heartbeat, tie-break.
4. Beacon + manual addresses.
5. Path race and network change.
6. Relay server and relayed path.

Each step lands with GJS tests (`packages/gjs/peer/src/*.spec.ts`).

## Open

- mDNS via Avahi (issue).
- SPKI pinning in `@gjsify/tls` as a general option (issue) — not needed here.
- What the heartbeat of a waiting connection costs a phone's battery, to be measured on one (§ 7).
- Android (NativeScript) as a dialling side: the protocol needs WebSocket, Ed25519 and TLS over it, nothing
  Node-specific, but nobody has built it.
