// Node-semantics verification of a TLS server certificate, over Gio.
//
// Reference: Node.js lib/internal/tls/wrap.js `onConnectSecure` (chain error
// first, then `checkServerIdentity` on the verified peer) + lib/_tls_common.js
// (`ca` REPLACES the default trust store, it does not extend it).
//
// Every connection judges its peer here AFTER the handshake and before any
// application data (`Gio.TlsConnection.get_peer_certificate()`), with Gio's own
// validation off and session resumption off. Not in an `accept-certificate`
// handler: glib-networking can emit that on its handshake thread, where GJS
// refuses the call, and never emits it for a peer the system trusts (past a `ca`
// that should have replaced the system roots) or for a session it resumes.

import Gio from '@girs/gio-2.0';
import GLib from '@girs/glib-2.0';
import { tlsCertToPeerCert, type PeerCertificate } from './internal/cert-utils.js';
import { pinError } from './internal/spki.js';
import { tlsError } from './internal/policy.js';
import { checkServerIdentity as defaultCheckServerIdentity } from './internal/hostname.js';

export {
    createSecureContext,
    resolveSecureContext,
    type SecureContext,
    type SecureContextOptions,
} from './secure-context.js';
import type { SecureContext } from './secure-context.js';
export { describeTlsPeer, type TlsPeer } from './peer.js';
export { prepareTlsClient, type ClientTlsOptions } from './soup-client.js';
export { negotiationError } from './internal/negotiated.js';
export { pinError, refusePinWithoutTls } from './internal/spki.js';
export type { TlsPolicy } from './internal/policy.js';
export type { PeerCertificate } from './internal/cert-utils.js';

/** Error carrying Node's OpenSSL-derived `code` (e.g. `DEPTH_ZERO_SELF_SIGNED_CERT`). */
export interface TlsVerifyError extends Error {
    code: string;
}

export interface PeerVerifierOptions {
    /** Trust anchors (`SecureContext.caCertificates`). Empty ⇒ the system trust store. */
    caCertificates?: Gio.TlsCertificate[];
    /** Unset ⇒ verify, unless `NODE_TLS_REJECT_UNAUTHORIZED=0` (Node's rule: explicit wins). */
    rejectUnauthorized?: boolean;
    /** `SecureContext.pinnedKeys`: the peer's key must be one of them, whatever `rejectUnauthorized` says. */
    pinnedKeys?: ReadonlySet<string> | null;
    /**
     * Name the certificate must be valid for — Node's `servername || host`. Unset ⇒ the peer is a client:
     * no name to check, and no system trust store behind an empty `caCertificates`.
     */
    host?: string;
    checkServerIdentity?: (host: string, cert: PeerCertificate) => Error | undefined;
}

export interface PeerVerifier {
    /** Judges the peer, null for one that sent no certificate. True keeps the connection. */
    accept(peer: Gio.TlsCertificate | null): boolean;
    /** Why the peer is not authorized, null when it is. Set until `accept` has seen a certificate. */
    readonly error: Error | null;
    /** Why the connection has to end: `error`, or with `rejectUnauthorized: false` only a missed pin. */
    readonly refusal: Error | null;
    readonly authorized: boolean;
    /** Node's `TLSSocket.authorizationError`: the error's code, else its message. */
    readonly authorizationError: string | undefined;
}

/** Resolve `rejectUnauthorized` the way Node's tls.connect does. */
export function resolveRejectUnauthorized(rejectUnauthorized: boolean | undefined): boolean {
    if (rejectUnauthorized !== undefined) return rejectUnauthorized !== false;
    return GLib.getenv('NODE_TLS_REJECT_UNAUTHORIZED') !== '0';
}

/** Build a verifier for one connection attempt. */
export function createPeerVerifier(options: PeerVerifierOptions): PeerVerifier {
    const rejectUnauthorized = resolveRejectUnauthorized(options.rejectUnauthorized);
    const check = options.checkServerIdentity ?? defaultCheckServerIdentity;
    const anchors = options.caCertificates ?? [];
    const pins = options.pinnedKeys ?? null;
    // A connection whose peer nobody judged is refused like one whose peer sent no certificate.
    let trustError: Error | null = noPeerCertificateError();
    let keyError = pins && trustError;

    function judge(peer: Gio.TlsCertificate): Error | null {
        if (options.host === undefined) {
            if (anchors.length > 0) return chainError(peer, anchors);
            return verifyError(
                'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
                'no options.ca to verify the client certificate against',
            );
        }
        // Node runs checkServerIdentity only on a chain that verified.
        return chainError(peer, anchors) ?? check(options.host, tlsCertToPeerCert(peer, true)) ?? null;
    }
    const refusal = (): Error | null => (rejectUnauthorized ? trustError : null) ?? keyError;

    return {
        accept(peer: Gio.TlsCertificate | null): boolean {
            keyError = pins && (peer ? pinError(peer, pins) : noPeerCertificateError());
            trustError = peer ? judge(peer) : noPeerCertificateError();
            return refusal() === null;
        },
        get error() {
            return trustError ?? keyError;
        },
        get refusal() {
            return refusal();
        },
        get authorized() {
            return this.error === null;
        },
        get authorizationError() {
            const error = this.error;
            if (!error) return undefined;
            return (error as Partial<TlsVerifyError>).code ?? error.message;
        },
    };
}

/**
 * How a server asks for client certificates. A pin makes one mandatory, and is refused without `requestCert`:
 * no client would be asked for the key it names.
 */
