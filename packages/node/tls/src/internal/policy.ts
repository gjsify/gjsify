// What `minVersion`, `maxVersion` and `ciphers` allow, checked against what a handshake negotiated.
//
// Reference: Node.js lib/internal/tls/common.js (`toV`, SecureContext), lib/internal/tls/secure-context.js
// (`processCiphers`)
//
// Gio has no per-connection setting for either, and glib-networking sets its own GnuTLS priority inside
// the handshake, so nothing set before it survives. A connection therefore negotiates freely and is
// closed before any application data when the result is not allowed. The other side sees a completed
// handshake that ends at once, not a protocol_version alert.

const VERSIONS = ['TLSv1', 'TLSv1.1', 'TLSv1.2', 'TLSv1.3'];

/** What applies to a context that sets no option of its own; Node lets a program assign them. */
export const tlsDefaults = {
    minVersion: 'TLSv1.2',
    maxVersion: 'TLSv1.3',
    ciphers:
        'TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256:TLS_AES_128_GCM_SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-RSA-AES256-GCM-SHA384',
};
const BUILT_IN = { ...tlsDefaults };

export interface TlsPolicyOptions {
    minVersion?: string | null;
    maxVersion?: string | null;
    ciphers?: string | null;
}

export interface TlsPolicy {
    /** Whether the program chose a limit, here or by assigning a default. */
    readonly isLimited: boolean;
    /** The error a connection with this protocol version (Node's name) and IANA cipher suite earns, or null. */
    check(version: string | null, cipherSuite: string | null): Error | null;
}

export function tlsError(code: string, message: string, options?: ErrorOptions): Error & { code: string } {
    return Object.assign(new Error(message, options), { code });
}

function versionRank(version: string, which: string): number {
    const rank = VERSIONS.indexOf(version);
    if (rank < 0) {
        const message = `${JSON.stringify(version)} is not a valid ${which} TLS protocol version`;
        throw Object.assign(new TypeError(message), { code: 'ERR_TLS_INVALID_PROTOCOL_VERSION' });
    }
    return rank;
}

const TLS13_SUITES = [
    'TLS_AES_256_GCM_SHA384',
    'TLS_CHACHA20_POLY1305_SHA256',
    'TLS_AES_128_GCM_SHA256',
    'TLS_AES_128_CCM_SHA256',
    'TLS_AES_128_CCM_8_SHA256',
];

/** IANA name → OpenSSL name, for the TLS 1.2 suites GnuTLS implements with certificates. */
const OPENSSL_NAMES = new Map<string, string>();
for (const exchange of ['ECDHE-ECDSA', 'ECDHE-RSA', 'DHE-RSA', 'RSA']) {
    // OpenSSL leaves the plain RSA key exchange out of the name.
    const prefix = exchange === 'RSA' ? '' : `${exchange}-`;
    for (const [iana, openssl] of [
        ['AES_128_GCM_SHA256', 'AES128-GCM-SHA256'],
        ['AES_256_GCM_SHA384', 'AES256-GCM-SHA384'],
        ['AES_128_CCM', 'AES128-CCM'],
        ['AES_256_CCM', 'AES256-CCM'],
        ['AES_128_CBC_SHA', 'AES128-SHA'],
        ['AES_256_CBC_SHA', 'AES256-SHA'],
        ['AES_128_CBC_SHA256', 'AES128-SHA256'],
        // SHA-384 with elliptic curves, SHA-256 without: that is how the suites were registered.
        exchange.startsWith('ECDHE')
            ? ['AES_256_CBC_SHA384', 'AES256-SHA384']
            : ['AES_256_CBC_SHA256', 'AES256-SHA256'],
        ...(prefix ? [['CHACHA20_POLY1305_SHA256', 'CHACHA20-POLY1305']] : []),
    ]) {
        OPENSSL_NAMES.set(`TLS_${exchange.replace('-', '_')}_WITH_${iana}`, prefix + openssl);
    }
}
const TLS12_SUITES = new Set(OPENSSL_NAMES.values());

