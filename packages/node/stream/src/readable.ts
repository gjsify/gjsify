// Readable stream — pull-based source with flowing/paused modes.
//
// Reference: refs/node/lib/internal/streams/readable.js
// Reimplemented for GJS using @gjsify/events + microtask scheduling.

import { Buffer } from '@gjsify/buffer';
import { StringDecoder } from '@gjsify/string_decoder';
import { nextTick } from '@gjsify/utils/core';
import type { ReadableOptions } from 'node:stream';

import { Stream_ } from './stream-base.js';
import { kAsyncDispose, streamAsyncDispose } from './internal/dispose.js';
import { getDefaultHighWaterMark } from './internal/state.js';
import type { ErrCallback } from './internal/types.js';
import type { PipeState } from './utils/pipe.js';
import type { Writable_ } from './writable.js';

/** Internal readable-side state — exposed via `_readableState` for npm-stream consumers. */
export interface ReadableInternalState {
    ended: boolean;
    endEmitted: boolean;
    reading: boolean;
    constructed: boolean;
    highWaterMark: number;
    objectMode: boolean;
    /** Node's `autoDestroy`, default `true`. */
    autoDestroy: boolean;
    pipes: Writable_[];
    /** Set by the `encoding` option and `setEncoding`; libraries look here for whether bytes arrive as text. */
    encoding: string | null;
    decoder: InstanceType<typeof StringDecoder> | null;
}

/** A stored buffer chunk: string, Buffer, Uint8Array, or any value in objectMode. */
type Chunk = unknown;

/** A chunk that has a `length` (string, Buffer, Uint8Array). */
interface HasLength {
    length: number;
}

function chunkLength(chunk: Chunk): number {
    if (chunk == null) return 1;
    const v = (chunk as Partial<HasLength>).length;
    return typeof v === 'number' ? v : 1;
}

/** Slice helper that works for Buffer/Uint8Array/string. */
function sliceChunk(chunk: Chunk, start: number, end?: number): Chunk {
    if (typeof chunk === 'string') {
        return end === undefined ? chunk.slice(start) : chunk.slice(start, end);
    }
    // Buffer.prototype.slice and Uint8Array.prototype.slice both share this signature.
    const slicer = (chunk as { slice?: (s: number, e?: number) => unknown }).slice;
    return typeof slicer === 'function' ? slicer.call(chunk, start, end) : chunk;
}

export class Readable_ extends Stream_ {
    readable = true;
    readableFlowing: boolean | null = null;
    readableLength = 0;
    readableHighWaterMark: number;
    readableObjectMode: boolean;
    readableEnded = false;
    readableAborted = false;
    destroyed = false;

    /** @internal Tracked pipe destinations for unpipe. */
    _pipeDests: PipeState[] = [];

    /** @internal The internal data buffer. */
    private _buffer: Chunk[] = [];

    /** @internal Mirrors Node's `_readableState`; exposed for npm-stream consumers. */
    _readableState: ReadableInternalState = {
        ended: false,
        endEmitted: false,
        reading: false,
        constructed: true,
        highWaterMark: 0,
        objectMode: false,
        autoDestroy: true,
        pipes: [],
        encoding: null,
        decoder: null,
    };

    /** @internal The error a `destroy(err)` call stored before the 'error' event fired. */
    _err?: Error;

    private _readablePending = false;
    private _readImpl: ((this: Readable_, size: number) => void) | undefined;
    private _constructImpl: ((this: Readable_, cb: ErrCallback) => void) | undefined;

    constructor(opts?: ReadableOptions) {
        super(opts);
        this.readableHighWaterMark = opts?.highWaterMark ?? getDefaultHighWaterMark(opts?.objectMode ?? false);
        this.readableObjectMode = opts?.objectMode ?? false;
        this._readableState.highWaterMark = this.readableHighWaterMark;
        this._readableState.objectMode = this.readableObjectMode;
        this._readableState.autoDestroy = opts?.autoDestroy !== false;
        if (opts?.encoding) {
            this._readableState.decoder = new StringDecoder(opts.encoding);
            this._readableState.encoding = opts.encoding;
        }
        if (opts?.read) this._readImpl = opts.read as unknown as (this: Readable_, size: number) => void;
        // An INSTANCE property, as Node's constructor does: `opts.destroy` then
        // shadows a subclass's prototype `_destroy` instead of hiding behind it.
        if (opts?.destroy) this._destroy = opts.destroy as unknown as Readable_['_destroy'];
        if (opts?.construct)
            this._constructImpl = opts.construct as unknown as (this: Readable_, cb: ErrCallback) => void;

        // Call _construct if provided via options or overridden by subclass
        const hasConstruct = this._constructImpl || this._construct !== Readable_.prototype._construct;
        if (hasConstruct) {
            this._readableState.constructed = false;
            nextTick(() => {
                this._construct((err) => {
                    this._readableState.constructed = true;
                    if (err) {
                        this.destroy(err);
                    } else {
                        // If data was requested before construct finished, start reading
                        if (this.readableFlowing === true) {
                            this._flow();
                        }
                    }
                });
            });
        }
    }

