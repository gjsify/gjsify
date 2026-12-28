// Reference: Node.js lib/net.js, refs/deno/ext/node/polyfills/net.ts
// Reimplemented for GJS using Gio.SocketClient / Gio.SocketConnection

import Gio from '@girs/gio-2.0';
import GLib from '@girs/glib-2.0';
import { Duplex } from 'node:stream';
import { Buffer } from 'node:buffer';
import { createNodeError, gbytesToUint8Array, hostPlatform } from '@gjsify/utils';
import type { DuplexOptions } from 'node:stream';

export interface SocketConnectOptions {
    port: number;
    host?: string;
    localAddress?: string;
    localPort?: number;
    family?: 4 | 6 | 0;
    keepAlive?: boolean;
    keepAliveInitialDelay?: number;
    noDelay?: boolean;
    timeout?: number;
}

export interface SocketOptions extends DuplexOptions {
    allowHalfOpen?: boolean;
}

/** Node's error for a write the stream's destruction cut off. */
function destroyedError(): Error {
    const err = new Error('Cannot call write after a stream was destroyed') as Error & { code: string };
    err.code = 'ERR_STREAM_DESTROYED';
    return err;
}

/** Node's error for a write still waiting for a connection that never came. */
function closedBeforeConnectionError(): Error {
    const err = new Error('Socket closed before the connection was established') as Error & { code: string };
    err.code = 'ERR_SOCKET_CLOSED_BEFORE_CONNECTION';
    return err;
}

/** `TCP_KEEPIDLE`, `TCP_KEEPINTVL`, `TCP_KEEPCNT`: Gio has no names for them, and they differ per system. */
const KEEPALIVE_OPTIONS: Partial<Record<string, [idle: number, interval: number, count: number]>> = {
    linux: [4, 5, 6],
    android: [4, 5, 6],
    darwin: [0x10, 0x101, 0x102],
};

/** Like libuv: the first probe after `initialDelay` ms (whole seconds; 0 keeps the system's), then 10, one a second. */
function enableKeepAlive(sock: Gio.Socket, initialDelay = 0): void {
    sock.set_keepalive(true);
    const seconds = Math.trunc(initialDelay / 1000);
    const options = KEEPALIVE_OPTIONS[hostPlatform() ?? ''];
    if (seconds < 1 || !options) return;
    try {
        const [idle, interval, count] = options;
        sock.set_option(6, idle, seconds);
        sock.set_option(6, interval, 1);
        sock.set_option(6, count, 10);
    } catch {
        /* not TCP (a Unix socket): it has no such options */
    }
}

export class Socket extends Duplex {
    // Public properties matching Node.js net.Socket
    remoteAddress?: string;
    remotePort?: number;
    remoteFamily?: string;
    localAddress?: string;
    localPort?: number;
    bytesRead = 0;
    bytesWritten = 0;
    connecting = false;
    destroyed = false;
    pending = true;
    readyState: 'opening' | 'open' | 'readOnly' | 'writeOnly' | 'closed' = 'closed';
    declare allowHalfOpen: boolean;

    private _connection: Gio.SocketConnection | null = null;
    private _ioStream: Gio.IOStream | null = null;
    private _inputStream: Gio.InputStream | null = null;
    private _outputStream: Gio.OutputStream | null = null;
    private _cancellable: Gio.Cancellable = new Gio.Cancellable();
    /**
     * Cancellable dedicated to the read loop's `read_bytes_async` calls,
     * separate from `_cancellable` (which also guards writes). `_destroy`
     * cancels both; `_detachReader` cancels only this one, so handing this
     * socket's connection off to a new owner (a TLS upgrade) never aborts
     * an unrelated in-flight write.
     */
    private _readCancellable: Gio.Cancellable = new Gio.Cancellable();
    private _reading = false;
    /**
     * Set by `_detachReader()` while waiting for the current read to settle.
     * The read loop checks this instead of pushing to the Duplex, so a read
     * that resolves with real data (won the race against cancellation) goes
     * to the detacher instead of being delivered on a socket about to be
     * abandoned.
     */
    private _detaching = false;
    private _detachResolve: ((leftover: Buffer | null) => void) | null = null;
    /**
     * Gio operations started on this socket's streams whose callback has not run.
     * Each one keeps a GSource polling the descriptor; `_destroy` cancels them, but
     * a cancelled operation is only dispatched on the NEXT main-loop iteration, so
     * closing the descriptor before then leaves a source polling a closed fd. On
     * Linux poll(2) flags that entry POLLNVAL and moves on; GLib on darwin polls
     * via select(2), which fails the WHOLE call with EBADF ("poll(2) failed due
     * to: Bad file descriptor") and starves every other source for that
     * iteration. So the close waits for the count to reach zero.
     */
    private _pendingIo = 0;
    private _afterIo: (() => void) | null = null;
    /** A write was cut off, so TLS may still hold the rest of a record it wants to send before anything else. */
    private _isWriteCut = false;
    private _timeout = 0;
    private _timeoutId: ReturnType<typeof setTimeout> | null = null;

