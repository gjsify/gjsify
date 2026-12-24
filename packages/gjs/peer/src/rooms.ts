import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { readPrivate, writePrivate } from './private-file.js';

const FILE_VERSION = 1;
export const ROOM_SECRET_BYTES = 32;

/** Decode a room secret; undefined for anything but 32 bytes of canonical base64url. */
export function parseRoomSecret(text: unknown): Uint8Array | undefined {
    if (typeof text !== 'string') return undefined;
    const bytes = Buffer.from(text, 'base64url');
    return bytes.length === ROOM_SECRET_BYTES && bytes.toString('base64url') === text
        ? new Uint8Array(bytes)
        : undefined;
}

/**
 * The secret each paired device shares with this one, from which both derive the relay room of the
 * day. Kept in a `0600` file (in memory without a path), never in the device list.
 */
export class RoomSecrets {
    #secrets: Map<string, string>;

    constructor(private readonly path?: string) {
        this.#secrets = this.#read();
    }

    get(deviceId: string): Uint8Array | undefined {
        return parseRoomSecret(this.#secrets.get(deviceId));
    }

    /** The secret shared with a device, made now if there is none: the lower device id's part. */
    ensure(deviceId: string): Uint8Array {
        const known = this.get(deviceId);
        if (known) return known;
        const secret = new Uint8Array(randomBytes(ROOM_SECRET_BYTES));
        this.set(deviceId, secret);
        return secret;
    }

    set(deviceId: string, secret: Uint8Array): void {
        if (secret.length !== ROOM_SECRET_BYTES) throw new RangeError(`a room secret has ${ROOM_SECRET_BYTES} bytes`);
        this.#update((secrets) => secrets.set(deviceId, Buffer.from(secret).toString('base64url')));
    }

    delete(deviceId: string): void {
        this.#update((secrets) => secrets.delete(deviceId));
    }

    #update(change: (secrets: Map<string, string>) => void): void {
        // The file is read again: another process of the app may have written it.
        if (this.path !== undefined) this.#secrets = this.#read();
        change(this.#secrets);
        if (this.path === undefined) return;
        const file = { version: FILE_VERSION, secrets: Object.fromEntries(this.#secrets) };
        writePrivate(this.path, JSON.stringify(file, null, 2) + '\n');
    }

    #read(): Map<string, string> {
        const text = this.path === undefined ? undefined : readPrivate(this.path);
        if (text === undefined) return new Map();
        const file = JSON.parse(text) as { version?: unknown; secrets?: unknown };
        if (file?.version !== FILE_VERSION || typeof file.secrets !== 'object' || file.secrets === null)
            throw new Error('room secrets: unsupported file');
        const entries = Object.entries(file.secrets as Record<string, unknown>);
        if (!entries.every(([, secret]) => parseRoomSecret(secret))) throw new Error('room secrets: malformed secret');
        return new Map(entries as [string, string][]);
    }
}