    get readableEncoding(): string | null {
        return this._readableState.encoding;
    }

    _construct(callback: ErrCallback): void {
        if (this._constructImpl) {
            this._constructImpl.call(this, callback);
        } else {
            callback();
        }
    }

    _read(_size: number): void {
        if (this._readImpl) {
            this._readImpl.call(this, _size);
        }
    }

    read(size?: number): unknown {
        // Don't read until constructed
        if (!this._readableState.constructed) return null;

        if (this._buffer.length === 0) {
            if (this._readableState.ended) return null;
            this._readableState.reading = true;
            this._read(size ?? this.readableHighWaterMark);
            this._readableState.reading = false;
        }

        if (this._buffer.length === 0) return null;

        if (size === 0) return null;

        if (this.readableObjectMode) {
            if (size === undefined) {
                const chunk = this._buffer.shift();
                this.readableLength -= 1;
                if (this._readableState.ended && this._buffer.length === 0 && !this._readableState.endEmitted) {
                    this._emitEnd();
                }
                return chunk;
            }
            // In objectMode, size means number of objects
            if (size > this.readableLength) return null;
            const chunk = this._buffer.shift();
            this.readableLength -= 1;
            return chunk;
        }

        // Byte mode: compute total buffered bytes
        if (size !== undefined && size !== null) {
            if (size > this.readableLength) return null;
            // Partial read: extract exactly `size` bytes from buffer
            return this._readBytes(size);
        }

        // Read all buffered data
        const result = this._buffer.splice(0);
        this.readableLength = 0;
        if (this._readableState.ended && this._buffer.length === 0 && !this._readableState.endEmitted) {
            this._emitEnd();
        }
        return this._joinChunks(result);
    }

    /** @internal With a decoder every buffered chunk is a string, without one a Buffer. */
    private _joinChunks(chunks: Chunk[]): unknown {
        if (chunks.length === 1) return chunks[0];
        return this._readableState.decoder ? chunks.join('') : Buffer.concat(chunks as Uint8Array[]);
    }

    /** @internal Extract exactly `size` bytes from the internal buffer. */
    private _readBytes(size: number): unknown {
        let collected = 0;
        const parts: Chunk[] = [];
        while (collected < size && this._buffer.length > 0) {
            const chunk = this._buffer[0];
            const chunkLen = chunkLength(chunk);
            if (collected + chunkLen <= size) {
                // Take the whole chunk
                parts.push(this._buffer.shift()!);
                collected += chunkLen;
                this.readableLength -= chunkLen;
            } else {
                // Split the chunk
                const needed = size - collected;
                parts.push(sliceChunk(chunk, 0, needed));
                this._buffer[0] = sliceChunk(chunk, needed);
                this.readableLength -= needed;
                collected += needed;
            }
        }
        return this._joinChunks(parts);
    }

    push(chunk: unknown, encoding?: string): boolean {
        if (chunk === null) {
            this._flushDecoder();
            this._readableState.ended = true;
            this.readableEnded = true;
            if (this._buffer.length === 0 && !this._readableState.endEmitted) {
                nextTick(() => this._emitEnd());
            }
            // Emit 'readable' for listeners waiting on EOF with buffered data
            this._scheduleReadable();
            return false;
        }

        const { decoder } = this._readableState;
        const isText = typeof chunk === 'string';
        if (!this.readableObjectMode) {
            chunk = this._toStored(chunk, encoding);
            if (chunk === undefined) return false;
        }
        // A string that is still one has the stream's encoding already.
        if (decoder && !(isText && typeof chunk === 'string')) chunk = decoder.write(chunk as Uint8Array);
        if (!this.readableObjectMode && chunkLength(chunk) === 0) {
            this._readOn();
            return this.readableLength < this.readableHighWaterMark;
        }

        this._buffer.push(chunk);
        this.readableLength += this.readableObjectMode ? 1 : chunkLength(chunk);

        // In flowing mode, schedule draining (unless already flowing)
        if (this.readableFlowing && !this._flowing) {
            nextTick(() => this._flow());
        }

        // In non-flowing mode, emit 'readable' to notify data is available
        if (this.readableFlowing !== true) {
            this._scheduleReadable();
        }

        return this.readableLength < this.readableHighWaterMark;
    }

