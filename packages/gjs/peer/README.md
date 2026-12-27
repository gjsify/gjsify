# @gjsify/peer

Connect one person's devices: pinned identities, a QR pairing and a framed channel over mutual TLS.
No certificate authority, no account, and no server except a relay you may run yourself. Headless; it knows devices, not apps. What a right
means and what a message does belong to the app. Design: ADR 0156.

Part of the [gjsify](https://github.com/gjsify/gjsify) project. Runs on GJS and Node.

## Installation

```bash
gjsify install @gjsify/peer
```

## Identity

```typescript
import { loadOrCreateIdentity } from '@gjsify/peer';

// JSON, mode 0600 in a 0700 directory; the app picks the path.
const me = loadOrCreateIdentity('/path/to/device-key.json');

me.deviceId;     // base32 of SHA-256(raw Ed25519 public key)[0..16], lower case
me.fingerprint;  // SHA-256 over the certificate DER, lower-case hex
me.certificate;  // self-signed X.509 v3 Ed25519 certificate, PEM: pass as TLS `cert`
me.privateKey;   // PKCS#8 PEM: pass as TLS `key`
```

The certificate is valid for 100 years. Expiry means nothing for a pinned key; rotation is re-pairing.

## Pairing

One device opens a `PairingSession` and shows `session.uri` as a QR code; the other scans it.

```typescript
const session = new PairingSession({ app: 'org.example.app', deviceId: me.deviceId, fingerprint: me.fingerprint, name: 'Laptop', addresses: ['192.168.1.5:47000'] });
session.uri; // gjsify-peer:1?app=…&id=…&fp=…&s=…&n=…&a=…

// Scanner
const scanned = parsePairingUri(text);
const request = createPairRequest(scanned, myFingerprint, 'Phone'); // { name, mac1 }

// Shower, with the fingerprint seen in the TLS handshake, never one the scanner claims
const outcome = session.accept(observedScannerFingerprint, request);
if (outcome.ok) verifyPairReply(scanned, myFingerprint, outcome.reply); // scanner checks mac2
```

The secret is 128 bits, valid five minutes, burned by three wrong MACs, and never sent. Pairing grants
no right.

## Device list

```typescript
const devices = new DeviceList();
devices.add({ id, name, fingerprint, publicKey });  // rights: []
devices.setRights(id, ['whatever the app means']);   // opaque strings
devices.authorize(observedFingerprint);              // { ok } | { ok: false, reason: 'unknown' | 'revoked' }
devices.revoke(id);                                  // keeps the entry
writeFileSync(path, JSON.stringify(devices), { mode: 0o600 });
```

## Channel

```typescript
const endpoint = new PeerEndpoint({ identity, app: 'org.example.app', name: 'Laptop', devices,
    pairing: () => session,                       // an open PairingSession, if any
    handler: async (method, params, { device }) => { /* the app checks rights */ } });
const port = await endpoint.listen(0, '0.0.0.0');

await endpoint.pair(parsePairingUri(scanned));    // scanner: dials, pins `fp`, proves the secret
const channel = await endpoint.connect(host, port);
await channel.request('method', params);          // multiplexed by id; rejects with RpcError
channel.publish('topic', data);  channel.on('event', (topic, data) => {});
```

WebSocket path `/gjsify-peer/1/<app>` over mutual TLS. A dialler whose certificate fingerprint is
not in the device list, or is revoked, is dropped before the first frame (unknown ones are admitted
only while a pairing is open, and then may send nothing but `pair`). Frames are JSON text, at most
1 MiB. A ping every 15 s; 45 s of silence closes the channel (`heartbeatMs`, `deadAfterMs`). One
channel per device pair: a newer one replaces the old, and when both dial at once (within 5 s) the
connection dialled by the lower device id survives.
Requests are not replayed. A device that asks or is sent more than it reads cannot fill the memory:
beyond 32 MiB of unanswered requests and unsent messages the channel closes with `overloaded`.
The package carries its own small RFC 6455 framing because
`@gjsify/ws` (libsoup) can neither serve TLS nor present a client certificate.

## Blobs

```typescript
// Receiver: the app decides per offer; unset, every offer is refused.
channel.onBlobOffer(async ({ tid, name, size, mime, meta }) =>
    allowed ? { accept: true, dir: '/path/inbox', maxBytes: 64 * 1024 * 1024 } : { accept: false, why: 'no right' });
channel.onBlobDone((r) => ('path' in r ? store(r.path) : log(r.error)));   // file is <dir>/<tid>, mode 0600

// Sender: a path, bytes, or an AsyncIterable (then give `size`). Resolves after the hash matched.
await channel.sendBlob({ name: 'shot.png', mime: 'image/png' }, '/tmp/shot.png', { signal, onProgress });
```

256 KiB chunks, at most 4 in flight, SHA-256 over the whole blob, caps checked on the offer and on
every chunk, 2 incoming transfers per channel, 60 s idle drop. The package never picks a directory,
never opens a file and holds no rights. `blob.*` request methods are reserved. Design: ADR 0158.

## Discovery

```typescript
const beacon = new BeaconService({ identity, app, devices, port: () => listeningPort });
const book = new CandidateBook(devices);
beacon.on('discovered', (device, address) => book.seen(device.id, address));
await beacon.start();            // UDP 47616: broadcast + IPv6 all-nodes, every 5 s
devices.addAddress(id, 'vpn.example:47000');   // manual candidate, always kept
book.candidates(id);             // last good, fresh sightings, manual
```

The beacon is `{ v, port, ts, nonce, sig }` with an Ed25519 signature over those fields and the app
id. It carries no device id: only a device that already paired can tell who sent it. Beacons older
than 30 s, repeated nonces, unknown and revoked senders are ignored and never answered. Call
`beacon.announce()` on a network change.

## Path race and reconnect

```typescript
const link = new PeerLink(endpoint, deviceId, { candidates: () => book.candidates(deviceId) });
link.on('channel', (channel, address, paths) => {});   // paths: handshake ms per attempt
link.on('retry', (delayMs, error) => {});
await link.start();    // races at 250 ms stagger; re-races on close or Gio network-changed
```

A relayed channel (below) is left for a direct one on a network change, or when the app calls
`link.discovered()` for a beacon of the device.

## Relay

For devices that share no network. A person runs `gjsify-relay` somewhere reachable
([how](https://gjsify.org/gjsify/guides/relay/)). It speaks WebSocket, joins two connections and
passes their bytes on; the devices run their mutual TLS through it, so it can neither read nor change
anything, and it learns no device id.

```typescript
// Once, with the line `gjsify-relay add` shows ("wss://relay.example.org#CODE")
const { url, code } = parseRelayInvite(text);
const access = await enrolAtRelay({ url }, code);   // makes a key for this relay alone; `ca` for a CA of one's own
saveRelayAccess('/path/to/relay.json', access);     // mode 0600; loadRelayAccess reads it

const endpoint = new PeerEndpoint({ /* as above */ relay: {
    access: () => access,                                  // or undefined: no relay
    rooms: new RelayRooms('/path/to/relay-rooms.json') } });  // mode 0600
await endpoint.startRelay();      // wait there; call again when the access changed
endpoint.on('relay', ({ deviceId, state, error }) => {});   // state: 'waiting' | 'failed'
channel.path;                     // 'direct' | 'relayed'
```

Errors are `RelayError` with a `code`: `address`, `unreachable`, `timeout`, `closed`, `protocol`,
`denied`, `busy` or `no-peer`. `probeRelay({ url })` asks whether a relay answers.

Two paired devices must meet directly once with `relay` set on both: they then agree on the secret
that names their room and on the certificates they show there. Pairing itself does not work through
the relay. `connectDevice` and `PeerLink` dial the relay when all direct paths failed, or after 3 s. A
direct channel that opens later replaces the relayed one, which takes no new request (`closed`) and
closes once its requests and blobs are done. Events are not moved: a stream of events has to be
continued on the new channel, which the endpoint announces with `channel`. `relay.*` request methods
are reserved. Design: ADR 0156 § 7.

The server is `@gjsify/peer/relay` (`RelayServer`, `RelayStore`, `runRelay`), for an app that brings
its own. `gjsify run build:relay` writes the program to `dist/gjsify-relay.mjs`, and
`container/Containerfile` puts it into an image.
