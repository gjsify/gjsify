import { Buffer } from 'node:buffer';
import { EventEmitter } from 'node:events';
import { BlobReceiver, sendBlob } from './blob.js';
import type { BlobDoneHandler, BlobOfferHandler, BlobSource, SendBlobOptions } from './blob.js';
import { MAX_MESSAGE_BYTES } from './frames.js';
import { NewestOnly } from './newest-only.js';
import type { Device } from './devices.js';
import type { WsConnection } from './websocket.js';

export const DEFAULT_HEARTBEAT_MS = 15_000;
export const DEFAULT_DEAD_AFTER_MS = 45_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
/** How long a replaced channel stays when this side never replaced it, e.g. because the new path failed here. */
const REPLACED_GRACE_MS = 5000;
/**
 * What a channel keeps for the other device at most: requests until they are answered, and messages
 * until they have left. Beyond it the channel ends. Not reading on until the other side catches up
 * would be kinder, but two devices that both wait like that never go on.
 */
const MAX_HELD_BYTES = 32 * MAX_MESSAGE_BYTES;
/** What a message costs beside its text, so that very small ones count too. */
const MESSAGE_OVERHEAD_BYTES = 1024;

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
    | { t: 'pong'; n: number }
    /** "I start no more requests here, and all of mine are answered." */
    | { t: 'drained' };

/** How a channel reaches the other device. */
export type ChannelPath = 'direct' | 'relayed';

export interface ChannelOptions {
    heartbeatMs: number;
    deadAfterMs: number;
    requestTimeoutMs?: number;
    path?: ChannelPath;
    /** Answers the package's own `relay.*` methods, which never reach the app's handler. */
    relayHandler?: RequestHandler;
}

interface Pending {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

/**
 * One authenticated connection to one paired device. Requests multiplex by id; events fan out by
 * topic. Events: `event` (topic, data), `close` (reason; `overloaded` when the other device asked for
 * more than it read).
 */
export class Channel extends EventEmitter {
    readonly #conn: WsConnection;
    readonly #options: ChannelOptions;
    readonly #pending = new Map<number, Pending>();
    readonly #pings = new Map<number, number>();
    readonly #blobs = new BlobReceiver();
    readonly #timer: ReturnType<typeof setInterval>;
    #nextId = 1;
    #nextPing = 1;
    #closed = false;
    #draining = false;
    #sentDrained = false;
    #peerDrained = false;
    /** `sendBlob` calls in progress: between two chunks no request is pending. */
    #sendingBlobs = 0;
    #rtt: number | undefined;
    #heldBytes = 0;
    readonly #pongs = new NewestOnly<number>((n, onSent) => this.#send({ t: 'pong', n }, onSent));
    /** Whether this channel goes through the relay. */
    readonly path: ChannelPath;
    /** Epoch ms. */
    readonly openedAt = Date.now();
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
        this.path = options.path ?? 'direct';
        this.#options = {
            heartbeatMs: options.heartbeatMs ?? DEFAULT_HEARTBEAT_MS,
            deadAfterMs: options.deadAfterMs ?? DEFAULT_DEAD_AFTER_MS,
            requestTimeoutMs: options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
            relayHandler: options.relayHandler,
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