    /**
     * @internal A chunk as byte mode keeps it: a Buffer, or a string in the stream's own encoding.
     * Anything else reports ERR_INVALID_ARG_TYPE and yields undefined.
     */
    private _toStored(chunk: unknown, encoding = 'utf8'): string | Buffer | undefined {
        if (typeof chunk === 'string') {
            const isDecoded = this._readableState.encoding === encoding;
            return isDecoded ? chunk : Buffer.from(chunk, encoding as BufferEncoding);
        }
        if (Buffer.isBuffer(chunk)) return chunk;
        // `isView` and not `instanceof`: a typed array may come from another realm (GJS vs host bundle).
        if (ArrayBuffer.isView(chunk)) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        const err = Object.assign(new TypeError(`Invalid non-string/buffer chunk type: ${typeof chunk}`), {
            code: 'ERR_INVALID_ARG_TYPE',
        });
        nextTick(() => this.emit('error', err));
        return undefined;
    }

    /** @internal Keep what the decoder still holds when the bytes end inside a character. */
    private _flushDecoder(): void {
        const rest = this._readableState.ended ? '' : this._readableState.decoder?.end();
        if (!rest) return;
        this._buffer.push(rest);
        this.readableLength += this.readableObjectMode ? 1 : rest.length;
        if (this.readableFlowing && !this._flowing) nextTick(() => this._flow());
    }

    /** @internal A push without data, such as a part of a character, still answered the last `_read`: ask again. */
    private _readOn(): void {
        nextTick(() => {
            if (this.destroyed || this._readableState.ended || this._buffer.length > 0) return;
            if (this.readableFlowing) this._flow();
            else if (this.listenerCount('readable') > 0) this.read(0);
        });
    }

    /** Emit 'end', then let the stream go. */
    private _emitEnd(): void {
        if (this._readableState.endEmitted) return;
        this._readableState.endEmitted = true;
        this.emit('end');
        nextTick(() => this._autoClose());
    }

    /**
     * Node's `autoDestroy`: a stream read to its end is destroyed, so that `_destroy` gives back what it holds and
     * 'close' follows. A subclass whose 'close' means something else overrides this.
     */
    protected _autoClose(): void {
        if (this._readableState.autoDestroy) this.destroy();
    }

    /** Schedule a single 'readable' event per microtask cycle (deduplicates multiple pushes). */
    private _scheduleReadable(): void {
        if (this._readablePending || this.listenerCount('readable') === 0) return;
        this._readablePending = true;
        nextTick(() => {
            this._readablePending = false;
            if (!this.destroyed) this.emit('readable');
        });
    }

    on(event: string | symbol, listener: (...args: unknown[]) => void): this {
        super.on(event, listener);
        // Attaching a 'data' listener switches to flowing mode (like Node.js), unless
        // a 'readable' listener holds the stream in readable mode (Node checks
        // `readableListening` first).
        if (event === 'data' && this.readableFlowing !== false && this.listenerCount('readable') === 0) {
            this.resume();
        }
        // Attaching a 'readable' listener puts the stream in readable mode: it
        // stops flowing until the listener is gone again (Node sets kHasFlowing
        // for exactly this, which is what makes `readableFlowing` false).
        if (event === 'readable') {
            this.readableFlowing = false;
            if (this._buffer.length > 0 || this._readableState.ended) {
                this._scheduleReadable();
            } else if (!this._readableState.reading) {
                // Nothing buffered yet and nothing is pulling, so `push` has no
                // reason to fire 'readable' — kick one read. Node does the same
                // (`nReadingNextTick` → `read(0)`), and without it a readable-mode
                // consumer waits forever for a producer that only pushes inside
                // `_read`.
                nextTick(() => {
                    if (!this.destroyed) this.read(0);
                });
            }
        }
        return this;
    }