export function clientAuthenticationMode(
    options: { requestCert?: boolean; rejectUnauthorized?: boolean },
    context: SecureContext,
): Gio.TlsAuthenticationMode {
    if (!options.requestCert) {
        if (!context.pinnedKeys) return Gio.TlsAuthenticationMode.NONE;
        throw tlsError(
            'ERR_INVALID_ARG_VALUE',
            'tls: options.pinnedSpkiSha256 on a server needs options.requestCert: true',
        );
    }
    return options.rejectUnauthorized === false && !context.pinnedKeys
        ? Gio.TlsAuthenticationMode.REQUESTED
        : Gio.TlsAuthenticationMode.REQUIRED;
}

/**
 * Makes `connection` ask for a client certificate as `options` say and returns what judges it, null when no
 * certificate is asked for. The handler accepts all of them; `verifyClient` decides after the handshake, when
 * no thread of glib-networking's is involved.
 */
export function prepareClientVerification(
    connection: Gio.TlsServerConnection,
    options: { requestCert?: boolean; rejectUnauthorized?: boolean },
    context: SecureContext,
    fallbackAnchors: Gio.TlsCertificate[] = [],
): PeerVerifier | null {
    const mode = clientAuthenticationMode(options, context);
    connection.authenticationMode = mode;
    if (mode === Gio.TlsAuthenticationMode.NONE) return null;
    connection.connect('accept-certificate', () => true);
    return createPeerVerifier({
        caCertificates: context.caCertificates.length > 0 ? context.caCertificates : fallbackAnchors,
        // NODE_TLS_REJECT_UNAUTHORIZED is about servers; Node's server does not read it.
        rejectUnauthorized: options.rejectUnauthorized !== false,
        pinnedKeys: context.pinnedKeys,
    });
}

/** Judges the client of a finished handshake; the error that has to end the connection, or null. */
export function verifyClient(connection: Gio.TlsConnection, verifier: PeerVerifier | null): Error | null {
    if (!verifier) return null;
    verifier.accept(connection.get_peer_certificate());
    return verifier.refusal;
}

function noPeerCertificateError(): TlsVerifyError {
    return verifyError(
        'ERR_GJSIFY_TLS_NO_PEER_CERTIFICATE',
        'the peer presented no certificate (or resumed a TLS session); nothing to verify',
    );
}

// Identity is checkServerIdentity's job (Node's message + custom callback), so
// Gio's own identity verdict never counts; verification runs without identity.
// A function, not a constant: `tls-socket.ts` imports this module, and the
// Node test bundle evaluates it with no Gio behind `@girs/gio-2.0`.
const chainFlagsMask = (): Gio.TlsCertificateFlags =>
    Gio.TlsCertificateFlags.VALIDATE_ALL & ~Gio.TlsCertificateFlags.BAD_IDENTITY;

function chainFlags(peer: Gio.TlsCertificate, anchors: Gio.TlsCertificate[]): Gio.TlsCertificateFlags {
    if (anchors.length === 0) {
        const db = Gio.TlsBackend.get_default().get_default_database();
        return db.verify_chain(
            peer,
            Gio.TLS_DATABASE_PURPOSE_AUTHENTICATE_SERVER,
            null,
            null,
            Gio.TlsDatabaseVerifyFlags.NONE,
            null,
        );
    }
    let best = Gio.TlsCertificateFlags.UNKNOWN_CA;
    for (const anchor of anchors) {
        const flags = peer.verify(null, anchor) & chainFlagsMask();
        if (flags === Gio.TlsCertificateFlags.NO_FLAGS) return flags;
        // An anchor that roots the chain but finds it expired says more than one that does not root it.
        if (!(flags & Gio.TlsCertificateFlags.UNKNOWN_CA)) best = flags;
    }
    return best;
}

function isSelfSigned(cert: Gio.TlsCertificate): boolean {
    return cert.get_subject_name() === cert.get_issuer_name();
}

function verifyError(code: string, message: string): TlsVerifyError {
    const err = new Error(message) as TlsVerifyError;
    err.code = code;
    return err;
}

/**
 * The chain's verdict as the error Node (OpenSSL) reports for it, or null.
 * An unknown issuer splits four ways by the shape of the presented chain,
 * matching X509_V_ERR_{DEPTH_ZERO_SELF_SIGNED_CERT,SELF_SIGNED_CERT_IN_CHAIN,
 * UNABLE_TO_VERIFY_LEAF_SIGNATURE,UNABLE_TO_GET_ISSUER_CERT_LOCALLY}.
 */
export function chainError(peer: Gio.TlsCertificate, anchors: Gio.TlsCertificate[] = []): TlsVerifyError | null {
    const flags = chainFlags(peer, anchors) & chainFlagsMask();
    const F = Gio.TlsCertificateFlags;
    if (flags === F.NO_FLAGS) return null;
    if (flags & F.UNKNOWN_CA) {
        if (isSelfSigned(peer)) return verifyError('DEPTH_ZERO_SELF_SIGNED_CERT', 'self-signed certificate');
        let top = peer;
        for (let next = top.get_issuer(); next && !next.is_same(top); next = top.get_issuer()) top = next;
        if (top === peer) {
            return verifyError('UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'unable to verify the first certificate');
        }
        if (isSelfSigned(top)) {
            return verifyError('SELF_SIGNED_CERT_IN_CHAIN', 'self-signed certificate in certificate chain');
        }
        return verifyError('UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'unable to get local issuer certificate');
    }
    if (flags & F.REVOKED) return verifyError('CERT_REVOKED', 'certificate revoked');
    if (flags & F.EXPIRED) return verifyError('CERT_HAS_EXPIRED', 'certificate has expired');
    if (flags & F.NOT_ACTIVATED) return verifyError('CERT_NOT_YET_VALID', 'certificate is not yet valid');
    if (flags & F.INSECURE) return verifyError('CA_MD_TOO_WEAK', 'CA signature digest algorithm too weak');
    return verifyError('CERT_REJECTED', 'certificate rejected');
}
