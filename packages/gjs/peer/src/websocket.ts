import { Buffer } from 'node:buffer';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Duplex } from 'node:stream';
import {
    FrameError,
    FrameParser,
    MAX_MESSAGE_BYTES,
    OP_BINARY,
    OP_CLOSE,
    OP_PING,
    OP_PONG,
    OP_TEXT,
    encodeFrame,
} from './frames.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_HEAD_BYTES = 8192;
const HANDSHAKE_TIMEOUT_MS = 10_000;

/** What a handshake needs from a socket. */
export type WsSocket = Duplex & { destroy(error?: Error): unknown };

/** The request a client upgraded with. Header names are lower case. */
export interface UpgradeRequest {
    path: string;
    headers: ReadonlyMap<string, string>;
}

export interface WsOptions {
    /** Largest message taken or sent. Default 1 MiB. */
    maxBytes?: number;
    /** Limit for the handshake. Default 10 s. */
    timeoutMs?: number;
    /** How long `close` lets what was sent before it leave. Default 1 s. */
    closeGraceMs?: number;
    /** Server: the text a request gets that is not an upgrade, instead of a closed connection. */
    refusal?: string;
}

/**
 * A minimal RFC 6455 WebSocket over an already-established socket.
 *
 * `@gjsify/ws` rides on libsoup, which can neither present a client certificate nor serve TLS, so
 * the mutual-TLS channel owns its own framing. Only what the channel and the relay need: messages,
 * ping, pong, close, back pressure; no extensions, no sub-protocols.
 *
 * Events: `message` (string), `binary` (Buffer; without a listener binary messages are refused),
 * `drain`, `close` (code, reason), `error` (Error).
 */
export class WsConnection extends EventEmitter {
    readonly #socket: WsSocket;
    readonly #isClient: boolean;
    #parser: FrameParser;
    #closed = false;
    #closeSent = false;
    #lastRx = Date.now();
    #isPingLeaving = false;
    #isPongLeaving = false;
    #nextPong: Buffer | undefined;
    readonly #maxBytes: number;

