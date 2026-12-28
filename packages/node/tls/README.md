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

## License

MIT
