// W3C WebSocket API for GJS
// Reimplemented for GJS using Soup 3.0 (Soup.WebsocketConnection)
// Reference: WHATWG WebSocket API (https://websockets.spec.whatwg.org/)

import GLib from '@girs/glib-2.0';
import Soup from '@girs/soup-3.0';
import Gio from '@girs/gio-2.0';
import { Event, EventTarget, MessageEvent, CloseEvent } from '@gjsify/dom-events';
import { disableTlsResumption } from '@gjsify/utils';
import { ABORT_CODE, abortConnection, isRefusedEcho, isTransportFailure, kClose, soupCloseCode } from './abort.js';

export { MessageEvent, CloseEvent };
export { abortConnection, isRefusedEcho, isTransportFailure, kClose, soupCloseCode };

// WebSocket readyState constants
const CONNECTING = 0;
const OPEN = 1;
const CLOSING = 2;
const CLOSED = 3;

/** The error a close() before the handshake finished reports — npm ws's
 *  wording, which @gjsify/ws surfaces verbatim. */
const CLOSED_BEFORE_ESTABLISHED = 'WebSocket was closed before the connection was established';

// libsoup exposes an extension's spec name only as a class-level C field that
// GI doesn't surface on the JS object. Map by constructor for the one
// extension Soup ships today; fall back to the stripped GType name for any
// third-party extension registered against the session.
function extensionName(ext: Soup.WebsocketExtension): string {
    if (ext instanceof Soup.WebsocketExtensionDeflate) return 'permessage-deflate';
    const gtype = (ext.constructor as { $gtype?: { name?: string } }).$gtype?.name ?? '';
    return gtype.replace(/^SoupWebsocketExtension/, '').toLowerCase();
}

function serializeExtensions(exts: Soup.WebsocketExtension[] | null): string {
    if (!exts || exts.length === 0) return '';
    return exts
        .map((ext) => {
            const params = ext.get_response_params();
            return params ? `${extensionName(ext)}${params}` : extensionName(ext);
        })
        .join(', ');
}

/** Options for the WebSocket constructor. Extends the W3C spec with Soup-level knobs. */
export interface WebSocketOptions {
    /** Offer permessage-deflate (RFC 7692) during the WebSocket handshake.
     *  Defaults to false — Soup's loopback server behaviour with deflate enabled
     *  diverges across Fedora Soup 3.x builds (the server may accept but not
     *  decompress, surfacing compressed bytes to the message signal). Enable
     *  explicitly for servers known to handle deflate correctly (e.g. the
     *  Autobahn fuzzingserver). @gjsify/ws enables it by default, matching the
     *  real ws npm package. */
    perMessageDeflate?: boolean;
    /** Extra HTTP headers to send with the WebSocket upgrade request.
     *  Useful for authentication cookies, Authorization, or custom
     *  application-level headers. Array values are sent as repeated headers. */
    headers?: Record<string, string | string[]>;
    /** Value for the HTTP `Origin` header sent during the upgrade handshake.
     *  Passed directly as the `origin` argument to Soup's
     *  `websocket_connect_async`. `null` omits the header (default). */
    origin?: string | null;
    /** Abort the opening handshake after this many milliseconds. Fires an
     *  'error' event with message "Opening handshake has timed out". */
    handshakeTimeout?: number;
    /** `false` accepts any server certificate on a `wss:` URL — npm ws's
     *  (and Node TLS's) option of the same name. Applies to this connection's
     *  upgrade message only. Unset, `NODE_TLS_REJECT_UNAUTHORIZED=0` opts
     *  out as it does in Node; `true` keeps verification regardless. */
    rejectUnauthorized?: boolean;
    /** @internal For @gjsify/ws, which verifies the server itself: sees the upgrade request before it is
     *  sent and may `refuse` the connection until the response arrives. Replaces `rejectUnauthorized`. */
    prepareMessage?: (message: Soup.Message, refuse: (reason: Error) => void) => void;
}