    private constructor(
        socket: WsSocket,
        isClient: boolean,
        private readonly options: WsOptions,
    ) {
        super();
        this.#socket = socket;
        this.#isClient = isClient;
        // A client reads unmasked frames, a server reads masked ones.
        this.#maxBytes = options.maxBytes ?? MAX_MESSAGE_BYTES;
        this.#parser = new FrameParser(!isClient, this.#maxBytes);
        socket.on('drain', () => this.emit('drain'));
        socket.on('close', () => this.#finish(1006, ''));
        socket.on('error', (error: Error) => {
            if (this.listenerCount('error') > 0) this.emit('error', error);
            socket.destroy();
        });
    }

    get isOpen(): boolean {
        return !this.#closed && !this.#closeSent;
    }

    /** When the last bytes arrived, epoch ms: part of a large message counts, so a slow path is not a dead one. */
    get lastRx(): number {
        return this.#lastRx;
    }

    /**
     * Answer a client's upgrade request on `socket`. Rejects (and destroys the socket) on anything but
     * the expected path; a function gets every request and throws to refuse it.
     */
    static accept(
        socket: WsSocket,
        expected: string | ((request: UpgradeRequest) => void),
        options: WsOptions = {},
    ): Promise<WsConnection> {
        const conn = new WsConnection(socket, false, options);
        return conn.#handshake((head) => {
            const [requestLine, ...lines] = head.split('\r\n');
            const [method, path] = requestLine.split(' ');
            const headers = parseHeaders(lines);
            const isExpected = typeof expected !== 'string' || path === expected;
            if (method !== 'GET' || !isExpected) throw new Error(`unexpected request: ${method} ${path}`);
            if (headers.get('upgrade')?.toLowerCase() !== 'websocket') throw new Error('not a websocket upgrade');
            if (!/\bupgrade\b/i.test(headers.get('connection') ?? '')) throw new Error('missing Connection: Upgrade');
            if (headers.get('sec-websocket-version') !== '13') throw new Error('unsupported websocket version');
            const key = headers.get('sec-websocket-key');
            if (!key) throw new Error('missing Sec-WebSocket-Key');
            if (typeof expected !== 'string') expected({ path, headers });
            socket.write(
                'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
                    `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
            );
        });
    }

    /** Send the upgrade request for `path` on `socket` and wait for the 101. */
    static connect(socket: WsSocket, host: string, path: string, options: WsOptions = {}): Promise<WsConnection> {
        const conn = new WsConnection(socket, true, options);
        const key = randomBytes(16).toString('base64');
        const result = conn.#handshake((head) => {
            const [statusLine, ...lines] = head.split('\r\n');
            if (!/^HTTP\/1\.1 101\b/.test(statusLine)) throw new Error(`upgrade refused: ${statusLine}`);
            if (parseHeaders(lines).get('sec-websocket-accept') !== acceptKey(key))
                throw new Error('bad Sec-WebSocket-Accept');
        });
        socket.write(
            `GET ${path} HTTP/1.1\r\nHost: ${host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
                `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
        );
        return result;
    }

    #handshake(onHead: (head: string) => void): Promise<WsConnection> {
        return new Promise<WsConnection>((resolve, reject) => {
            let buffered = Buffer.alloc(0);
            let done = false;
            const fail = (error: Error, refusal?: string) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                this.#socket.removeListener('data', onData);
                if (refusal === undefined) this.#socket.destroy();
                else {
                    this.#socket.end(upgradeRequired(refusal));
                    setTimeout(() => this.#socket.destroy(), 1000).unref?.();
                }
                reject(error);
            };
            const timer = setTimeout(
                () => fail(new Error('websocket handshake timed out')),
                this.options.timeoutMs ?? HANDSHAKE_TIMEOUT_MS,
            );
            const onData = (chunk: Uint8Array) => {
                buffered = Buffer.concat([buffered, chunk]);
                const end = buffered.indexOf('\r\n\r\n');
                if (end < 0) {
                    if (buffered.length > MAX_HEAD_BYTES) fail(new Error('handshake head too large'));
                    return;
                }
                const head = buffered.subarray(0, end).toString('latin1');
                const rest = buffered.subarray(end + 4);
                try {
                    onHead(head);
                } catch (error) {
                    fail(error as Error, this.options.refusal);
                    return;
                }
                done = true;
                clearTimeout(timer);
                this.#socket.removeListener('data', onData);
                // The peer's first message may share a read with the head. The caller only gets the
                // connection in a later microtask, so nothing is read before it could listen.
                this.#socket.pause();
                resolve(this);
                setImmediate(() => {
                    this.#socket.on('data', (data: Uint8Array) => this.#onData(data));
                    if (rest.length > 0) this.#onData(rest);
                    this.#socket.resume();
                });
            };
            this.#socket.on('data', onData);
            this.#socket.once('close', () => fail(new Error('connection closed during websocket handshake')));
        });
    }

    #onData(chunk: Uint8Array): void {
        if (this.#closed) return;
        this.#lastRx = Date.now();
        try {
            for (const { opcode, payload } of this.#parser.push(chunk)) {
                if (opcode === OP_TEXT) {
                    this.emit('message', payload.toString('utf8'));
                } else if (opcode === OP_BINARY && this.listenerCount('binary') > 0) {
                    this.emit('binary', payload);
                } else if (opcode === OP_PING) {
                    this.#pong(payload);
                } else if (opcode === OP_CLOSE) {
                    const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1005;
                    const reason = payload.length > 2 ? payload.subarray(2).toString('utf8') : '';
                    if (!this.#closeSent) this.close(code === 1005 ? 1000 : code, '');
                    this.#finish(code, reason);
                    this.#socket.end();
                    return;
                } else if (opcode !== OP_PONG) {
                    throw new FrameError('only text messages are allowed', 1003);
                }
            }
        } catch (error) {
            if (error instanceof FrameError) this.close(error.code, error.message);
            else throw error;
        }
    }

    /** Send one text message. */
    send(text: string): void {
        this.#sendMessage(OP_TEXT, Buffer.from(text, 'utf8'));
    }

    /** Send one binary message. False asks the caller to wait for `drain`; `onSent` runs once it left. */
    sendBinary(bytes: Uint8Array, onSent?: () => void): boolean {
        return this.#sendMessage(OP_BINARY, bytes, onSent);
    }

    /** Ask for a sign of life, unless the last question has not even left; the answer shows in `lastRx`. */
    ping(): void {
        if (this.#isPingLeaving) return;
        this.#isPingLeaving = true;
        this.#write(OP_PING, new Uint8Array(0), () => (this.#isPingLeaving = false));
    }

    /**
     * At most one pong waits to leave, and then only the latest ping is answered (RFC 6455 § 5.5.3): a
     * peer that asks without reading the answers must not make them pile up here.
     */
    #pong(payload: Buffer): void {
        if (this.#isPongLeaving) {
            this.#nextPong = payload;
            return;
        }
        this.#isPongLeaving = true;
        this.#write(OP_PONG, payload, () => {
            this.#isPongLeaving = false;
            const next = this.#nextPong;
            this.#nextPong = undefined;
            if (next) this.#pong(next);
        });
    }

    /** Stop reading; what the socket had already delivered still arrives. */
    pause(): void {
        this.#socket.pause();
    }

    resume(): void {
        this.#socket.resume();
    }

    /** Send a Close frame and drop the socket after `closeGraceMs`, whether or not the peer answers. */
    close(code = 1000, reason = ''): void {
        if (this.#closeSent || this.#closed) return;
        const text = Buffer.from(reason, 'utf8').subarray(0, 123);
        const payload = Buffer.alloc(2 + text.length);
        payload.writeUInt16BE(code, 0);
        text.copy(payload, 2);
        this.#write(OP_CLOSE, payload);
        this.#closeSent = true;
        setTimeout(() => this.#socket.destroy(), this.options.closeGraceMs ?? 1000).unref?.();
    }

    /** Drop the socket at once. */
    terminate(): void {
        this.#socket.destroy();
        this.#finish(1006, '');
    }

    #sendMessage(opcode: number, payload: Uint8Array, onSent?: () => void): boolean {
        if (payload.length > this.#maxBytes) throw new RangeError(`message exceeds ${this.#maxBytes} bytes`);
        return this.#write(opcode, payload, onSent);
    }

    #write(opcode: number, payload: Uint8Array, onSent?: () => void): boolean {
        if (this.#closed || this.#closeSent || this.#socket.destroyed) {
            onSent?.();
            return true;
        }
        return this.#socket.write(encodeFrame(opcode, payload, this.#isClient), () => onSent?.());
    }

    #finish(code: number, reason: string): void {
        if (this.#closed) return;
        this.#closed = true;
        this.emit('close', code, reason);
    }
}

/** Tells a browser or a misconfigured proxy what it reached. */
function upgradeRequired(text: string): string {
    return (
        'HTTP/1.1 426 Upgrade Required\r\nUpgrade: websocket\r\nConnection: Upgrade, close\r\n' +
        `Content-Type: text/plain\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`
    );
}

function acceptKey(key: string): string {
    return createHash('sha1')
        .update(key + WS_GUID)
        .digest('base64');
}

function parseHeaders(lines: string[]): Map<string, string> {
    const headers = new Map<string, string>();
    for (const line of lines) {
        const colon = line.indexOf(':');
        if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
    }
    return headers;
}
