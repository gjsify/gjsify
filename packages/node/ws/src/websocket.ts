// WebSocket client — implements the `ws` npm package's WebSocket API by
// delegating to @gjsify/websocket's WebSocket class (Soup.WebsocketConnection
// on Gjs; re-exported native `globalThis.WebSocket` on Node 22+ via the
// package's `globals.mjs` shim that the Node alias map points at).
//
// Reference: refs/ws/lib/websocket.js
// Intent: consumers that `import { WebSocket } from 'ws'` or do
// `new (require('ws'))(url)` on Gjs get a functional WebSocket without us
// re-implementing the RFC 6455 protocol — Soup already handles frames,
// ping/pong, close handshake, UTF-8 validation, and permessage-deflate.
//
// Importing the native class explicitly (rather than reading
// `globalThis.WebSocket` at construction time) keeps the dependency graph
// visible to bundlers: tree-shakers drop this whole wrapper when nobody
// imports `ws`, and pull in the right transport automatically when they
// do — no need for the consumer to also add `WebSocket` to --globals.

import GLib from '@girs/glib-2.0';
import { EventEmitter } from '@gjsify/events';
import { Buffer } from '@gjsify/buffer';
import { WebSocket as NativeWebSocket, isTransportFailure, kClose } from '@gjsify/websocket';
import { prepareTlsClient, refusePinWithoutTls, type ClientTlsOptions, type TlsPeer } from '@gjsify/tls/verify';
import type Soup from '@girs/soup-3.0';
import { BINARY_TYPES, CLOSED, CLOSING, CONNECTING, OPEN } from './constants.js';
import { closeReason } from './validation.js';

export type BinaryType = 'nodebuffer' | 'arraybuffer' | 'fragments' | 'blob';

/** Structural subset of the W3C WebSocket we delegate to. Defined locally so we
 *  do not depend on lib.dom's `WebSocket` (which isn't available under `--app gjs`
 *  unless lib.dom is in scope) and stay agnostic of whether the runtime binding
 *  is `@gjsify/websocket`'s Soup-backed class or the host's native global. */
interface NativeWebSocketLike {
    binaryType: string;
    readyState?: number;
    protocol?: string;
    extensions?: string;
    addEventListener(type: 'open' | 'message' | 'close' | 'error', listener: (ev: NativeEvent) => void): void;
    send(data: string | ArrayBuffer | ArrayBufferView | Blob): void;
    close(code?: number, reason?: string): void;
    /** @gjsify/websocket's close() without the W3C code restriction; 1006
     *  drops the connection with no Close frame. A host's own WebSocket (see
     *  _openNative) has none. */
    [kClose]?(code?: number, reason?: string): void;
}

/** Minimal event shape emitted by the native WebSocket. Properties are read
 *  defensively (`ev?.data` / `ev?.code` / `ev?.error`) so the same handler
 *  works against the W3C `MessageEvent`/`CloseEvent`/`Event` instances from
 *  `@gjsify/dom-events`, lib.dom, and undici's WebSocket alike. */
interface NativeEvent {
    type?: string;
    data?: unknown;
    code?: number;
    reason?: string;
    wasClean?: boolean;
    error?: unknown;
    message?: string;
}

/** Event shape passed to W3C-style `addEventListener` consumers. ws's public
 *  API uses `(event: ws.Event | ws.MessageEvent | ws.CloseEvent | ws.ErrorEvent) => void`;
 *  consumers read `event.type`/`event.data`/`event.code`/`event.reason`/`event.error`,
 *  all of which are surfaced here. `target` is the wrapper, matching ws. */
interface WsListenerEvent {
    type: string;
    target: WebSocket;
    data?: unknown;
    code?: number;
    reason?: string;
    wasClean?: boolean;
    error?: unknown;
    message?: string;
}

/** The `response` of 'upgrade': the head of the server's 101, as far as libsoup shows it. */
export interface UpgradeResponse {
    statusCode: number;
    headers: Record<string, string>;
    socket: Partial<TlsPeer>;
}

