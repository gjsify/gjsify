import { Buffer } from 'node:buffer';
import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Duplex } from 'node:stream';
import {
    FrameError,
    FrameParser,
    MAX_MESSAGE_BYTES,
    OP_CLOSE,
    OP_PING,
    OP_PONG,
    OP_TEXT,
    encodeFrame,
} from './frames.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_HEAD_BYTES = 8192;
const HANDSHAKE_TIMEOUT_MS = 10_000;

/** What a handshake needs from a TLS socket. */
export type WsSocket = Duplex & { destroy(error?: Error): unknown };

/**
 * A minimal RFC 6455 text-message WebSocket over an already-established TLS socket.
 *
 * `@gjsify/ws` rides on libsoup, which can neither present a client certificate nor serve TLS, so
 * the mutual-TLS channel owns its own framing. Only what the channel needs: text messages, ping,
 * pong, close; no extensions, no sub-protocols.
 *
 * Events: `message` (string), `close` (code, reason), `error` (Error).
 */
export class WsConnection extends EventEmitter {
    readonly #socket: WsSocket;
    readonly #isClient: boolean;
    #parser: FrameParser;
    #closed = false;
    #closeSent = false;
    #lastRx = Date.now();

    private constructor(socket: WsSocket, isClient: boolean) {
        super();
        this.#socket = socket;
        this.#isClient = isClient;
        // A client reads unmasked frames, a server reads masked ones.
        this.#parser = new FrameParser(!isClient);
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

    /** Answer a client's upgrade request on `socket`. Rejects (and destroys the socket) on anything but the expected path. */
    static accept(socket: WsSocket, expectedPath: string): Promise<WsConnection> {
        const conn = new WsConnection(socket, false);
        return conn.#handshake((head) => {
            const [requestLine, ...lines] = head.split('\r\n');
            const [method, path] = requestLine.split(' ');
            const headers = parseHeaders(lines);
            if (method !== 'GET' || path !== expectedPath) throw new Error(`unexpected request: ${method} ${path}`);
            if (headers.get('upgrade')?.toLowerCase() !== 'websocket') throw new Error('not a websocket upgrade');
            if (!/\bupgrade\b/i.test(headers.get('connection') ?? '')) throw new Error('missing Connection: Upgrade');
            if (headers.get('sec-websocket-version') !== '13') throw new Error('unsupported websocket version');
            const key = headers.get('sec-websocket-key');
            if (!key) throw new Error('missing Sec-WebSocket-Key');
            socket.write(
                'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
                    `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`,
            );
        });
    }

    /** Send the upgrade request for `path` on `socket` and wait for the 101. */
    static connect(socket: WsSocket, host: string, path: string): Promise<WsConnection> {
        const conn = new WsConnection(socket, true);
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
            const fail = (error: Error) => {
                if (done) return;
                done = true;
                clearTimeout(timer);
                this.#socket.removeListener('data', onData);
                this.#socket.destroy();
                reject(error);
            };
            const timer = setTimeout(() => fail(new Error('websocket handshake timed out')), HANDSHAKE_TIMEOUT_MS);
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
                    fail(error as Error);
                    return;
                }
                done = true;
                clearTimeout(timer);
                this.#socket.removeListener('data', onData);
                this.#socket.on('data', (data: Uint8Array) => this.#onData(data));
                resolve(this);
                if (rest.length > 0) this.#onData(rest);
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
                } else if (opcode === OP_PING) {
                    this.#write(OP_PONG, payload);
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
        const payload = Buffer.from(text, 'utf8');
        if (payload.length > MAX_MESSAGE_BYTES) throw new RangeError(`message exceeds ${MAX_MESSAGE_BYTES} bytes`);
        this.#write(OP_TEXT, payload);
    }

    /** Send a Close frame and drop the socket shortly after, whether or not the peer answers. */
    close(code = 1000, reason = ''): void {
        if (this.#closeSent || this.#closed) return;
        const text = Buffer.from(reason, 'utf8').subarray(0, 123);
        const payload = Buffer.alloc(2 + text.length);
        payload.writeUInt16BE(code, 0);
        text.copy(payload, 2);
        this.#write(OP_CLOSE, payload);
        this.#closeSent = true;
        setTimeout(() => this.#socket.destroy(), 1000).unref?.();
    }

    /** Drop the socket at once. */
    terminate(): void {
        this.#socket.destroy();
        this.#finish(1006, '');
    }

    #write(opcode: number, payload: Uint8Array): void {
        if (this.#closed || this.#socket.destroyed) return;
        this.#socket.write(encodeFrame(opcode, payload, this.#isClient));
    }

    #finish(code: number, reason: string): void {
        if (this.#closed) return;
        this.#closed = true;
        this.emit('close', code, reason);
    }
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
