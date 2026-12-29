// tls.createSecureContext — parses PEM material into Gio.TlsCertificates
// + CA trust anchors. Shared by `tls.connect()` (client) and `TLSServer`
// (server-side cert + addContext SNI map). Node-compat shape: the returned
// SecureContext has a self-referencing `context` field that mirrors
// upstream's `SecureContext.context` (native handle, opaque on Node).

import type Gio from '@girs/gio-2.0';
import { buildCaCertificates, buildGioCertificate, pemToString, type PemInput } from './internal/pem.js';
import { parseSpkiPins, type SpkiPins } from './internal/spki.js';
import { createTlsPolicy, tlsError, type TlsPolicy } from './internal/policy.js';

export interface SecureContextOptions {
    ca?: PemInput;
    cert?: PemInput;
    key?: PemInput;
    passphrase?: string;
    rejectUnauthorized?: boolean;
    /**
     * Exact suite names joined by `:`. Like `minVersion` and `maxVersion` it is checked when the
     * handshake is done: a connection that negotiated anything else is closed before any data.
     */
    ciphers?: string;
    /** Default `tls.DEFAULT_MIN_VERSION`, TLSv1.2. */
    minVersion?: string;
    maxVersion?: string;
    ALPNProtocols?: string[];
    /**
     * GJS only. SHA-256 over the peer's SubjectPublicKeyInfo, in hex or base64; one of several may match.
     * Required on top of `ca` and the host name, and enforced with `rejectUnauthorized: false` too. A server
     * needs `requestCert` with it.
     */
    pinnedSpkiSha256?: SpkiPins;
}

/** Internal "secure context" — parsed TLS material shared by tls.connect/createServer. */
export interface SecureContext {
    certificate: Gio.TlsCertificate | null;
    caCertificates: Gio.TlsCertificate[];
    options: SecureContextOptions;
    /** What `minVersion`, `maxVersion` and `ciphers` allow a handshake to negotiate. */
    policy: TlsPolicy;
    /** From `pinnedSpkiSha256`: hex digests, one of which the peer's key must have; null without a pin. */
    pinnedKeys: ReadonlySet<string> | null;
    /**
     * Node-compat handle (Node returns a `SecureContext` with an internal native
     * `context` field). We have no native handle, so this points back at the
     * SecureContext object itself — `ctx.context !== undefined` matches Node.
     */
    context: SecureContext;
}

/**
 * Node options that decide who is trusted or how strong a connection is and that Gio cannot apply.
 * Dropping one silently would leave a connection weaker than the program asked for.
 */
const UNSUPPORTED_OPTIONS = ['pfx', 'crl', 'secureProtocol', 'secureOptions', 'sigalgs', 'ecdhCurve', 'dhparam'];

function refuseUnsupportedOptions(options: SecureContextOptions): void {
    for (const name of UNSUPPORTED_OPTIONS) {
        const value = (options as Record<string, unknown>)[name];
        // 'auto' (ecdhCurve, dhparam) leaves the choice to the library, which is what happens here.
        if (!value || value === 'auto') continue;
        throw tlsError('ERR_GJSIFY_TLS_UNSUPPORTED_OPTION', `tls: options.${name} is not supported on GJS`);
    }
    if (options.key && /-----BEGIN ENCRYPTED|Proc-Type: 4,ENCRYPTED/.test(pemToString(options.key))) {
        throw tlsError(
            'ERR_GJSIFY_TLS_UNSUPPORTED_OPTION',
            'tls: options.key is encrypted; GLib takes no passphrase for a PEM key, so decrypt it first',
        );
    }
}

/** Build a SecureContext from PEM material. Buffer/Uint8Array/string all accepted. */
export function createSecureContext(options?: SecureContextOptions): SecureContext {
    const opts = options ?? {};
    refuseUnsupportedOptions(opts);
    const policy = createTlsPolicy(opts);
    const pinnedKeys = parseSpkiPins(opts.pinnedSpkiSha256);
    let certificate: Gio.TlsCertificate | null = null;
    if (opts.cert) {
        try {
            certificate = buildGioCertificate(opts.cert, opts.key);
        } catch (cause) {
            throw tlsError('ERR_GJSIFY_TLS_INVALID_CERTIFICATE', 'tls: cannot parse options.cert and options.key', {
                cause,
            });
        }
    }
    const caCertificates = opts.ca ? buildCaCertificates(opts.ca) : [];
    if (opts.ca && caCertificates.length === 0) {
        // No anchor means the system's trust store to the verifier, the opposite of what `ca` asks for.
        throw tlsError('ERR_GJSIFY_TLS_INVALID_CA', 'tls: options.ca contains no certificate');
    }
    const ctx = { certificate, caCertificates, options: opts, policy, pinnedKeys } as SecureContext;
    ctx.context = ctx; // Node-compat self-reference
    return ctx;
}

/**
 * The context of one connection: `secureContext` when given, as in Node, but with this connection's own
 * `minVersion`, `maxVersion`, `ciphers` and pins on top, which Node drops.
 */
export function resolveSecureContext(options: SecureContextOptions & { secureContext?: SecureContext }): SecureContext {
    const given = options.secureContext;
    if (!given) return createSecureContext(options);
    refuseUnsupportedOptions(options);
    const policy = createTlsPolicy({
        minVersion: options.minVersion ?? given.options.minVersion,
        maxVersion: options.maxVersion ?? given.options.maxVersion,
        ciphers: options.ciphers ?? given.options.ciphers,
    });
    return { ...given, policy, pinnedKeys: parseSpkiPins(options.pinnedSpkiSha256) ?? given.pinnedKeys };
}