    constructor(options?: SocketOptions) {
        super(options);
        this.allowHalfOpen = options?.allowHalfOpen ?? false;
    }

    /** @internal Set the connection from an accepted server socket. */
    _setConnection(connection: Gio.SocketConnection): void {
        this._connection = connection;
    }

    /**
     * @internal Set up this socket from a raw Gio.IOStream (e.g., stolen from Soup.Server
     * during an HTTP upgrade). Extracts I/O streams, attempts to read address info
     * if the underlying stream is a SocketConnection, and starts reading.
     */
    _setupFromIOStream(ioStream: Gio.IOStream): void {
        this._ioStream = ioStream;

        // If the IOStream is actually a SocketConnection, use it for full features
        try {
            const sockConn = ioStream as unknown as Gio.SocketConnection;
            if (typeof sockConn.get_socket === 'function') {
                this._connection = sockConn;
                const remoteAddr = sockConn.get_remote_address() as Gio.InetSocketAddress;
                this.remoteAddress = remoteAddr.get_address().to_string();
                this.remotePort = remoteAddr.get_port();
                this.remoteFamily = remoteAddr.get_address().get_family() === Gio.SocketFamily.IPV6 ? 'IPv6' : 'IPv4';
                const localAddr = sockConn.get_local_address() as Gio.InetSocketAddress;
                this.localAddress = localAddr.get_address().to_string();
                this.localPort = localAddr.get_port();
            }
        } catch {
            /* not a SocketConnection — use IOStream only */
        }

        this._inputStream = ioStream.get_input_stream();
        this._outputStream = ioStream.get_output_stream();

        this.connecting = false;
        this.pending = false;
        this.readyState = 'open';

        this.emit('connect');
        this.emit('ready');

        this._startReading();
    }

    /**
     * @internal For HTTP upgrade handoff: configures write capability and address
     * info from the IOStream but does NOT start the async read loop. Used by
     * http.Server._handleRequest so handleUpgrade() can write the 101 response and
     * then hand the IOStream to Soup.WebsocketConnection without a read-loop race.
     */
    _attachOutputOnly(ioStream: Gio.IOStream): void {
        this._ioStream = ioStream;
        try {
            const sockConn = ioStream as unknown as Gio.SocketConnection;
            if (typeof sockConn.get_socket === 'function') {
                this._connection = sockConn;
                const remoteAddr = sockConn.get_remote_address() as Gio.InetSocketAddress;
                this.remoteAddress = remoteAddr.get_address().to_string();
                this.remotePort = remoteAddr.get_port();
                this.remoteFamily = remoteAddr.get_address().get_family() === Gio.SocketFamily.IPV6 ? 'IPv6' : 'IPv4';
                const localAddr = sockConn.get_local_address() as Gio.InetSocketAddress;
                this.localAddress = localAddr.get_address().to_string();
                this.localPort = localAddr.get_port();
            }
        } catch {
            /* not a SocketConnection — use IOStream only */
        }
        this._inputStream = ioStream.get_input_stream();
        this._outputStream = ioStream.get_output_stream();
        this.connecting = false;
        this.pending = false;
        this.readyState = 'open';
        this.emit('connect');
        this.emit('ready');
        // Intentionally NO _startReading() — caller will hand off to Soup.WebsocketConnection
    }

    /** Release IOStream ownership to the caller (Soup.WebsocketConnection handoff).
     *  Nullifies the socket's stream references so they are not closed when the
     *  socket itself is later destroyed. */
    _releaseIOStream(): Gio.IOStream | null {
        const s = this._ioStream ?? this._connection;
        this._ioStream = null;
        this._inputStream = null;
        this._outputStream = null;
        this._connection = null;
        return s;
    }

