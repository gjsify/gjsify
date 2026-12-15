import { Buffer } from 'node:buffer';
import { createHash, randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { RpcError } from './channel.js';
import type { Channel } from './channel.js';

/** Raw bytes per chunk; base64 in JSON keeps a frame far below MAX_MESSAGE_BYTES. */
export const BLOB_CHUNK_BYTES = 256 * 1024;
export const BLOB_MAX_IN_FLIGHT = 4;
export const BLOB_MAX_INCOMING = 2;
export const BLOB_IDLE_MS = 60_000;

const TID = /^[0-9a-f]{32}$/;
const SHA256 = /^[0-9a-f]{64}$/;

export interface BlobOffer {
    name: string;
    size: number;
    /** Present when the sender knew the hash before streaming. */
    sha256?: string;
    mime?: string;
    meta?: unknown;
}

export type BlobDecision = { accept: false; why: string } | { accept: true; dir: string; maxBytes: number };
export type BlobOfferHandler = (offer: BlobOffer & { tid: string }) => Promise<BlobDecision> | BlobDecision;
export type BlobResult = { tid: string; path: string } | { tid: string; error: string };
export type BlobDoneHandler = (result: BlobResult) => void;
export type BlobSource = string | Uint8Array | AsyncIterable<Uint8Array>;

export interface SendBlobOptions {
    signal?: AbortSignal;
    /** Bytes the receiver has acknowledged so far. */
    onProgress?(acked: number): void;
}

interface Incoming {
    tid: string;
    fd: number;
    part: string;
    final: string;
    size: number;
    offeredSha256: string | undefined;
    received: number;
    seq: number;
    hash: ReturnType<typeof createHash>;
    timer: ReturnType<typeof setTimeout>;
}

/** The receiving half of a channel's blob transfers. */
export class BlobReceiver {
    offerHandler: BlobOfferHandler | undefined;
    doneHandler: BlobDoneHandler | undefined;
    readonly #active = new Map<string, Incoming>();
    #slots = 0;

    async handle(method: string, params: unknown): Promise<unknown> {
        const p = (params ?? {}) as Record<string, unknown>;
        switch (method) {
            case 'blob.offer':
                return this.#offer(p);
            case 'blob.chunk':
                return this.#chunk(p);
            case 'blob.done':
                return this.#done(p);
            case 'blob.cancel':
                this.#abort(this.#get(p.tid), 'cancelled');
                return {};
            default:
                throw new RpcError('unknown-method', method);
        }
    }

    /** Drop every transfer, e.g. when the channel closes. */
    abortAll(error: string): void {
        for (const transfer of this.#active.values()) this.#abort(transfer, error);
    }

    async #offer(p: Record<string, unknown>): Promise<unknown> {
        const { tid, name, size, sha256 } = p;
        if (
            typeof tid !== 'string' ||
            !TID.test(tid) ||
            typeof name !== 'string' ||
            !Number.isSafeInteger(size) ||
            (size as number) < 0 ||
            (sha256 !== undefined && (typeof sha256 !== 'string' || !SHA256.test(sha256)))
        )
            throw new RpcError('bad-offer', 'malformed offer');
        if (this.#active.has(tid)) throw new RpcError('bad-offer', 'duplicate transfer id');
        if (!this.offerHandler) throw new RpcError('refused', 'no blob handler');
        if (this.#slots >= BLOB_MAX_INCOMING) throw new RpcError('too-many', 'too many transfers in flight');
        this.#slots++;
        let decision: BlobDecision;
        try {
            decision = await this.offerHandler({
                tid,
                name,
                size: size as number,
                sha256,
                mime: typeof p.mime === 'string' ? p.mime : undefined,
                meta: p.meta,
            });
            if (!decision.accept) throw new RpcError('refused', decision.why);
            if ((size as number) > decision.maxBytes)
                throw new RpcError('too-large', `exceeds ${decision.maxBytes} bytes`);
            mkdirSync(decision.dir, { recursive: true, mode: 0o700 });
        } catch (error) {
            this.#slots--;
            throw error;
        }
        const part = join(decision.dir, `${tid}.part`);
        const transfer: Incoming = {
            tid,
            fd: openSync(part, 'wx', 0o600),
            part,
            final: join(decision.dir, tid),
            size: size as number,
            offeredSha256: sha256,
            received: 0,
            seq: 0,
            hash: createHash('sha256'),
            timer: undefined as never,
        };
        this.#active.set(tid, transfer);
        this.#touch(transfer);
        return {};
    }

    #chunk(p: Record<string, unknown>): unknown {
        const transfer = this.#get(p.tid);
        this.#touch(transfer);
        if (p.seq !== transfer.seq) this.#fail(transfer, 'bad-sequence');
        if (typeof p.data !== 'string') this.#fail(transfer, 'bad-chunk');
        const data = Buffer.from(p.data as string, 'base64');
        if (data.length === 0 || data.length > BLOB_CHUNK_BYTES) this.#fail(transfer, 'bad-chunk');
        if (transfer.received + data.length > transfer.size) this.#fail(transfer, 'too-large');
        writeSync(transfer.fd, data);
        transfer.hash.update(data);
        transfer.received += data.length;
        transfer.seq++;
        return {};
    }

    #done(p: Record<string, unknown>): unknown {
        const transfer = this.#get(p.tid);
        if (transfer.received !== transfer.size) this.#fail(transfer, 'size-mismatch');
        const digest = transfer.hash.digest('hex');
        if (digest !== p.sha256 || (transfer.offeredSha256 !== undefined && digest !== transfer.offeredSha256))
            this.#fail(transfer, 'hash-mismatch');
        clearTimeout(transfer.timer);
        closeSync(transfer.fd);
        renameSync(transfer.part, transfer.final);
        this.#release(transfer);
        this.doneHandler?.({ tid: transfer.tid, path: transfer.final });
        return {};
    }

    #get(tid: unknown): Incoming {
        const transfer = typeof tid === 'string' ? this.#active.get(tid) : undefined;
        if (!transfer) throw new RpcError('unknown-transfer', 'no such transfer');
        return transfer;
    }

    #touch(transfer: Incoming): void {
        clearTimeout(transfer.timer);
        transfer.timer = setTimeout(() => this.#abort(transfer, 'idle-timeout'), BLOB_IDLE_MS);
        transfer.timer.unref?.();
    }

    #fail(transfer: Incoming, error: string): never {
        this.#abort(transfer, error);
        throw new RpcError(error);
    }

    #abort(transfer: Incoming, error: string): void {
        clearTimeout(transfer.timer);
        closeSync(transfer.fd);
        unlinkSync(transfer.part);
        this.#release(transfer);
        this.doneHandler?.({ tid: transfer.tid, error });
    }

    #release(transfer: Incoming): void {
        this.#active.delete(transfer.tid);
        this.#slots--;
    }
}

