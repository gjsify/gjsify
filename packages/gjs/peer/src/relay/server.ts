import { EventEmitter } from 'node:events';
import { createServer } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import {
    DEFAULT_RELAY_PORT,
    MAX_CONTROL_BYTES,
    RELAY_VERSION,
    newNonce,
    oppositeSide,
    parseEnrolment,
    parseJoin,
    parseMessage,
} from '../relay-protocol.js';
import type { JoinRequest, RelayRefusal } from '../relay-protocol.js';
import { WsConnection } from '../websocket.js';
import { STREAM_MESSAGE_BYTES } from '../ws-stream.js';
import { addressGroup, clientAddress, networkMatcher } from './address.js';
import type { RelayStore } from './store.js';

/** Defaults for one person's devices; all together they stay below a process's usual 1024 descriptors. */
export interface RelayLimits {
    /** Connections of enrolled devices, waiting or joined. */
    connections: number;
    connectionsPerKey: number;
    /** Connections that have not proved a key yet, counted apart so that strangers cannot use up `connections`. */
    pending: number;
    pendingPerAddress: number;
    waiting: number;
    waitingPerKey: number;
    /** Generous: a mobile carrier puts many devices behind one address. */
    waitingPerAddress: number;
    /** What one device may send through one connection before it has to connect again; 0 is no limit. */
    bytesPerConnection: number;
}

export const DEFAULT_RELAY_LIMITS: RelayLimits = {
    connections: 512,
    connectionsPerKey: 64,
    pending: 128,
    pendingPerAddress: 16,
    waiting: 256,
    waitingPerKey: 32,
    waitingPerAddress: 128,
    bytesPerConnection: 16 * 1024 ** 3,
};

/** Below the 60 s after which many proxies cut a silent connection; see ADR 0156 § 7. */
export const DEFAULT_BEAT_SECONDS = 50;

export interface RelayServerOptions {
    store: RelayStore;
    limits?: Partial<RelayLimits>;
    /** Addresses or networks of reverse proxies whose `X-Forwarded-For` counts. Default none. */
    trustedProxies?: readonly string[];
    /** Seconds between pings to an enrolled device. Default 50. */
    beatSeconds?: number;
    /** Time from accept to a valid `join` or `enrol`. Default 10 s. */
    joinTimeoutMs?: number;
    /** How often devices added or revoked by another process are looked for. Default 2 s. */
    reloadMs?: number;
}

export type RelayStats = Record<'pending' | 'waiting' | 'joined' | 'bytes' | 'joins' | 'enrolled', number> & {
    refused: Record<RelayRefusal, number>;
    /** `X-Forwarded-For` came from an address that is no trusted proxy: probably one that was not configured. */
    untrustedForwards: number;
};

interface Connection {
    socket: Socket;
    ws?: WsConnection;
    address: string;
    /** The IPv4 address or IPv6 /48; one subscriber may own a whole /48. */
    network: string;
    state: 'pending' | 'waiting' | 'joined';
    deviceId?: string;
    slot?: string;
    partner?: Connection;
    bytes: number;
    isPaused: boolean;
    beat?: ReturnType<typeof setInterval>;
}

/** How long what was copied may take to leave after the other device closed. */
const CLOSE_GRACE_MS = 15_000;
const NOT_A_WEBSOCKET = 'This address is a relay for devices. It speaks WebSocket only.\n';

/** The oldest connection of the network that has the most: a flood pushes out itself, not a device elsewhere. */
export function mostCrowded<C extends { network: string }>(connections: C[]): C {
    const counts = new Map<string, number>();
    for (const { network } of connections) counts.set(network, (counts.get(network) ?? 0) + 1);
    const most = Math.max(...counts.values());
    return connections.find(({ network }) => counts.get(network) === most) as C;
}

/**
 * Joins two devices that named the same room and passes their binary messages on. It checks that each
 * connection belongs to an enrolled device, and knows neither who the devices are to each other's
 * apps nor what they say: they run mutual TLS through it. It opens no connection itself.
 *
 * Speaks WebSocket over plain HTTP; a reverse proxy adds TLS. Events: `error` (the store could not be
 * read again, so a revocation may be missed, or a connection could not be accepted; thrown without a
 * listener), `untrusted-proxy` (once, at the first request a proxy forwarded that is not trusted).
 */