    /**
     * @internal Atomically hand off this socket's Gio connection/streams to
     * a new owner (a protocol upgrade: TLS, …), nulling them out here.
     * Unlike `_releaseIOStream` (which only ever sees a stolen IOStream,
     * never mid-read — see its one call site), this is also safe to call
     * on a socket whose read loop is already running: nulling
     * `_inputStream` makes both `_startReading()`'s own guard and a
     * `Server._handleConnection`-deferred auto-start no-op, but an
     * ALREADY in-flight `read_bytes_async` keeps its own local stream
     * reference regardless — pair this with `_detachReader()` (either
     * order) when a read may already be pending.
     */
    _claimConnection(): {
        connection: Gio.SocketConnection | null;
        ioStream: Gio.IOStream | null;
        inputStream: Gio.InputStream | null;
        outputStream: Gio.OutputStream | null;
    } {
        const claimed = {
            connection: this._connection,
            ioStream: this._ioStream,
            inputStream: this._inputStream,
            outputStream: this._outputStream,
        };
        this._connection = null;
        this._ioStream = null;
        this._inputStream = null;
        this._outputStream = null;
        return claimed;
    }

    /**
     * Initiate a TCP connection.
     */
    connect(
        options: SocketConnectOptions | number,
        host?: string | (() => void),
        connectionListener?: () => void,
    ): this;
    connect(
        options: SocketConnectOptions | number,
        host?: string | (() => void),
        connectionListener?: () => void,
    ): this {
        // Normalize arguments
        let opts: SocketConnectOptions;
        if (typeof options === 'number') {
            opts = { port: options, host: typeof host === 'string' ? host : 'localhost' };
            if (typeof host === 'function') connectionListener = host;
        } else {
            opts = options;
            if (typeof host === 'function') connectionListener = host;
        }

        if (connectionListener) {
            this.once('connect', connectionListener);
        }

        this.connecting = true;
        this.readyState = 'opening';
        this.pending = true;

        const targetHost = opts.host || 'localhost';
        const targetPort = opts.port;

        const client = new Gio.SocketClient();

        if (opts.timeout) {
            client.set_timeout(Math.ceil(opts.timeout / 1000));
        }

        // Async connect
        client.connect_to_host_async(
            targetHost,
            targetPort,
            this._cancellable,
            (_source: Gio.SocketClient | null, asyncResult: Gio.AsyncResult) => {
                try {
                    const connection = client.connect_to_host_finish(asyncResult);
                    if (this.destroyed) {
                        // destroy() won the race against a connect that had already
                        // completed: nobody will own this connection, so close it.
                        connection.close(null);
                        return;
                    }
                    this._connection = connection;
                    this._setupConnection(opts);
                } catch (err: unknown) {
                    this.connecting = false;
                    this.readyState = 'closed';
                    const nodeErr = createNodeError(err, 'connect', {
                        address: targetHost,
                        port: targetPort,
                    });
                    this.destroy(nodeErr);
                }
            },
        );

        return this;
    }

    /**
     * @internal Set up streams and emit connect after connection is
     * established. `autoStartReading` (default true) controls the
     * trailing `_startReading()` call — `Server._handleConnection` passes
     * `false` so a synchronous 'connection' listener (e.g.
     * `TLSServer._upgradeTls`) gets a chance to claim the streams first
     * via `_claimConnection()`, then calls `_startReading()` itself once
     * every listener has run. `Socket.connect()`'s own 'connect' emit
     * already runs BEFORE this method's trailing auto-start either way —
     * a claiming listener there needs no such flag, just to call
     * `_claimConnection()` synchronously within its own handler.
     */
    _setupConnection(opts: SocketConnectOptions | Record<string, never>, autoStartReading = true): void {
        if (!this._connection) return;

        const sock = this._connection.get_socket();
        this._inputStream = this._connection.get_input_stream();
        this._outputStream = this._connection.get_output_stream();

        // Set socket options
        if ('keepAlive' in opts && opts.keepAlive) {
            enableKeepAlive(sock, opts.keepAliveInitialDelay);
        }
        if (!('noDelay' in opts) || opts.noDelay !== false) {
            // TCP_NODELAY: level=6 (IPPROTO_TCP), optname=1 (TCP_NODELAY)
            try {
                sock.set_option(6, 1, 1);
            } catch {
                /* may not be supported */
            }
        }

        // Extract address info
        try {
            const remoteAddr = this._connection.get_remote_address() as Gio.InetSocketAddress;
            this.remoteAddress = remoteAddr.get_address().to_string();
            this.remotePort = remoteAddr.get_port();
            this.remoteFamily = remoteAddr.get_address().get_family() === Gio.SocketFamily.IPV6 ? 'IPv6' : 'IPv4';
        } catch {
            /* ignore */
        }

        try {
            const localAddr = this._connection.get_local_address() as Gio.InetSocketAddress;
            this.localAddress = localAddr.get_address().to_string();
            this.localPort = localAddr.get_port();
        } catch {
            /* ignore */
        }

        this.connecting = false;
        this.pending = false;
        this.readyState = 'open';

        this.emit('connect');
        this.emit('ready');

        // Start reading — unless the caller (`Server._handleConnection`)
        // is deferring this to give 'connection' listeners a chance to
        // claim the streams first.
        if (autoStartReading) this._startReading();
    }

