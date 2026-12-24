import { randomBytes } from 'node:crypto';
import { readPrivate, writePrivate } from './private-file.js';
import { RELAY_KEY_BYTES, formatRelayKey, isJoinMac, parseRelayKey } from './relay-protocol.js';
import type { JoinRequest } from './relay-protocol.js';

const FILE_VERSION = 1;

/** One device's access to the relay, without the key itself. */
export interface RelayKeyEntry {
    id: string;
    name: string;
    /** Epoch ms. */
    createdAt: number;
}

interface StoredKey extends RelayKeyEntry {
    key: string;
}

function parseFile(text: string): StoredKey[] {
    const file = JSON.parse(text) as { version?: unknown; keys?: unknown };
    if (file?.version !== FILE_VERSION || !Array.isArray(file.keys)) throw new Error('relay keys: unsupported file');
    return file.keys.map((raw: Partial<StoredKey> | null) => {
        if (typeof raw?.id !== 'string' || typeof raw.name !== 'string' || typeof raw.key !== 'string')
            throw new Error('relay keys: malformed entry');
        parseRelayKey(raw.key);
        return { id: raw.id, name: raw.name, createdAt: Number(raw.createdAt) || 0, key: raw.key };
    });
}

/**
 * The relay's access keys, one per device, in a `0600` file (in memory without a path). The relay
 * must hold the keys themselves: it recomputes the device's HMAC.
 */
export class RelayKeys {
    #keys: StoredKey[] = [];
    readonly #revokeListeners = new Set<(id: string) => void>();

    constructor(private readonly path?: string) {
        this.reload();
    }

    list(): RelayKeyEntry[] {
        return this.#keys.map(({ id, name, createdAt }) => ({ id, name, createdAt }));
    }

    /** Generate a key for one device. The text is what the person enters there; it is not shown again. */
    create(name: string, now = Date.now()): RelayKeyEntry & { key: string } {
        this.reload();
        const id = randomBytes(4).toString('hex');
        const entry = { id, name, createdAt: now, key: formatRelayKey(randomBytes(RELAY_KEY_BYTES)) };
        this.#keys.push(entry);
        this.#save();
        return { ...entry };
    }

    /** Remove one device's key; a running relay drops its connections. False when there is no such key. */
    revoke(id: string): boolean {
        this.reload();
        if (!this.#keys.some((entry) => entry.id === id)) return false;
        this.#replace(this.#keys.filter((entry) => entry.id !== id));
        this.#save();
        return true;
    }

    /** Take over what another process wrote. Throws on a malformed file and keeps the keys it had. */
    reload(): void {
        if (this.path === undefined) return;
        const text = readPrivate(this.path);
        this.#replace(text === undefined ? [] : parseFile(text));
    }

    /** Called with the id of every key that stops being valid. Returns an unsubscribe function. */
    onRevoke(listener: (id: string) => void): () => void {
        this.#revokeListeners.add(listener);
        return () => this.#revokeListeners.delete(listener);
    }

    /** The id of the key a join request was made with. */
    match(nonce: string, request: JoinRequest, mac: string): string | undefined {
        return this.#keys.find((entry) => isJoinMac(parseRelayKey(entry.key), nonce, request, mac))?.id;
    }

    #replace(keys: StoredKey[]): void {
        const gone = this.#keys.filter((old) => !keys.some((entry) => entry.id === old.id && entry.key === old.key));
        this.#keys = keys;
        for (const { id } of gone) for (const listener of this.#revokeListeners) listener(id);
    }

    #save(): void {
        if (this.path === undefined) return;
        writePrivate(this.path, JSON.stringify({ version: FILE_VERSION, keys: this.#keys }, null, 2) + '\n');
    }
}
