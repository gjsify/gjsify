import { Buffer } from 'node:buffer';
import { createHash, createHmac, createPublicKey, randomBytes, sign, timingSafeEqual, verify } from 'node:crypto';
import type { KeyObject } from 'node:crypto';

/**
 * What a device and the relay say to each other: JSON in text messages, until the relay joins two
 * devices. From then on it passes on their binary messages and reads none of them.
 *
 *     relay  → device   {t:"hello", v:1, nonce, beat}
 *     device → relay    {t:"enrol", key, mac}                     once, with the code the relay's operator showed
 *     relay  → device   {t:"enrolled"}
 *     device → relay    {t:"join", key, room, side, mode, sig}
 *     relay  → device   {t:"waiting"} | {t:"joined"} | {t:"err", e}
 */
export const RELAY_VERSION = 1;
/** The port the relay listens on by default. */
export const DEFAULT_RELAY_PORT = 47617;
/** Longer than any text message above. */
export const MAX_CONTROL_BYTES = 1024;
/** Raw length of an Ed25519 public key. */
const KEY_BYTES = 32;

const HEX32 = /^[0-9a-f]{64}$/;
/** SubjectPublicKeyInfo of an Ed25519 key, up to the key itself. */
const ED25519_SPKI_HEAD = Buffer.from('302a300506032b6570032100', 'hex');

/** The side of a pair: which of the two device ids sorts first. The lower one is the TLS client. */
export type RelaySide = 'lower' | 'higher';
export type RelayMode = 'wait' | 'dial';
/** The refusals a relay sends. */
export type RelayRefusal = 'denied' | 'no-peer' | 'busy' | 'protocol';
export type RelayErrorCode = RelayRefusal | 'closed' | 'timeout' | 'unreachable' | 'address';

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

export interface Hello {
    nonce: string;
    /** Seconds between the relay's pings. */
    beat: number;
}

export interface SignedJoin extends JoinRequest {
    /** See `keyHint`. */
    key: string;
    sig: string;
}

export interface Enrolment {
    /** The device's public access key, base64url. */
    key: string;
    mac: string;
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

/** Raw bytes of an Ed25519 public key. */
export function rawKeyOf(key: KeyObject): Buffer {
    return Buffer.from(key.export({ type: 'spki', format: 'der' }).subarray(ED25519_SPKI_HEAD.length));
}

/** 32 bytes of canonical base64url, else undefined. */
export function parseKey(text: unknown): Buffer | undefined {
    if (typeof text !== 'string') return undefined;
    const raw = Buffer.from(text, 'base64url');
    return raw.length === KEY_BYTES && raw.toString('base64url') === text ? raw : undefined;
}

/** Names a key on one connection only: who reads along on a `ws://` address cannot follow a device by it. */
export function keyHint(rawKey: Uint8Array, nonce: string): string {
    return createHash('sha256').update(Buffer.from(nonce, 'hex')).update(rawKey).digest('hex');
}

/** What a join signs. All parts but the last two have a fixed length, so no two joins read the same. */
function joinBytes(nonce: string, { room, side, mode }: JoinRequest): Buffer {
    return Buffer.from(`gjsify-relay join 1|${nonce}|${room}|${side}|${mode}`);
}

export function signJoin(privateKey: KeyObject, nonce: string, request: JoinRequest): SignedJoin {
    const { room, side, mode } = request;
    const key = keyHint(rawKeyOf(createPublicKey(privateKey)), nonce);
    return { key, room, side, mode, sig: sign(null, joinBytes(nonce, request), privateKey).toString('base64url') };
}

export function isJoinSigned(rawKey: Uint8Array, nonce: string, join: SignedJoin): boolean {
    const der = Buffer.concat([ED25519_SPKI_HEAD, rawKey]);
    const key = createPublicKey({ key: der, type: 'spki', format: 'der' });
    return verify(null, joinBytes(nonce, join), key, Buffer.from(join.sig, 'base64url'));
}

/** What the relay keeps of an enrolment code: enough to check the MAC below. */
export function codeDigest(code: string): Buffer {
    return createHash('sha256').update('gjsify-relay code 1|').update(normalizeCode(code)).digest();
}

/** Upper case without separators; what a person mistypes for a digit becomes the digit. */
export function normalizeCode(code: string): string {
    return code
        .toUpperCase()
        .replace(/[^0-9A-Z]/g, '')
        .replace(/O/g, '0')
        .replace(/[IL]/g, '1');
}

/** Binds the key to the code without sending the code, which a `ws://` address would show to others. */
function enrolMac(digest: Uint8Array, nonce: string, key: string): Buffer {
    return createHmac('sha256', digest).update(`gjsify-relay enrol 1|${nonce}|${key}`).digest();
}

export function makeEnrolment(code: string, nonce: string, rawKey: Uint8Array): Enrolment {
    const key = Buffer.from(rawKey).toString('base64url');
    return { key, mac: enrolMac(codeDigest(code), nonce, key).toString('hex') };
}

export function isEnrolmentFor(digest: Uint8Array, nonce: string, { key, mac }: Enrolment): boolean {
    return timingSafeEqual(enrolMac(digest, nonce, key), Buffer.from(mac, 'hex'));
}

/** A message's fields, or undefined when it is no JSON object. */
export function parseMessage(text: string): Record<string, unknown> | undefined {
    try {
        const value: unknown = JSON.parse(text);
        return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;
    } catch {
        return undefined;
    }
}

export function parseHello({ t, v, nonce, beat }: Record<string, unknown>): Hello | undefined {
    if (t !== 'hello' || v !== RELAY_VERSION || typeof nonce !== 'string' || !HEX32.test(nonce)) return undefined;
    return typeof beat === 'number' && beat > 0 ? { nonce, beat } : undefined;
}

export function parseJoin({ t, key, room, side, mode, sig }: Record<string, unknown>): SignedJoin | undefined {
    if (t !== 'join' || typeof key !== 'string' || typeof room !== 'string' || typeof sig !== 'string')
        return undefined;
    if (!HEX32.test(key) || !HEX32.test(room) || !/^[\w-]{86}$/.test(sig)) return undefined;
    if ((side !== 'lower' && side !== 'higher') || (mode !== 'wait' && mode !== 'dial')) return undefined;
    return { key, room, side, mode, sig };
}

export function parseEnrolment({ t, key, mac }: Record<string, unknown>): Enrolment | undefined {
    if (t !== 'enrol' || typeof mac !== 'string' || !HEX32.test(mac) || !parseKey(key)) return undefined;
    return { key: key as string, mac };
}