function acceptsAnyCertificate(rejectUnauthorized: boolean | undefined): boolean {
    if (rejectUnauthorized !== undefined) return !rejectUnauthorized;
    return GLib.getenv('NODE_TLS_REJECT_UNAUTHORIZED') === '0';
}

/**
 * W3C WebSocket API implementation using Soup 3.0.
 *
 * Usage:
 *   const ws = new WebSocket('ws://localhost:8080/');
 *   ws.onopen = () => ws.send('hello');
 *   ws.onmessage = (e) => console.log(e.data);
 *   ws.onclose = (e) => console.log('closed', e.code);
 */
export class WebSocket extends EventTarget {
    // readyState constants
    static readonly CONNECTING = CONNECTING;
    static readonly OPEN = OPEN;
    static readonly CLOSING = CLOSING;
    static readonly CLOSED = CLOSED;

    readonly CONNECTING = CONNECTING;
    readonly OPEN = OPEN;
    readonly CLOSING = CLOSING;
    readonly CLOSED = CLOSED;

    readonly url: string;
    readyState: number = CONNECTING;
    bufferedAmount = 0;
    extensions = '';
    protocol = '';
    binaryType: 'blob' | 'arraybuffer' = 'blob';

    // Event handlers (attribute-style)
    onopen: ((this: WebSocket, ev: Event) => void) | null = null;
    onmessage: ((this: WebSocket, ev: MessageEvent) => void) | null = null;
    onerror: ((this: WebSocket, ev: Event) => void) | null = null;
    onclose: ((this: WebSocket, ev: CloseEvent) => void) | null = null;

    private _connection: Soup.WebsocketConnection | null = null;
    private _session: Soup.Session;
    private _protocols: string[];
    // Always present: close() during the handshake cancels the connect just
    // as a handshakeTimeout does.
    private _cancellable = new Gio.Cancellable();
    /** Why the handshake is being abandoned; the failure path reports it. */
    private _failReason: Error | null = null;
    private _handshakeTimer: ReturnType<typeof setTimeout> | null = null;

    constructor(url: string | URL, protocols?: string | string[], options?: WebSocketOptions) {
        super();
        this.url = typeof url === 'string' ? url : url.toString();
        this._protocols = typeof protocols === 'string' ? [protocols] : (protocols ?? []);
        this._session = new Soup.Session();

        // Opt-in permessage-deflate (RFC 7692). Soup's loopback WebSocket server
        // may accept the extension in the HTTP handshake but then pass compressed
        // bytes through to the 'message' signal without decompressing, which
        // produces wrong data in round-trip tests. Enable only when the caller
        // knows the remote server handles deflate correctly (e.g. Autobahn suite).
        // @gjsify/ws enables it by default, matching real ws npm-package behaviour.
        //
        // Soup requires: (1) add WebsocketExtensionManager to the session first,
        // then (2) register the deflate extension type with the manager via
        // add_feature_by_type. Adding deflate without the manager first yields the
        // runtime warning "No feature manager for feature of type ...".
        if (options?.perMessageDeflate) {
            this._session.add_feature_by_type(Soup.WebsocketExtensionManager.$gtype);
            this._session.add_feature_by_type(Soup.WebsocketExtensionDeflate.$gtype);
        }

        // Connect asynchronously
        this._connect(options);
    }

