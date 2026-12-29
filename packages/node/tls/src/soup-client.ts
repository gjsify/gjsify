// The TLS options of `tls.connect` for a client that libsoup connects: `https.request`, `ws`.

import Gio from '@girs/gio-2.0';
import { negotiationError } from './internal/negotiated.js';
import type { PeerCertificate } from './internal/cert-utils.js';
import { describeTlsPeer, type TlsPeer } from './peer.js';
import { resolveSecureContext, type SecureContext, type SecureContextOptions } from './secure-context.js';
import { createPeerVerifier } from './verify.js';

export interface ClientTlsOptions extends SecureContextOptions {
    servername?: string;
    checkServerIdentity?: (host: string, cert: PeerCertificate) => Error | undefined;
    secureContext?: SecureContext;
}

/** The part of a `Soup.Message` this needs; spelled out so that @gjsify/tls does not depend on libsoup. */
interface SecurableMessage {
    connect(
        signal: 'network-event',
        handler: (message: never, event: Gio.SocketClientEvent, connection: Gio.IOStream) => void,
    ): number;
    set_tls_client_certificate(certificate: Gio.TlsCertificate | null): void;
}

/**
 * Reads the options at once, so that one nothing can honour throws at the caller, and returns what applies them to
 * a message before it is sent. `onPeer` runs when the handshake is done and before libsoup writes the request; with
 * a `refusal` the caller has to cancel the message, which then carries nothing to the peer.
 */
export function prepareTlsClient(
    options: ClientTlsOptions,
    host: string,
): (message: SecurableMessage, onPeer: (refusal: Error | null, peer: TlsPeer) => void) => void {
    const context = resolveSecureContext(options);
    return (message, onPeer) => {
        const verifier = createPeerVerifier({
            caCertificates: context.caCertificates,
            rejectUnauthorized: options.rejectUnauthorized,
            pinnedKeys: context.pinnedKeys,
            host: options.servername || host,
            checkServerIdentity: options.checkServerIdentity,
        });

        /** Never throws: GJS only logs what a signal handler throws, and the request would go out. */
        function refusalOf(connection: Gio.TlsConnection): Error | null {
            try {
                verifier.accept(connection.get_peer_certificate());
                return negotiationError(connection, context.policy) ?? verifier.refusal;
            } catch (error) {
                // A `checkServerIdentity` that throws.
                return error instanceof Error ? error : new Error(String(error));
            }
        }

        // Not the 'accept-certificate' signal: glib-networking can emit it on its handshake thread, where GJS
        // refuses the call and a valid peer fails, and skips it for a session it resumes, so that every request
        // after the first went to a peer nobody verified.
        message.connect('network-event', (_message, event, connection) => {
            if (event === Gio.SocketClientEvent.TLS_HANDSHAKING) {
                const handshake = connection as Gio.TlsClientConnection & { session_resumption_enabled: boolean };
                handshake.session_resumption_enabled = false;
                handshake.set_validation_flags(Gio.TlsCertificateFlags.NO_FLAGS);
            } else if (event === Gio.SocketClientEvent.TLS_HANDSHAKED) {
                const secured = connection as Gio.TlsConnection;
                const refusal = refusalOf(secured);
                onPeer(refusal, describeTlsPeer(secured.get_peer_certificate(), verifier));
            }
        });
        if (context.certificate) message.set_tls_client_certificate(context.certificate);
    };
}