    /**
     * @internal Not TS-`private`: `Server._handleConnection` (same
     * package, different class) calls this directly when it deferred
     * `_setupConnection`'s own auto-start — see that method's doc.
     */
    _startReading(): void {
        if (this._reading || !this._inputStream) return;
        this._reading = true;
        this._readLoop();
    }

    private async _readLoop(): Promise<void> {
        const inputStream = this._inputStream;
        if (!inputStream) return;

        const CHUNK_SIZE = 16384;

        try {
            while (this._reading && inputStream) {
                const bytes = await new Promise<GLib.Bytes | null>((resolve, reject) => {
                    this._pendingIo++;
                    inputStream.read_bytes_async(
                        CHUNK_SIZE,
                        GLib.PRIORITY_DEFAULT,
                        this._readCancellable,
                        (_source: Gio.InputStream | null, asyncResult: Gio.AsyncResult) => {
                            try {
                                resolve(inputStream.read_bytes_finish(asyncResult));
                            } catch (err) {
                                reject(err);
                            } finally {
                                this._ioSettled();
                            }
                        },
                    );
                });

                if (this._detaching) {
                    // A detach won the race against this read settling with
                    // real data: hand it to the detacher instead of the
                    // Duplex — this socket is about to be abandoned.
                    this._resolveDetach(bytes && bytes.get_size() > 0 ? Buffer.from(gbytesToUint8Array(bytes)) : null);
                    return;
                }

                if (!bytes || bytes.get_size() === 0) {
                    // EOF — remote peer closed their write side
                    this._reading = false;
                    if (!this.allowHalfOpen) {
                        // Default: close our write side after 'end' listeners have run,
                        // so they can still write before the socket shuts down.
                        this.once('end', () => {
                            this.end();
                            this.readyState = 'closed';
                        });
                    } else {
                        this.readyState = this.writable ? 'writeOnly' : 'closed';
                    }
                    this.push(null);
                    // Node's `onStreamRead` follows the EOF push with
                    // `read(0)` (lib/internal/stream_base_commons.js), which
                    // emits 'end' on an EMPTY paused stream too. Without it a
                    // socket nobody reads from (a server that only writes)
                    // never sees 'end', so it never closes and
                    // `server.close()` waits forever. Hidden on GJS by
                    // @gjsify/stream; measured on Node's own stream under the
                    // node-gi harness (given-socket.spec.ts).
                    this.read(0);
                    break;
                }

                const data = gbytesToUint8Array(bytes);
                this.bytesRead += data.length;
                this._resetTimeout();

                if (!this.push(Buffer.from(data))) {
                    // Backpressure — pause reading until _read is called
                    this._reading = false;
                    break;
                }
            }
        } catch (err: unknown) {
            if (this._detaching) {
                // Expected: `_detachReader()` cancelled this read via
                // `_readCancellable` and nothing had arrived yet.
                this._resolveDetach(null);
                return;
            }
            if (!this._readCancellable.is_cancelled()) {
                this.destroy(createNodeError(err, 'read', { address: this.remoteAddress }));
            }
        }
    }