    private _connect(options?: WebSocketOptions): void {
        let uri = GLib.Uri.parse(this.url, GLib.UriFlags.NONE);
        if (!uri.get_path()) {
            // WHATWG URL treats ws/wss as special schemes and normalizes a missing
            // path to "/" (`new URL('ws://h:1').pathname === '/'`) — upstream ws
            // relies on this (`lib/websocket.js` stores `parsedUrl.href`/`.pathname`
            // after `new URL(address)`). GLib.Uri does not normalize: `ws://h:1`
            // parses with an EMPTY path, so the upgrade request line carried no
            // path at all. @gjsify/ws's WebSocketServer registers its Soup handler
            // at "/" (the default `path` option), so the empty-path request never
            // matched it and Soup rejected the handshake — surfaced to callers as
            // close code 1006, "Soup.WebsocketError: ... handshake not accepted".
            uri = GLib.Uri.build(
                GLib.UriFlags.NONE,
                uri.get_scheme(),
                uri.get_userinfo(),
                uri.get_host(),
                uri.get_port(),
                '/',
                uri.get_query(),
                uri.get_fragment(),
            );
        }
        const msg = new Soup.Message({ method: 'GET', uri });
        // A redirect fails the connection, as in the spec. libsoup would follow it and hand the
        // subprotocols, which often carry a token, and the cookies to whatever host it names.
        msg.add_flags(Soup.MessageFlags.NO_REDIRECT);

        // Apply custom upgrade-request headers (e.g. Cookie, Authorization).
        if (options?.headers) {
            const reqHeaders = msg.get_request_headers();
            for (const [name, value] of Object.entries(options.headers)) {
                if (Array.isArray(value)) {
                    value.forEach((v) => reqHeaders.append(name, v));
                } else {
                    reqHeaders.replace(name, value);
                }
            }
        }

        // Every browser and Node name themselves here, and some servers refuse a client that does not
        // (GoToSocial answers 418).
        const sent = msg.get_request_headers();
        if (sent.get_one('User-Agent') === null) sent.append('User-Agent', 'gjsify-websocket');

        // Per message, never on the session: an opt-out must not leak to
        // other connections.
        if (options?.prepareMessage) {
            options.prepareMessage(msg, (reason) => this._failConnecting(reason));
        } else if (uri.get_scheme() === 'wss' && acceptsAnyCertificate(options?.rejectUnauthorized)) {
            msg.connect('accept-certificate', () => true);
            msg.connect('network-event', (_msg: Soup.Message, event: Gio.SocketClientEvent, connection: Gio.IOStream) =>
                disableTlsResumption(event, connection),
            );
        }

        // Set up handshake timeout via Gio.Cancellable so we can abort the async
        // connect operation after the caller-specified deadline.
        if (options?.handshakeTimeout) {
            this._handshakeTimer = setTimeout(() => {
                this._handshakeTimer = null;
                this._failConnecting(new Error('Opening handshake has timed out'));
            }, options.handshakeTimeout);
        }

        this._session.websocket_connect_async(
            msg,
            options?.origin ?? null,
            this._protocols.length > 0 ? this._protocols : null,
            GLib.PRIORITY_DEFAULT,
            this._cancellable,
            (_self: unknown, asyncRes: Gio.AsyncResult) => {
                if (this._handshakeTimer !== null) {
                    clearTimeout(this._handshakeTimer);
                    this._handshakeTimer = null;
                }

                try {
                    const connection = this._session.websocket_connect_finish(asyncRes);
                    if (this._failReason !== null) {
                        // The cancel lost the race against a completed
                        // handshake: drop what arrived instead of opening it.
                        abortConnection(connection);
                        throw this._failReason;
                    }
                    this._connection = connection;
                    // Soup's built-in default is 128 KB — too low for large frames
                    // (Autobahn 9.1.* sends single frames up to 16 MB; npm ws defaults
                    // to 100 MB). Set before wiring signals so the limit is in place
                    // before the first frame arrives. 0 = unlimited.
                    this._connection.max_incoming_payload_size = 100 * 1024 * 1024;
                    this.readyState = OPEN;
                    this.protocol = this._connection.get_protocol() ?? '';
                    this.extensions = serializeExtensions(this._connection.get_extensions());

                    // Wire up Soup signals
                    this._connection.connect(
                        'message',
                        (_conn: Soup.WebsocketConnection, type: number, message: GLib.Bytes) => {
                            this._onMessage(type, message);
                        },
                    );

                    // Soup answers the peer's Close frame by itself; 'closed'
                    // follows only once the TCP stream ends. The spec calls
                    // that window CLOSING, and a close() or send() in it must
                    // not reach Soup again (libsoup-CRITICAL: '!priv->close_sent').
                    this._connection.connect('closing', () => {
                        if (this.readyState === OPEN) this.readyState = CLOSING;
                    });

                    this._connection.connect('closed', () => {
                        this._onClosed();
                    });

                    this._connection.connect('error', (conn: Soup.WebsocketConnection, error: GLib.Error) => {
                        if (isRefusedEcho(conn, error)) return;
                        this._onError(error);
                    });

                    // Fire 'open' event
                    const openEvent = new Event('open');
                    this.dispatchEvent(openEvent);
                    if (this.onopen) this.onopen.call(this, openEvent);
                } catch (error: unknown) {
                    this.readyState = CLOSED;

                    const err = this._failReason ?? new Error(error instanceof Error ? error.message : String(error));
                    const errorMessage = err.message;

                    // Attach error info to the event so wrapper layers (e.g. @gjsify/ws)
                    // can surface a typed Error to their own 'error' listeners. The
                    // W3C `Event` type doesn't model these payload fields, but `ws`
                    // consumers read them via property access. Cast through a typed
                    // augment instead of `as any`.
                    const errorEvent = new Event('error') as Event & { error?: Error; message?: string };
                    errorEvent.error = err;
                    errorEvent.message = errorMessage;
                    this.dispatchEvent(errorEvent);
                    if (this.onerror) this.onerror.call(this, errorEvent);

                    // The spec's failed connection closes with 1006 and no
                    // reason; the cause travels on the error event.
                    const closeEvent = new CloseEvent('close', { code: 1006, reason: '', wasClean: false });
                    this.dispatchEvent(closeEvent);
                    if (this.onclose) this.onclose.call(this, closeEvent);
                }
            },
        );
    }

