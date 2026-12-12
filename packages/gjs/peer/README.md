# @gjsify/peer

Connect one person's devices: pinned identities, a QR pairing and a framed channel over mutual TLS.
No certificate authority, no account, no server. Headless; it knows devices, not apps. What a right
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