type WsListener = (ev: WsListenerEvent) => void;

/** Options accepted by the ws constructor. Only a subset is honored on Gjs —
 *  see README for the support matrix. The TLS options are those of `tls.connect`:
 *  one that Gio cannot apply throws. Other unknown options are silently ignored
 *  to preserve drop-in compatibility with `ws`-calling code. */
export interface ClientOptions extends ClientTlsOptions {
    protocol?: string;
    protocols?: string | string[];
    origin?: string;
    headers?: Record<string, string | string[]>;
    handshakeTimeout?: number;
    /** An `https.Agent`, for its TLS options, which win over these as in Node. Nothing else of it is used. */
    agent?: { options?: ClientTlsOptions } | null | false;
    /** Enable permessage-deflate (RFC 7692). Defaults to true, matching the real
     *  ws npm package. Set to false to disable deflate negotiation (useful when
     *  the remote server has buggy deflate handling). */
    perMessageDeflate?: boolean;
    // Explicitly NOT honored on Gjs (documented in README):
    //   maxPayload, followRedirects, maxRedirects, skipUTF8Validation, allowSynchronousEvents
}

/** `ws.WebSocket` — EventEmitter-based WebSocket client.
 *
 *  Events (ws-compatible):
 *    - 'open'                          → ()
 *    - 'message'                       → (data: Buffer | ArrayBuffer | string, isBinary: boolean)
 *    - 'close'                         → (code: number, reason: Buffer)
 *    - 'error'                         → (error: Error)
 *    - 'ping' / 'pong'                 → NOT EMITTED on Gjs (Soup handles control
 *                                        frames internally; no JS hook exposed).
 *                                        Consumers that rely on 'ping'/'pong' for
 *                                        keep-alive application logic need to use
 *                                        data messages instead.  Tracked in
 *                                        status/upstream-patch-candidates.md.
 *    - 'upgrade'                       → (response: UpgradeResponse), right before 'open'.
 *                                        On `wss:` its `socket` has `authorized` and
 *                                        `getPeerCertificate()`.
 *    - 'unexpected-response' / 'redirect'
 *                                      → NOT EMITTED on Gjs (Soup does not expose
 *                                        the raw HTTP upgrade response). Code
 *                                        that only branches on `open` vs `error`
 *                                        still works.
 *
 *  Also implements W3C DOM `EventTarget` methods (addEventListener /
 *  removeEventListener) so `ws` users who follow W3C-style handlers via the
 *  `ws.EventTarget` flag still work without special-casing the Gjs path.
 */
export class WebSocket extends EventEmitter {
    /** Static readyState constants — match the W3C and `ws` values. */
    static readonly CONNECTING = CONNECTING;
    static readonly OPEN = OPEN;
    static readonly CLOSING = CLOSING;
    static readonly CLOSED = CLOSED;

    /** Instance-side copies for `ws.readyState === ws.OPEN` style code. */
    readonly CONNECTING = CONNECTING;
    readonly OPEN = OPEN;
    readonly CLOSING = CLOSING;
    readonly CLOSED = CLOSED;

    /** Per-instance state. Populated from the underlying native WebSocket as
     *  events arrive; exposed as properties so that ws-calling code like
     *  `if (ws.readyState === ws.OPEN)` works identically to Node's `ws`. */
    readyState: number = CONNECTING;
    url: string = '';
    protocol: string = '';
    extensions: string = '';
    bufferedAmount = 0;
    binaryType: BinaryType = 'nodebuffer';

    /** The real WebSocket we delegate to. Typed structurally (`NativeWebSocketLike`)
     *  because the W3C ambient type comes from multiple realms depending on where
     *  this bundle ends up (GJS browser-like globals vs. Node's undici). */
    private _native: NativeWebSocketLike | null = null;
    private _message: Soup.Message | null = null;
    /** ws's own name for the connection, which code reads for the server's certificate; set once `wss:` is up. */
    _socket: Partial<TlsPeer> | null = null;