    private _onMessage(type: number, message: GLib.Bytes): void {
        let data: string | ArrayBuffer;

        if (type === Soup.WebsocketDataType.TEXT) {
            const decoder = new TextDecoder();
            data = decoder.decode(message.toArray());
        } else {
            // Binary data
            const arr = message.toArray();
            data = arr.buffer.slice(arr.byteOffset, arr.byteOffset + arr.byteLength) as ArrayBuffer;
        }

        const event = new MessageEvent('message', { data, origin: this.url });
        this.dispatchEvent(event);
        if (this.onmessage) this.onmessage.call(this, event);
    }

    private _onError(error: GLib.Error): void {
        // Same payload as the handshake failure: wrappers read `error`, and
        // its `cause` keeps Soup's GLib.Error so @gjsify/ws can tell a
        // transport failure from a protocol one (see isTransportFailure).
        const event = new Event('error') as Event & { error?: Error; message?: string };
        event.error = new Error(error.message, { cause: error });
        event.message = error.message;
        this.dispatchEvent(event);
        if (this.onerror) this.onerror.call(this, event);
    }

    private _onClosed(): void {
        // Soup reports 0 when no Close frame arrived; the spec's code for a
        // connection that died without one is 1006. wasClean is about the
        // handshake, not the code: a peer's 4001 is as clean as a 1000.
        const code = this._connection?.get_close_code() || 1006;
        const reason = this._connection?.get_close_data() ?? '';
        const wasClean = code !== 1006;

        this.readyState = CLOSED;
        this._connection = null;

        const event = new CloseEvent('close', { code, reason, wasClean });
        this.dispatchEvent(event);
        if (this.onclose) this.onclose.call(this, event);
    }

