import { normalizeFingerprint } from './certificate.js';

const DEVICE_LIST_VERSION = 1;

/** A paired device. Rights are opaque strings the app defines. */
export interface Device {
    id: string;
    name: string;
    /** Certificate fingerprint, lower-case hex. */
    fingerprint: string;
    /** Raw Ed25519 public key, base64url. */
    publicKey: string;
    rights: string[];
    /** Epoch ms. */
    addedAt: number;
    lastSeen?: number;
    /** Known `host:port` candidates. */
    addresses: string[];
    /** Epoch ms. A revoked entry stays, so a beacon from it is recognised and ignored. */
    revokedAt?: number;
}

export type NewDevice = Pick<Device, 'id' | 'name' | 'fingerprint' | 'publicKey'> &
    Partial<Pick<Device, 'addresses' | 'rights' | 'addedAt'>>;

export type Authorization = { ok: true; device: Device } | { ok: false; reason: 'unknown' | 'revoked' };

export interface DeviceListFile {
    version: number;
    devices: Device[];
}

function isStringArray(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((v) => typeof v === 'string');
}

function parseDevice(raw: unknown): Device {
    if (typeof raw !== 'object' || raw === null) throw new Error('device list: entry is not an object');
    const d = raw as Record<string, unknown>;
    const text = (key: string): string => {
        if (typeof d[key] !== 'string' || d[key] === '') throw new Error(`device list: bad ${key}`);
        return d[key] as string;
    };
    const time = (key: string): number | undefined => {
        if (d[key] === undefined) return undefined;
        if (typeof d[key] !== 'number' || !Number.isFinite(d[key])) throw new Error(`device list: bad ${key}`);
        return d[key] as number;
    };
    if (!isStringArray(d.rights)) throw new Error('device list: bad rights');
    if (!isStringArray(d.addresses)) throw new Error('device list: bad addresses');
    const device: Device = {
        id: text('id'),
        name: typeof d.name === 'string' ? d.name : '',
        fingerprint: normalizeFingerprint(text('fingerprint')),
        publicKey: text('publicKey'),
        rights: [...d.rights],
        addedAt: time('addedAt') ?? 0,
        addresses: [...d.addresses],
    };
    const lastSeen = time('lastSeen');
    const revokedAt = time('revokedAt');
    if (lastSeen !== undefined) device.lastSeen = lastSeen;
    if (revokedAt !== undefined) device.revokedAt = revokedAt;
    return device;
}

/**
 * The paired devices of one app instance. Pure data: the package refuses a device that is unknown
 * or revoked, before the first frame; what a right means is the app's. The app persists it.
 */
export class DeviceList {
    readonly #byId = new Map<string, Device>();
    readonly #revokeListeners = new Set<(device: Device) => void>();

    constructor(devices: Device[] = []) {
        for (const device of devices) this.#byId.set(device.id, { ...device });
    }

    static fromJSON(input: string | DeviceListFile): DeviceList {
        const file = typeof input === 'string' ? (JSON.parse(input) as DeviceListFile) : input;
        if (
            typeof file !== 'object' ||
            file === null ||
            file.version !== DEVICE_LIST_VERSION ||
            !Array.isArray(file.devices)
        ) {
            throw new Error('device list: unsupported file');
        }
        return new DeviceList(file.devices.map(parseDevice));
    }

    toJSON(): DeviceListFile {
        return { version: DEVICE_LIST_VERSION, devices: this.list() };
    }

    list(): Device[] {
        return [...this.#byId.values()].map((d) => structuredClone(d));
    }

    get(id: string): Device | undefined {
        const device = this.#byId.get(id);
        return device && structuredClone(device);
    }

    /**
     * Add a device after pairing. Pairing grants no right: a re-paired device starts with none
     * unless the caller passes them explicitly, and a revoked entry is replaced.
     */
    add(input: NewDevice, now = Date.now()): Device {
        const device: Device = {
            id: input.id,
            name: input.name,
            fingerprint: normalizeFingerprint(input.fingerprint),
            publicKey: input.publicKey,
            rights: [...(input.rights ?? [])],
            addedAt: input.addedAt ?? now,
            addresses: [...(input.addresses ?? [])],
        };
        this.#byId.set(device.id, device);
        return structuredClone(device);
    }

    /** The one gate before the first frame: known and not revoked, by observed certificate fingerprint. */
    authorize(fingerprint: string): Authorization {
        const wanted = normalizeFingerprint(fingerprint);
        for (const device of this.#byId.values()) {
            if (device.fingerprint !== wanted) continue;
            if (device.revokedAt !== undefined) return { ok: false, reason: 'revoked' };
            return { ok: true, device: structuredClone(device) };
        }
        return { ok: false, reason: 'unknown' };
    }

    /** Replace a device's rights. Never called by the package itself. */
    setRights(id: string, rights: string[]): Device {
        const device = this.#require(id);
        device.rights = [...rights];
        return structuredClone(device);
    }

    hasRight(id: string, right: string): boolean {
        const device = this.#byId.get(id);
        return device !== undefined && device.revokedAt === undefined && device.rights.includes(right);
    }

    /** Record a sighting: `lastSeen`, and `address` moved to the front of the candidates. */
    touch(id: string, now = Date.now(), address?: string): void {
        const device = this.#require(id);
        device.lastSeen = now;
        if (address !== undefined) device.addresses = [address, ...device.addresses.filter((a) => a !== address)];
    }

    /** Add a manual address (`host:port`: an IP, a host name, a VPN address). Kept as a candidate until removed. */
    addAddress(id: string, address: string): Device {
        const device = this.#require(id);
        if (!device.addresses.includes(address)) device.addresses.push(address);
        return structuredClone(device);
    }

    removeAddress(id: string, address: string): Device {
        const device = this.#require(id);
        device.addresses = device.addresses.filter((a) => a !== address);
        return structuredClone(device);
    }

    /** Keep the entry, mark it revoked and tell listeners (the channel closes). Idempotent. */
    revoke(id: string, now = Date.now()): Device {
        const device = this.#require(id);
        if (device.revokedAt === undefined) {
            device.revokedAt = now;
            for (const listener of this.#revokeListeners) listener(structuredClone(device));
        }
        return structuredClone(device);
    }

    /** Called with a copy of the device each time one is revoked. Returns an unsubscribe function. */
    onRevoke(listener: (device: Device) => void): () => void {
        this.#revokeListeners.add(listener);
        return () => this.#revokeListeners.delete(listener);
    }

    #require(id: string): Device {
        const device = this.#byId.get(id);
        if (!device) throw new Error(`unknown device: ${id}`);
        return device;
    }
}