    // ws's real constructor is overloaded — `new WebSocket(address, options)`
    // is just as valid as the three-arg form (`@types/ws` declares both). The
    // single implementation signature below accepts either shape at the type
    // level; the runtime normalisation that tells them apart lives in the body.
    constructor(address: string | URL | null, options?: ClientOptions);
    constructor(address: string | URL | null, protocols?: string | string[], options?: ClientOptions);
    constructor(
        address: string | URL | null,
        protocols?: string | string[] | ClientOptions,
        options: ClientOptions = {},
    ) {
        super();
        // `new WebSocket(null)` is used by ws for pre-connected sockets fed via
        // options.socket (e.g. WebSocketServer-accepted clients). We don't support
        // that socket-adoption path yet; emit an error asynchronously.
        if (address === null) {
            queueMicrotask(() => this._fail('Constructing ws.WebSocket with null address is not supported on Gjs'));
            return;
        }

        this.url = typeof address === 'string' ? address : String(address);

        // Upstream ws (refs/ws/lib/websocket.js `initAsClient`) accepts
        // `new WebSocket(address, options)` — a plain object as the SECOND
        // argument is the options bag, not a protocol list. We used to wrap
        // it straight into `[options]` (an array containing an object), which
        // Soup rejected with "Invalid element in string array" and the socket
        // closed 1006 before the Origin/headers ever reached the wire. Mirror
        // ws's own normalisation: only a string or an array of strings is
        // `protocols`; a non-null, non-array object is `options` instead.
        let opts = options;
        let effectiveProtocols: string | string[] | undefined;
        if (typeof protocols === 'string' || Array.isArray(protocols)) {
            effectiveProtocols = protocols;
        } else if (protocols !== undefined && protocols !== null) {
            opts = protocols;
        }

        const protos = this._resolveProtocols(effectiveProtocols, opts);
        this._openNative(this.url, protos, opts);
    }

    /** Merge `protocols` arg and `options.protocols` / `options.protocol`. */
    private _resolveProtocols(protocols: string | string[] | undefined, options: ClientOptions): string[] | undefined {
        if (protocols !== undefined) {
            return Array.isArray(protocols) ? protocols : [protocols];
        }
        if (options.protocols !== undefined) {
            return Array.isArray(options.protocols) ? options.protocols : [options.protocols];
        }
        if (options.protocol !== undefined) return [options.protocol];
        return undefined;
    }

