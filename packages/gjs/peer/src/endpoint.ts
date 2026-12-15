import { Buffer } from 'node:buffer';
import { EventEmitter } from 'node:events';
import type { AddressInfo } from 'node:net';
import { connect as tlsConnect, createServer } from 'node:tls';
import type { Server, TLSSocket } from 'node:tls';
import { Channel } from './channel.js';
import type { ChannelOptions, RequestHandler } from './channel.js';
import { ed25519KeyOfCertificate, normalizeFingerprint } from './certificate.js';
import type { Device, DeviceList } from './devices.js';
import { deviceIdOf } from './identity.js';
import type { DeviceIdentity } from './identity.js';
import { createPairRequest, verifyPairReply } from './pairing.js';
import type { PairingPayload, PairingSession } from './pairing.js';
import { WsConnection } from './websocket.js';
import { DEFAULT_STAGGER_MS, orderCandidates, raceCandidates, splitAddress } from './race.js';
import type { PathResult } from './race.js';

/** A TLS path whose certificate is a paired device's, not yet upgraded to a channel. */
interface SecuredPath {
    socket: TLSSocket;
    device: Device;
    fingerprint: string;
    address: string;
}

interface Handshake {
    conn: WsConnection;
    device: Device;
    fingerprint: string;
    address: string;
}

const PAIR_TIMEOUT_MS = 10_000;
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
            | 'closed',
        message: string,
    ) {
        super(message);
    }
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
 * Events: `channel` (Channel), `paired` (Device).
 */
export class PeerEndpoint extends EventEmitter {
    readonly #options: PeerEndpointOptions;
    readonly #channels = new Map<string, Channel>();
    readonly #sockets = new Set<TLSSocket>();
    #server: Server | undefined;

    constructor(options: PeerEndpointOptions) {
        super();
        this.#options = options;
        options.devices.onRevoke((device) => this.#channels.get(device.id)?.close('revoked'));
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

    /** Dial a paired device. Rejects when its certificate is not in the device list (or is revoked). */
    async connect(host: string, port: number, expectedDeviceId?: string): Promise<Channel> {
        return this.#commit(await this.#upgrade(await this.#secureDevice(host, port, expectedDeviceId)));
    }

    /**
     * Reach one paired device through several candidate addresses (`host:port`): RFC 8305 order
     * (first = last good, then IPv6/IPv4 alternating), one attempt every `staggerMs` (250) or at
     * once when the previous one failed. The first to finish TLS and the device-list check wins;
     * the others are closed. `paths` carries the handshake time of every attempt that finished.
     */
    async connectDevice(
        deviceId: string,
        candidates: string[],
        staggerMs = DEFAULT_STAGGER_MS,
    ): Promise<{ channel: Channel; address: string; paths: PathResult[] }> {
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
        return { channel: this.#commit(await this.#upgrade(winner)), address: candidate, paths };
    }

    async #secureDevice(host: string, port: number, expectedDeviceId?: string): Promise<SecuredPath> {
        const socket = this.#dial(host, port);
        const cert = peerCertificate(await this.#secure(socket));
        if (!cert) throw this.#drop(socket, new PeerError('no-certificate', 'peer presented no certificate'));
        const auth = this.#options.devices.authorize(cert.fingerprint);
        if (!auth.ok)
            throw this.#drop(
                socket,
                new PeerError(auth.reason === 'revoked' ? 'revoked' : 'unknown-device', `peer is ${auth.reason}`),
            );
        if (expectedDeviceId !== undefined && auth.device.id !== expectedDeviceId) {
            throw this.#drop(socket, new PeerError('fingerprint-mismatch', 'peer is not the device asked for'));
        }
        return { socket, device: auth.device, fingerprint: cert.fingerprint, address: `${host}:${port}` };
    }

    async #upgrade(path: SecuredPath): Promise<Handshake> {
        const conn = await WsConnection.connect(path.socket, path.address, channelPath(this.#options.app));
        return { conn, device: path.device, fingerprint: path.fingerprint, address: path.address };
    }

    #commit(h: Handshake): Channel {
        const channel = this.#open(h.conn, h.device, true, h.fingerprint);
        this.#options.devices.touch(h.device.id, Date.now(), h.address);
        return this.#channels.get(h.device.id) ?? channel;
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
            const at = address.lastIndexOf(':');
            const host = address.slice(0, at).replace(/^\[|\]$/g, '');
            const port = Number(address.slice(at + 1));
            const socket = this.#dial(host, port);
            try {
                const cert = peerCertificate(await this.#secure(socket));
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
                if (error instanceof PeerError && error.code !== 'closed') throw error;
            }
        }
        throw lastError;
    }

    /** Stop listening and close every channel. */
    async close(): Promise<void> {
        for (const channel of this.#channels.values()) channel.close('endpoint closed');
        for (const socket of this.#sockets) socket.destroy();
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
        this.#track(socket);
        return socket;
    }

    #track(socket: TLSSocket): void {
        this.#sockets.add(socket);
        socket.once('close', () => this.#sockets.delete(socket));
    }

    #secure(socket: TLSSocket): Promise<TLSSocket> {
        return new Promise((resolve, reject) => {
            socket.once('secureConnect', () => resolve(socket));
            socket.once('error', reject);
        });
    }

    #drop(socket: TLSSocket, error: PeerError): PeerError {
        socket.destroy();
        return error;
    }

    async #serve(socket: TLSSocket): Promise<void> {
        this.#track(socket);
        socket.on('error', () => socket.destroy());
        const cert = peerCertificate(socket);
        if (!cert) return void socket.destroy();
        const { devices, pairing, app } = this.#options;
        const auth = devices.authorize(cert.fingerprint);
        if (auth.ok) {
            const conn = await WsConnection.accept(socket, channelPath(app));
            this.#open(conn, auth.device, false, cert.fingerprint);
            devices.touch(auth.device.id);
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

    #open(conn: WsConnection, device: Device, dialledByUs: boolean, fingerprint: string): Channel {
        const { heartbeatMs, deadAfterMs, requestTimeoutMs, handler } = this.#options;
        const options: Partial<ChannelOptions> = { heartbeatMs, deadAfterMs, requestTimeoutMs };
        const channel = new Channel(conn, device, dialledByUs, fingerprint, options);
        channel.handler = handler;
        const existing = this.#channels.get(device.id);
        if (existing?.isOpen) {
            // One channel per device pair: the connection dialled by the lower device id survives.
            const dialler = (c: Channel) => (c.dialledByUs ? this.deviceId : device.id);
            const a = dialler(existing);
            const b = dialler(channel);
            const keepNew = b <= a;
            if (!keepNew) {
                channel.close('duplicate');
                return existing;
            }
            existing.close('duplicate');
        }
        this.#channels.set(device.id, channel);
        channel.once('close', () => {
            if (this.#channels.get(device.id) === channel) this.#channels.delete(device.id);
        });
        this.emit('channel', channel);
        return channel;
    }
}
