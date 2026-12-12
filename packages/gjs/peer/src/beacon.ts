import { Buffer } from 'node:buffer';
import { createPublicKey, randomBytes, verify } from 'node:crypto';
import { createSocket } from 'node:dgram';
import type { Socket } from 'node:dgram';
import { EventEmitter } from 'node:events';
import { networkInterfaces } from 'node:os';
import type { Device, DeviceList } from './devices.js';
import type { DeviceIdentity } from './identity.js';
import { signWithIdentity } from './identity.js';

export const BEACON_PORT = 47616;
export const BEACON_VERSION = 1;
export const BEACON_INTERVAL_MS = 5000;
/** A beacon older (or further ahead) than this is dropped. */
export const BEACON_WINDOW_MS = 30_000;
export const IPV6_ALL_NODES = 'ff02::1';
const MAX_NONCES = 4096;
const MAX_DATAGRAM = 512;

/** SPKI prefix of an Ed25519 key, followed by the 32 raw bytes. */
const ED25519_SPKI = Buffer.from('302a300506032b6570032100', 'hex');

interface WireBeacon {
    v: number;
    port: number;
    ts: number;
    nonce: string;
    sig: string;
}

/**
 * The signed bytes. The app id is part of them but not of the datagram: a receiver of another app
 * cannot verify it, and nothing on the wire names the app or the device.
 */
function signedBytes(app: string, port: number, ts: number, nonce: string): Uint8Array {
    return new TextEncoder().encode(`gjsify-peer beacon ${BEACON_VERSION}|${app}|${port}|${ts}|${nonce}`);
}

/** `{ v, port, ts, nonce, sig }`, `sig` = Ed25519 over the rest. No device id in the clear. */
export function encodeBeacon(
    identity: DeviceIdentity,
    app: string,
    port: number,
    now = Date.now(),
    nonce?: Uint8Array,
): Uint8Array {
    const n = Buffer.from(nonce ?? randomBytes(16)).toString('base64url');
    const sig = Buffer.from(signWithIdentity(identity, signedBytes(app, port, now, n))).toString('base64url');
    const wire: WireBeacon = { v: BEACON_VERSION, port, ts: now, nonce: n, sig };
    return new TextEncoder().encode(JSON.stringify(wire));
}

/** Remembers nonces for twice the window, so a replayed datagram is seen once only. */
export class NonceCache {
    readonly #seen = new Map<string, number>();

    constructor(
        private readonly ttlMs = BEACON_WINDOW_MS * 2,
        private readonly max = MAX_NONCES,
    ) {}