    removeListener(event: string | symbol, listener: (...args: unknown[]) => void): this {
        const res = super.removeListener(event, listener);
        if (event === 'readable') {
            // Deferred like Node's: re-deriving synchronously would break
            // `once('readable', fn)` cycles and a `resume()` in the same tick.
            nextTick(() => this._updateReadableListening());
        }
        return res;
    }

    removeAllListeners(event?: string | symbol): this {
        // The base picks its "remove EVERYTHING" branch by ARGUMENT COUNT, so forwarding
        // the parameter positionally turns the no-arg form into a lookup of the key
        // "undefined" — and every listener survives, which is how the override below
        // shipped a stream whose `removeAllListeners()` was a silent no-op.
        const res = event === undefined ? super.removeAllListeners() : super.removeAllListeners(event);
        if (event === 'readable' || event === undefined) {
            nextTick(() => this._updateReadableListening());
        }
        return res;
    }

    /**
     * Leave readable mode once its last listener is gone: a surviving 'data'
     * listener resumes flowing, otherwise the stream goes back to `null` (not
     * paused) so a later `resume()` still starts it. Mirrors Node's
     * `updateReadableListening`.
     */
    private _updateReadableListening(): void {
        // A surviving 'readable' listener already holds the stream, so there is
        // nothing to re-derive. Node calls `resume()` on this path too, but its
        // `resume()` refuses to set kFlowing while kReadableListening is set, so
        // `readableFlowing` ends up false either way — skipping the call only
        // skips the `read(0)` that resume's nextTick would schedule.
        if (this.listenerCount('readable') > 0) return;
        if (this.listenerCount('data') > 0) {
            this.resume();
        } else {
            this.readableFlowing = null;
        }
    }

    unshift(chunk: unknown, encoding?: string): boolean {
        if (chunk === null) return this.push(null);
        const { encoding: own } = this._readableState;
        if (!this.readableObjectMode) {
            chunk = this._toStored(chunk, encoding);
            if (chunk === undefined) return false;
            // Not through the decoder: it may hold the start of a character that comes later.
            if (own && Buffer.isBuffer(chunk)) chunk = chunk.toString(own as BufferEncoding);
        }
        if (this.readableObjectMode || chunkLength(chunk) > 0) {
            this._buffer.unshift(chunk);
            this.readableLength += this.readableObjectMode ? 1 : chunkLength(chunk);
        }
        return this.readableLength < this.readableHighWaterMark;
    }

    setEncoding(encoding: string): this {
        const state = this._readableState;
        const decoder = new StringDecoder(encoding);
        let content = '';
        for (const chunk of this._buffer) content += decoder.write(chunk as Uint8Array);
        if (state.ended) content += decoder.end();
        state.decoder = decoder;
        state.encoding = decoder.encoding;
        this._buffer = content === '' ? [] : [content];
        this.readableLength = content.length;
        return this;
    }

    pause(): this {
        this.readableFlowing = false;
        this.emit('pause');
        return this;
    }

    resume(): this {
        if (this.readableFlowing !== true) {
            this.readableFlowing = true;
            this.emit('resume');
            // Start flowing: drain buffered data and call _read
            if (this._readableState.constructed) {
                this._flow();
            }
        }
        return this;
    }

    private _flowing = false;

    private _flow(): void {
        if (this.readableFlowing !== true || this._flowing || this.destroyed) return;
        if (!this._readableState.constructed) return;
        this._flowing = true;

        try {
            // Drain buffered data synchronously (like Node.js flow())
            while (this._buffer.length > 0 && this.readableFlowing && !this.destroyed) {
                const chunk = this._buffer.shift()!;
                this.readableLength -= this.readableObjectMode ? 1 : chunkLength(chunk);
                this.emit('data', chunk);
            }

            if (this.destroyed) return;

            // If ended and buffer drained, emit end
            if (this._readableState.ended && this._buffer.length === 0 && !this._readableState.endEmitted) {
                nextTick(() => this._emitEnd());
                return;
            }

            // Call _read to get more data (may push synchronously)
            if (!this._readableState.ended && !this._readableState.reading && !this.destroyed) {
                this._readableState.reading = true;
                this._read(this.readableHighWaterMark);
                this._readableState.reading = false;
            }
        } finally {
            this._flowing = false;
        }

        // After _read, if new data was pushed, schedule another flow
        if (this._buffer.length > 0 && this.readableFlowing && !this.destroyed) {
            nextTick(() => this._flow());
        }
    }