async function* readPath(path: string): AsyncGenerator<Uint8Array> {
    const fd = openSync(path, 'r');
    try {
        for (;;) {
            const buf = Buffer.alloc(BLOB_CHUNK_BYTES);
            const n = readSync(fd, buf, 0, buf.length, null);
            if (n === 0) return;
            yield buf.subarray(0, n);
        }
    } finally {
        closeSync(fd);
    }
}

async function* readBytes(bytes: Uint8Array): AsyncGenerator<Uint8Array> {
    for (let i = 0; i < bytes.length; i += BLOB_CHUNK_BYTES) yield bytes.subarray(i, i + BLOB_CHUNK_BYTES);
}

/** Re-cut arbitrary pieces into chunks of exactly BLOB_CHUNK_BYTES (the last may be shorter). */
async function* rechunk(source: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
    let pending: Buffer = Buffer.alloc(0);
    for await (const piece of source) {
        pending = Buffer.concat([pending, piece]);
        while (pending.length >= BLOB_CHUNK_BYTES) {
            yield pending.subarray(0, BLOB_CHUNK_BYTES);
            pending = pending.subarray(BLOB_CHUNK_BYTES);
        }
    }
    if (pending.length > 0) yield pending;
}

async function sha256Of(source: AsyncIterable<Uint8Array>): Promise<string> {
    const hash = createHash('sha256');
    for await (const piece of source) hash.update(piece);
    return hash.digest('hex');
}

/** Stream `source` to the peer; resolves once the peer confirmed the hash. */
export async function sendBlob(
    channel: Channel,
    offer: { name: string; mime?: string; meta?: unknown; size?: number },
    source: BlobSource,
    options: SendBlobOptions = {},
): Promise<{ tid: string }> {
    let size: number;
    let sha256: string | undefined;
    let open: () => AsyncIterable<Uint8Array>;
    if (typeof source === 'string') {
        size = statSync(source).size;
        open = () => readPath(source);
        sha256 = await sha256Of(open());
    } else if (source instanceof Uint8Array) {
        size = source.length;
        open = () => readBytes(source);
        sha256 = await sha256Of(open());
    } else {
        if (!Number.isSafeInteger(offer.size)) throw new TypeError('sendBlob: an iterable source needs offer.size');
        size = offer.size as number;
        open = () => source;
    }

    const tid = randomBytes(16).toString('hex');
    let failure: Error | undefined;
    const onAbort = () => (failure ??= new RpcError('cancelled', 'transfer cancelled'));
    options.signal?.addEventListener('abort', onAbort);
    if (options.signal?.aborted) onAbort();
    const inFlight = new Set<Promise<void>>();
    const hash = createHash('sha256');
    let sent = 0;
    let acked = 0;
    try {
        if (failure) throw failure;
        await channel.request(
            'blob.offer',
            { tid, name: offer.name, size, sha256, mime: offer.mime, meta: offer.meta },
            BLOB_IDLE_MS,
        );
        let seq = 0;
        for await (const piece of rechunk(open())) {
            if (failure) throw failure;
            sent += piece.length;
            if (sent > size) throw new RangeError('sendBlob: source is larger than its declared size');
            hash.update(piece);
            const length = piece.length;
            const request: Promise<void> = channel
                .request('blob.chunk', { tid, seq: seq++, data: Buffer.from(piece).toString('base64') }, BLOB_IDLE_MS)
                .then(
                    () => {
                        acked += length;
                        options.onProgress?.(acked);
                    },
                    (error: Error) => {
                        failure ??= error;
                    },
                )
                .finally(() => inFlight.delete(request));
            inFlight.add(request);
            if (inFlight.size >= BLOB_MAX_IN_FLIGHT) await Promise.race(inFlight);
        }
        await Promise.all(inFlight);
        if (failure) throw failure;
        if (sent !== size) throw new RangeError('sendBlob: source is smaller than its declared size');
        await channel.request('blob.done', { tid, sha256: hash.digest('hex') }, BLOB_IDLE_MS);
        return { tid };
    } catch (error) {
        if (channel.isOpen) await channel.request('blob.cancel', { tid }, BLOB_IDLE_MS).catch(() => undefined);
        throw failure ?? error;
    } finally {
        options.signal?.removeEventListener('abort', onAbort);
    }
}