    /** Lazy-open the underlying native WebSocket. Separated from the constructor
     *  so subclasses or future socket-adoption paths can bypass it. */
    private _openNative(url: string, protocols: string[] | undefined, options: ClientOptions): void {
        if (typeof NativeWebSocket !== 'function') {
            // @gjsify/websocket re-exports globalThis.WebSocket on Node — if Node
            // lacks native WebSocket (pre-22 or explicitly deleted), the import
            // binds to undefined. Surface a clear error in that edge case.
            queueMicrotask(() =>
                this._fail(
                    '@gjsify/websocket provided no WebSocket constructor. On Node.js 22+ ' +
                        'globalThis.WebSocket is native; on older Node install `ws` directly, ' +
                        'or ensure globalThis.WebSocket is set before @gjsify/ws is imported.',
                ),
            );
            return;
        }

        // perMessageDeflate defaults to true (matches real ws npm package).
        // @gjsify/websocket's opt-in flag prevents the always-on Soup deflate
        // registration that can corrupt round-trips with local Soup.Server fixtures.
        // headers / origin / handshakeTimeout are forwarded to @gjsify/websocket
        // which wires them into the Soup upgrade request.
        const nativeOpts = {
            perMessageDeflate: options.perMessageDeflate !== false,
            headers: options.headers,
            origin: options.origin,
            handshakeTimeout: options.handshakeTimeout,
            prepareMessage: undefined as ((message: Soup.Message, refuse: (reason: Error) => void) => void) | undefined,
        };

        try {
            // Throws for a TLS option that cannot be honoured; 'error' reports it, as in ws.
            const secure = this._prepareTls(url, options);
            nativeOpts.prepareMessage = (message, refuse) => {
                this._message = message;
                secure?.(message, (refusal, peer) => {
                    this._socket = peer;
                    if (refusal) refuse(refusal);
                });
            };
            // `@gjsify/websocket`'s WebSocket ctor accepts an extra options arg
            // (headers/origin/handshakeTimeout for the Soup upgrade) that the
            // lib.dom WebSocket constructor doesn't declare. Cast through the
            // structural constructor signature instead of `any` so the call
            // arity is still type-checked.
            type NativeWebSocketCtor = new (
                url: string | URL,
                protocols?: string | string[],
                opts?: typeof nativeOpts,
            ) => NativeWebSocketLike;
            this._native = new (NativeWebSocket as unknown as NativeWebSocketCtor)(url, protocols, nativeOpts);
        } catch (err) {
            queueMicrotask(() => this._fail(err instanceof Error ? err : new Error(String(err))));
            return;
        }

        // Native WebSocket produces ArrayBuffer for binary messages; we convert
        // to Node Buffer by default (matches ws binaryType='nodebuffer' default).
        this._native.binaryType = 'arraybuffer';

        this._native.addEventListener('open', () => this._onOpen());
        this._native.addEventListener('message', (ev: NativeEvent) => this._onMessage(ev));
        this._native.addEventListener('close', (ev: NativeEvent) => this._onClose(ev));
        this._native.addEventListener('error', (ev: NativeEvent) => this._onError(ev));
    }

    private _prepareTls(url: string, options: ClientOptions): ReturnType<typeof prepareTlsClient> | null {
        const tls = { ...options, ...(options.agent ? options.agent.options : undefined) };
        if (!/^(wss|https):/i.test(url)) {
            refusePinWithoutTls(tls);
            return null;
        }
        return prepareTlsClient(tls, GLib.Uri.parse(url, GLib.UriFlags.NONE).get_host() ?? '');
    }

    private _fail(err: string | Error): void {
        const error = typeof err === 'string' ? new Error(err) : err;
        this.readyState = CLOSED;
        this.emit('error', error);
        this._dispatchEvent('error', { error, message: error.message });
        // Match ws: emit a close after an error when no connection ever opened.
        this.emit('close', 1006, Buffer.from(error.message));
        this._dispatchEvent('close', { code: 1006, reason: error.message, wasClean: false });
    }

    private _onOpen(): void {
        this.readyState = OPEN;
        // protocol/extensions may not be exposed by every native WebSocket
        // implementation; read defensively.
        if (typeof this._native?.protocol === 'string') this.protocol = this._native.protocol;
        if (typeof this._native?.extensions === 'string') this.extensions = this._native.extensions;
        this._emitUpgrade();
        this.emit('open');
        this._dispatchEvent('open', {});
    }

    private _emitUpgrade(): void {
        if (this._message === null || this.listenerCount('upgrade') === 0) return;
        const headers: Record<string, string> = {};
        this._message.get_response_headers().foreach((name: string, value: string) => {
            const key = name.toLowerCase();
            headers[key] = key in headers ? `${headers[key]}, ${value}` : value;
        });
        const response: UpgradeResponse = { statusCode: 101, headers, socket: this._socket ?? {} };
        this.emit('upgrade', response);
    }

    private _onMessage(ev: NativeEvent): void {
        const raw = ev?.data;
        let data: unknown;
        let isBinary = false;

        if (typeof raw === 'string') {
            data = raw;
            isBinary = false;
        } else if (raw instanceof ArrayBuffer) {
            isBinary = true;
            data = this._decodeBinary(raw);
        } else if (ArrayBuffer.isView(raw)) {
            isBinary = true;
            data = this._decodeBinary((raw as ArrayBufferView).buffer as ArrayBuffer);
        } else {
            // Unexpected type — pass through.
            data = raw;
            isBinary = false;
        }

        this.emit('message', data, isBinary);
        this._dispatchEvent('message', { data, type: isBinary ? 'binary' : 'text' });
    }

