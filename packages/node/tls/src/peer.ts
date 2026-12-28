// What an HTTP stack over libsoup knows about the other side of a TLS connection, in the shape of Node's TLSSocket.

import type Gio from '@girs/gio-2.0';
import { tlsCertToPeerCert, type PeerCertificate } from './internal/cert-utils.js';

/** The part of a `TLSSocket` that says who the peer is. */
export interface TlsPeer {
    readonly encrypted: true;
    readonly authorized: boolean;
    readonly authorizationError: string | undefined;
    /** `{}` when the peer sent no certificate, as in Node. */
    getPeerCertificate(detailed?: boolean): PeerCertificate;
}

export function describeTlsPeer(
    certificate: Gio.TlsCertificate | null,
    verdict: { authorized: boolean; authorizationError?: string } | null,
): TlsPeer {
    return {
        encrypted: true,
        authorized: verdict?.authorized ?? false,
        authorizationError: verdict?.authorizationError,
        getPeerCertificate: (detailed = false) => (certificate ? tlsCertToPeerCert(certificate, detailed) : {}),
    };
}
