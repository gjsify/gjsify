import { Buffer } from 'node:buffer';
import { EventEmitter } from 'node:events';
import { BlobReceiver, sendBlob } from './blob.js';
import type { BlobDoneHandler, BlobOfferHandler, BlobSource, SendBlobOptions } from './blob.js';
import { MAX_MESSAGE_BYTES } from './frames.js';
import type { Device } from './devices.js';
import type { WsConnection } from './websocket.js';

export const DEFAULT_HEARTBEAT_MS = 15_000;
export const DEFAULT_DEAD_AFTER_MS = 45_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

/** The error a request handler throws to answer with `{t:"err"}`; anything else becomes `internal`. */
export class RpcError extends Error {
    override name = 'RpcError';
    constructor(
        readonly code: string,
        message = code,
    ) {
        super(message);
    }
}

export interface RequestContext {
    device: Device;
    channel: Channel;
}

/** Answers `req` frames. The app decides what a method needs; the package never checks rights. */
export type RequestHandler = (method: string, params: unknown, context: RequestContext) => unknown | Promise<unknown>;

export type Frame =
    | { t: 'req'; id: number; m: string; p?: unknown }
    | { t: 'res'; id: number; r?: unknown }
    | { t: 'err'; id: number; e: { code: string; message: string } }
    | { t: 'evt'; topic: string; d?: unknown }
    | { t: 'ping'; n: number }
    | { t: 'pong'; n: number };

export interface ChannelOptions {
    heartbeatMs: number;
    deadAfterMs: number;
    requestTimeoutMs?: number;
}

interface Pending {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

/**
 * One authenticated connection to one paired device. Requests multiplex by id; events fan out by
 * topic. Events: `event` (topic, data), `close` (reason).
 */
export class Channel extends EventEmitter {
    readonly #conn: WsConnection;
    readonly #options: ChannelOptions;
    readonly #pending = new Map<number, Pending>();
    readonly #pings = new Map<number, number>();
    readonly #probes = new Map<number, () => void>();
    readonly #blobs = new BlobReceiver();
    readonly #timer: ReturnType<typeof setInterval>;
    #nextId = 1;
    #nextPing = 1;
    #lastRx = Date.now();
    #closed = false;
    #rtt: number | undefined;
    handler: RequestHandler | undefined;

    constructor(
        conn: WsConnection,
        readonly device: Device,
        /** True when this device opened the connection. */
        readonly dialledByUs: boolean,
        /** Certificate fingerprint seen in the handshake. */
        readonly fingerprint: string,
        options: Partial<ChannelOptions> = {},
    ) {
        super();
        this.#conn = conn;
        this.#options = {
            heartbeatMs: options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS,
            deadAfterMs: options.deadAfterMs ?? DEFAULT_DEAD_AFTER_MS,
            requestTimeoutMs: options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
        };
        conn.on('message', (text: string) => this.#onMessage(text));
        conn.on('close', (_code: number, reason: string) => this.#finish(reason || 'closed'));
        conn.on('error', () => undefined);
        this.#timer = setInterval(() => this.#beat(), this.#options.heartbeatMs);
        this.#timer.unref?.();
    }

    get isOpen(): boolean {
        return !this.#closed;
    }

    /**
     * Whether the other side still answers: one ping, `true` on its pong within `timeoutMs`. For a
     * network change, where the channel may be alive on the old path or silently dead.
     */
    probe(timeoutMs: number): Promise<boolean> {
        if (!this.isOpen) return Promise.resolve(false);
        const n = this.#nextPing++;
        return new Promise<boolean>((resolve) => {
            const timer = setTimeout(() => {
                this.#probes.delete(n);
                resolve(false);
            }, timeoutMs);
            this.#probes.set(n, () => {
                clearTimeout(timer);
                resolve(true);
            });
            try {
                this.#send({ t: 'ping', n });
            } catch {
                this.#probes.delete(n);
                clearTimeout(timer);
                resolve(false);
            }
        });
    }

    /** Last measured ping round trip in ms. */
    get rtt(): number | undefined {
        return this.#rtt;
    }