    /** Convert an ArrayBuffer to the Buffer flavor requested by `binaryType`. */
    private _decodeBinary(buf: ArrayBuffer): unknown {
        switch (this.binaryType) {
            case 'arraybuffer':
                return buf;
            case 'fragments':
                return [Buffer.from(buf)]; // one-fragment approximation
            case 'blob': {
                const BlobCtor = (globalThis as { Blob?: typeof globalThis.Blob }).Blob;
                return BlobCtor ? new BlobCtor([new Uint8Array(buf)]) : Buffer.from(buf);
            }
            case 'nodebuffer':
            default:
                return Buffer.from(buf);
        }
    }

    private _onClose(ev: NativeEvent): void {
        const code = typeof ev?.code === 'number' ? ev.code : 1006;
        const reason = typeof ev?.reason === 'string' ? ev.reason : '';
        this.readyState = CLOSED;
        this.emit('close', code, Buffer.from(reason));
        this._dispatchEvent('close', { code, reason, wasClean: !!ev?.wasClean });
    }

    private _onError(ev: NativeEvent): void {
        // The W3C API fires 'error' when the transport fails; ws does not —
        // a reset after the handshake ends in 'close' (1006) alone.
        if (ev?.error instanceof Error && isTransportFailure(ev.error.cause)) return;
        const msg = (typeof ev?.message === 'string' && ev.message) || 'WebSocket error';
        const err = ev?.error instanceof Error ? ev.error : new Error(msg);
        this.emit('error', err);
        this._dispatchEvent('error', { error: err, message: msg });
    }

    send(
        data: string | Buffer | ArrayBuffer | ArrayBufferView | Blob | number | boolean,
        optionsOrCb?: ((err?: Error) => void) | { mask?: boolean; binary?: boolean; compress?: boolean; fin?: boolean },
        cb?: (err?: Error) => void,
    ): void {
        const callback = typeof optionsOrCb === 'function' ? optionsOrCb : cb;

        // Real npm ws throws synchronously when send() is called while CONNECTING
        // (or otherwise not OPEN). The callback form also throws; it's intended
        // to report *send*-time errors once CONNECTED. We match that semantic
        // rather than buffering, so consumers see consistent behavior across
        // runtimes.
        if (this.readyState === CONNECTING) {
            throw new Error('WebSocket is not open: readyState 0 (CONNECTING)');
        }

        // The peer's Close frame moves the native socket to CLOSING with no
        // event; a W3C send() then drops the data silently, where ws reports
        // it to the callback.
        if (this.readyState === OPEN && this._native?.readyState === CLOSING) this.readyState = CLOSING;

        if (this.readyState !== OPEN) {
            const err = new Error('WebSocket is not open: readyState ' + this.readyState);
            if (callback) queueMicrotask(() => callback(err));
            else queueMicrotask(() => this.emit('error', err));
            return;
        }

        this._nativeSend(data, callback);
    }

    private _nativeSend(data: unknown, cb?: (err?: Error) => void): void {
        try {
            // W3C WebSocket.send accepts string / Blob / ArrayBuffer / ArrayBufferView.
            // ws accepts additionally Node Buffer (which is a Uint8Array subclass, so
            // ArrayBufferView — passes through) and numbers/booleans (coerced to str).
            let payload: string | ArrayBuffer | ArrayBufferView | Blob;
            if (typeof data === 'string') {
                payload = data;
            } else if (typeof data === 'number' || typeof data === 'boolean') {
                payload = String(data);
            } else if (Buffer.isBuffer(data)) {
                // Send the underlying bytes (not the Buffer wrapper) so Soup treats
                // it as binary, not text.
                payload = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
            } else if (data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
                payload = data as ArrayBuffer | ArrayBufferView;
            } else {
                // Best-effort fallback for unrecognized payloads — coerce to string.
                payload = String(data);
            }
            this._native?.send(payload);
            if (cb) queueMicrotask(() => cb());
        } catch (err) {
            const e = err instanceof Error ? err : new Error(String(err));
            if (cb) queueMicrotask(() => cb(e));
            else queueMicrotask(() => this.emit('error', e));
        }
    }

