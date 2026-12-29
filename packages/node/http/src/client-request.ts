// ClientRequest — Writable stream for outgoing HTTP requests via Soup.Session.
// Reference: Node.js lib/_http_client.js, lib/_http_outgoing.js

import GLib from '@girs/glib-2.0';
import Soup from '@girs/soup-3.0';
import Gio from '@girs/gio-2.0';
import { Buffer } from 'node:buffer';
import { URL } from 'node:url';
import { readBytesAsync } from '@gjsify/utils';
import {
    createPeerVerifier,
    negotiationError,
    refusePinWithoutTls,
    resolveSecureContext,
    type PeerCertificate,
    type PeerVerifier,
    type SecureContext,
    type TlsPolicy,
} from '@gjsify/tls/verify';
import { OutgoingMessage } from './server.js';
import { IncomingMessage } from './incoming-message.js';
import type { Agent } from 'node:http';

/** The `https:` options of Node's request / `https.Agent` (tls.connect's), honoured here. */
export interface ClientTlsOptions {
    ca?: string | Buffer | Uint8Array | Array<string | Buffer | Uint8Array>;
    cert?: string | Buffer | Uint8Array | Array<string | Buffer | Uint8Array>;
    key?: string | Buffer | Uint8Array | Array<string | Buffer | Uint8Array>;
    passphrase?: string;
    rejectUnauthorized?: boolean;
    ciphers?: string;
    minVersion?: string;
    maxVersion?: string;
    pinnedSpkiSha256?: string | readonly string[];
    servername?: string;
    checkServerIdentity?: (host: string, cert: PeerCertificate) => Error | undefined;
    secureContext?: SecureContext;
}

export interface ClientRequestOptions extends ClientTlsOptions {
    protocol?: string;
    hostname?: string;
    host?: string;
    port?: number | string;
    path?: string;
    method?: string;
    headers?: Record<string, string | number | string[]>;
    timeout?: number;
    // Node's `RequestOptions.agent` accepts `Agent | boolean | undefined` — agent pooling is
    // not implemented in this GJS port; the property is stored verbatim and never consulted.
    agent?: Agent | boolean;
    /** Agent used when `agent` is undefined — `https.request` passes `https.globalAgent` (Node's name). */
    _defaultAgent?: Agent;
    setHost?: boolean;
    /** Basic authentication string in the format 'user:password'. */
    auth?: string;
    /** Local address to bind the request from. */
    localAddress?: string;
    /** IP address family (4 or 6). */
    family?: 4 | 6 | 0;
    /** Signal to abort the request. */
    signal?: AbortSignal;
}

/**
 * ClientRequest — Writable stream representing an outgoing HTTP request.
 *
 * Usage:
 *   const req = http.request(options, (res) => { ... });
 *   req.write(body);
 *   req.end();
 */
export class ClientRequest extends OutgoingMessage {
    method: string;
    path: string;
    protocol: string;
    host: string;
    hostname: string;
    port: number;
    aborted = false;
    reusedSocket = false;
    maxHeadersCount = 2000;

    private _chunks: Buffer[] = [];
    private _session: Soup.Session;
    private _message: Soup.Message;
    private _cancellable: Gio.Cancellable;
    private _timeout = 0;
    private _timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    private _responseCallback?: (res: IncomingMessage) => void;
    /** Why the TLS connection was refused, by the peer verifier or the protocol check: the error Node reports. */
    private _tlsRejection: Error | null = null;

    constructor(
        url: string | URL | ClientRequestOptions,
        options?: ClientRequestOptions | ((res: IncomingMessage) => void),
        callback?: (res: IncomingMessage) => void,
    ) {
        super();

        // Parse arguments: request(url, options, cb) or request(options, cb)
        let opts: ClientRequestOptions;

        if (typeof url === 'string' || url instanceof URL) {
            const parsed = typeof url === 'string' ? new URL(url) : url;
            opts = {
                protocol: parsed.protocol,
                hostname: parsed.hostname,
                port: parsed.port ? Number(parsed.port) : undefined,
                path: parsed.pathname + parsed.search,
                ...(typeof options === 'object' ? options : {}),
            };
            if (typeof options === 'function') {
                callback = options;
            }
        } else {
            opts = url;
            if (typeof options === 'function') {
                callback = options;
            }
        }

        this.method = (opts.method || 'GET').toUpperCase();
        this.protocol = opts.protocol || 'http:';
        this.hostname = opts.hostname || opts.host?.split(':')[0] || 'localhost';
        this.port = Number(opts.port) || (this.protocol === 'https:' ? 443 : 80);
        this.path = opts.path || '/';
        this.host = opts.host || `${this.hostname}:${this.port}`;
        this._timeout = opts.timeout || 0;

        if (callback) {
            this._responseCallback = callback;
            this.once('response', callback);
        }

        // Set default headers
        if (opts.headers) {
            for (const [key, value] of Object.entries(opts.headers)) {
                this.setHeader(key, value);
            }
        }

        if (opts.setHost !== false && !this._headers.has('host')) {
            const defaultPort = this.protocol === 'https:' ? 443 : 80;
            const hostHeader = this.port === defaultPort ? this.hostname : `${this.hostname}:${this.port}`;
            this.setHeader('Host', hostHeader);
        }

        // Basic authentication: encode user:password as Base64 Authorization header
        if (opts.auth && !this._headers.has('authorization')) {
            this.setHeader('Authorization', 'Basic ' + Buffer.from(opts.auth).toString('base64'));
        }

        // AbortSignal support
        if (opts.signal) {
            if (opts.signal.aborted) {
                this.abort();
            } else {
                opts.signal.addEventListener('abort', () => this.abort(), { once: true });
            }
        }

        // Create Soup objects
        const uri = GLib.Uri.parse(this._buildUrl(), GLib.UriFlags.NONE);
        this._session = new Soup.Session();
        this._message = new Soup.Message({ method: this.method, uri });
        // A Node client never follows a redirect; libsoup would, with every header, to any host.
        this._message.add_flags(Soup.MessageFlags.NO_REDIRECT);
        this._cancellable = new Gio.Cancellable();
        const tls = this._tlsOptions(opts);
        if (this.protocol === 'https:') this._setupTls(tls);
        else refusePinWithoutTls(tls);

        if (this._timeout > 0) {
            this._session.timeout = Math.ceil(this._timeout / 1000);
            // Start timeout timer immediately for timeout option
            this._timeoutTimer = setTimeout(() => {
                this._timeoutTimer = null;
                this.emit('timeout');
            }, this._timeout);
        }
    }

