import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';

/** One frame carries at most 1 MiB, in either direction. */
export const MAX_MESSAGE_BYTES = 1024 * 1024;

export const OP_CONT = 0x0;
export const OP_TEXT = 0x1;
export const OP_BINARY = 0x2;
export const OP_CLOSE = 0x8;
export const OP_PING = 0x9;
export const OP_PONG = 0xa;

export class FrameError extends Error {
    override name = 'FrameError';
    constructor(
        message: string,
        /** WebSocket close code to answer with. */
        readonly code: number,
    ) {
        super(message);
    }
}

export interface WireMessage {
    opcode: number;
    payload: Buffer;
}

/** RFC 6455 frame. Clients mask, servers do not. */
export function encodeFrame(opcode: number, payload: Uint8Array, mask: boolean): Buffer {
    const length = payload.length;
    const head: number[] = [0x80 | opcode];
    const maskBit = mask ? 0x80 : 0;
    if (length < 126) head.push(maskBit | length);
    else if (length < 0x10000) head.push(maskBit | 126, length >> 8, length & 0xff);
    else
        head.push(
            maskBit | 127,
            0,
            0,
            0,
            0,
            (length >>> 24) & 0xff,
            (length >>> 16) & 0xff,
            (length >>> 8) & 0xff,
            length & 0xff,
        );
    if (!mask) return Buffer.concat([Buffer.from(head), payload]);
    const key = randomBytes(4);
    const body = Buffer.alloc(length);
    for (let i = 0; i < length; i++) body[i] = payload[i] ^ key[i & 3];
    return Buffer.concat([Buffer.from(head), key, body]);
}

const EMPTY = Buffer.alloc(0);

/**
 * Incremental frame reader. Joins fragments, enforces the size cap before buffering a payload and
 * the masking rule of the role (a server only accepts masked frames, a client only unmasked). After
 * a {@link FrameError} there is no telling where a frame starts, so all that follows is dropped.
 */
export class FrameParser {
    #buffer: Buffer = EMPTY;
    #isBroken = false;
    /** The fragments so far, joined as they come: a list would cost far more than the bytes a peer sends for it. */
    #joined: Buffer = EMPTY;
    #joinedBytes = 0;
    #joinedOpcode: number | undefined;

    constructor(
        private readonly expectMasked: boolean,
        private readonly maxBytes = MAX_MESSAGE_BYTES,
    ) {}

    push(chunk: Uint8Array): WireMessage[] {
        if (this.#isBroken) return [];
        this.#buffer = this.#buffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([this.#buffer, chunk]);
        const out: WireMessage[] = [];
        for (;;) {
            const buf = this.#buffer;
            if (buf.length < 2) break;
            const fin = (buf[0] & 0x80) !== 0;
            if ((buf[0] & 0x70) !== 0) throw this.#broken('reserved bits set', 1002);
            const opcode = buf[0] & 0x0f;
            const masked = (buf[1] & 0x80) !== 0;
            if (masked !== this.expectMasked) throw this.#broken('bad masking', 1002);
            let length = buf[1] & 0x7f;
            let offset = 2;
            if (length === 126) {
                if (buf.length < 4) break;
                length = buf.readUInt16BE(2);
                offset = 4;
            } else if (length === 127) {
                if (buf.length < 10) break;
                if (buf.readUInt32BE(2) !== 0) throw this.#broken('frame too large', 1009);
                length = buf.readUInt32BE(6);
                offset = 10;
            }
            if (length > this.maxBytes) throw this.#broken('frame too large', 1009);
            const isControl = (opcode & 0x8) !== 0;
            if (isControl && (!fin || length > 125)) throw this.#broken('bad control frame', 1002);
            const total = offset + (masked ? 4 : 0) + length;
            if (buf.length < total) break;
            const payload = Buffer.from(buf.subarray(offset + (masked ? 4 : 0), total));
            if (masked) {
                const key = buf.subarray(offset, offset + 4);
                for (let i = 0; i < length; i++) payload[i] ^= key[i & 3];
            }
            this.#buffer = buf.subarray(total);

            if (isControl) {
                out.push({ opcode, payload });
                continue;
            }
            if (opcode === OP_CONT) {
                if (this.#joinedOpcode === undefined) throw this.#broken('unexpected continuation', 1002);
            } else {
                if (this.#joinedOpcode !== undefined) throw this.#broken('interleaved data frames', 1002);
                if (fin) {
                    out.push({ opcode, payload });
                    continue;
                }
                this.#joinedOpcode = opcode;
            }
            if (this.#joinedBytes + length > this.maxBytes) throw this.#broken('message too large', 1009);
            this.#join(payload);
            if (fin) {
                out.push({ opcode: this.#joinedOpcode, payload: this.#joined.subarray(0, this.#joinedBytes) });
                this.#joined = EMPTY;
                this.#joinedBytes = 0;
                this.#joinedOpcode = undefined;
            }
        }
        return out;
    }

    #join(payload: Buffer): void {
        const bytes = this.#joinedBytes + payload.length;
        if (bytes > this.#joined.length) {
            // Doubling keeps the copying in proportion to the bytes, however small the fragments are.
            const larger = Buffer.alloc(Math.min(Math.max(bytes, 2 * this.#joined.length), this.maxBytes));
            this.#joined.copy(larger, 0, 0, this.#joinedBytes);
            this.#joined = larger;
        }
        payload.copy(this.#joined, this.#joinedBytes);
        this.#joinedBytes = bytes;
    }

    #broken(message: string, code: number): FrameError {
        this.#isBroken = true;
        this.#buffer = EMPTY;
        this.#joined = EMPTY;
        return new FrameError(message, code);
    }
}
