import { EventEmitter } from 'node:events';
import { createServer } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import type { RelayKeys } from './relay-keys.js';
import { DEFAULT_RELAY_PORT, LineReader, RELAY_GREETING, newNonce, oppositeSide, parseJoin } from './relay-protocol.js';
import type { JoinRequest, RelayErrorCode } from './relay-protocol.js';

/** Defaults for one person's devices; all together they stay below a process's usual 1024 descriptors. */
export interface RelayLimits {
    /** Connections with a valid key, waiting or joined. */
    connections: number;
    connectionsPerKey: number;
    /** Connections without a valid key yet, counted apart so that strangers cannot use up `connections`. */
    pending: number;
    pendingPerAddress: number;
    waiting: number;
    waitingPerKey: number;
    waitingPerAddress: number;
}

export const DEFAULT_RELAY_LIMITS: RelayLimits = {
    connections: 512,
    connectionsPerKey: 64,
    pending: 128,
    pendingPerAddress: 16,
    waiting: 256,
    waitingPerKey: 32,
    waitingPerAddress: 64,
};

export interface RelayServerOptions {
    keys: RelayKeys;
    limits?: Partial<RelayLimits>;
    /** Time from accept to a valid `join`. Default 10 s. */
    joinTimeoutMs?: number;
    /** A joined pair that is silent for this long is closed; longer than the devices' heartbeat. Default 2 min. */
    idleTimeoutMs?: number;
    /** TCP keepalive that finds waiting devices that went away. Default 10 min. */
    keepaliveMs?: number;
    /** How often the key file is read again, for a key revoked by another process. Default 5 s. */
    reloadMs?: number;
}

interface Connection {
    socket: Socket;
    address: string;
    /** The IPv4 address or IPv6 /48; one subscriber may own a whole /48. */
    network: string;
    state: 'pending' | 'waiting' | 'joined';
    keyId?: string;
    slot?: string;
}

/** The unit an address limit counts: an IPv4 address, or an IPv6 network, by default the /64 one host has. */
export function addressGroup(address: string, prefix = 64): string {
    const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
    if (v4) return v4[1];
    if (!address.includes(':')) return address;
    const [head, tail] = address.split('%')[0].toLowerCase().split('::');
    const groups = head === '' ? [] : head.split(':');
    if (tail !== undefined) {
        const after = tail === '' ? [] : tail.split(':');
        while (groups.length + after.length < 8) groups.push('0');
        groups.push(...after);
    }
    return groups
        .slice(0, prefix / 16)
        .map((group) => group.replace(/^0+(?=.)/, ''))
        .join(':');
}

/** The oldest connection of the network that has the most: a flood pushes out itself, not a device elsewhere. */
export function mostCrowded<C extends { network: string }>(connections: C[]): C {
    const counts = new Map<string, number>();
    for (const { network } of connections) counts.set(network, (counts.get(network) ?? 0) + 1);
    const most = Math.max(...counts.values());
    return connections.find(({ network }) => counts.get(network) === most) as C;
}

/**
 * Joins two devices that named the same room and copies bytes between them. It authenticates each
 * connection by its access key, and knows neither who the devices are nor what they say: they run
 * mutual TLS through it. Events: `error` (the key file could not be read again, so a revocation may be
 * missed, or a connection could not be accepted; thrown without a listener).
 */
export class RelayServer extends EventEmitter {
    readonly #options: RelayServerOptions;
    readonly #limits: RelayLimits;
    readonly #connections = new Set<Connection>();
    /** By room and side. */
    readonly #waiting = new Map<string, Connection>();
    #server: Server | undefined;
    #starting: Promise<number> | undefined;
    #reload: ReturnType<typeof setInterval> | undefined;
    #offRevoke: (() => void) | undefined;

    constructor(options: RelayServerOptions) {
        super();
        this.#options = options;
        this.#limits = { ...DEFAULT_RELAY_LIMITS, ...options.limits };
    }

    /** Connections waiting for their other device. */
    get waiting(): number {
        return this.#waiting.size;
    }