    /** Merged the way Node's Agent does: `{...request, ...agent.options}`, the agent's win. */
    private _tlsOptions(opts: ClientRequestOptions): ClientTlsOptions {
        const agent = opts.agent === undefined ? opts._defaultAgent : opts.agent;
        const agentOptions =
            agent && typeof agent === 'object' ? (agent as { options?: ClientTlsOptions }).options : undefined;
        return { ...opts, ...agentOptions };
    }

    /**
     * Apply the TLS options. Gio accepts every peer and the shared Node-semantics verifier in
     * @gjsify/tls judges it after the handshake; its verdict is the error a rejected request emits.
     */
    private _setupTls(tls: ClientTlsOptions): void {
        const ctx = resolveSecureContext(tls);

        const verifier = createPeerVerifier({
            caCertificates: ctx.caCertificates,
            rejectUnauthorized: tls.rejectUnauthorized,
            pinnedKeys: ctx.pinnedKeys,
            host: tls.servername || this.hostname,
            checkServerIdentity: tls.checkServerIdentity,
        });
        // Both events come before libsoup writes the request, so a refused connection never carries it. Not the
        // 'accept-certificate' signal: glib-networking can emit it on its handshake thread, where GJS refuses
        // the call and a valid peer fails, and skips it for a session it resumes, so that every request after
        // the first went to a peer nobody verified.
        this._message.connect(
            'network-event',
            (_msg: Soup.Message, event: Gio.SocketClientEvent, connection: Gio.IOStream) => {
                if (event === Gio.SocketClientEvent.TLS_HANDSHAKING) {
                    const handshake = connection as Gio.TlsClientConnection & { session_resumption_enabled: boolean };
                    handshake.session_resumption_enabled = false;
                    handshake.set_validation_flags(Gio.TlsCertificateFlags.NO_FLAGS);
                } else if (event === Gio.SocketClientEvent.TLS_HANDSHAKED) {
                    this._tlsRejection = peerRefusal(connection as Gio.TlsConnection, ctx.policy, verifier);
                    if (this._tlsRejection) this._cancellable.cancel();
                }
            },
        );
        if (ctx.certificate) this._message.set_tls_client_certificate(ctx.certificate);
    }

    private _buildUrl(): string {
        const proto = this.protocol.endsWith(':') ? this.protocol : this.protocol + ':';
        const defaultPort = proto === 'https:' ? 443 : 80;
        const portStr = this.port === defaultPort ? '' : `:${this.port}`;
        return `${proto}//${this.hostname}${portStr}${this.path}`;
    }

    /** Get raw header names and values as a flat array. */
    getRawHeaderNames(): string[] {
        return Array.from(this._headers.keys());
    }

    /** Flush headers — marks headers as sent. */
    override flushHeaders(): void {
        if (!this.headersSent) {
            this._applyHeaders();
        }
    }

    /** Set timeout for the request. Emits 'timeout' if no response within msecs. */
    setTimeout(msecs: number, callback?: () => void): this {
        this._timeout = msecs;
        if (this._timeoutTimer) {
            clearTimeout(this._timeoutTimer);
            this._timeoutTimer = null;
        }
        if (callback) this.once('timeout', callback);
        if (msecs > 0) {
            this._session.timeout = Math.ceil(msecs / 1000);
            this._timeoutTimer = setTimeout(() => {
                this._timeoutTimer = null;
                this.emit('timeout');
            }, msecs);
        }
        return this;
    }

