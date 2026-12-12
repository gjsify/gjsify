import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { normalizeFingerprint } from './certificate.js';

export const PAIRING_URI_SCHEME = 'gjsify-peer';
export const PAIRING_VERSION = 1;
/** A pairing secret is valid for five minutes. */
export const PAIRING_TTL_MS = 5 * 60 * 1000;
/** Three failed attempts burn the secret. */
export const PAIRING_MAX_ATTEMPTS = 3;
const SECRET_BYTES = 16;

const LABEL_MAC1 = 'gjsify-peer pair 1';
const LABEL_MAC2 = 'gjsify-peer pair 2';

export class PairingError extends Error {
    override name = 'PairingError';
}

/** What the QR code (or copyable string) carries. */
export interface PairingPayload {
    app: string;
    /** Device id of the device showing the code. */
    id: string;
    /** Certificate fingerprint of the device showing the code, lower-case hex. */
    fingerprint: string;
    /** Single-use 128-bit secret. Never crosses the wire. */
    secret: Uint8Array;
    /** Display name of the device showing the code. */
    name: string;
    /** Candidate `host:port` addresses. */
    addresses: string[];
}

const enc = (value: string) => new TextEncoder().encode(value);

function toBase64Url(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64url');
}

function fromBase64Url(text: string): Uint8Array {
    return new Uint8Array(Buffer.from(text, 'base64url'));
}

function fingerprintBytes(fingerprint: string): Uint8Array {
    const hex = normalizeFingerprint(fingerprint);
    if (!/^[0-9a-f]{64}$/.test(hex)) throw new PairingError('fingerprint must be 32 bytes of hex');
    return new Uint8Array(Buffer.from(hex, 'hex'));
}

/** `gjsify-peer:1?app=…&id=…&fp=…&s=…&n=…&a=host:port,…` */
export function formatPairingUri(payload: PairingPayload): string {
    if (payload.secret.length !== SECRET_BYTES) throw new PairingError('secret must be 128 bits');
    const q = (value: string) => encodeURIComponent(value);
    const params = [
        `app=${q(payload.app)}`,
        `id=${q(payload.id)}`,
        `fp=${normalizeFingerprint(payload.fingerprint)}`,
        `s=${toBase64Url(payload.secret)}`,
        `n=${q(payload.name)}`,
        `a=${payload.addresses.map(q).join(',')}`,
    ];
    return `${PAIRING_URI_SCHEME}:${PAIRING_VERSION}?${params.join('&')}`;
}

/** Parse a pairing URI. Throws {@link PairingError} on anything malformed or of another version. */
export function parsePairingUri(uri: string): PairingPayload {
    const prefix = `${PAIRING_URI_SCHEME}:`;
    if (!uri.startsWith(prefix)) throw new PairingError('not a gjsify-peer URI');
    const [head, query, ...extra] = uri.slice(prefix.length).split('?');
    if (extra.length > 0 || query === undefined) throw new PairingError('malformed gjsify-peer URI');
    if (head !== String(PAIRING_VERSION)) throw new PairingError(`unsupported pairing version: ${head}`);

    const fields = new Map<string, string>();
    for (const pair of query.split('&')) {
        const eq = pair.indexOf('=');
        if (eq < 1) throw new PairingError('malformed query parameter');
        const key = pair.slice(0, eq);
        if (fields.has(key)) throw new PairingError(`duplicate parameter: ${key}`);
        fields.set(key, pair.slice(eq + 1));
    }
    const field = (key: string): string => {
        const value = fields.get(key);
        if (value === undefined) throw new PairingError(`missing parameter: ${key}`);
        return value;
    };
    const decode = (key: string): string => decodeText(field(key), key);

    const app = decode('app');
    const id = decode('id');
    const name = decode('n');
    const fingerprint = field('fp').toLowerCase();
    if (!app) throw new PairingError('empty app id');
    if (!/^[a-z2-7]{26}$/.test(id)) throw new PairingError('malformed device id');
    if (!/^[0-9a-f]{64}$/.test(fingerprint)) throw new PairingError('malformed fingerprint');
    const secretText = field('s');
    const secret = fromBase64Url(secretText);
    if (secret.length !== SECRET_BYTES || toBase64Url(secret) !== secretText)
        throw new PairingError('malformed secret');
    const addressText = fields.get('a') ?? '';
    const addresses = addressText === '' ? [] : addressText.split(',').map((a) => decodeText(a, 'a'));
    return { app, id, fingerprint, secret, name, addresses };
}

function decodeText(value: string, key: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        throw new PairingError(`malformed parameter: ${key}`);
    }
}

/** Fresh single-use 128-bit pairing secret. */
export function generatePairingSecret(): Uint8Array {
    return new Uint8Array(randomBytes(SECRET_BYTES));
}

function mac(
    secret: Uint8Array,
    label: string,
    app: string,
    shower: string,
    scanner: string,
    name?: string,
): Uint8Array {
    const h = createHmac('sha256', secret);
    h.update(enc(label));
    h.update(enc(app));
    h.update(fingerprintBytes(shower));
    h.update(fingerprintBytes(scanner));
    if (name !== undefined) h.update(enc(name));
    return new Uint8Array(h.digest());
}