    /** True when `nonce` is new (and is now remembered). */
    add(nonce: string, now: number): boolean {
        for (const [key, expires] of this.#seen) {
            if (expires > now) break; // insertion order is expiry order
            this.#seen.delete(key);
        }
        if (this.#seen.has(nonce)) return false;
        if (this.#seen.size >= this.max) this.#seen.delete(this.#seen.keys().next().value as string);
        this.#seen.set(nonce, now + this.ttlMs);
        return true;
    }

    get size(): number {
        return this.#seen.size;
    }
}

export interface VerifiedBeacon {
    device: Device;
    /** The port the device listens on. */
    port: number;
}

function publicKeyOf(device: Device) {
    const raw = Buffer.from(device.publicKey, 'base64url');
    if (raw.length !== 32) return undefined;
    return createPublicKey({ key: Buffer.concat([ED25519_SPKI, raw]), format: 'der', type: 'spki' });
}

/**
 * Check a datagram against every paired key. Unknown senders, revoked devices, stale or future
 * timestamps and repeated nonces all come back `undefined` and are never answered.
 */
export function verifyBeacon(
    datagram: Uint8Array,
    app: string,
    devices: DeviceList,
    cache: NonceCache,
    now = Date.now(),
): VerifiedBeacon | undefined {
    if (datagram.length > MAX_DATAGRAM) return undefined;
    let wire: WireBeacon;
    try {
        wire = JSON.parse(new TextDecoder().decode(datagram)) as WireBeacon;
    } catch {
        return undefined;
    }
    if (typeof wire !== 'object' || wire === null || wire.v !== BEACON_VERSION) return undefined;
    const { port, ts, nonce, sig } = wire;
    if (!Number.isInteger(port) || port < 1 || port > 65535) return undefined;
    if (typeof ts !== 'number' || Math.abs(now - ts) > BEACON_WINDOW_MS) return undefined;
    if (typeof nonce !== 'string' || typeof sig !== 'string') return undefined;
    const signature = Buffer.from(sig, 'base64url');
    const bytes = signedBytes(app, port, ts, nonce);
    for (const device of devices.list()) {
        if (device.revokedAt !== undefined) continue;
        const key = publicKeyOf(device);
        if (!key || !verify(null, bytes, key, signature)) continue;
        // Only a verified beacon may take a place in the cache, or junk would flush real nonces.
        if (!cache.add(nonce, now)) return undefined;
        return { device, port };
    }
    return undefined;
}

export interface BeaconOptions {
    identity: DeviceIdentity;
    app: string;
    devices: DeviceList;
    /** The port of this device's channel listener. */
    port: () => number;
    /** UDP port to listen and send on. Default 47616. */
    beaconPort?: number;
    /** UDP port to send to. Default `beaconPort`. For tests. */
    sendPort?: number;
    intervalMs?: number;
    /** Destinations (`host`), replacing broadcast and the IPv6 all-nodes group. For tests. */
    targets?: string[];
    /** Bind address of the IPv4 listener. Default `0.0.0.0`. */
    bindAddress?: string;
    /** Skip the IPv6 socket. */
    ipv4Only?: boolean;
    now?: () => number;
}

/** Directed broadcast address of every up IPv4 interface, plus the limited broadcast. */
export function broadcastTargets(): string[] {
    const out = new Set<string>(['255.255.255.255']);
    for (const infos of Object.values(networkInterfaces())) {
        for (const info of infos ?? []) {
            if (info.internal || info.family !== 'IPv4' || !info.netmask) continue;
            const ip = info.address.split('.').map(Number);
            const mask = info.netmask.split('.').map(Number);
            out.add(ip.map((octet, i) => (octet | (~mask[i] & 0xff)) & 0xff).join('.'));
        }
    }
    return [...out];
}

/** The IPv6 all-nodes group, once per interface that has a link-local address. */
export function allNodesTargets(): string[] {
    const out: string[] = [];
    for (const [name, infos] of Object.entries(networkInterfaces())) {
        if ((infos ?? []).some((i) => !i.internal && i.family === 'IPv6' && i.address.startsWith('fe80:'))) {
            out.push(`${IPV6_ALL_NODES}%${name}`);
        }
    }
    return out;
}

/**
 * Announces this device and listens for the paired ones. Events: `discovered` (device, address as
 * `host:port`), `error` (Error; a failed send to one target never stops the rest).
 */
export class BeaconService extends EventEmitter {
    readonly #options: BeaconOptions;
    readonly #cache = new NonceCache();
    readonly #sockets: Array<{ type: 'udp4' | 'udp6'; socket: Socket }> = [];
    #timer: ReturnType<typeof setInterval> | undefined;

    constructor(options: BeaconOptions) {
        super();
        this.#options = options;
    }

    get #now(): number {
        return (this.#options.now ?? Date.now)();
    }

    async start(): Promise<void> {
        const {
            beaconPort = BEACON_PORT,
            intervalMs = BEACON_INTERVAL_MS,
            bindAddress = '0.0.0.0',
            ipv4Only,
        } = this.#options;
        await this.#listen('udp4', beaconPort, bindAddress, true);
        if (!ipv4Only) await this.#listen('udp6', beaconPort, '::', false).catch(() => undefined);
        this.announce();
        this.#timer = setInterval(() => this.announce(), intervalMs);
        this.#timer.unref?.();
    }

    stop(): void {
        if (this.#timer) clearInterval(this.#timer);
        this.#timer = undefined;
        for (const { socket } of this.#sockets.splice(0)) {
            try {
                socket.close();
            } catch {
                /* already closed */
            }
        }
    }

    /** Send one beacon now: at start, every interval and on a network change. */
    announce(): void {
        const { identity, app, port, beaconPort = BEACON_PORT, sendPort = beaconPort, targets } = this.#options;
        const datagram = encodeBeacon(identity, app, port(), this.#now);
        const v4 = this.#sockets.find((s) => s.type === 'udp4')?.socket;
        const v6 = this.#sockets.find((s) => s.type === 'udp6')?.socket;
        const destinations = targets ?? [...broadcastTargets(), ...allNodesTargets()];
        for (const host of destinations) {
            const socket = host.includes(':') ? v6 : v4;
            socket?.send(datagram, sendPort, host, (error) => {
                if (error) this.emit('error', error);
            });
        }
    }

    #listen(type: 'udp4' | 'udp6', port: number, address: string, required: boolean): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            const socket = createSocket({ type, reuseAddr: true });
            socket.on('error', (error) => {
                if (required) reject(error);
                else resolve();
            });
            socket.on('message', (datagram, info) => this.#onDatagram(datagram, info.address, info.family));
            socket.bind(port, address, () => {
                try {
                    socket.setBroadcast(true);
                } catch {
                    /* IPv6 has no broadcast flag */
                }
                this.#sockets.push({ type, socket });
                resolve();
            });
        });
    }

    #onDatagram(datagram: Uint8Array, address: string, family: string): void {
        const verified = verifyBeacon(datagram, this.#options.app, this.#options.devices, this.#cache, this.#now);
        if (!verified || verified.device.id === this.#options.identity.deviceId) return;
        const host = family === 'IPv6' || address.includes(':') ? `[${address.replace(/%.*$/, '')}]` : address;
        this.emit('discovered', verified.device, `${host}:${verified.port}`);
    }
}
