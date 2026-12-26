import type { Buffer } from 'node:buffer';
import { Duplex } from 'node:stream';
import type { WsConnection } from './websocket.js';

/** Largest binary message a stream sends; the relay takes no larger one. */
export const STREAM_MESSAGE_BYTES = 64 * 1024;

/**
 * A byte stream in the binary messages of a WebSocket, for TLS to run on. An empty message ends one
 * direction, because a WebSocket can only close both. Destroying the stream closes the WebSocket.
 *
 * It listens from its constructor on, so a message right behind the one that led to it is not lost.
 */
export class WsStream extends Duplex {
    readonly #ws: WsConnection;
    #hasEnded = false;
    #onDrain: (() => void) | undefined;

    constructor(ws: WsConnection) {
        // Like a TCP socket: the end of one direction ends the other. Node's TLS takes this over.
        super({ highWaterMark: STREAM_MESSAGE_BYTES, allowHalfOpen: false });
        this.#ws = ws;
        ws.on('binary', (bytes: Buffer) => this.#receive(bytes));
        ws.on('drain', () => this.#drained());
        ws.on('error', () => undefined);
        // Without the empty message bytes may be missing, and TLS must not take that for an end.
        ws.once('close', () => this.destroy());
    }

    #receive(bytes: Buffer): void {
        if (this.#hasEnded || this.destroyed) return;
        this.#hasEnded = bytes.length === 0;
        if (!this.push(this.#hasEnded ? null : bytes) && !this.#hasEnded) this.#ws.pause();
    }

    #drained(): void {
        const callback = this.#onDrain;
        this.#onDrain = undefined;
        callback?.();
    }

    override _read(): void {
        this.#ws.resume();
    }

    override _write(chunk: Uint8Array, _encoding: BufferEncoding, callback: () => void): void {
        let hasRoom = true;
        for (let at = 0; at < chunk.length; at += STREAM_MESSAGE_BYTES)
            hasRoom = this.#ws.sendBinary(chunk.subarray(at, at + STREAM_MESSAGE_BYTES));
        if (hasRoom) callback();
        else this.#onDrain = callback;
    }

    override _final(callback: () => void): void {
        // 'finish' is when a stream may be destroyed, so everything must have left by then.
        this.#ws.sendBinary(new Uint8Array(0), callback);
    }

    override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
        this.#ws.close();
        this.#drained();
        callback(error);
    }
}
