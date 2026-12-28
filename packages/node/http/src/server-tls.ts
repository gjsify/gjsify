// TLS for the http Server when it backs an `https.Server`.
// Reference: Node.js lib/https.js (tls.Server + the HTTP parser) and lib/_tls_wrap.js for the
// server-side `requestCert` / `rejectUnauthorized` / `ca` semantics.
//
// Lives in @gjsify/http, not @gjsify/https, because it needs Gio and the listener is created
// here — @gjsify/https stays a runtime-neutral layer over `node:http` + `node:tls`.

import GLib from '@girs/glib-2.0';
import Gio from '@girs/gio-2.0';
import { createSecureContext, negotiationError, type TlsPolicy } from '@gjsify/tls/verify';

type PemInput = string | Uint8Array | Array<string | Uint8Array>;

/**
 * The `https.createServer()` options that shape the listener.
 *
 * No `passphrase`: `Gio.TlsCertificate.new_from_pem` takes none. `createSecureContext` refuses an
 * encrypted key and the other options Gio cannot apply.
 */
export interface ServerTlsOptions {
    key?: PemInput;
    cert?: PemInput;
    ca?: PemInput;
    requestCert?: boolean;
    rejectUnauthorized?: boolean;
    ciphers?: string;
    minVersion?: string;
    maxVersion?: string;
}

/** What Soup.Server needs, derived from ServerTlsOptions. */
export interface ServerTlsSettings {
    certificate: Gio.TlsCertificate;
    authenticationMode: Gio.TlsAuthenticationMode;
    /** Anchors a client certificate must chain to (`ca` with `requestCert`); may be empty. */
    clientCa: Gio.TlsCertificate[];
    policy: TlsPolicy;
}

/**
 * Translates Node's options. Returns null without a certificate; throws on PEM that does not
 * parse, as Node's createSecureContext (and so its https.Server) does.
 */
export function resolveServerTls(options: ServerTlsOptions): ServerTlsSettings | null {
    const context = createSecureContext(options);
    if (!context.certificate) return null;

    let authenticationMode = Gio.TlsAuthenticationMode.NONE;
    if (options.requestCert) {
        authenticationMode =
            options.rejectUnauthorized === false
                ? Gio.TlsAuthenticationMode.REQUESTED
                : Gio.TlsAuthenticationMode.REQUIRED;
    }
    return {
        certificate: context.certificate,
        authenticationMode,
        clientCa: options.requestCert ? context.caCertificates : [],
        policy: context.policy,
    };
}

/**
 * Builds the database that verifies client certificates against `ca`. `Gio.TlsFileDatabase` is
 * GIO's only public database constructor, and it reads its file when it verifies — not when it
 * is created (measured: a file deleted right after `new()` makes every client certificate fail).
 * So the anchors live in a temporary file for as long as the listener does; the caller removes
 * it on close. The file holds only the public CA certificates.
 */
export function createTrustDatabase(anchors: Gio.TlsCertificate[]): { database: Gio.TlsDatabase; file: Gio.File } {
    const [file, stream] = Gio.File.new_tmp('gjsify-https-ca-XXXXXX.pem');
    try {
        const pem = anchors.map((cert) => cert.certificate_pem).join('\n');
        stream.get_output_stream().write_all(new TextEncoder().encode(pem), null);
        stream.close(null);
        return { database: Gio.TlsFileDatabase.new(file.get_path() as string), file };
    } catch (err) {
        removeFile(file);
        throw err;
    }
}

export function removeFile(file: Gio.File): void {
    // Not `Gio.File.delete`, which waits for gvfsd-metadata (#2869). A failure means it is already gone.
    const path = file.get_path();
    if (path !== null) GLib.unlink(path);
}

/**
 * GIO accepts a client certificate on the server side only when an 'accept-certificate' handler returns true,
 * even one the database verified. `errors` is the database's verdict: REQUIRED (requestCert +
 * rejectUnauthorized) takes only a verified certificate, REQUESTED (rejectUnauthorized: false) takes any, as
 * Node's tls.Server does. A client that sends none never reaches the handler.
 */
export function acceptsClientCertificate(settings: ServerTlsSettings, errors: Gio.TlsCertificateFlags): boolean {
    return (
        settings.authenticationMode !== Gio.TlsAuthenticationMode.REQUIRED ||
        errors === Gio.TlsCertificateFlags.NO_FLAGS
    );
}

/**
 * Accepts TLS connections itself and hands over only those that `minVersion`, `maxVersion` and `ciphers` allow.
 * libsoup's own HTTPS listener tells nobody what a connection negotiated, so a server with such limits cannot
 * use it. The price: libsoup closes a connection it was handed after each response, because without a listener
 * of its own it takes itself for shutting down.
 */
export function listenWithLimits(
    settings: ServerTlsSettings,
    trust: Gio.TlsDatabase | null,
    port: number,
    onSecure: (connection: Gio.TlsConnection, local: Gio.SocketAddress, remote: Gio.SocketAddress) => void,
    onRefused: (error: Error) => void,
): { listener: Gio.SocketService; port: number } {
    const listener = new Gio.SocketService();
    const loopback = Gio.InetSocketAddress.new_from_string('127.0.0.1', port);
    const [, bound] = listener.add_address(loopback, Gio.SocketType.STREAM, Gio.SocketProtocol.TCP, null);
    listener.connect('incoming', (_listener: Gio.SocketService, connection: Gio.SocketConnection) => {
        const tls = Gio.TlsServerConnection.new(connection, settings.certificate);
        tls.authenticationMode = settings.authenticationMode;
        if (trust) tls.set_database(trust);
        tls.connect('accept-certificate', (_tls: Gio.TlsConnection, _peer: Gio.TlsCertificate, errors: number) =>
            acceptsClientCertificate(settings, errors),
        );
        tls.set_advertised_protocols(['http/1.1']);
        tls.handshake_async(GLib.PRIORITY_DEFAULT, null, (_source, result) => {
            // close() came first: nobody serves this connection any more.
            if (!listener.is_active()) {
                tls.close_async(GLib.PRIORITY_DEFAULT, null, null);
                return;
            }
            try {
                tls.handshake_finish(result);
                const refusal = negotiationError(tls, settings.policy);
                if (refusal) throw refusal;
                onSecure(tls, connection.get_local_address(), connection.get_remote_address());
            } catch (error) {
                tls.close_async(GLib.PRIORITY_DEFAULT, null, null);
                onRefused(error as Error);
            }
        });
        return true;
    });
    listener.start();
    return { listener, port: (bound as Gio.InetSocketAddress).get_port() };
}
