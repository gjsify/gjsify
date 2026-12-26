import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { fromKeyFile, generateIdentity, toKeyFile } from './identity.js';
import type { DeviceIdentity, KeyFile } from './identity.js';
import { readPrivate, writePrivate } from './private-file.js';

const FILE_VERSION = 2;
export const ROOM_SECRET_BYTES = 32;
const FINGERPRINT = /^[0-9a-f]{64}$/;

/** What this device and a paired one agreed on for meeting at a relay. */
export interface RelayRoom {
    /** Both derive the room of the day from it. */
    secret: Uint8Array;
    /** SHA-256 of the certificate the other device shows there. */
    fingerprint: string;
}

interface StoredRoom {
    secret: string;
    /** Missing until the other device answered. */
    fingerprint?: string;
}

interface RoomsFile {
    version: number;
    certificate: KeyFile;
    rooms: Record<string, StoredRoom>;
}

/** Decode a room secret; undefined for anything but 32 bytes of canonical base64url. */
export function parseRoomSecret(text: unknown): Uint8Array | undefined {
    if (typeof text !== 'string') return undefined;
    const bytes = Buffer.from(text, 'base64url');
    return bytes.length === ROOM_SECRET_BYTES && bytes.toString('base64url') === text
        ? new Uint8Array(bytes)
        : undefined;
}

export function isFingerprint(value: unknown): value is string {
    return typeof value === 'string' && FINGERPRINT.test(value);
}

/**
 * What this device needs to meet its paired devices at a relay: per device a shared secret and the
 * certificate to expect, and a certificate of its own for relayed connections only. A relay that
 * plays the other end of the TLS handshake gets to see that one, which names no device, and never the
 * identity's. Kept in a `0600` file (in memory without a path), never in the device list.
 */
export class RelayRooms {
    #file: RoomsFile;

    constructor(private readonly path?: string) {
        const known = this.#read();
        this.#file = known ?? { version: FILE_VERSION, certificate: toKeyFile(generateIdentity()), rooms: {} };
        if (!known) this.#save();
    }

    /** The key and certificate this device shows on relayed connections. */
    get certificate(): DeviceIdentity {
        return fromKeyFile(this.#file.certificate);
    }

    /** What was agreed with a device; undefined until both sides know it. */
    get(deviceId: string): RelayRoom | undefined {
        const room = this.#roomOf(deviceId);
        const secret = parseRoomSecret(room?.secret);
        return secret && room?.fingerprint ? { secret, fingerprint: room.fingerprint } : undefined;
    }

    /** The secret to offer a device, made now if there is none: the lower device id's part. */
    ensureSecret(deviceId: string): Uint8Array {
        const known = parseRoomSecret(this.#roomOf(deviceId)?.secret);
        if (known) return known;
        const secret = new Uint8Array(randomBytes(ROOM_SECRET_BYTES));
        this.#update((rooms) => (rooms[deviceId] = { secret: Buffer.from(secret).toString('base64url') }));
        return secret;
    }

    /** True when this changed something. */
    set(deviceId: string, { secret, fingerprint }: RelayRoom): boolean {
        if (secret.length !== ROOM_SECRET_BYTES) throw new RangeError(`a room secret has ${ROOM_SECRET_BYTES} bytes`);
        if (!isFingerprint(fingerprint)) throw new RangeError('a fingerprint is 64 hex digits');
        const room = { secret: Buffer.from(secret).toString('base64url'), fingerprint };
        const known = this.#roomOf(deviceId);
        if (known?.secret === room.secret && known.fingerprint === fingerprint) return false;
        this.#update((rooms) => (rooms[deviceId] = room));
        return true;
    }

    delete(deviceId: string): void {
        this.#update((rooms) => delete rooms[deviceId]);
    }

    #roomOf(deviceId: string): StoredRoom | undefined {
        return Object.hasOwn(this.#file.rooms, deviceId) ? this.#file.rooms[deviceId] : undefined;
    }

    #update(change: (rooms: Record<string, StoredRoom>) => void): void {
        // The file is read again: another process of the app may have written it.
        this.#file = this.#read() ?? this.#file;
        change(this.#file.rooms);
        this.#save();
    }

    #save(): void {
        if (this.path !== undefined) writePrivate(this.path, `${JSON.stringify(this.#file, null, 2)}\n`);
    }

    #read(): RoomsFile | undefined {
        const text = this.path === undefined ? undefined : readPrivate(this.path);
        if (text === undefined) return undefined;
        const file = JSON.parse(text) as Partial<RoomsFile> | null;
        if (
            file?.version !== FILE_VERSION ||
            typeof file.rooms !== 'object' ||
            file.rooms === null ||
            !file.certificate
        )
            throw new Error('relay rooms: unsupported file');
        for (const room of Object.values(file.rooms))
            if (!parseRoomSecret(room?.secret) || (room.fingerprint !== undefined && !isFingerprint(room.fingerprint)))
                throw new Error('relay rooms: malformed entry');
        fromKeyFile(file.certificate);
        return file as RoomsFile;
    }
}
