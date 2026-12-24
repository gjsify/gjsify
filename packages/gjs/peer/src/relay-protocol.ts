import { Buffer } from 'node:buffer';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Socket } from 'node:net';

/**
 * The relay's plain-text preamble, one ASCII line each, before the relay only copies bytes:
 *
 *     relay  → device   gjsify-relay 1 <nonce>
 *     device → relay    join <room> <lower|higher> <wait|dial> <mac>
 *     relay  → device   waiting | joined | err <code>
 *     higher → lower    ready                       (through the relay, after `joined`)
 */
export const RELAY_GREETING = 'gjsify-relay 1';
/** The port `RelayServer.listen` takes by default. */
export const DEFAULT_RELAY_PORT = 47617;
/** Longer than any line above; a peer that sends more without a newline is dropped. */
const MAX_LINE_BYTES = 512;
export const RELAY_KEY_BYTES = 32;

const HEX32 = /^[0-9a-f]{64}$/;

/** The side of a pair: which of the two device ids sorts first. The lower one is the TLS client. */
export type RelaySide = 'lower' | 'higher';
export type RelayMode = 'wait' | 'dial';
export type RelayErrorCode = 'denied' | 'no-peer' | 'busy' | 'protocol' | 'closed' | 'timeout';

export class RelayError extends Error {
    override name = 'RelayError';
    constructor(
        readonly code: RelayErrorCode,
        message: string,
    ) {
        super(message);
    }
}

export interface JoinRequest {
    /** 32 bytes, lower-case hex. */
    room: string;
    side: RelaySide;
    mode: RelayMode;
}

export function relaySide(ownId: string, peerId: string): RelaySide {
    return ownId < peerId ? 'lower' : 'higher';
}

export function oppositeSide(side: RelaySide): RelaySide {
    return side === 'lower' ? 'higher' : 'lower';
}

export function newNonce(): string {
    return randomBytes(32).toString('hex');
}

/** The UTC date `offsetDays` from `now`, `YYYY-MM-DD`. */
export function utcDate(now: number, offsetDays = 0): string {
    return new Date(now + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/** The room two devices meet in on a UTC date. */
export function roomFor(secret: Uint8Array, date: string): string {
    return createHmac('sha256', secret).update(date).digest('hex');
}

/** `HMAC-SHA256(key, nonce ‖ room ‖ side ‖ mode)`; nonce and room are 32 bytes, so no two inputs collide. */
export function joinMac(key: Uint8Array, nonce: string, { room, side, mode }: JoinRequest): string {
    return createHmac('sha256', key)
        .update(Buffer.from(nonce, 'hex'))
        .update(Buffer.from(room, 'hex'))
        .update(side + mode)
        .digest('hex');
}

export function isJoinMac(key: Uint8Array, nonce: string, request: JoinRequest, mac: string): boolean {
    return timingSafeEqual(Buffer.from(joinMac(key, nonce, request), 'hex'), Buffer.from(mac, 'hex'));
}

export function formatJoin(key: Uint8Array, nonce: string, request: JoinRequest): string {
    return `join ${request.room} ${request.side} ${request.mode} ${joinMac(key, nonce, request)}`;
}

export function parseJoin(line: string): (JoinRequest & { mac: string }) | undefined {
    const [verb, room, side, mode, mac, ...rest] = line.split(' ');
    if (verb !== 'join' || rest.length > 0 || !HEX32.test(room) || !HEX32.test(mac)) return undefined;
    if ((side !== 'lower' && side !== 'higher') || (mode !== 'wait' && mode !== 'dial')) return undefined;
    return { room, side, mode, mac };
}

/** The nonce of a relay's greeting. */
export function parseGreeting(line: string): string | undefined {
    const nonce = line.startsWith(`${RELAY_GREETING} `) ? line.slice(RELAY_GREETING.length + 1) : '';
    return HEX32.test(nonce) ? nonce : undefined;
}

/** An access key as the person copies it: 43 characters of base64url. */
export function formatRelayKey(key: Uint8Array): string {
    return Buffer.from(key).toString('base64url');
}

/** Parse an access key. Throws on anything but 32 bytes of canonical base64url, a chosen password included. */
export function parseRelayKey(text: string): Uint8Array {
    const trimmed = text.trim();
    const key = new Uint8Array(Buffer.from(trimmed, 'base64url'));
    if (key.length !== RELAY_KEY_BYTES || formatRelayKey(key) !== trimmed)
        throw new RelayError('denied', 'not a relay access key');
    return key;
}

/**
 * Reads the preamble's lines off a socket. `stop()` ends it in the caller's tick and returns the
 * bytes already read past the last line: whoever takes the socket over cannot be given them.
 */
export class LineReader {
    #buffered: Buffer = Buffer.alloc(0);
    #stopped = false;
    readonly #onData = (chunk: Uint8Array): void => this.#push(chunk);

    constructor(
        private readonly socket: Socket,
        private readonly onLine: (line: string) => void,
        private readonly onOverflow: () => void,
    ) {
        socket.on('data', this.#onData);
    }

    /** Whether bytes past the last delivered line have arrived. */
    get hasRest(): boolean {
        return this.#buffered.length > 0;
    }

    stop(): Uint8Array {
        this.#stopped = true;
        this.socket.removeListener('data', this.#onData);
        return this.#buffered;
    }

    #push(chunk: Uint8Array): void {
        this.#buffered = Buffer.concat([this.#buffered, chunk]);
        while (!this.#stopped) {
            const end = this.#buffered.indexOf(0x0a);
            if (end > MAX_LINE_BYTES || (end < 0 && this.#buffered.length > MAX_LINE_BYTES)) {
                this.stop();
                this.onOverflow();
                return;
            }
            if (end < 0) return;
            const line = this.#buffered.subarray(0, end).toString('latin1');
            this.#buffered = this.#buffered.subarray(end + 1);
            this.onLine(line);
        }
    }
}