    /** Abort the request. */
    abort(): void {
        if (this.aborted) return;
        this.aborted = true;
        if (this._timeoutTimer) {
            clearTimeout(this._timeoutTimer);
            this._timeoutTimer = null;
        }
        this._cancellable.cancel();
        this.emit('abort');
        this.destroy();
    }

    /** Writable stream _write implementation — collect body chunks. */
    _write(chunk: unknown, encoding: string, callback: (error?: Error | null) => void): void {
        const buf = Buffer.isBuffer(chunk)
            ? chunk
            : typeof chunk === 'string'
              ? Buffer.from(chunk, encoding as BufferEncoding)
              : Buffer.from(chunk as Uint8Array);
        this._chunks.push(buf);
        callback();
    }

    /** Called when the writable stream ends — send the request. */
    _final(callback: (error?: Error | null) => void): void {
        this._sendRequest()
            .then(() => callback())
            .catch((err) => callback(err));
    }

    private _applyHeaders(): void {
        if (this.headersSent) return;
        this.headersSent = true;

        const requestHeaders = this._message.get_request_headers();
        for (const [key, value] of this._headers) {
            if (Array.isArray(value)) {
                for (const v of value) {
                    requestHeaders.append(key, v);
                }
            } else {
                requestHeaders.replace(key, value as string);
            }
        }
    }

    private async _sendRequest(): Promise<void> {
        this._applyHeaders();

        // Set request body if we have data
        const body = Buffer.concat(this._chunks);
        if (body.length > 0) {
            const contentType = (this._headers.get('content-type') as string) || 'application/octet-stream';
            this._message.set_request_body_from_bytes(contentType, new GLib.Bytes(body));
        }

        try {
            // Send request asynchronously
            const inputStream = await new Promise<Gio.InputStream>((resolve, reject) => {
                this._session.send_async(
                    this._message,
                    GLib.PRIORITY_DEFAULT,
                    this._cancellable,
                    // oxlint-disable-next-line typescript/no-explicit-any -- GI introspection boundary: Soup.Session.send_async's callback `_self` ref isn't reliably typed across @girs/soup-3.0 variants; the parameter is unused and the result handle is read off the closure-captured `_session`.
                    (_self: any, asyncRes: Gio.AsyncResult) => {
                        try {
                            const stream = this._session.send_finish(asyncRes);
                            resolve(stream);
                        } catch (error) {
                            reject(error);
                        }
                    },
                );
            });

            // Read the entire response body before emitting 'response'.
            const bodyChunks: Buffer[] = [];
            try {
                let chunk: Uint8Array | null;
                while (
                    (chunk = await readBytesAsync(inputStream, 4096, GLib.PRIORITY_DEFAULT, this._cancellable)) !== null
                ) {
                    bodyChunks.push(Buffer.from(chunk));
                }
                // Until then the connection counts as in use and the abort() below leaves it open.
                inputStream.close(null);
            } catch (_readErr) {
                // Reading may fail if the connection was reset — still emit response with what we have
            }

            // Build IncomingMessage from the response
            const res = new IncomingMessage();
            res.statusCode = this._message.status_code;
            res.statusMessage = this._message.get_reason_phrase();
            res.httpVersion = '1.1';

            // Parse response headers
            const responseHeaders = this._message.get_response_headers();
            responseHeaders.foreach((name: string, value: string) => {
                const lower = name.toLowerCase();
                res.rawHeaders.push(name, value);
                if (lower in res.headers) {
                    const existing = res.headers[lower];
                    if (Array.isArray(existing)) {
                        existing.push(value);
                    } else {
                        res.headers[lower] = [existing as string, value];
                    }
                } else {
                    res.headers[lower] = value;
                }
            });

            this.finished = true;

            // Clear timeout — response received
            if (this._timeoutTimer) {
                clearTimeout(this._timeoutTimer);
                this._timeoutTimer = null;
            }

            // Emit 'response' so the user can attach 'data'/'end' listeners
            this.emit('response', res);

            // Now push the buffered body data into the Readable stream.
            // Defer to next tick so listeners from the 'response' handler are attached.
            setTimeout(() => {
                for (const buf of bodyChunks) {
                    res.push(buf);
                }
                res.push(null);
                res.complete = true;
            }, 0);
        } catch (error: unknown) {
            if (this.aborted) {
                this.emit('abort');
            } else if (this._tlsRejection) {
                this.emit('error', this._tlsRejection);
            } else {
                this.emit('error', error instanceof Error ? error : new Error(String(error)));
            }
        } finally {
            // The session serves this one request; its connection would stay open until the garbage collector ran.
            this._session.abort();
        }
    }
}

/** Never throws: GJS only logs what a signal handler throws, and the request would go out. */
function peerRefusal(connection: Gio.TlsConnection, policy: TlsPolicy, verifier: PeerVerifier): Error | null {
    try {
        verifier.accept(connection.get_peer_certificate());
        return negotiationError(connection, policy) ?? verifier.refusal;
    } catch (error) {
        // A `checkServerIdentity` that throws.
        return error instanceof Error ? error : new Error(String(error));
    }
}
