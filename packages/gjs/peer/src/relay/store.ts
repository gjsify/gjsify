import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { writePrivate } from '../private-file.js';
import { codeDigest, isEnrolmentFor, isJoinSigned, keyHint, parseKey } from '../relay-protocol.js';
import type { Enrolment, SignedJoin } from '../relay-protocol.js';

/** How long an enrolment code works. */
export const CODE_TTL_MS = 15 * 60_000;
/** Crockford's base32: no letter that reads like a digit. */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 80 bits: not guessed within its lifetime, not even offline from a stolen digest. */
const CODE_LENGTH = 16;
const ENTRY_FILE = /^([0-9a-f]{8})\.json$/;

export interface RelayDevice {
    id: string;
    /** What the relay's operator called it. */
    name: string;
    /** Epoch ms. */
    addedAt: number;
}

export interface PendingCode {
    id: string;
    name: string;
    /** Epoch ms. */
    expiresAt: number;
}

type StoredDevice = RelayDevice & { key: Buffer };
type StoredCode = PendingCode & { digest: Buffer };

function isMissing(error: unknown): boolean {
    return (error as { code?: string } | null)?.code === 'ENOENT';
}

/** Delete a file; false when somebody else was faster. */
function remove(path: string): boolean {
    try {
        unlinkSync(path);
        return true;
    } catch (error) {
        if (isMissing(error)) return false;
        throw error;
    }
}

/**
 * Who may use the relay: one `0600` file per device with its PUBLIC key, and one per open enrolment
 * code with a digest of it. A copy of the directory opens nothing once its codes expired.
 *
 * One file each, because the running relay and its commands are separate processes: adding, enrolling
 * and revoking are each a single creation or deletion, so none can undo another. Files never change.
 */
export class RelayStore {
    readonly #devicesDir: string;
    readonly #codesDir: string;
    #devices = new Map<string, StoredDevice>();
    readonly #revokeListeners = new Set<(id: string) => void>();

    constructor(directory: string) {
        this.#devicesDir = join(directory, 'devices');
        this.#codesDir = join(directory, 'codes');
        for (const dir of [this.#devicesDir, this.#codesDir]) {
            mkdirSync(dir, { recursive: true, mode: 0o700 });
            chmodSync(dir, 0o700);
        }
        this.reload();
    }

    devices(): RelayDevice[] {
        return [...this.#devices.values()]
            .map(({ id, name, addedAt }) => ({ id, name, addedAt }))
            .sort((a, b) => a.addedAt - b.addedAt);
    }

    codes(now = Date.now()): PendingCode[] {
        return this.#openCodes(now).map(({ id, name, expiresAt }) => ({ id, name, expiresAt }));
    }

    /** Make a code with which one device can enrol. It is shown now and never again. */
    addCode(name: string, now = Date.now()): PendingCode & { code: string } {
        const letters = Array.from(randomBytes(CODE_LENGTH), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]);
        const code = (letters.join('').match(/.{4}/g) as string[]).join('-');
        const pending = { id: randomBytes(4).toString('hex'), name, expiresAt: now + CODE_TTL_MS };
        this.#write(this.#codesDir, pending.id, { ...pending, digest: codeDigest(code).toString('hex') });
        return { ...pending, code };
    }

    /** Take a device's public key in exchange for its code. Undefined when no open code fits. */
    enrol(nonce: string, enrolment: Enrolment, now = Date.now()): RelayDevice | undefined {
        const code = this.#openCodes(now).find(({ digest }) => isEnrolmentFor(digest, nonce, enrolment));
        // Deleting the code is what claims it.
        if (!code || !remove(this.#pathOf(this.#codesDir, code.id))) return undefined;
        const device = { id: code.id, name: code.name, addedAt: now };
        this.#write(this.#devicesDir, device.id, { ...device, key: enrolment.key });
        this.reload();
        // One key, one entry: revoking a device must not leave a second one behind.
        for (const { id, key } of this.#devices.values())
            if (id !== device.id && key.toString('base64url') === enrolment.key) this.revoke(id);
        return device;
    }

    /** Remove a device or an open code. A running relay drops the device's connections. */
    revoke(id: string): boolean {
        const isKnown = ENTRY_FILE.test(`${id}.json`);
        const isGone = isKnown && [this.#devicesDir, this.#codesDir].map((dir) => remove(this.#pathOf(dir, id)));
        this.reload();
        return Array.isArray(isGone) && isGone.includes(true);
    }

    /** The device that signed a join. */
    match(nonce: string, request: SignedJoin): string | undefined {
        const device = [...this.#devices.values()].find(({ key }) => keyHint(key, nonce) === request.key);
        return device && isJoinSigned(device.key, nonce, request) ? device.id : undefined;
    }

    /**
     * Take over what another process added or revoked. When the directory cannot be read, or one
     * entry cannot, everything else stays as it was and the error is thrown.
     */
    reload(): void {
        const ids = this.#ids(this.#devicesDir);
        for (const id of this.#devices.keys()) {
            if (ids.includes(id)) continue;
            this.#devices.delete(id);
            for (const listener of this.#revokeListeners) listener(id);
        }
        let failure: unknown;
        for (const id of ids) {
            if (this.#devices.has(id)) continue;
            try {
                const { name, addedAt, key } = this.#read(this.#devicesDir, id);
                const raw = parseKey(key);
                if (!raw) throw new Error(`relay device ${id}: malformed file`);
                this.#devices.set(id, { id, name: String(name), addedAt: Number(addedAt) || 0, key: raw });
            } catch (error) {
                if (!isMissing(error)) failure = error;
            }
        }
        if (failure) throw failure as Error;
    }

    /** Called with the id of every device that is revoked. Returns an unsubscribe function. */
    onRevoke(listener: (id: string) => void): () => void {
        this.#revokeListeners.add(listener);
        return () => this.#revokeListeners.delete(listener);
    }

    #openCodes(now: number): StoredCode[] {
        const open: StoredCode[] = [];
        for (const id of this.#ids(this.#codesDir)) {
            try {
                const { name, expiresAt, digest } = this.#read(this.#codesDir, id);
                if (Number(expiresAt) > now && typeof digest === 'string')
                    open.push({
                        id,
                        name: String(name),
                        expiresAt: Number(expiresAt),
                        digest: Buffer.from(digest, 'hex'),
                    });
                else remove(this.#pathOf(this.#codesDir, id));
            } catch (error) {
                if (!isMissing(error)) throw error;
            }
        }
        return open;
    }

    #ids(dir: string): string[] {
        return readdirSync(dir).flatMap((file) => ENTRY_FILE.exec(file)?.[1] ?? []);
    }

    #pathOf(dir: string, id: string): string {
        return join(dir, `${id}.json`);
    }

    #read(dir: string, id: string): Record<string, unknown> {
        return JSON.parse(readFileSync(this.#pathOf(dir, id), 'utf8')) as Record<string, unknown>;
    }

    #write(dir: string, id: string, entry: object): void {
        writePrivate(this.#pathOf(dir, id), `${JSON.stringify(entry)}\n`);
    }
}