    private _sizeOf(data: unknown): number {
        if (typeof data === 'string') return data.length;
        if (data instanceof ArrayBuffer) return data.byteLength;
        if (ArrayBuffer.isView(data)) return (data as ArrayBufferView).byteLength;
        return 0;
    }

    close(code?: number, reason?: string | Buffer): void {
        if (this.readyState === CLOSED) return;
        if (this.readyState === CONNECTING) {
            // ws aborts the handshake: 'error' ("WebSocket was closed before
            // the connection was established"), then 'close' with 1006. The
            // native socket fails its connection with that same message.
            this.readyState = CLOSING;
            this._nativeClose();
            return;
        }
        if (this.readyState === CLOSING) return;

        const reasonStr = closeReason(code, reason);

        this.readyState = CLOSING;
        try {
            this._nativeClose(code, reasonStr);
        } catch (err) {
            this.emit('error', err instanceof Error ? err : new Error(String(err)));
        }
    }

    /** The W3C close() rejects 1001–1014, which ws sends; @gjsify/websocket
     *  takes them through its internal hook. A host's own WebSocket has no
     *  hook and keeps its W3C rules. */
    private _nativeClose(code?: number, reason?: string): void {
        const native = this._native;
        if (!native) return;
        if (native[kClose]) native[kClose](code, reason);
        else if (code === undefined) native.close();
        else if (reason === undefined) native.close(code);
        else native.close(code, reason);
    }

    /** ws-only: drop the connection without a Close frame; 'close' follows
     *  with 1006. The W3C close() cannot express that (it rejects 1006);
     *  @gjsify/websocket's close hook reads 1006 — RFC 6455's code for a
     *  connection closed without a Close frame — as exactly this. */
    terminate(): void {
        if (this.readyState === CLOSED) return;
        this.readyState = CLOSING;
        const native = this._native;
        if (!native) return;
        // A host WebSocket without the hook can only close cleanly.
        if (native[kClose]) native[kClose](1006);
        else native.close();
    }

    /** Convenience: returns true if the socket is closed or closing. Matches
     *  ws.isPaused() / internal state checks that some consumers rely on. */
    get isPaused(): boolean {
        return this.readyState === CLOSING || this.readyState === CLOSED;
    }

    // ws uses EventEmitter by default, but exposes addEventListener-style
    // registration for consumers that prefer the W3C API. We mirror it to
    // stay compat.

    private _eventTargetListeners: Map<string, Set<WsListener>> = new Map();

    addEventListener(type: string, listener: WsListener): void {
        let set = this._eventTargetListeners.get(type);
        if (!set) {
            set = new Set();
            this._eventTargetListeners.set(type, set);
        }
        set.add(listener);
    }

    removeEventListener(type: string, listener: WsListener): void {
        this._eventTargetListeners.get(type)?.delete(listener);
    }

    private _dispatchEvent(type: string, detail: Record<string, unknown>): void {
        const set = this._eventTargetListeners.get(type);
        if (!set || set.size === 0) return;
        // Minimal event shape matching Node's ws: { type, target } + detail props.
        const ev: WsListenerEvent = Object.assign({ type, target: this }, detail);
        for (const listener of set) {
            try {
                listener(ev);
            } catch (err) {
                queueMicrotask(() => this.emit('error', err));
            }
        }
    }

    // Static list of accepted binary types — exposed for parity with ws.
    static get BINARY_TYPES() {
        return BINARY_TYPES;
    }
}

// Expose the ws constant on the constructor (matches `WebSocket.Server = WebSocketServer`
// pattern from ws/index.js — see server-side file).
(WebSocket as typeof WebSocket & { WebSocket: typeof WebSocket }).WebSocket = WebSocket;