    /**
     * @internal Stop the read loop and cancel any in-flight read, then wait
     * for it to settle — without touching the underlying connection or
     * streams. Used before handing this socket's Gio connection to a new
     * owner (a TLS upgrade / STARTTLS): the new owner's
     * `Gio.TlsClientConnection` issues its own reads on the same
     * `Gio.InputStream`, and GIO rejects a second concurrent read on one
     * stream — so any read this socket started must be fully settled first.
     *
     * Resolves `null` in the well-behaved case (nothing was pending, or the
     * pending read was cleanly cancelled before any data arrived — true for
     * any protocol where the peer waits for our next message, which is what
     * makes STARTTLS work at all). Resolves the leftover `Buffer` when a
     * read raced ahead and already had data by the time it noticed the
     * detach; the caller cannot safely feed that back into a
     * `Gio.TlsClientConnection` (unlike Node's OpenSSL binding, Gio's TLS
     * connection owns and reads its base stream directly — there's no
     * "inject already-read bytes" API), so it must treat this as an error.
     */
    _detachReader(): Promise<Buffer | null> {
        if (!this._reading) return Promise.resolve(null);
        this._detaching = true;
        this._reading = false;
        this._readCancellable.cancel();
        return new Promise<Buffer | null>((resolve) => {
            this._detachResolve = resolve;
        });
    }

    private _resolveDetach(leftover: Buffer | null): void {
        this._detaching = false;
        const resolve = this._detachResolve;
        this._detachResolve = null;
        if (resolve) resolve(leftover);
    }

    // Duplex stream interface
    _read(_size: number): void {
        if (!this._reading && this._inputStream) {
            this._startReading();
        }
    }

    /** Run `op` once connected, as Node does for a write or end() issued before; `abort` if that never happens. */
    private _onceConnected(op: () => void, abort: () => void): void {
        const onConnect = (): void => {
            this.removeListener('close', onClose);
            op();
        };
        const onClose = (): void => {
            this.removeListener('connect', onConnect);
            abort();
        };
        this.once('connect', onConnect);
        this.once('close', onClose);
    }

    _write(chunk: unknown, encoding: string, callback: (error?: Error | null) => void): void {
        if (this.connecting) {
            this._onceConnected(
                () => this._write(chunk, encoding, callback),
                () => callback(closedBeforeConnectionError()),
            );
            return;
        }
        if (!this._outputStream) {
            callback(new Error('Socket is not connected'));
            return;
        }

        const data = Buffer.isBuffer(chunk)
            ? chunk
            : typeof chunk === 'string'
              ? Buffer.from(chunk, encoding as BufferEncoding)
              : Buffer.from(chunk as Uint8Array);

        const outputStream = this._outputStream;
        this._pendingIo++;
        // `write_bytes_async` may accept fewer bytes than offered (a TLS stream takes one
        // 16 KB record per call), so the remainder is written until nothing is left. It shares
        // the memory of the whole: copying it for every record made a large write quadratic.
        const bytes = new GLib.Bytes(data);
        const writeFrom = (offset: number): void => {
            outputStream.write_bytes_async(
                offset === 0 ? bytes : GLib.Bytes.new_from_bytes(bytes, offset, data.length - offset),
                GLib.PRIORITY_DEFAULT,
                this._cancellable,
                (_source: Gio.OutputStream | null, asyncResult: Gio.AsyncResult) => {
                    let error: Error | null = null;
                    let written = 0;
                    try {
                        written = outputStream.write_bytes_finish(asyncResult);
                        this.bytesWritten += written;
                        this._resetTimeout();
                    } catch (err: unknown) {
                        this._isWriteCut = true;
                        error = this._cancellable.is_cancelled()
                            ? destroyedError()
                            : createNodeError(err, 'write', { address: this.remoteAddress });
                    }
                    if (!error && written > 0 && offset + written < data.length) {
                        writeFrom(offset + written);
                        return;
                    }
                    this._ioSettled();
                    callback(error);
                },
            );
        };
        writeFrom(0);
    }

    _final(callback: (error?: Error | null) => void): void {
        if (this.connecting) {
            // Node never runs `_final` after destroy; nothing to call back.
            this._onceConnected(
                () => this._final(callback),
                () => {},
            );
            return;
        }
        // Half-close: shutdown write side
        if (this._connection) {
            try {
                this._connection.get_socket().shutdown(false, true);
                this.readyState = this.readable ? 'readOnly' : 'closed';
            } catch {
                /* ignore */
            }
        } else if (this._ioStream) {
            // Fallback for IOStream-based sockets (e.g., stolen from Soup.Server).
            // SoupIOStream doesn't support half-close via output stream close,
            // so close the entire IOStream to send TCP FIN to the peer.
            try {
                this._ioStream.close(null);
                this.readyState = 'closed';
            } catch {
                /* ignore */
            }
            this._ioStream = null;
            this._inputStream = null;
            this._outputStream = null;
        }
        callback();
    }