    /** Call a method on the other device. Rejects with {@link RpcError} when it answers `err`. */
    request(
        method: string,
        params?: unknown,
        timeoutMs = this.#options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    ): Promise<unknown> {
        if (this.#closed) return Promise.reject(new RpcError('closed', 'channel is closed'));
        const id = this.#nextId++;
        return new Promise<unknown>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.#pending.delete(id);
                reject(new RpcError('timeout', `no answer to ${method} within ${timeoutMs} ms`));
            }, timeoutMs);
            this.#pending.set(id, { resolve, reject, timer });
            try {
                this.#send({ t: 'req', id, m: method, p: params });
            } catch (error) {
                clearTimeout(timer);
                this.#pending.delete(id);
                reject(error as Error);
            }
        });
    }

    /** Stream a blob to the other device (ADR 0158); resolves once it confirmed the hash. */
    sendBlob(
        offer: { name: string; mime?: string; meta?: unknown; size?: number },
        source: BlobSource,
        options?: SendBlobOptions,
    ): Promise<{ tid: string }> {
        return sendBlob(this, offer, source, options);
    }

    /** The app decides per offer. Unset, every offer is refused. */
    onBlobOffer(handler: BlobOfferHandler): void {
        this.#blobs.offerHandler = handler;
    }

    /** Called once per received blob: stored at `path`, or dropped with `error`. */
    onBlobDone(handler: BlobDoneHandler): void {
        this.#blobs.doneHandler = handler;
    }

    /** Publish an event to the other device. */
    publish(topic: string, data?: unknown): void {
        this.#send({ t: 'evt', topic, d: data });
    }

    close(reason = 'closed'): void {
        if (this.#closed) return;
        this.#conn.close(reason === 'revoked' ? 1008 : 1000, reason);
        this.#finish(reason);
    }

    #send(frame: Frame): void {
        const text = JSON.stringify(frame);
        if (Buffer.byteLength(text) > MAX_MESSAGE_BYTES)
            throw new RangeError(`frame exceeds ${MAX_MESSAGE_BYTES} bytes`);
        this.#conn.send(text);
    }

    #beat(): void {
        if (Date.now() - this.#lastRx > this.#options.deadAfterMs) {
            this.#finish('timeout');
            this.#conn.terminate();
            return;
        }
        const n = this.#nextPing++;
        this.#pings.set(n, Date.now());
        if (this.#pings.size > 8) this.#pings.delete(this.#pings.keys().next().value as number);
        this.#send({ t: 'ping', n });
    }

    #onMessage(text: string): void {
        this.#lastRx = Date.now();
        let frame: Frame;
        try {
            frame = JSON.parse(text) as Frame;
            if (typeof frame !== 'object' || frame === null || typeof frame.t !== 'string')
                throw new Error('not a frame');
        } catch {
            this.#conn.close(1002, 'malformed frame');
            return;
        }
        switch (frame.t) {
            case 'req':
                void this.#answer(frame);
                break;
            case 'res':
            case 'err': {
                const pending = this.#pending.get(frame.id);
                if (!pending) break;
                this.#pending.delete(frame.id);
                clearTimeout(pending.timer);
                if (frame.t === 'res') pending.resolve(frame.r);
                else pending.reject(new RpcError(frame.e?.code ?? 'error', frame.e?.message ?? ''));
                break;
            }
            case 'evt':
                this.emit('event', frame.topic, frame.d);
                break;
            case 'ping':
                this.#send({ t: 'pong', n: frame.n });
                break;
            case 'pong': {
                const probe = this.#probes.get(frame.n);
                if (probe) {
                    this.#probes.delete(frame.n);
                    probe();
                }
                const sent = this.#pings.get(frame.n);
                if (sent !== undefined) {
                    this.#pings.delete(frame.n);
                    this.#rtt = Date.now() - sent;
                }
                break;
            }
            default:
                break;
        }
    }

    async #answer(frame: Extract<Frame, { t: 'req' }>): Promise<void> {
        try {
            let r: unknown;
            if (frame.m.startsWith('blob.')) r = await this.#blobs.handle(frame.m, frame.p);
            else {
                if (!this.handler) throw new RpcError('no-handler', 'no request handler');
                r = await this.handler(frame.m, frame.p, { device: this.device, channel: this });
            }
            if (!this.#closed) this.#send({ t: 'res', id: frame.id, r });
        } catch (error) {
            if (this.#closed) return;
            const e =
                error instanceof RpcError
                    ? error
                    : new RpcError('internal', (error as Error)?.message ?? 'internal error');
            this.#send({ t: 'err', id: frame.id, e: { code: e.code, message: e.message } });
        }
    }

    #finish(reason: string): void {
        if (this.#closed) return;
        this.#closed = true;
        clearInterval(this.#timer);
        for (const pending of this.#pending.values()) {
            clearTimeout(pending.timer);
            pending.reject(new RpcError('closed', `channel closed: ${reason}`));
        }
        this.#pending.clear();
        this.#blobs.abortAll('closed');
        this.emit('close', reason);
    }
}