export class RelayServer extends EventEmitter {
    readonly #options: RelayServerOptions;
    readonly #limits: RelayLimits;
    readonly #beatMs: number;
    readonly #isTrusted: (address: string) => boolean;
    readonly #connections = new Set<Connection>();
    /** By room and side. */
    readonly #waiting = new Map<string, Connection>();
    readonly #counts = {
        bytes: 0,
        joins: 0,
        enrolled: 0,
        untrustedForwards: 0,
        refused: { denied: 0, 'no-peer': 0, busy: 0, protocol: 0 },
    };
    #server: Server | undefined;
    #starting: Promise<number> | undefined;
    #reload: ReturnType<typeof setInterval> | undefined;
    #offRevoke: (() => void) | undefined;

    constructor(options: RelayServerOptions) {
        super();
        this.#options = options;
        this.#limits = { ...DEFAULT_RELAY_LIMITS, ...options.limits };
        this.#beatMs = (options.beatSeconds ?? DEFAULT_BEAT_SECONDS) * 1000;
        this.#isTrusted = networkMatcher(options.trustedProxies ?? []);
    }

    /** Numbers only: what a log or a health check may tell. */
    get stats(): RelayStats {
        const states = { pending: 0, waiting: 0, joined: 0 };
        for (const { state } of this.#connections) states[state]++;
        return { ...states, ...this.#counts, refused: { ...this.#counts.refused } };
    }

    /** Start listening; resolves with the bound port. The host `all` is every address, IPv6 included where there is one. */
    listen(port = DEFAULT_RELAY_PORT, host = '127.0.0.1'): Promise<number> {
        const { store, reloadMs = 2000 } = this.#options;
        const server = createServer((socket) => this.#accept(socket));
        this.#starting = new Promise<number>((resolve, reject) => {
            server.once('error', reject);
            const onListening = (): void => {
                server.removeListener('error', reject);
                server.on('error', (error) => this.emit('error', error));
                this.#server = server;
                this.#offRevoke = store.onRevoke((id) => this.#dropDevice(id));
                this.#reload = setInterval(() => this.#reloadStore(), reloadMs);
                resolve((server.address() as AddressInfo).port);
            };
            if (host === 'all') server.listen(port, onListening);
            else server.listen(port, host, onListening);
        });
        return this.#starting;
    }

    async close(): Promise<void> {
        // A server that is only about to listen cannot be closed yet.
        await this.#starting?.catch(() => undefined);
        clearInterval(this.#reload);
        this.#offRevoke?.();
        const server = this.#server;
        this.#server = undefined;
        for (const { socket } of this.#connections) socket.destroy();
        if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    #reloadStore(): void {
        try {
            this.#options.store.reload();
        } catch (error) {
            this.emit('error', error);
        }
    }

    #dropDevice(id: string): void {
        for (const connection of this.#connections) if (connection.deviceId === id) connection.socket.destroy();
    }

    #accept(socket: Socket): void {
        socket.on('error', () => socket.destroy());
        const peer = socket.remoteAddress ?? '';
        const connection: Connection = {
            socket,
            address: addressGroup(peer),
            network: addressGroup(peer, 48),
            state: 'pending',
            bytes: 0,
            isPaused: false,
        };
        // A proxy sends the whole request at once; whom it stands for is known only then.
        this.#makeRoom(connection, this.#isTrusted(peer));
        this.#connections.add(connection);
        const timeoutMs = this.#options.joinTimeoutMs ?? 10_000;
        const timer = setTimeout(() => {
            if (connection.state === 'pending') socket.destroy();
        }, timeoutMs);
        socket.once('close', () => {
            clearTimeout(timer);
            clearInterval(connection.beat);
            this.#connections.delete(connection);
            this.#stopWaiting(connection);
            const { partner } = connection;
            // `close` lets what was copied arrive first.
            partner?.ws?.close(1000);
            // No `drain` comes from this one any more, and unread the partner's own goodbye would go unseen.
            if (partner?.isPaused) partner.ws?.resume();
        });
        const onRequest = ({ headers }: { headers: ReadonlyMap<string, string> }): void => {
            const forwardedFor = headers.get('x-forwarded-for');
            const client = clientAddress(peer, forwardedFor, this.#isTrusted);
            if (client === peer) {
                if (forwardedFor !== undefined && this.#counts.untrustedForwards++ === 0) this.emit('untrusted-proxy');
                return;
            }
            connection.address = addressGroup(client);
            connection.network = addressGroup(client, 48);
            this.#makeRoom(connection, false);
        };
        const options = {
            maxBytes: STREAM_MESSAGE_BYTES,
            timeoutMs,
            closeGraceMs: CLOSE_GRACE_MS,
            refusal: NOT_A_WEBSOCKET,
        };
        WsConnection.accept(socket, onRequest, options).then(
            (ws) => this.#greet(connection, ws),
            () => undefined,
        );
    }

    /**
     * Keep the strangers within their limits by dropping the oldest. Refusing the newest instead would
     * let whoever holds an address's places keep a device behind that same address out.
     */
    #makeRoom(connection: Connection, isProxy: boolean): void {
        const pending = [...this.#connections].filter((c) => c.state === 'pending' && c !== connection);
        const ofAddress = isProxy ? [] : pending.filter((c) => c.address === connection.address);
        if (ofAddress.length >= this.#limits.pendingPerAddress) this.#drop(ofAddress[0]);
        else if (pending.length >= this.#limits.pending) this.#drop(mostCrowded(pending));
    }

    #drop(connection: Connection): void {
        this.#connections.delete(connection);
        connection.socket.destroy();
    }

    #greet(connection: Connection, ws: WsConnection): void {
        connection.ws = ws;
        const nonce = newNonce();
        let hasSpoken = false;
        ws.on('error', () => undefined);
        ws.on('message', (text: string) => {
            // One message, then nothing but binary ones, and those only once joined.
            const message = hasSpoken || text.length > MAX_CONTROL_BYTES ? undefined : parseMessage(text);
            hasSpoken = true;
            if (!message) return this.#refuse(connection, 'protocol');
            if (message.t === 'enrol') this.#enrol(connection, nonce, message);
            else this.#admit(connection, nonce, message);
        });
        ws.on('binary', (bytes: Uint8Array) => this.#forward(connection, bytes));
        ws.send(JSON.stringify({ t: 'hello', v: RELAY_VERSION, nonce, beat: this.#beatMs / 1000 }));
    }

    #refuse({ ws }: Connection, code: RelayRefusal): void {
        this.#counts.refused[code]++;
        ws?.send(JSON.stringify({ t: 'err', e: code }));
        ws?.close(1008);
    }

    #enrol(connection: Connection, nonce: string, message: Record<string, unknown>): void {
        const enrolment = parseEnrolment(message);
        if (!enrolment) return this.#refuse(connection, 'protocol');
        let device: unknown;
        try {
            device = this.#options.store.enrol(nonce, enrolment);
        } catch (error) {
            this.emit('error', error);
        }
        if (!device) return this.#refuse(connection, 'denied');
        this.#counts.enrolled++;
        connection.ws?.send(JSON.stringify({ t: 'enrolled' }));
        connection.ws?.close(1000);
    }

    #admit(connection: Connection, nonce: string, message: Record<string, unknown>): void {
        const request = parseJoin(message);
        if (!request) return this.#refuse(connection, 'protocol');
        connection.deviceId = this.#options.store.match(nonce, request);
        if (connection.deviceId === undefined) return this.#refuse(connection, 'denied');
        if (this.#isFull(connection, request)) return this.#refuse(connection, 'busy');
        if (request.mode === 'wait') this.#wait(connection, request);
        else if (!this.#join(connection, request)) return this.#refuse(connection, 'no-peer');
        this.#startBeat(connection);
    }

    #isFull({ deviceId, address }: Connection, { room, side, mode }: JoinRequest): boolean {
        const limits = this.#limits;
        // The waiter this one replaces makes room for it.
        const older = mode === 'wait' ? this.#waiting.get(`${room} ${side}`) : undefined;
        const others = [...this.#connections].filter((c) => c.state !== 'pending' && c !== older);
        const ofKey = others.filter((c) => c.deviceId === deviceId);
        if (others.length >= limits.connections || ofKey.length >= limits.connectionsPerKey) return true;
        if (mode === 'dial') return false;
        const isWaiting = (c: Connection): boolean => c.state === 'waiting';
        return (
            others.filter(isWaiting).length >= limits.waiting ||
            ofKey.filter(isWaiting).length >= limits.waitingPerKey ||
            others.filter((c) => isWaiting(c) && c.address === address).length >= limits.waitingPerAddress
        );
    }

    /** Ping, so that no proxy or NAT on the way forgets the connection, and drop a device that stopped answering. */
    #startBeat(connection: Connection): void {
        const { ws, socket } = connection;
        connection.beat = setInterval(() => {
            // Nothing is read from a paused one; if its partner is gone, the partner's own beat notices.
            if (!connection.isPaused && Date.now() - (ws?.lastRx ?? 0) > this.#beatMs * 2.5) socket.destroy();
            else ws?.ping();
        }, this.#beatMs);
    }

    #wait(connection: Connection, { room, side }: JoinRequest): void {
        const slot = `${room} ${side}`;
        const older = this.#waiting.get(slot);
        if (older) {
            this.#stopWaiting(older);
            older.socket.destroy();
        }
        connection.state = 'waiting';
        connection.slot = slot;
        this.#waiting.set(slot, connection);
        connection.ws?.send(JSON.stringify({ t: 'waiting' }));
    }

    #stopWaiting(connection: Connection): void {
        if (connection.slot !== undefined && this.#waiting.get(connection.slot) === connection)
            this.#waiting.delete(connection.slot);
        connection.slot = undefined;
    }

    #join(dialler: Connection, { room, side }: JoinRequest): boolean {
        const waiter = this.#waiting.get(`${room} ${oppositeSide(side)}`);
        if (!waiter) return false;
        this.#stopWaiting(waiter);
        this.#counts.joins++;
        dialler.partner = waiter;
        waiter.partner = dialler;
        for (const connection of [dialler, waiter]) {
            connection.state = 'joined';
            connection.ws?.send(JSON.stringify({ t: 'joined' }));
        }
        return true;
    }

    #forward(from: Connection, bytes: Uint8Array): void {
        const { ws, partner } = from;
        if (!partner?.ws) return this.#refuse(from, 'protocol');
        from.bytes += bytes.length;
        this.#counts.bytes += bytes.length;
        const { bytesPerConnection } = this.#limits;
        if (bytesPerConnection > 0 && from.bytes > bytesPerConnection) return void ws?.close(1009);
        if (partner.ws.sendBinary(bytes) || from.isPaused) return;
        // The other device is slower: read no more from this one until it caught up.
        from.isPaused = true;
        ws?.pause();
        partner.ws.once('drain', () => {
            from.isPaused = false;
            ws?.resume();
        });
    }
}
