import Gio from '@girs/gio-2.0';

/**
 * For a `Soup.Message`'s 'network-event': keeps the TLS session of its connection out of the ticket cache that
 * glib-networking has for the whole process. A TLS 1.3 connection resumed from there never shows the peer's
 * certificate again, so a message that accepts a certificate others would refuse must not leave a ticket behind.
 */
export function disableTlsResumption(event: Gio.SocketClientEvent, connection: Gio.IOStream): void {
    if (event !== Gio.SocketClientEvent.TLS_HANDSHAKING) return;
    // A property of glib-networking's base class, which no typelib describes.
    (connection as unknown as { session_resumption_enabled: boolean }).session_resumption_enabled = false;
}