    isPaused(): boolean {
        return this.readableFlowing === false;
    }

    unpipe(destination?: Writable_): this {
        if (!destination) {
            // Remove all piped destinations
            for (const state of this._pipeDests) {
                state.cleanup();
                state.dest.emit('unpipe', this);
            }
            this._pipeDests = [];
            this._readableState.pipes = [];
            this.readableFlowing = false;
        } else {
            const idx = this._pipeDests.findIndex((s) => s.dest === destination);
            if (idx !== -1) {
                const state = this._pipeDests[idx];
                state.cleanup();
                this._pipeDests.splice(idx, 1);
                const pipeIdx = this._readableState.pipes.indexOf(destination);
                if (pipeIdx !== -1) this._readableState.pipes.splice(pipeIdx, 1);
                destination.emit('unpipe', this);
                if (this._pipeDests.length === 0) {
                    this.readableFlowing = false;
                }
            }
        }
        return this;
    }

    _destroy(error: Error | null, callback: ErrCallback): void {
        callback(error ?? undefined);
    }

    destroy(error?: Error): this {
        if (this.destroyed) return this;
        this.destroyed = true;
        this.readable = false;
        this.readableAborted = !this.readableEnded;
        // Store the error so finished() can retrieve it if called after destroy() but before 'error' fires
        if (error) this._err = error;

        // Once-only, like `onDestroy` in Node's destroy.js: a `_destroy` that both
        // throws and calls back, or calls back twice, must not emit twice.
        let called = false;
        const cb: ErrCallback = (err) => {
            if (called) return;
            called = true;
            // Emit error and close in separate nextTick calls (matches Node.js behavior)
            // so an unhandled error doesn't prevent 'close' from firing
            if (err) nextTick(() => this.emit('error', err));
            nextTick(() => this.emit('close'));
        };

        // Dispatch virtually, like `Writable_.destroy` and Node's
        // `lib/internal/streams/destroy.js`: a subclass's prototype `_destroy` is
        // where it releases what it holds. This used to call only an INSTANCE
        // override, so every prototype `_destroy` below a Readable/Duplex was dead
        // code — `net.Socket.destroy()` closed no descriptor (the peer never saw
        // EOF) and `fs.ReadStream` / child_process pipes never cancelled their
        // in-flight Gio reads.
        // `opts.destroy` is an instance property (see the constructor), so it
        // shadows the prototype exactly as in Node.
        try {
            this._destroy(error ?? null, cb);
        } catch (thrown) {
            cb(thrown as Error);
        }

        return this;
    }

    /**
     * Converts this Node.js Readable to a Web ReadableStream.
     * Used by @hono/node-server to bridge Node.js HTTP → Web Standard Request.
     */
    static toWeb(nodeReadable: Readable_): ReadableStream<Uint8Array> {
        return new ReadableStream({
            start(controller) {
                nodeReadable.on('data', (chunk: unknown) => {
                    if (typeof chunk === 'string') {
                        controller.enqueue(new TextEncoder().encode(chunk));
                    } else if (chunk instanceof Uint8Array) {
                        controller.enqueue(chunk);
                    } else if (chunk && typeof (chunk as Partial<HasLength>).length === 'number') {
                        controller.enqueue(new Uint8Array(chunk as ArrayLike<number>));
                    }
                });
                nodeReadable.on('end', () => {
                    controller.close();
                });
                nodeReadable.on('error', (err: Error) => {
                    controller.error(err);
                });
            },
            cancel() {
                nodeReadable.destroy();
            },
        });
    }

    /**
     * Creates a Node.js Readable from a Web ReadableStream.
     */
    static fromWeb(webStream: ReadableStream<Uint8Array>, options?: ReadableOptions): Readable_ {
        const reader = webStream.getReader();
        return new Readable_({
            ...options,
            read() {
                reader.read().then(
                    ({ done, value }) => {
                        if (done) {
                            this.push(null);
                        } else {
                            this.push(value);
                        }
                    },
                    (err) => {
                        this.destroy(err);
                    },
                );
            },
            destroy(error, callback) {
                reader.cancel(error?.message).then(() => callback(null), callback);
            },
        });
    }