    /** True once a better path replaced this channel: it finishes what runs and closes. */
    get isDraining(): boolean {
        return this.#draining;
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
        // The chunks of a transfer that began before the replacement still go through.
        if (this.#draining && !(this.#sendingBlobs > 0 && method.startsWith('blob.')))
            return Promise.reject(new RpcError('closed', 'channel was replaced'));
        const id = this.#nextId++;
        return new Promise<unknown>((resolve, reject) => {
            const timer = setTimeout(() => {
                this.#pending.delete(id);
                this.#settleDrain();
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
    async sendBlob(
        offer: { name: string; mime?: string; meta?: unknown; size?: number },
        source: BlobSource,
        options?: SendBlobOptions,
    ): Promise<{ tid: string }> {
        if (this.#draining) throw new RpcError('closed', 'channel was replaced');
        this.#sendingBlobs++;
        try {
            return await sendBlob(this, offer, source, options);
        } finally {
            this.#sendingBlobs--;
            this.#settleDrain();
        }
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

    /**
     * Retire a channel a better path replaced: it takes no new request, answers those still coming
     * in, and closes when the requests and blob transfers of both sides have finished.
     */
    drain(): void {
        if (this.#closed || this.#draining) return;
        this.#draining = true;
        this.#settleDrain();
    }

    /** Ask whether the other side still answers; a channel that stays silent for `timeoutMs` is closed. */
    async checkAlive(timeoutMs: number): Promise<boolean> {
        if (this.#closed) return false;
        const asked = Date.now();
        this.#ping();
        while (!this.#closed && this.#conn.lastRx < asked) {
            if (Date.now() - asked > timeoutMs) {
                this.#drop();
                break;
            }
            await new Promise((resolve) => setTimeout(resolve, 20));
        }
        return !this.#closed;
    }

    close(reason = 'closed'): void {
        if (this.#closed) return;
        this.#conn.close(reason === 'revoked' ? 1008 : 1000, reason);
        this.#finish(reason);
    }

    #send(frame: Frame, onSent?: () => void): void {
        const text = JSON.stringify(frame);
        const bytes = Buffer.byteLength(text);
        if (bytes > MAX_MESSAGE_BYTES) throw new RangeError(`frame exceeds ${MAX_MESSAGE_BYTES} bytes`);
        const release = this.#hold(bytes);
        this.#conn.send(text, () => {
            release();
            onSent?.();
        });
    }

    /** Count `bytes` until the returned function runs; too many end the channel. */
    #hold(bytes: number): () => void {
        const cost = bytes + MESSAGE_OVERHEAD_BYTES;
        this.#heldBytes += cost;
        if (this.#heldBytes > MAX_HELD_BYTES) this.close('overloaded');
        return () => (this.#heldBytes -= cost);
    }

    #beat(): void {
        if (Date.now() - this.#conn.lastRx > this.#options.deadAfterMs) this.#drop();
        else this.#ping();
    }

    #drop(): void {
        this.#finish('timeout');
        this.#conn.terminate();
    }

    /** Both sides send `drained` when they are done; the channel closes when both have. */
    #settleDrain(): void {
        if (this.#closed || !this.#draining) return;
        if (!this.#sentDrained && this.#pending.size === 0 && this.#sendingBlobs === 0) {
            this.#sentDrained = true;
            this.#send({ t: 'drained' });
        }
        if (this.#sentDrained && this.#peerDrained) this.close('replaced');
    }

    #ping(): void {
        const n = this.#nextPing++;
        this.#pings.set(n, Date.now());
        if (this.#pings.size > 8) this.#pings.delete(this.#pings.keys().next().value as number);
        this.#send({ t: 'ping', n });
    }

    #onMessage(text: string): void {
        // Until the other side confirms the close it may still send, a revoked device too.
        if (this.#closed) return;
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
                void this.#answer(frame, this.#hold(Buffer.byteLength(text)));
                break;
            case 'res':
            case 'err': {
                const pending = this.#pending.get(frame.id);
                if (!pending) break;
                this.#pending.delete(frame.id);
                clearTimeout(pending.timer);
                if (frame.t === 'res') pending.resolve(frame.r);
                else pending.reject(new RpcError(frame.e?.code ?? 'error', frame.e?.message ?? ''));
                this.#settleDrain();
                break;
            }
            case 'evt':
                this.emit('event', frame.topic, frame.d);
                break;
            case 'ping':
                this.#pongs.push(frame.n);
                break;
            case 'pong': {
                const sent = this.#pings.get(frame.n);
                if (sent !== undefined) {
                    this.#pings.delete(frame.n);
                    this.#rtt = Date.now() - sent;
                }
                break;
            }
            case 'drained':
                if (this.#peerDrained) break;
                this.#peerDrained = true;
                this.#settleDrain();
                if (!this.#draining)
                    setTimeout(() => {
                        if (!this.#draining) this.close('replaced');
                    }, REPLACED_GRACE_MS).unref?.();
                break;
            default:
                break;
        }
    }

    async #answer(frame: Extract<Frame, { t: 'req' }>, release: () => void): Promise<void> {
        if (this.#closed) return;
        try {
            let r: unknown;
            if (frame.m.startsWith('blob.')) r = await this.#blobs.handle(frame.m, frame.p);
            else {
                const handler = frame.m.startsWith('relay.') ? this.#options.relayHandler : this.handler;
                if (!handler) throw new RpcError('no-handler', 'no request handler');
                r = await handler(frame.m, frame.p, { device: this.device, channel: this });
            }
            if (!this.#closed) this.#send({ t: 'res', id: frame.id, r });
        } catch (error) {
            if (this.#closed) return;
            const e =
                error instanceof RpcError
                    ? error
                    : new RpcError('internal', (error as Error)?.message ?? 'internal error');
            this.#send({ t: 'err', id: frame.id, e: { code: e.code, message: e.message } });
        } finally {
            release();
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