/** `HMAC-SHA256(s, "gjsify-peer pair 1" ‖ app ‖ fp_shower ‖ fp_scanner)`. */
export function pairMac1(
    secret: Uint8Array,
    app: string,
    showerFingerprint: string,
    scannerFingerprint: string,
): Uint8Array {
    return mac(secret, LABEL_MAC1, app, showerFingerprint, scannerFingerprint);
}

/** `HMAC-SHA256(s, "gjsify-peer pair 2" ‖ app ‖ fp_shower ‖ fp_scanner ‖ shower name)`. */
export function pairMac2(
    secret: Uint8Array,
    app: string,
    showerFingerprint: string,
    scannerFingerprint: string,
    showerName: string,
): Uint8Array {
    return mac(secret, LABEL_MAC2, app, showerFingerprint, scannerFingerprint, showerName);
}

/** Constant-time equality; false on a length mismatch. */
export function macEquals(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && timingSafeEqual(a, b);
}

/** Scanner side: the `pair` message for a scanned code. */
export interface PairRequest {
    name: string;
    mac1: string;
}

/** Shower side: the answer to a valid `pair`. */
export interface PairReply {
    name: string;
    mac2: string;
}

/** Scanner: build the `pair` message. `ownFingerprint` is this device's own certificate fingerprint. */
export function createPairRequest(payload: PairingPayload, ownFingerprint: string, ownName: string): PairRequest {
    return {
        name: ownName,
        mac1: toBase64Url(pairMac1(payload.secret, payload.app, payload.fingerprint, ownFingerprint)),
    };
}

/** Scanner: check the shower's answer against the code that was scanned. */
export function verifyPairReply(payload: PairingPayload, ownFingerprint: string, reply: PairReply): boolean {
    const expected = pairMac2(payload.secret, payload.app, payload.fingerprint, ownFingerprint, reply.name);
    return macEquals(expected, fromBase64Url(reply.mac2));
}

export type PairingState = 'open' | 'paired' | 'burned' | 'expired';

export type PairingRefusal = 'expired' | 'burned' | 'used' | 'bad-mac';

export type PairingOutcome =
    | { ok: true; reply: PairReply; scanner: { name: string; fingerprint: string } }
    | { ok: false; reason: PairingRefusal };

export interface PairingSessionOptions {
    app: string;
    /** This device (the shower). */
    deviceId: string;
    fingerprint: string;
    name: string;
    addresses: string[];
    ttlMs?: number;
    maxAttempts?: number;
    /** Clock in ms, for tests. */
    now?: () => number;
    /** Secret override, for tests. */
    secret?: Uint8Array;
}

/**
 * One open pairing on the device showing the code: a single-use secret that lives five minutes and
 * is burned by three failed attempts. A device that is not in an open session is never paired.
 */
export class PairingSession {
    readonly #options: PairingSessionOptions;
    readonly #secret: Uint8Array;
    readonly #expiresAt: number;
    readonly #now: () => number;
    #attempts = 0;
    #used = false;

    constructor(options: PairingSessionOptions) {
        this.#options = options;
        this.#secret = options.secret ?? generatePairingSecret();
        this.#now = options.now ?? Date.now;
        this.#expiresAt = this.#now() + (options.ttlMs ?? PAIRING_TTL_MS);
    }

    get payload(): PairingPayload {
        const { app, deviceId, fingerprint, name, addresses } = this.#options;
        return {
            app,
            id: deviceId,
            fingerprint: normalizeFingerprint(fingerprint),
            secret: this.#secret,
            name,
            addresses,
        };
    }

    get uri(): string {
        return formatPairingUri(this.payload);
    }

    get state(): PairingState {
        if (this.#used) return 'paired';
        if (this.#attempts >= (this.#options.maxAttempts ?? PAIRING_MAX_ATTEMPTS)) return 'burned';
        if (this.#now() >= this.#expiresAt) return 'expired';
        return 'open';
    }

    /**
     * Check a scanner's `pair` message. `scannerFingerprint` is the one observed in the TLS
     * handshake, never one the scanner claims. A wrong MAC counts as an attempt; success uses the
     * secret up.
     */
    accept(scannerFingerprint: string, request: PairRequest): PairingOutcome {
        const state = this.state;
        if (state === 'paired') return { ok: false, reason: 'used' };
        if (state !== 'open') return { ok: false, reason: state };

        const { app, fingerprint, name } = this.#options;
        const expected = pairMac1(this.#secret, app, fingerprint, scannerFingerprint);
        if (!macEquals(expected, fromBase64Url(request.mac1))) {
            this.#attempts++;
            return { ok: false, reason: 'bad-mac' };
        }
        this.#used = true;
        return {
            ok: true,
            reply: { name, mac2: toBase64Url(pairMac2(this.#secret, app, fingerprint, scannerFingerprint, name)) },
            scanner: { name: request.name, fingerprint: normalizeFingerprint(scannerFingerprint) },
        };
    }
}