    [Symbol.asyncIterator](): AsyncIterableIterator<unknown> {
        const readable = this;
        const buffer: unknown[] = [];
        let done = false;
        let error: Error | null = null;
        let waitingResolve: ((value: IteratorResult<unknown>) => void) | null = null;
        let waitingReject: ((reason: unknown) => void) | null = null;

        readable.on('data', (chunk: unknown) => {
            if (waitingResolve) {
                const resolve = waitingResolve;
                waitingResolve = null;
                waitingReject = null;
                resolve({ value: chunk, done: false });
            } else {
                buffer.push(chunk);
            }
        });

        readable.on('end', () => {
            done = true;
            if (waitingResolve) {
                const resolve = waitingResolve;
                waitingResolve = null;
                waitingReject = null;
                resolve({ value: undefined, done: true });
            }
        });

        readable.on('error', (err: Error) => {
            error = err;
            done = true;
            if (waitingReject) {
                const reject = waitingReject;
                waitingResolve = null;
                waitingReject = null;
                reject(err);
            }
        });

        return {
            next(): Promise<IteratorResult<unknown>> {
                if (error) return Promise.reject(error);
                if (buffer.length > 0) return Promise.resolve({ value: buffer.shift(), done: false });
                if (done) return Promise.resolve({ value: undefined, done: true });
                return new Promise((resolve, reject) => {
                    waitingResolve = resolve;
                    waitingReject = reject;
                });
            },
            return(): Promise<IteratorResult<unknown>> {
                readable.destroy();
                return Promise.resolve({ value: undefined, done: true });
            },
            [Symbol.asyncIterator]() {
                return this;
            },
        };
    }

    static from(iterable: Iterable<unknown> | AsyncIterable<unknown>, opts?: ReadableOptions): Readable_ {
        let pull: (() => void) | undefined;
        const readable = new Readable_({
            objectMode: true,
            ...opts,
            read() {
                pull?.();
                pull = undefined;
            },
        });

        // Buffer, Uint8Array, and strings should be pushed as a single chunk,
        // not iterated element-by-element (matching Node.js Readable.from behavior)
        if (typeof iterable === 'string' || ArrayBuffer.isView(iterable)) {
            readable.push(iterable);
            readable.push(null);
            return readable;
        }

        (async () => {
            try {
                for await (const chunk of iterable as AsyncIterable<unknown>) {
                    if (!readable.push(chunk)) {
                        // Full: go on at the next `_read`. A Readable has no 'drain', and
                        // waiting for one hung every source that got 16 chunks ahead.
                        await new Promise<void>((resolve) => (pull = resolve));
                    }
                }
                readable.push(null);
            } catch (err) {
                readable.destroy(err as Error);
            }
        })();

        return readable;
    }
}

// Explicit Resource Management: `await using stream = createReadStream(…)`.
// GJS lacks native Symbol.asyncDispose, so we patch the prototype under the
// registered-symbol key (see ./internal/dispose.ts). Done as a prototype
// assignment rather than a computed class member because the symbol must be
// resolved at runtime, not at class-definition time.
(Readable_.prototype as unknown as Record<symbol, unknown>)[kAsyncDispose] = function (this: Readable_): Promise<void> {
    return streamAsyncDispose(this, this.readableEnded);
};

// Node aliases the two spellings of each hook onto Readable.prototype, so they
// are the SAME function object — a delegate would not do. An override that
// exists under one name only is invisible to the other: `@xmpp/events`' onoff()
// resolves `addEventListener ?? addListener`, and @xmpp/tls subscribes 'data'
// through that, so on a stream where `addListener` was the plain EventEmitter
// method the server's bytes stayed in the readable buffer, no 'data' event ever
// fired, and XMPP over direct TLS hung at "opening" until the client timed out.
// Measured on Node v24: `Readable.prototype.addListener === .on` and
// `Readable.prototype.off === .removeListener` are both true.
const onDescriptor = Object.getOwnPropertyDescriptor(Readable_.prototype, 'on') as PropertyDescriptor;
const removeListenerDescriptor = Object.getOwnPropertyDescriptor(
    Readable_.prototype,
    'removeListener',
) as PropertyDescriptor;
Object.defineProperty(Readable_.prototype, 'addListener', { ...onDescriptor });
Object.defineProperty(Readable_.prototype, 'off', { ...removeListenerDescriptor });