interface AllowedCiphers {
    tls12: Set<string>;
    tls13: Set<string>;
}

/**
 * Exact names only. A selector (`HIGH`, `!aNULL`, `@SECLEVEL=1`) means what OpenSSL's own tables say, so it
 * is refused instead of guessed.
 */
function parseCiphers(ciphers: string): AllowedCiphers {
    const allowed: AllowedCiphers = { tls12: new Set(), tls13: new Set() };
    for (const name of ciphers.split(':')) {
        if (name === '') continue;
        if (TLS13_SUITES.includes(name)) allowed.tls13.add(name);
        else if (TLS12_SUITES.has(name)) allowed.tls12.add(name);
        else {
            throw tlsError(
                'ERR_GJSIFY_TLS_UNSUPPORTED_CIPHER',
                `tls: options.ciphers: ${JSON.stringify(name)} is not a cipher suite name known on GJS; ` +
                    'list suites by their exact OpenSSL names, without selectors such as HIGH or !aNULL',
            );
        }
    }
    if (allowed.tls12.size + allowed.tls13.size === 0) {
        throw tlsError(
            'ERR_INVALID_ARG_VALUE',
            `tls: options.ciphers names no cipher suite: ${JSON.stringify(ciphers)}`,
        );
    }
    return allowed;
}

/** Throws for a value that cannot be enforced, so that none is dropped silently. */
export function createTlsPolicy(options: TlsPolicyOptions): TlsPolicy {
    const minVersion = options.minVersion ?? tlsDefaults.minVersion;
    const maxVersion = options.maxVersion ?? tlsDefaults.maxVersion;
    const min = versionRank(minVersion, 'minimum');
    const max = versionRank(maxVersion, 'maximum');
    if (options.ciphers != null && typeof options.ciphers !== 'string') {
        throw Object.assign(new TypeError('tls: options.ciphers must be a string'), { code: 'ERR_INVALID_ARG_TYPE' });
    }
    // The built-in list is what GnuTLS prefers anyway; without a choice by the program its defaults stand.
    const ciphers = options.ciphers || (tlsDefaults.ciphers === BUILT_IN.ciphers ? null : tlsDefaults.ciphers);
    const allowed = ciphers ? parseCiphers(ciphers) : null;

    return {
        isLimited:
            options.minVersion != null ||
            options.maxVersion != null ||
            minVersion !== BUILT_IN.minVersion ||
            maxVersion !== BUILT_IN.maxVersion ||
            allowed !== null,
        check(version, cipherSuite) {
            const rank = version === null ? -1 : VERSIONS.indexOf(version);
            if (rank < min || rank > max) {
                return tlsError(
                    'ERR_SSL_UNSUPPORTED_PROTOCOL',
                    `tls: the connection negotiated ${version ?? 'an unknown protocol version'}, allowed is ` +
                        `${minVersion} to ${maxVersion}. GLib cannot restrict the offer of one connection; ` +
                        'G_TLS_GNUTLS_PRIORITY does it for the whole process',
                );
            }
            if (!allowed) return null;
            const isTls13 = version === 'TLSv1.3';
            // As in Node, a list without a TLS 1.3 suite leaves TLS 1.3 its defaults when nothing older is allowed.
            if (isTls13 && allowed.tls13.size === 0 && minVersion === 'TLSv1.3') return null;
            const name = isTls13 ? cipherSuite : OPENSSL_NAMES.get(cipherSuite ?? '');
            if (name && (isTls13 ? allowed.tls13 : allowed.tls12).has(name)) return null;
            return tlsError(
                'ERR_SSL_NO_SHARED_CIPHER',
                `tls: the connection negotiated ${cipherSuite ?? 'an unknown cipher suite'}, which options.ciphers does ` +
                    'not allow. GLib cannot restrict the offer of one connection; G_TLS_GNUTLS_PRIORITY does it ' +
                    'for the whole process',
            );
        },
    };
}