    _destroy(err: Error | null, callback: (error?: Error | null) => void): void {
        this._reading = false;
        this._clearTimeout();
        this._cancellable.cancel();
        this._readCancellable.cancel();

        // 'close' (emitted after `callback`) therefore also means the descriptor
        // is really gone — the port/fd can be reused from that listener on.
        const release = () => this._release(err, callback);
        if (this._pendingIo === 0) release();
        else this._afterIo = release;
    }

    private _ioSettled(): void {
        this._pendingIo--;
        if (this._pendingIo === 0 && this._afterIo) {
            const release = this._afterIo;
            this._afterIo = null;
            release();
        }
    }

    private _release(err: Error | null, callback: (error?: Error | null) => void): void {
        if (this._connection) {
            this._dropUnsendable(this._connection);
            try {
                this._connection.close(null);
            } catch {
                /* ignore */
            }
            this._connection = null;
        } else if (this._ioStream) {
            try {
                this._ioStream.close(null);
            } catch {
                /* ignore */
            }
        }

        this._ioStream = null;
        this._inputStream = null;
        this._outputStream = null;
        this.readyState = 'closed';
        this.destroyed = true;

        callback(err);
    }

    /**
     * Closing a `Gio.TlsConnection` sends a last alert and waits, with the whole main loop, until there is
     * room for it: for ever when the other side no longer reads. Without that room close what is under it
     * first. Then the alert fails at once, and `destroy()` drops the connection as Node's does.
     */
    private _dropUnsendable(connection: Gio.IOStream): void {
        if (!(connection instanceof Gio.TlsConnection)) return;
        const hasRoom = this._gioSocket()?.condition_check(GLib.IOCondition.OUT);
        if (hasRoom && !this._isWriteCut) return;
        try {
            connection.base_io_stream.close(null);
        } catch {
            /* ignore */
        }
    }

    /** Set the socket timeout in milliseconds. 0 disables. */
    setTimeout(timeout: number, callback?: () => void): this {
        this._timeout = timeout;
        this._clearTimeout();

        if (callback) {
            this.once('timeout', callback);
        }

        if (timeout > 0) {
            this._resetTimeout();
        }

        return this;
    }

    private _resetTimeout(): void {
        this._clearTimeout();
        if (this._timeout > 0) {
            this._timeoutId = setTimeout(() => {
                this.emit('timeout');
            }, this._timeout);
        }
    }

    private _clearTimeout(): void {
        if (this._timeoutId !== null) {
            clearTimeout(this._timeoutId);
            this._timeoutId = null;
        }
    }

    /**
     * The kernel socket under `_connection`. `@gjsify/tls` parks a
     * `Gio.TlsConnection` there once the handshake is done, and that wraps the
     * `SocketConnection` that owns the socket (`get_socket` exists only on the
     * latter) — a TLS-secured socket still carries TCP options.
     */
    private _gioSocket(): Gio.Socket | null {
        let stream: Gio.IOStream | null = this._connection;
        while (stream instanceof Gio.TlsConnection) stream = stream.base_io_stream;
        return stream instanceof Gio.SocketConnection ? stream.get_socket() : null;
    }

    /** Enable/disable TCP keep-alive. */
    setKeepAlive(enable?: boolean, initialDelay?: number): this {
        const sock = this._gioSocket();
        if (!sock) return this;
        if (enable) enableKeepAlive(sock, initialDelay);
        else sock.set_keepalive(false);
        return this;
    }

    /** Enable/disable TCP_NODELAY (disable Nagle algorithm). */
    setNoDelay(noDelay?: boolean): this {
        try {
            this._gioSocket()?.set_option(6, 1, noDelay !== false ? 1 : 0);
        } catch {
            /* ignore */
        }
        return this;
    }

    /** Half-close then destroy: end() if writable, destroy() once finished. */
    destroySoon(): void {
        if (this.writable) this.end();

        if (this.writableFinished) this.destroy();
        else this.once('finish', this.destroy.bind(this));
    }

    /** Get the underlying socket address info. */
    address(): { port: number; family: string; address: string } | {} {
        if (this.localAddress && this.localPort) {
            return {
                port: this.localPort,
                family: this.remoteFamily || 'IPv4',
                address: this.localAddress,
            };
        }
        return {};
    }

    /** Reference this socket (keep event loop alive). No-op in GJS. */
    ref(): this {
        return this;
    }
    /** Unreference this socket. No-op in GJS. */
    unref(): this {
        return this;
    }
}
