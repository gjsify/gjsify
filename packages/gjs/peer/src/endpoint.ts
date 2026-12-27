import { Buffer } from 'node:buffer';
import { EventEmitter } from 'node:events';
import type { AddressInfo, Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { TLSSocket, connect as tlsConnect, createServer } from 'node:tls';
import type { Server } from 'node:tls';
import { Channel, RpcError } from './channel.js';
import type { ChannelOptions, ChannelPath, RequestHandler } from './channel.js';
import { ed25519KeyOfCertificate, normalizeFingerprint } from './certificate.js';
import type { Device, DeviceList } from './devices.js';
import { deviceIdOf } from './identity.js';
import type { DeviceIdentity } from './identity.js';
import { watchNetwork } from './network.js';
import { createPairRequest, verifyPairReply } from './pairing.js';
import type { PairingPayload, PairingSession } from './pairing.js';
import { WsConnection } from './websocket.js';
import { DEFAULT_STAGGER_MS, orderCandidates, raceCandidates, splitAddress } from './race.js';
import type { PathResult } from './race.js';
import type { RelayAccess } from './relay-client.js';
import { RelayError, relaySide } from './relay-protocol.js';
import type { RelayMode, RelaySide } from './relay-protocol.js';
import { RelayWaiter, dialRelay } from './relay-waiter.js';
import { isFingerprint, parseRoomSecret } from './rooms.js';
import type { RelayRooms } from './rooms.js';

/** A TLS path whose certificate is a paired device's, not yet upgraded to a channel. */
interface SecuredPath {
    socket: TLSSocket;
    device: Device;
    fingerprint: string;
}

/** The authenticated other end of a channel about to open. */
interface Peer {
    device: Device;
    fingerprint: string;
    path: ChannelPath;
    dialledByUs: boolean;
}

/** What `connectDevice` reached the device through. */
export interface Connected {
    channel: Channel;
    /** The device's address, or the relay's when `channel.path` is `relayed`. */
    address: string;
    paths: PathResult[];
}

const PAIR_TIMEOUT_MS = 10_000;
const DEFAULT_ATTEMPT_TIMEOUT_MS = 10_000;
const DEFAULT_RELAY_DELAY_MS = 3000;
/** How long an open direct channel may take to prove itself before a relayed one takes its place. */
export const LIVENESS_PROBE_MS = 4000;
/** A network change comes as a burst of signals. */
const NETWORK_SETTLE_MS = 1000;
/** Two channels opened within this time count as both sides dialling at once. */
const BOTH_DIALLED_MS = 5000;
const CLOSE_POLICY = 1008;

export class PeerError extends Error {
    override name = 'PeerError';
    constructor(
        readonly code:
            | 'unknown-device'
            | 'revoked'
            | 'fingerprint-mismatch'
            | 'pairing-refused'
            | 'no-certificate'
            | 'timeout'
            | 'closed',
        message: string,
    ) {
        super(message);
    }
}

export interface PeerRelayOptions {
    /** The person's relay and this device's key for it; read on every attempt. Undefined means no relay. */
    access: () => RelayAccess | undefined;
    rooms: RelayRooms;
    /** Head start of the direct attempts. Default 3 s. */
    delayMs?: number;
    /** Replaces the clock the room's date comes from (tests). */
    now?: () => number;
}

export interface PeerEndpointOptions {
    identity: DeviceIdentity;
    /** Application id; part of the WebSocket path and of the pairing MACs. */
    app: string;
    /** Display name sent while pairing. */
    name: string;
    devices: DeviceList;
    /** The open pairing, if any. Without one an unpaired dialler is refused. */
    pairing?: () => PairingSession | undefined;
    /** Answers `req` frames on every channel. */
    handler?: RequestHandler;
    /** Ping every this many ms. Default 15 s. */
    heartbeatMs?: number;
    /** Close a channel after this long without a frame. Default 45 s. */
    deadAfterMs?: number;
    requestTimeoutMs?: number;
    /** Limit for one attempt to open a channel, TLS and the relay included. Default 10 s. */
    attemptTimeoutMs?: number;
    /** Reach devices through a relay when no direct path works. Without it nothing leaves the direct paths. */
    relay?: PeerRelayOptions;
}

/** The WebSocket path of an app's channel. */
export function channelPath(app: string): string {
    return `/gjsify-peer/1/${encodeURIComponent(app)}`;
}

function peerCertificate(socket: TLSSocket): { fingerprint: string; der: Uint8Array } | undefined {
    const cert = socket.getPeerCertificate();
    if (!cert || !cert.fingerprint256 || !cert.raw) return undefined;
    return { fingerprint: normalizeFingerprint(cert.fingerprint256), der: new Uint8Array(cert.raw) };
}

/**
 * Listener and dialler of one device. Every node that can listen, listens; both sides may dial. A
 * peer is admitted by the fingerprint its certificate presented in the TLS handshake, looked up in
 * the device list; an unknown or revoked one is dropped before the first frame, except a
 * scanner while a pairing is open.
 *
 * With `relay`, a device no direct path reaches is reached through the relay; a direct channel that
 * opens later takes over, and the relayed one closes when its requests have finished.
 *
 * Events: `channel` (Channel), `paired` (Device), `relay` (RelayStatus).
 */
export class PeerEndpoint extends EventEmitter {
    readonly #options: PeerEndpointOptions;
    readonly #channels = new Map<string, Channel>();
    /** Every open channel, the replaced ones that still finish their requests included. */
    readonly #open = new Set<Channel>();
    /** Every socket, with the limit of an attempt that has not become a channel yet. */
    readonly #sockets = new Map<Duplex, ReturnType<typeof setTimeout> | undefined>();
    #server: Server | undefined;
    #waiter: RelayWaiter | undefined;
    #stopWatch: (() => void) | undefined;
    #isClosed = false;

    constructor(options: PeerEndpointOptions) {
        super();
        this.#options = options;
        // Kept after `close`: the secret of a device revoked then must go as well.
        options.devices.onRevoke((device) => {
            for (const channel of this.#open) if (channel.device.id === device.id) channel.close('revoked');
            this.#waiter?.refresh();
            options.relay?.rooms.delete(device.id);
        });
    }

    get deviceId(): string {
        return this.#options.identity.deviceId;
    }

    /** The open channel to a device, if any. */
    channelFor(deviceId: string): Channel | undefined {
        return this.#channels.get(deviceId);
    }

    get channels(): Channel[] {
        return [...this.#channels.values()];
    }

    /** Start listening; resolves with the bound port. */
    listen(port = 0, host = '127.0.0.1'): Promise<number> {
        const { identity } = this.#options;
        const server = createServer(
            { key: identity.privateKey, cert: identity.certificate, requestCert: true, rejectUnauthorized: false },
            (socket) => void this.#serve(socket).catch(() => socket.destroy()),
        );
        this.#server = server;
        return new Promise<number>((resolve, reject) => {
            server.once('error', reject);
            server.listen(port, host, () => {
                server.removeListener('error', reject);
                resolve((server.address() as AddressInfo).port);
            });
        });
    }

    /**
     * Wait at the relay for every paired device this one shares a room secret with, until `close`.
     * Call it again after the relay's address or key changed.
     */
    async startRelay(): Promise<void> {
        const { relay, identity, devices } = this.#options;
        if (!relay || this.#isClosed) return;
        if (this.#waiter) return this.#waiter.refresh();
        const timeoutMs = this.#attemptTimeoutMs;
        const waiter = new RelayWaiter({
            ownId: identity.deviceId,
            devices,
            rooms: relay.rooms,
            access: relay.access,
            timeoutMs,
            now: relay.now,
            joined: async (deviceId, stream, side) =>
                this.#admitRelayed(await this.#secureRelayed(deviceId, stream, side, timeoutMs), 'wait'),
            status: (status) => this.emit('relay', status),
        });
        this.#waiter = waiter;
        let settle: ReturnType<typeof setTimeout> | undefined;
        const stop = await watchNetwork(() => {
            clearTimeout(settle);
            settle = setTimeout(() => waiter.restart(), NETWORK_SETTLE_MS);
        });
        const stopWatch = (): void => {
            clearTimeout(settle);
            stop();
        };
        // It may have been closed meanwhile.
        if (this.#isClosed) stopWatch();
        else this.#stopWatch = stopWatch;
    }

    /** Dial a paired device. Rejects when its certificate is not in the device list (or is revoked). */
    async connect(host: string, port: number, expectedDeviceId?: string): Promise<Channel> {
        return this.#commit(await this.#secureDevice(host, port, expectedDeviceId), `${host}:${port}`);
    }

    /**
     * Reach one paired device: through its candidate addresses (see `connectDirect`) and, when all
     * of them failed or after `relay.delayMs`, through the relay. The first channel is returned. The
     * direct attempts go on, and one that succeeds later replaces the relayed channel.
     */
    async connectDevice(deviceId: string, candidates: string[], staggerMs = DEFAULT_STAGGER_MS): Promise<Connected> {
        const { relay } = this.#options;
        const access = relay?.access();
        const room = relay?.rooms.get(deviceId);
        if (!relay || !access || !room) return this.connectDirect(deviceId, candidates, staggerMs);

        let relayed: Channel | undefined;
        // Once the relayed channel is closed nobody waits for this attempt any more.
        const direct = this.#raceDirect(deviceId, candidates, staggerMs, () => relayed?.isOpen ?? true);
        const dial = { isCancelled: false, giveUp: (): void => undefined };
        let headStart: ReturnType<typeof setTimeout> | undefined;
        const viaRelay = async (): Promise<Connected> => {
            await Promise.race([
                new Promise((resolve) => (headStart = setTimeout(resolve, relay.delayMs ?? DEFAULT_RELAY_DELAY_MS))),
                direct.catch(() => undefined),
            ]);
            clearTimeout(headStart);
            if (dial.isCancelled) throw new RelayError('closed', 'a direct path was faster');
            const deadline = Date.now() + this.#attemptTimeoutMs;
            const side = relaySide(this.deviceId, deviceId);
            const stream = await dialRelay({
                access,
                secret: room.secret,
                side,
                deadline,
                now: relay.now,
                onAttempt: (cancel) => {
                    dial.giveUp = cancel;
                    if (dial.isCancelled || this.#isClosed) cancel();
                },
            });
            const secured = await this.#secureRelayed(deviceId, stream, side, deadline - Date.now());
            relayed = await this.#admitRelayed(secured, 'dial');
            return { channel: relayed, address: access.url, paths: [] };
        };
        direct.then(
            () => {
                dial.isCancelled = true;
                // A relayed channel that already opened drains instead.
                if (!relayed) dial.giveUp();
            },
            () => undefined,
        );
        const relaying = viaRelay().catch((error: Error) => {
            if (!dial.isCancelled) this.emit('relay', { deviceId, state: 'failed', error });
            throw error;
        });
        // The direct error is the one reported; the relay's went out as an event.
        return Promise.any([direct, relaying]).catch(() => direct);
    }

    /**
     * Reach one paired device through several candidate addresses (`host:port`): RFC 8305 order
     * (first = last good, then IPv6/IPv4 alternating), one attempt every `staggerMs` (250) or at
     * once when the previous one failed. The first to finish TLS and the device-list check wins;
     * the others are closed. `paths` carries the handshake time of every attempt that finished.
     */
    connectDirect(deviceId: string, candidates: string[], staggerMs = DEFAULT_STAGGER_MS): Promise<Connected> {
        return this.#raceDirect(deviceId, candidates, staggerMs, () => true);
    }

    async #raceDirect(
        deviceId: string,
        candidates: string[],
        staggerMs: number,
        isWanted: () => boolean,
    ): Promise<Connected> {
        const paths: PathResult[] = [];
        const { winner, candidate } = await raceCandidates(
            orderCandidates(candidates),
            async (address) => {
                const started = Date.now();
                const { host, port } = splitAddress(address);
                const attempt = await this.#secureDevice(host, port, deviceId);
                paths.push({ address, ms: Date.now() - started });
                return attempt;
            },
            // Only TLS is raced: a losing path is dropped before its upgrade, so the far side
            // never opens it as a channel that would displace the winner there.
            (attempt) => attempt.socket.destroy(),
            staggerMs,
        );
        if (!isWanted()) throw this.#drop(winner.socket, new PeerError('closed', 'no longer wanted'));
        return { channel: await this.#commit(winner, candidate), address: candidate, paths };
    }

    get #attemptTimeoutMs(): number {
        return this.#options.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS;
    }

    async #secureDevice(host: string, port: number, expectedDeviceId?: string): Promise<SecuredPath> {
        return this.#authorize(await this.#secure(this.#dial(host, port), 'secureConnect'), expectedDeviceId);
    }

    /**
     * Run mutual TLS through the relay, with the certificates the two devices agreed on for it: the
     * relay could answer the handshake itself, and must not learn an identity from that. The lower
     * device id is the client, whoever dialled.
     */
    async #secureRelayed(deviceId: string, stream: Duplex, side: RelaySide, timeoutMs: number): Promise<SecuredPath> {
        this.#track(stream);
        const { rooms } = this.#options.relay as PeerRelayOptions;
        const { privateKey: key, certificate: cert } = rooms.certificate;
        const isClient = side === 'lower';
        const tls = isClient
            ? tlsConnect({ socket: stream, key, cert, rejectUnauthorized: false })
            : new TLSSocket(stream as Socket, {
                  isServer: true,
                  requestCert: true,
                  rejectUnauthorized: false,
                  key,
                  cert,
              });
        this.#track(tls, timeoutMs);
        await this.#secure(tls, isClient ? 'secureConnect' : 'secure');
        const shown = peerCertificate(tls);
        const device = this.#options.devices.get(deviceId);
        if (!shown) throw this.#drop(tls, new PeerError('no-certificate', 'peer presented no certificate'));
        if (!device || device.revokedAt !== undefined)
            throw this.#drop(tls, new PeerError(device ? 'revoked' : 'unknown-device', 'the device is not paired'));
        if (shown.fingerprint !== rooms.get(deviceId)?.fingerprint)
            throw this.#drop(tls, new PeerError('fingerprint-mismatch', 'peer is not the device of this room'));
        // Proven through what the two exchanged on a direct channel, so it stands for the identity.
        return { socket: tls, device, fingerprint: device.fingerprint };
    }

    /** The gate of every direct path: the certificate TLS proved must be a paired device's. */
    #authorize(socket: TLSSocket, expectedDeviceId?: string): SecuredPath {
        const cert = peerCertificate(socket);
        if (!cert) throw this.#drop(socket, new PeerError('no-certificate', 'peer presented no certificate'));
        const auth = this.#options.devices.authorize(cert.fingerprint);
        if (!auth.ok)
            throw this.#drop(
                socket,
                new PeerError(auth.reason === 'revoked' ? 'revoked' : 'unknown-device', `peer is ${auth.reason}`),
            );
        if (expectedDeviceId !== undefined && auth.device.id !== expectedDeviceId)
            throw this.#drop(socket, new PeerError('fingerprint-mismatch', 'peer is not the device asked for'));
        return { socket, device: auth.device, fingerprint: cert.fingerprint };
    }

    async #commit({ socket, device, fingerprint }: SecuredPath, address: string): Promise<Channel> {
        const conn = await WsConnection.connect(socket, address, channelPath(this.#options.app));
        const channel = this.#openChannel(conn, socket, { device, fingerprint, path: 'direct', dialledByUs: true });
        this.#options.devices.touch(device.id, Date.now(), address);
        return channel;
    }

    /** Open the channel of a relayed path, unless a direct one works. */
    async #admitRelayed({ socket, device, fingerprint }: SecuredPath, mode: RelayMode): Promise<Channel> {
        const deviceId = device.id;
        // The network of the other device may have changed before this side notices its channel is dead.
        const existing = this.#channels.get(deviceId);
        if (existing?.path === 'direct' && (await existing.checkAlive(LIVENESS_PROBE_MS))) {
            socket.destroy();
            return existing;
        }
        const path = channelPath(this.#options.app);
        const conn = await (this.deviceId < deviceId
            ? WsConnection.connect(socket, 'relay', path)
            : WsConnection.accept(socket, path));
        const peer: Peer = { device, fingerprint, path: 'relayed', dialledByUs: mode === 'dial' };
        const channel = this.#openChannel(conn, socket, peer);
        this.#options.devices.touch(deviceId);
        return channel;
    }

    /**
     * Scanner side of a pairing: dial the first reachable address of the scanned code, accept the
     * server only if its certificate matches the code's fingerprint, prove knowledge of the secret,
     * check the answer and add the device. Pairing grants no right.
     */
    async pair(payload: PairingPayload): Promise<Device> {
        const { identity, devices, app, name } = this.#options;
        let lastError: unknown = new PeerError('pairing-refused', 'the code carries no address');
        for (const address of payload.addresses) {
            const { host, port } = splitAddress(address);
            const socket = this.#dial(host, port);
            try {
                const cert = peerCertificate(await this.#secure(socket, 'secureConnect'));
                if (!cert) throw new PeerError('no-certificate', 'peer presented no certificate');
                if (cert.fingerprint !== normalizeFingerprint(payload.fingerprint)) {
                    throw new PeerError('fingerprint-mismatch', 'server certificate does not match the code');
                }
                const key = ed25519KeyOfCertificate(cert.der);
                if (!key || deviceIdOf(key) !== payload.id)
                    throw new PeerError('fingerprint-mismatch', 'device id does not match the certificate');
                const conn = await WsConnection.connect(socket, address, channelPath(app));
                const request = createPairRequest(payload, identity.fingerprint, name);
                const reply = await new Promise<{ name: string; mac2: string }>((resolve, reject) => {
                    const timer = setTimeout(
                        () => reject(new PeerError('pairing-refused', 'no answer to pair')),
                        PAIR_TIMEOUT_MS,
                    );
                    conn.on('message', (text: string) => {
                        clearTimeout(timer);
                        try {
                            const frame = JSON.parse(text);
                            if (frame.t === 'paired') resolve({ name: String(frame.name), mac2: String(frame.mac2) });
                            else reject(new PeerError('pairing-refused', frame.e?.code ?? 'refused'));
                        } catch {
                            reject(new PeerError('pairing-refused', 'malformed answer'));
                        }
                    });
                    conn.on('close', () => {
                        clearTimeout(timer);
                        reject(new PeerError('closed', 'closed before the pairing finished'));
                    });
                    conn.send(JSON.stringify({ t: 'pair', ...request }));
                });
                if (!verifyPairReply(payload, identity.fingerprint, reply)) {
                    conn.close(CLOSE_POLICY, 'bad mac');
                    throw new PeerError('pairing-refused', 'the answer does not prove the secret');
                }
                conn.close(1000, 'paired');
                return devices.add({
                    id: payload.id,
                    name: reply.name,
                    fingerprint: cert.fingerprint,
                    publicKey: Buffer.from(key).toString('base64url'),
                    addresses: [address],
                });
            } catch (error) {
                socket.destroy();
                lastError = error;
                if (error instanceof PeerError && error.code !== 'closed' && error.code !== 'timeout') throw error;
            }
        }
        throw lastError;
    }

    /** Stop listening, leave the relay and close every channel. */
    async close(): Promise<void> {
        this.#isClosed = true;
        this.#waiter?.stop();
        this.#stopWatch?.();
        this.#stopWatch = undefined;
        for (const channel of this.#open) channel.close('endpoint closed');
        for (const socket of this.#sockets.keys()) socket.destroy();
        const server = this.#server;
        this.#server = undefined;
        if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    }

    #dial(host: string, port: number): TLSSocket {
        const { identity } = this.#options;
        const socket = tlsConnect({
            host,
            port,
            key: identity.privateKey,
            cert: identity.certificate,
            rejectUnauthorized: false,
        });
        this.#track(socket, this.#attemptTimeoutMs);
        return socket;
    }

    /** Destroy `socket` with the endpoint, and after `timeoutMs` unless it became a channel. */
    #track(socket: Duplex, timeoutMs?: number): void {
        const expire = (): void => {
            socket.destroy(new PeerError('timeout', `no channel within ${timeoutMs} ms`));
        };
        this.#sockets.set(socket, timeoutMs === undefined ? undefined : setTimeout(expire, timeoutMs));
        // Whoever waits for the socket hears of an error itself; one after that must not throw.
        socket.on('error', () => undefined);
        socket.once('close', () => {
            clearTimeout(this.#sockets.get(socket));
            this.#sockets.delete(socket);
        });
        if (this.#isClosed) socket.destroy();
    }

    #secure(socket: TLSSocket, event: 'secureConnect' | 'secure'): Promise<TLSSocket> {
        return new Promise((resolve, reject) => {
            socket.once(event, () => resolve(socket));
            socket.once('error', reject);
            socket.once('close', () => reject(new PeerError('closed', 'closed before TLS finished')));
        });
    }

    #drop(socket: TLSSocket, error: PeerError): PeerError {
        socket.destroy();
        return error;
    }

    async #serve(socket: TLSSocket): Promise<void> {
        this.#track(socket, this.#attemptTimeoutMs);
        const cert = peerCertificate(socket);
        if (!cert) return void socket.destroy();
        const { devices, pairing, app } = this.#options;
        const auth = devices.authorize(cert.fingerprint);
        if (auth.ok) {
            const { device } = auth;
            const conn = await WsConnection.accept(socket, channelPath(app));
            this.#openChannel(conn, socket, {
                device,
                fingerprint: cert.fingerprint,
                path: 'direct',
                dialledByUs: false,
            });
            devices.touch(device.id);
            return;
        }
        const session = auth.reason === 'unknown' ? pairing?.() : undefined;
        if (!session || session.state !== 'open') return void socket.destroy();
        const conn = await WsConnection.accept(socket, channelPath(app));
        this.#servePairing(conn, session, cert);
    }

    #servePairing(conn: WsConnection, session: PairingSession, cert: { fingerprint: string; der: Uint8Array }): void {
        const timer = setTimeout(() => conn.close(CLOSE_POLICY, 'pairing timed out'), PAIR_TIMEOUT_MS);
        conn.on('error', () => undefined);
        conn.once('close', () => clearTimeout(timer));
        conn.once('message', (text: string) => {
            clearTimeout(timer);
            const refuse = (code: string) => {
                conn.send(JSON.stringify({ t: 'err', e: { code, message: code } }));
                conn.close(CLOSE_POLICY, code);
            };
            let frame: { t?: string; name?: unknown; mac1?: unknown };
            try {
                frame = JSON.parse(text);
            } catch {
                return refuse('malformed');
            }
            const key = ed25519KeyOfCertificate(cert.der);
            if (frame.t !== 'pair' || typeof frame.name !== 'string' || typeof frame.mac1 !== 'string' || !key)
                return refuse('malformed');
            const outcome = session.accept(cert.fingerprint, { name: frame.name, mac1: frame.mac1 });
            if (!outcome.ok) return refuse(outcome.reason);
            const device = this.#options.devices.add({
                id: deviceIdOf(key),
                name: outcome.scanner.name,
                fingerprint: cert.fingerprint,
                publicKey: Buffer.from(key).toString('base64url'),
            });
            conn.send(JSON.stringify({ t: 'paired', ...outcome.reply }));
            conn.close(1000, 'paired');
            this.emit('paired', device);
        });
    }

    /** Returns the channel to use: the new one, or the open one it lost against. */
    #openChannel(conn: WsConnection, socket: TLSSocket, peer: Peer): Channel {
        const { device, fingerprint, path, dialledByUs } = peer;
        // The device may have been revoked since TLS checked it.
        if (this.#isClosed || !this.#options.devices.authorize(fingerprint).ok) {
            conn.terminate();
            throw new PeerError(this.#isClosed ? 'closed' : 'revoked', 'the device is not wanted any more');
        }
        clearTimeout(this.#sockets.get(socket));
        const { heartbeatMs, deadAfterMs, requestTimeoutMs, handler } = this.#options;
        const options: Partial<ChannelOptions> = {
            heartbeatMs,
            deadAfterMs,
            requestTimeoutMs,
            path,
            relayHandler: this.#onRelayRequest,
        };
        const channel = new Channel(conn, device, dialledByUs, fingerprint, options);
        channel.handler = handler;
        const existing = this.#channels.get(device.id);
        const replaced = existing?.isOpen ? existing : undefined;
        if (replaced && !this.#isBetter(channel, replaced)) {
            channel.close('duplicate');
            return replaced;
        }
        this.#channels.set(device.id, channel);
        this.#open.add(channel);
        channel.once('close', () => {
            this.#open.delete(channel);
            if (this.#channels.get(device.id) === channel) this.#channels.delete(device.id);
        });
        // First the new channel, so whoever holds the old one never sees the device as gone.
        this.emit('channel', channel);
        if (replaced?.path === 'relayed' && path === 'direct') replaced.drain();
        else replaced?.close('duplicate');
        if (path === 'direct') void this.#shareRoom(channel);
        return channel;
    }

    /**
     * One channel per device pair: a direct one, and of two alike the newer. Only when both sides
     * dialled at once may they see the two in a different order; then the lower device id's stays.
     */
    #isBetter(channel: Channel, existing: Channel): boolean {
        if (channel.path !== existing.path) return channel.path === 'direct';
        // Who dials later has lost the old channel. This side may still read its backlog for minutes.
        if (channel.openedAt - existing.openedAt > BOTH_DIALLED_MS) return true;
        const dialler = (c: Channel): string => (c.dialledByUs ? this.deviceId : c.device.id);
        return dialler(channel) <= dialler(existing);
    }

    /**
     * Agree on how to meet at a relay, whenever the two meet directly: the lower device id brings the
     * secret, and each side names the certificate it will show there.
     */
    async #shareRoom(channel: Channel): Promise<void> {
        const { relay } = this.#options;
        const { id } = channel.device;
        if (!relay || relaySide(this.deviceId, id) !== 'lower') return;
        try {
            const { rooms } = relay;
            const secret = rooms.ensureSecret(id);
            const answer = await channel.request('relay.room', {
                secret: Buffer.from(secret).toString('base64url'),
                fingerprint: rooms.certificate.fingerprint,
            });
            const fingerprint = (answer as { fingerprint?: unknown } | null)?.fingerprint;
            if (!isFingerprint(fingerprint)) throw new RpcError('refused', 'the device named no certificate');
            // Revoked meanwhile: what was agreed on is gone and must not come back.
            if (this.#options.devices.get(id)?.revokedAt !== undefined) return;
            if (rooms.set(id, { secret, fingerprint })) this.#waiter?.refresh();
        } catch (error) {
            // The next direct channel tries again.
            this.emit('relay', { deviceId: id, state: 'failed', error });
        }
    }

    readonly #onRelayRequest: RequestHandler = (method, params, { device, channel }) => {
        const { relay } = this.#options;
        const { secret: text, fingerprint } = (params ?? {}) as { secret?: unknown; fingerprint?: unknown };
        const secret = parseRoomSecret(text);
        const isAllowed = channel.path === 'direct' && relaySide(this.deviceId, device.id) === 'higher';
        if (!relay || method !== 'relay.room' || !secret || !isFingerprint(fingerprint) || !isAllowed)
            throw new RpcError('refused', 'no room secret is taken here');
        if (relay.rooms.set(device.id, { secret, fingerprint })) this.#waiter?.refresh();
        return { fingerprint: relay.rooms.certificate.fingerprint };
    };
}