    /**
     * Send data through the WebSocket connection.
     *
     * For strings, we intentionally route through `send_message(TEXT, bytes)`
     * rather than the simpler `send_text(str)` API. Reason: `send_text()`
     * takes a C `const char*` (null-terminated), so any embedded `\x00` in
     * the JS string gets truncated at the first NUL at the GI boundary —
     * Autobahn case 6.7.1 (single NUL in a text frame) was returned as an
     * empty string. Going through `GLib.Bytes` preserves the exact byte
     * sequence; Soup still sets the text-frame opcode because we pass
     * `Soup.WebsocketDataType.TEXT` explicitly.
     */
    send(data: string | ArrayBuffer | ArrayBufferView): void {
        if (this.readyState === CONNECTING) {
            throw new DOMException('WebSocket is not open', 'InvalidStateError');
        }
        if (this.readyState !== OPEN || !this._isSoupOpen()) {
            // Spec: once closing, data is discarded and only bufferedAmount
            // grows. Soup's own state decides too — it can have sent its
            // Close frame (protocol-error path) without a 'closing' signal.
            this.bufferedAmount +=
                typeof data === 'string' ? new TextEncoder().encode(data).byteLength : data.byteLength;
            return;
        }
        if (!this._connection) return;

        if (typeof data === 'string') {
            // Encode the JS string as UTF-8 bytes and ship as a text-framed
            // message. TextEncoder has been a SpiderMonkey built-in since
            // SM52 — same rationale as the TextDecoder usage in _onMessage
            // above; no explicit register import needed.
            const bytes = new TextEncoder().encode(data);
            this._connection.send_message(Soup.WebsocketDataType.TEXT, new GLib.Bytes(bytes));
        } else {
            let bytes: Uint8Array;
            if (data instanceof ArrayBuffer) {
                bytes = new Uint8Array(data);
            } else {
                // ArrayBufferView (TypedArray or DataView)
                bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
            }
            this._connection.send_message(Soup.WebsocketDataType.BINARY, new GLib.Bytes(bytes));
        }
    }

    /**
     * Close the WebSocket connection.
     */
    close(code?: number, reason?: string): void {
        if (code !== undefined && code !== 1000 && (code < 3000 || code > 4999)) {
            throw new DOMException(
                `The code must be either 1000, or between 3000 and 4999. ${code} is neither.`,
                'InvalidAccessError',
            );
        }
        if (reason !== undefined && new TextEncoder().encode(reason).byteLength > 123) {
            throw new DOMException('The close reason must not be greater than 123 UTF-8 bytes.', 'SyntaxError');
        }
        this[kClose](code, reason);
    }

    /** @internal close() without the W3C restriction on `code`: any status
     *  RFC 6455 lets an endpoint send (1000–1003, 1007–1014, 3000–4999),
     *  which is what npm ws accepts, or {@link ABORT_CODE} to drop the
     *  connection without a Close frame (ws's terminate()); 'close' then
     *  follows with 1006. The caller validates. Codes libsoup cannot send go
     *  out as 1002 (see soupCloseCode). See {@link kClose}. */
    [kClose](code?: number, reason?: string): void {
        if (this.readyState === CLOSED) return;
        const abort = code === ABORT_CODE;
        // A Close frame is sent once; an abort may still cut a closing
        // handshake short.
        if (this.readyState === CLOSING && !abort) return;

        if (!this._connection) {
            // Spec: fail the connection while CONNECTING — the pending
            // handshake is cancelled, and error + close (1006) follow.
            this._failConnecting(new Error(CLOSED_BEFORE_ESTABLISHED));
            return;
        }

        this.readyState = CLOSING;
        if (abort) {
            abortConnection(this._connection);
            return;
        }
        // A second soup_websocket_connection_close() is a CRITICAL, not a
        // no-op; Soup may already be closing without having told us.
        if (!this._isSoupOpen()) return;
        this._connection.close(soupCloseCode(this._connection, code ?? 1000), reason ?? null);
    }

    /** Abandon the handshake. The connect callback runs with the cancel
     *  error and reports `reason` — asynchronously, as the spec's "fail the
     *  WebSocket connection" queues its events. The first reason wins. */
    private _failConnecting(reason: Error): void {
        if (this.readyState === CLOSED || this._failReason !== null) return;
        this._failReason = reason;
        this.readyState = CLOSING;
        if (this._handshakeTimer !== null) {
            clearTimeout(this._handshakeTimer);
            this._handshakeTimer = null;
        }
        this._cancellable.cancel();
    }

    private _isSoupOpen(): boolean {
        return this._connection?.get_state() === Soup.WebsocketState.OPEN;
    }
}

export default WebSocket;
