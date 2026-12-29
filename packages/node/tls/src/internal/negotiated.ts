import Gio from '@girs/gio-2.0';
import type { TlsPolicy } from './policy.js';

/** Node's name for a negotiated protocol version, null for one it has no name for. */
export function protocolVersionName(version: Gio.TlsProtocolVersion): string | null {
    switch (version) {
        case Gio.TlsProtocolVersion.TLS_1_0:
            return 'TLSv1';
        case Gio.TlsProtocolVersion.TLS_1_1:
            return 'TLSv1.1';
        case Gio.TlsProtocolVersion.TLS_1_2:
            return 'TLSv1.2';
        case Gio.TlsProtocolVersion.TLS_1_3:
            return 'TLSv1.3';
        default:
            return null;
    }
}

/** Why `policy` forbids what `connection` negotiated, or null. */
export function negotiationError(connection: Gio.TlsConnection, policy: TlsPolicy): Error | null {
    return policy.check(protocolVersionName(connection.get_protocol_version()), connection.get_ciphersuite_name());
}
