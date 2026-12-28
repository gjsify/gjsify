# @gjsify/tls

GJS partial implementation of the Node.js `tls` module using Gio.TlsClientConnection.

Part of the [gjsify](https://github.com/gjsify/gjsify) project — Node.js and Web APIs for GJS (GNOME JavaScript).

## Installation

```bash
gjsify install @gjsify/tls

# npm or yarn also work (e.g. adding it to an existing project):
npm install @gjsify/tls
yarn add @gjsify/tls
```

## Usage

```typescript
import { TLSSocket, connect } from '@gjsify/tls';

const socket = connect({ host: 'example.com', port: 443 }, () => {
  console.log('Connected');
});
```

## Protocol limits

`minVersion`, `maxVersion` and `ciphers` are honoured by closing a connection that negotiated something else,
before any application data in either direction. GLib cannot restrict what one connection offers, so the other
side sees a handshake that completes and then ends, and `maxVersion: 'TLSv1.2'` fails against a peer that also
speaks TLS 1.3 instead of settling on 1.2. To restrict the offer itself, for the whole process, start it with
`G_TLS_GNUTLS_PRIORITY`, for example `NORMAL:-VERS-ALL:+VERS-TLS1.2`.

`ciphers` takes exact OpenSSL suite names. Selectors (`HIGH`, `!aNULL`, `@SECLEVEL`) throw, and so do options
GLib cannot apply: `pfx`, `crl`, `secureProtocol`, `secureOptions`, `sigalgs`, `ecdhCurve`, `dhparam` and an
encrypted `key`. A `cert`, `key` or `ca` that cannot be read throws too.

## Pinning a public key

`pinnedSpkiSha256` names the SHA-256 of the peer's SubjectPublicKeyInfo, so a pin outlives a renewed
certificate as long as the key stays. It takes hex (colons allowed) or base64 (with or without `sha256/`), one
digest or an array of which one has to match, which lets you pin the next key before you use it:

```typescript
connect({ host: 'example.com', port: 443, pinnedSpkiSha256: [currentPin, nextPin] });
```

```sh
openssl x509 -in cert.pem -noout -pubkey | openssl pkey -pubin -outform der | openssl dgst -sha256
```

- The pin comes on top of `ca` and the host name. For a self-signed peer pass its certificate as `ca`, or set
  `rejectUnauthorized: false`, which leaves the pin as the only check and never switches it off.
- A server (`createServer`, `new TLSSocket(socket, { isServer: true })`, `https.createServer`) pins its
  clients. It needs `requestCert: true`, and a client without a certificate is refused.
- Another key ends the connection with `ERR_GJSIFY_TLS_PIN_MISMATCH` before any application data; a pin that is
  not a SHA-256 digest throws at once, and so does a pin for an `http:` request. `ws`
  reports it as `'error'`, for a `ws:` URL too. `session` is ignored, because a resumed connection shows no
  certificate.
- **GJS only.** Node's own `tls` ignores options it does not know. Code that also runs there has to compare the
  key itself, in `checkServerIdentity`.

## License

MIT
