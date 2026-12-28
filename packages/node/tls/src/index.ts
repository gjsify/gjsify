// @gjsify/tls — `node:tls` over Gio.Tls{ClientConnection,ServerConnection,Certificate}.
//
// Reference: Node.js lib/tls.js, lib/_tls_common.js, lib/_tls_wrap.js
//
// Where the Gio mapping is not a rename:
//   - {minVersion}/{maxVersion}/{ciphers} are checked AFTER the handshake
//     (internal/policy.ts): Gio cannot restrict what one connection offers.
//   - {ca} anchors are verified by hand after the handshake (verify.ts);
//     Gio is told to accept every peer, so no 'accept-certificate' handler
//     ever runs — glib-networking may invoke it on its handshake thread,
//     where GJS refuses JS.
//   - {SNICallback} needs a real ClientHello: peek via Gio.BufferedInputStream,
//     parse the server_name extension, then pick the context (tls-server.ts).
//   - server {requestCert,rejectUnauthorized} collapse onto one Gio property,
//     TlsServerConnection.authentication_mode.
//
// Gaps (status/open-todos/README.md): Gio-side OCSP stapling — the parser is surfaced
// via ocsp.ts but responses never arrive over the handshake; custom DH/ECDH
// params; ticket keys.

import { tlsDefaults } from './internal/policy.js';

export const DEFAULT_MIN_VERSION: string = tlsDefaults.minVersion;
export const DEFAULT_MAX_VERSION: string = tlsDefaults.maxVersion;
export const DEFAULT_CIPHERS: string = tlsDefaults.ciphers;

/** Returns a list of supported TLS cipher names (subset; implementation-defined). */
export function getCiphers(): string[] {
    return ['aes-128-gcm', 'aes-256-gcm', 'chacha20-poly1305', 'aes-128-cbc', 'aes-256-cbc'];
}

export const rootCertificates: string[] = [];

// Type + class re-exports
export type { CertSubject, PeerCertificate } from './internal/cert-utils.js';
export type { CertAltNameError } from './internal/hostname.js';
export { checkServerIdentity } from './internal/hostname.js';
export type { SecureContext, SecureContextOptions } from './secure-context.js';
export { createSecureContext } from './secure-context.js';
export type { TlsConnectOptions } from './tls-socket.js';
export { TLSSocket } from './tls-socket.js';
export { connect } from './connect.js';
export type { SNICallback, TlsServerOptions } from './tls-server.js';
export { TLSServer, createServer } from './tls-server.js';
export { TLSServer as Server } from './tls-server.js';

// Gated by hasOcspSupport(): the bridge is a GJS-only Vala prebuild over GnuTLS.
export {
    parseOcspResponse,
    hasOcspSupport,
    OcspCertStatus,
    OcspResponseStatus,
    type OcspResponseInfo,
} from './ocsp.js';

// Session resumption + channel binding. The TLSSocket surface (`getSession`,
// `getFinished`, `getPeerFinished`, `isSessionReused`, the `'session'` event,
// `connect({session})`) is always present; without a GnuTLS backend it degrades
// to Node's no-session contract, gated by `hasTlsSessionAccess()`.
export {
    hasTlsSessionAccess,
    TlsChannelBindingType,
    type NativeSessionAccess as TlsSessionAccess,
} from './session-access.js';

// Default object, for a Node CJS consumer.
import { checkServerIdentity as _checkServerIdentity } from './internal/hostname.js';
import { createSecureContext as _createSecureContext } from './secure-context.js';
import { TLSSocket as _TLSSocket } from './tls-socket.js';
import { connect as _connect } from './connect.js';
import { TLSServer as _TLSServer, createServer as _createServer } from './tls-server.js';
import {
    parseOcspResponse as _parseOcspResponse,
    hasOcspSupport as _hasOcspSupport,
    OcspCertStatus as _OcspCertStatus,
    OcspResponseStatus as _OcspResponseStatus,
} from './ocsp.js';
import {
    hasTlsSessionAccess as _hasTlsSessionAccess,
    TlsChannelBindingType as _TlsChannelBindingType,
} from './session-access.js';

const tlsExports = {
    TLSSocket: _TLSSocket,
    TLSServer: _TLSServer,
    Server: _TLSServer,
    connect: _connect,
    createServer: _createServer,
    createSecureContext: _createSecureContext,
    checkServerIdentity: _checkServerIdentity,
    getCiphers,
    rootCertificates,
    // Node lets a program assign these three, and every later context follows.
    get DEFAULT_MIN_VERSION(): string {
        return tlsDefaults.minVersion;
    },
    set DEFAULT_MIN_VERSION(version: string) {
        tlsDefaults.minVersion = version;
    },
    get DEFAULT_MAX_VERSION(): string {
        return tlsDefaults.maxVersion;
    },
    set DEFAULT_MAX_VERSION(version: string) {
        tlsDefaults.maxVersion = version;
    },
    get DEFAULT_CIPHERS(): string {
        return tlsDefaults.ciphers;
    },
    set DEFAULT_CIPHERS(ciphers: string) {
        tlsDefaults.ciphers = ciphers;
    },
    parseOcspResponse: _parseOcspResponse,
    hasOcspSupport: _hasOcspSupport,
    OcspCertStatus: _OcspCertStatus,
    OcspResponseStatus: _OcspResponseStatus,
    hasTlsSessionAccess: _hasTlsSessionAccess,
    TlsChannelBindingType: _TlsChannelBindingType,
};

export default tlsExports;
