# @gjsify/ws

Drop-in implementation of the npm `ws` WebSocket library for GJS, built on `@gjsify/websocket` (Soup.WebsocketConnection) for the client side and `Soup.Server` for `WebSocketServer`. Aliases both `ws` and `isomorphic-ws` so existing npm packages that depend on either resolve to this implementation automatically when bundled for GJS.

Part of the [gjsify](https://github.com/gjsify/gjsify) project — Node.js and Web APIs for GJS (GNOME JavaScript).

## Installation

```bash
gjsify install @gjsify/ws

# npm or yarn also work (e.g. adding it to an existing project):
npm install @gjsify/ws
yarn add @gjsify/ws
```

## Usage

```typescript
import WebSocket, { WebSocketServer } from '@gjsify/ws';

// Client
const ws = new WebSocket('wss://echo.websocket.org');
ws.on('open', () => ws.send('hello'));
ws.on('message', (data) => console.log('received:', data));

// Server
const wss = new WebSocketServer({ port: 8080 });
wss.on('connection', (client) => {
    client.on('message', (msg) => client.send(`echo: ${msg}`));
});
```

`WebSocketServer` supports `{ port }`, `{ server }` shared-port, and `{ noServer: true }` + `handleUpgrade()` modes, as well as `verifyClient`, `handleProtocols`, and `createWebSocketStream` (Duplex bridge). Validated against the Autobahn test suite: 510 OK / 4 NON-STRICT / 3 INFO / 0 FAILED.

## Differences from npm `ws`

- **Close codes libsoup refuses.** libsoup puts only RFC 6455's original codes in a Close
  frame, and not 1011 from a client or 1010 from a server. For those, and for 1012–1014 from
  either side, `close(code)` sends **1002** (protocol error) instead of the requested code — the
  code libsoup itself falls back to. The connection still closes, and both sides' `'close'`
  report 1002. A peer's 1012–1014 arrives as its code, but libsoup
  answers it with 1002. A libsoup limit, tracked in the repo's `status/upstream-patch-candidates.md`.
- **Client options.** `maxPayload`, `followRedirects`, `maxRedirects`, `skipUTF8Validation` and
  `allowSynchronousEvents` have no effect. Of an `agent` only its TLS options count.
- **TLS options Gio cannot apply** (`pfx`, `crl`, an encrypted `key`, cipher selectors, …) end in `'error'`
  instead of being dropped. The list is in [`@gjsify/tls`](../tls/README.md#protocol-limits).
- **Server certificates.** ws ignores `cert` and `key` on a `WebSocketServer` and serves plain text. Here they
  throw: a server with TLS is an `https.Server` passed as `server`.

## TLS

```typescript
import { createServer } from 'node:https';
import { WebSocket, WebSocketServer } from 'ws';

const server = createServer({ cert, key, ca: clientCa, requestCert: true });
const wss = new WebSocketServer({ server });
wss.on('connection', (ws, req) => {
    console.log(req.socket.authorized, req.socket.getPeerCertificate().subject.CN);
});
server.listen(8443);

const ws = new WebSocket('wss://localhost:8443', { ca, cert: clientCert, key: clientKey });
ws.on('upgrade', (response) => console.log(response.socket.getPeerCertificate().subject.CN));
```

The client takes the TLS options of `tls.connect`: `ca`, `cert`, `key`, `rejectUnauthorized`, `servername`,
`checkServerIdentity`, `minVersion`, `maxVersion`, `ciphers`, `secureContext`, and on GJS
[`pinnedSpkiSha256`](../tls/README.md#pinning-a-public-key). `verifyClient` gets `info.secure` and the same
`req.socket`. For a `tls.Server` of your own, read the request and pass its socket to `handleUpgrade()`.

## License

MIT
