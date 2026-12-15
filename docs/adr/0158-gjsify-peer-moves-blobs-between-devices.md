# 158. `@gjsify/peer` moves blobs between devices: offered, chunked, hashed, capped, the receiver decides

- Status: **Accepted** (2026-12-15)
- Date: 2026-12-15
- Deciders: Pascal Garber
- Related: [ADR 0156](0156-gjsify-peer-connects-one-persons-devices.md) (`@gjsify/peer`, frames ≤ 1 MiB),
  [Lotsman](https://github.com/JumpLink/lotsman) ADR 0036 (files across devices, the first consumer)

## Context

Lotsman sends screenshots and files between paired devices. Chunking, flow control, hashing and
in-flight caps are transport and identical for any app on the channel (Steuererklärung will move
encrypted state the same way). Rights, storage, retention and what a file is *for* are the app's. A
received blob is untrusted data from another machine: it must not open itself, land where the app did
not say, or fill a disk.

## Decision

`Channel` (ADR 0156 §5) gains a blob API, built on `request`, so it needs no new frame type and
inherits ordering, the 1 MiB frame cap and the heartbeat.

```ts
channel.sendBlob(
    { name, mime?, meta?, size? },
    source: string /* path */ | Uint8Array | AsyncIterable<Uint8Array>,
    { signal?, onProgress?(acked) }?,
): Promise<{ tid: string }>;                     // resolves once the receiver verified the hash
channel.onBlobOffer(async (offer) => ({ accept: false, why }) | ({ accept: true, dir, maxBytes }));
channel.onBlobDone((r) => { tid, path } | { tid, error });
```

1. **Wire.** Four reserved request methods, `blob.offer`, `blob.chunk`, `blob.done`, `blob.cancel`,
   are answered by the channel itself and never reach the app `handler`.
   `offer {tid, name, size, sha256?, mime?, meta?}` → `chunk {tid, seq, data}` (base64, 256 KiB raw) →
   `done {tid, sha256}`. The sender picks a 128-bit hex `tid`; the receiver validates its shape.
2. **Receiver decides.** With no `onBlobOffer` handler every offer is refused. The handler returns the
   directory for the `.part` file and `maxBytes`. The package never picks a directory, never opens or
   executes a file, and holds no rights table. `name` and `meta` are passed through for the app to
   display; they never become a path: the file is `<dir>/<tid>`.
3. **Caps.** `size > maxBytes` is refused on the offer. Each chunk is checked again against the
   declared size, so a sender that lies is cut off (`too-large`). At most 2 incoming transfers per
   channel (`too-many`). The sender keeps at most 4 chunks in flight; each chunk's answer is its ack.
   A transfer idle for 60 s is dropped on both sides.
4. **Hash.** SHA-256 over the whole blob, compared with `done.sha256` (and `offer.sha256` when the
   sender knew it up front) before the rename. A partial or mismatching file is deleted
   (`hash-mismatch`). Files are written `0600` into a `0700` directory.
5. **Sources.** A path or a `Uint8Array` is sized and hashed up front. An `AsyncIterable` must name
   its `size`; its hash goes in `done`. `Gio.File` is not accepted: the package is headless
   (`gjsify.headless`), a caller passes the path. Binary frames are a later optimisation (base64 costs
   ~33 %) that changes no rule above.
6. **Cancel.** Aborting the `signal` sends `blob.cancel`; the receiver deletes the `.part` file and
   reports `{error: 'cancelled'}`. A closing channel drops every incoming transfer the same way.

## Consequences

- Apps get transfers without a second protocol; Lotsman swaps its own frames for this API.
- Additive: new methods in a reserved `blob.` namespace on `request`. An app handler can no longer see
  methods that start with `blob.`.
- Release train (ADR 0008): both devices must run a release that contains this API.

## Implementation

`packages/gjs/peer/src/blob.ts`, `channel.ts`, `blob.spec.ts`; README section "Blobs".