    /** Start listening; resolves with the bound port. A relay the internet reaches needs `host` `0.0.0.0` or `::`. */
    listen(port = DEFAULT_RELAY_PORT, host = '127.0.0.1'): Promise<number> {
        const { keys, reloadMs = 5000 } = this.#options;
        const server = createServer((socket) => this.#accept(socket));
        this.#starting = new Promise<number>((resolve, reject) => {
            server.once('error', reject);
            server.listen(port, host, () => {
                server.removeListener('error', reject);
                server.on('error', (error) => this.emit('error', error));
                this.#server = server;
                this.#offRevoke = keys.onRevoke((id) => this.#dropKey(id));
                this.#reload = setInterval(() => this.#reloadKeys(), reloadMs);
                resolve((server.address() as AddressInfo).port);
            });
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

    #reloadKeys(): void {
        try {
            this.#options.keys.reload();
        } catch (error) {
            this.emit('error', error);
        }
    }

    #dropKey(id: string): void {
        for (const connection of this.#connections) if (connection.keyId === id) connection.socket.destroy();
    }

    #accept(socket: Socket): void {
        socket.on('error', () => socket.destroy());
        const address = addressGroup(socket.remoteAddress ?? '');
        const network = addressGroup(socket.remoteAddress ?? '', 48);
        const pending = [...this.#connections].filter((c) => c.state === 'pending');
        if (pending.filter((c) => c.address === address).length >= this.#limits.pendingPerAddress)
            return void socket.destroy();
        if (pending.length >= this.#limits.pending) {
            const crowded = mostCrowded(pending);
            this.#connections.delete(crowded);
            crowded.socket.destroy();
        }

        const connection: Connection = { socket, address, network, state: 'pending' };
        this.#connections.add(connection);
        const timer = setTimeout(() => socket.destroy(), this.#options.joinTimeoutMs ?? 10_000);
        socket.once('close', () => {
            clearTimeout(timer);
            this.#connections.delete(connection);
            this.#stopWaiting(connection);
        });

        const nonce = newNonce();
        const reader = new LineReader(
            socket,
            (line) => {
                clearTimeout(timer);
                // A device says nothing between its `join` and `joined`.
                const request = connection.state === 'pending' && !reader.hasRest ? parseJoin(line) : undefined;
                if (!request) return refuse('protocol');
                connection.keyId = this.#options.keys.match(nonce, request, request.mac);
                if (connection.keyId === undefined) return refuse('denied');
                if (this.#isFull(connection, request)) return refuse('busy');
                if (request.mode === 'wait') {
                    this.#wait(connection, request);
                    // One byte is one too many: it would reach the other device's TLS.
                    socket.once('data', () => {
                        if (connection.state === 'waiting') socket.destroy();
                    });
                } else if (!this.#join(connection, request)) return refuse('no-peer');
                reader.stop();
            },
            () => socket.destroy(),
        );
        const refuse = (code: RelayErrorCode): void => {
            reader.stop();
            socket.end(`err ${code}\n`);
            setTimeout(() => socket.destroy(), 1000).unref?.();
        };
        socket.write(`${RELAY_GREETING} ${nonce}\n`);
    }

    #isFull({ keyId, address }: Connection, { room, side, mode }: JoinRequest): boolean {
        const limits = this.#limits;
        // The waiter this one replaces makes room for it.
        const older = mode === 'wait' ? this.#waiting.get(`${room} ${side}`) : undefined;
        const others = [...this.#connections].filter((c) => c.state !== 'pending' && c !== older);
        const ofKey = others.filter((c) => c.keyId === keyId);
        if (others.length >= limits.connections || ofKey.length >= limits.connectionsPerKey) return true;
        if (mode === 'dial') return false;
        const isWaiting = (c: Connection): boolean => c.state === 'waiting';
        return (
            others.filter(isWaiting).length >= limits.waiting ||
            ofKey.filter(isWaiting).length >= limits.waitingPerKey ||
            others.filter((c) => isWaiting(c) && c.address === address).length >= limits.waitingPerAddress
        );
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
        connection.socket.setKeepAlive(true, this.#options.keepaliveMs ?? 600_000);
        connection.socket.write('waiting\n');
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
        for (const [from, to] of [
            [dialler, waiter],
            [waiter, dialler],
        ]) {
            from.state = 'joined';
            from.socket.setTimeout(this.#options.idleTimeoutMs ?? 120_000, () => from.socket.destroy());
            from.socket.once('close', () => {
                // `end` lets what was copied arrive first.
                to.socket.end();
                setTimeout(() => to.socket.destroy(), 1000).unref?.();
            });
            from.socket.write('joined\n');
        }
        dialler.socket.pipe(waiter.socket);
        waiter.socket.pipe(dialler.socket);
        return true;
    }
}
