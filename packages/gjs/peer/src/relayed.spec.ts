import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { URL } from 'node:url';
import { join } from 'node:path';
import { TLSSocket, connect as tlsConnect } from 'node:tls';
import {
    DeviceList,
    PeerEndpoint,
    PairingSession,
    PeerLink,
    RelayError,
    RelayRooms,
    enrolAtRelay,
    generateIdentity,
} from './index.js';
import type { Channel, DeviceIdentity, PeerEndpointOptions, RelayAccess, RelayRoom, RelayStatus } from './index.js';
import { RelayServer, RelayStore } from './relay/index.js';
import { WsConnection } from './websocket.js';
import { WsStream } from './ws-stream.js';

const APP = 'org.example.relayed';
const DAY_MS = 86_400_000;
/** Nothing listens on it. */
const DEAD = '127.0.0.1:1';

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 8000): Promise<void> {
    const end = Date.now() + ms;
    while (!check() && Date.now() < end) await tick(5);
}
const codeOf = (promise: Promise<unknown>): Promise<string> =>
    promise.then(
        () => 'resolved',
        (error: { code?: string }) => String(error.code),
    );

interface Side {
    identity: DeviceIdentity;
    id: string;
    devices: DeviceList;
    rooms: RelayRooms;
    endpoint: PeerEndpoint;
    port: number;
    statuses: RelayStatus[];
    /** What this side uses as relay. */
    access: RelayAccess | undefined;
    /** Shift of this side's clock. */
    clockMs: number;
}

function firstFailure({ statuses }: Side): string | undefined {
    const failed = statuses.find((status) => status.state === 'failed');
    return (failed?.error as { code?: string } | undefined)?.code;
}

async function side(identity: DeviceIdentity, extra: Partial<PeerEndpointOptions>): Promise<Side> {
    const self = {
        identity,
        id: identity.deviceId,
        devices: new DeviceList(),
        rooms: new RelayRooms(),
        statuses: [],
        access: undefined,
        clockMs: 0,
    } as unknown as Side;
    self.endpoint = new PeerEndpoint({
        identity,
        app: APP,
        name: 'n',
        devices: self.devices,
        attemptTimeoutMs: 3000,
        relay: {
            access: () => self.access,
            rooms: self.rooms,
            delayMs: 100,
            now: () => Date.now() + self.clockMs,
        },
        ...extra,
    });
    self.endpoint.on('relay', (status: RelayStatus) => self.statuses.push(status));
    self.port = await self.endpoint.listen(0);
    return self;
}

function know(owner: Side, other: DeviceIdentity): void {
    owner.devices.add({
        id: other.deviceId,
        name: 'other',
        fingerprint: other.fingerprint,
        publicKey: Buffer.from(other.publicKey).toString('base64url'),
    });
}

/** What two devices agree on when they meet directly. */
function agree(owner: Side, other: Side): void {
    const secret = owner.rooms.ensureSecret(other.id);
    owner.rooms.set(other.id, { secret, fingerprint: other.rooms.certificate.fingerprint });
    other.rooms.set(owner.id, { secret, fingerprint: owner.rooms.certificate.fingerprint });
}

/** Two paired devices that agreed on a room, and a relay that knows both. `low` has the lower id. */
async function setup(extra: Partial<PeerEndpointOptions> = {}) {
    const [first, second] = [generateIdentity(), generateIdentity()].sort((a, b) => (a.deviceId < b.deviceId ? -1 : 1));
    const low = await side(first, extra);
    const high = await side(second, extra);
    know(low, second);
    know(high, first);
    agree(low, high);
    const directory = mkdtempSync(join(tmpdir(), 'gjsify-relayed-store-'));
    const store = new RelayStore(directory);
    const server = new RelayServer({ store, reloadMs: 50 });
    const url = `ws://127.0.0.1:${await server.listen(0)}`;
    const enrol = (name: string): Promise<RelayAccess> => enrolAtRelay({ url }, store.addCode(name).code);
    low.access = await enrol('low');
    high.access = await enrol('high');
    const close = async (): Promise<void> => {
        await low.endpoint.close();
        await high.endpoint.close();
        await server.close();
        rmSync(directory, { recursive: true, force: true });
    };
    return { low, high, store, enrol, server, url, close };
}

/** `waiter` waits at the relay and `dialler` reaches it there. */
async function relayed(waiter: Side, dialler: Side): Promise<Channel> {
    await waiter.endpoint.startRelay();
    await until(() => waiter.statuses.some((status) => status.state === 'waiting'));
    return (await dialler.endpoint.connectDevice(waiter.id, [DEAD])).channel;
}

/** A TCP proxy to `target`. `towardsClient` may hold bytes back; `freeze` stops both directions. */
async function proxy(target: string, towardsClient?: (chunk: Buffer) => Buffer | undefined) {
    const at = target.lastIndexOf(':');
    const sockets: Socket[] = [];
    let isFrozen = false;
    const server: Server = createServer((client) => {
        const upstream = connect({ host: target.slice(0, at), port: Number(target.slice(at + 1)) });
        sockets.push(client, upstream);
        for (const [from, to] of [
            [client, upstream],
            [upstream, client],
        ]) {
            from.on('error', () => undefined);
            from.once('close', () => to.destroy());
        }
        client.on('data', (chunk: Uint8Array) => void (isFrozen || upstream.write(chunk)));
        upstream.on('data', (chunk: Uint8Array) => {
            const out = towardsClient ? towardsClient(Buffer.from(chunk)) : chunk;
            if (!isFrozen && out) client.write(out);
        });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return {
        address: `127.0.0.1:${(server.address() as AddressInfo).port}`,
        freeze: () => (isFrozen = true),
        close: () => {
            for (const socket of sockets) socket.destroy();
            server.close();
        },
    };
}

/** A server that greets like a relay and gives every connection to `serve` after its join. */
async function dishonestRelay(serve: (ws: WsConnection) => void) {
    const server = createServer((socket) => {
        socket.on('error', () => undefined);
        void WsConnection.accept(socket, '/').then((ws) => {
            ws.on('error', () => undefined);
            ws.once('message', () => serve(ws));
            ws.send(JSON.stringify({ t: 'hello', v: 1, nonce: '00'.repeat(32), beat: 50 }));
        });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return { server, url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const JOINED = JSON.stringify({ t: 'joined' });

export default async () => {
    await describe('PeerEndpoint over a relay', async () => {
        await it('reaches a device no direct path reaches, whichever side dials', async () => {
            for (const lowDials of [true, false]) {
                const { low, high, close } = await setup({ handler: async (method) => `did ${method}` });
                const [waiter, dialler] = lowDials ? [high, low] : [low, high];
                const channel = await relayed(waiter, dialler);
                expect(channel.path).toBe('relayed');
                expect(channel.device.id).toBe(waiter.id);
                expect(channel.dialledByUs).toBe(true);
                expect(await channel.request('work')).toBe('did work');
                await until(() => waiter.endpoint.channelFor(dialler.id) !== undefined);
                const back = waiter.endpoint.channelFor(dialler.id) as Channel;
                expect(back.path).toBe('relayed');
                expect(await back.request('more')).toBe('did more');
                expect(dialler.devices.get(waiter.id)?.addresses.length).toBe(0);
                // The waiter waits anew, for the next time.
                await until(() => waiter.statuses.filter((status) => status.state === 'waiting').length === 2);
                expect(waiter.statuses.length).toBe(2);
                await close();
            }
        });

        await it('a relay that changes one byte ends the channel, and nobody gets the changed message', async () => {
            for (const lowDials of [true, false]) {
                const heard: unknown[] = [];
                let waiting: WsConnection | undefined;
                let isChanging = false;
                let changed = 0;
                const meddling = await dishonestRelay((ws) => {
                    if (!waiting) {
                        waiting = ws;
                        return ws.send('{"t":"waiting"}');
                    }
                    const pair = [waiting, ws];
                    // The waiter waits anew, for a connection of its own.
                    waiting = undefined;
                    for (const [from, to] of [pair, [...pair].reverse()]) {
                        from.on('binary', (bytes: Buffer) => {
                            if (isChanging && bytes.length > 0) {
                                bytes[bytes.length - 1] ^= 1;
                                changed++;
                            }
                            to.sendBinary(bytes);
                        });
                        from.once('close', () => to.close());
                        from.send(JOINED);
                    }
                });
                const again = await setup({ handler: async (_method, params) => heard.push(params) });
                for (const one of [again.low, again.high]) (one.access as RelayAccess).url = meddling.url;
                const [waiter, dialler] = lowDials ? [again.high, again.low] : [again.low, again.high];
                const channel = await relayed(waiter, dialler);
                await channel.request('x', 'whole');
                isChanging = true;
                expect(await codeOf(channel.request('x', 'changed'))).toBe('closed');
                expect(changed > 0).toBe(true);
                expect(heard).toStrictEqual(['whole']);
                await again.close();
                meddling.server.close();
            }
        });

        await it('a relay that answers the handshake itself learns no identity and gets no channel', async () => {
            for (const victimIsLow of [true, false]) {
                const { low, high, close } = await setup();
                const victim = victimIsLow ? low : high;
                const names: string[] = [];
                const mallory = generateIdentity();
                const posing = await dishonestRelay((ws) => {
                    ws.send(JOINED);
                    const stream = new WsStream(ws);
                    const credentials = {
                        key: mallory.privateKey,
                        cert: mallory.certificate,
                        rejectUnauthorized: false,
                    };
                    const tls = victimIsLow
                        ? new TLSSocket(stream as unknown as Socket, {
                              isServer: true,
                              requestCert: true,
                              ...credentials,
                          })
                        : tlsConnect({ socket: stream, ...credentials });
                    tls.on('error', () => undefined);
                    tls.once(victimIsLow ? 'secure' : 'secureConnect', () =>
                        names.push(String(tls.getPeerCertificate().subject.CN)),
                    );
                });
                (victim.access as RelayAccess).url = posing.url;
                const peer = victimIsLow ? high.id : low.id;
                expect((await codeOf(victim.endpoint.connectDevice(peer, [DEAD]))) === 'resolved').toBe(false);
                expect(firstFailure(victim)).toBe('fingerprint-mismatch');
                await until(() => names.length > 0);
                expect(names).toStrictEqual([victim.rooms.certificate.deviceId]);
                expect(names[0] === victim.id).toBe(false);
                await close();
                posing.server.close();
            }
        });

        await it('a device joined against itself opens no channel', async () => {
            const { low, high, close } = await setup({ attemptTimeoutMs: 500 });
            const errors: string[] = [];
            const reflect = (from: WsConnection, to: WsConnection): void => {
                from.on('binary', (bytes: Buffer) => to.sendBinary(bytes));
                to.send(JOINED);
            };
            // One relay mirrors the device to itself, the other joins its two connections.
            const mirror = await dishonestRelay((ws) => reflect(ws, ws));
            let first: WsConnection | undefined;
            const crossing = await dishonestRelay((ws) => {
                if (!first) return void (first = ws);
                reflect(first, ws);
                reflect(ws, first);
                first = undefined;
            });
            for (const device of [low, high])
                for (const { url } of [mirror, crossing]) {
                    const peer = device === low ? high.id : low.id;
                    (device.access as RelayAccess).url = url;
                    const attempts = [1, 2].map(() => codeOf(device.endpoint.connectDevice(peer, [DEAD])));
                    errors.push(...(await Promise.all(attempts)));
                }
            expect(errors.length).toBe(8);
            expect(errors.includes('resolved')).toBe(false);
            const failures = [...low.statuses, ...high.statuses].map((s) =>
                s.state === 'failed' ? s.error : undefined,
            );
            expect(failures.length).toBe(8);
            // It is TLS or the device check that failed, not the messages before.
            expect(failures.some((error) => !error || error instanceof RelayError)).toBe(false);
            expect(low.endpoint.channels.length + high.endpoint.channels.length).toBe(0);
            await close();
            mirror.server.close();
            crossing.server.close();
        });

        await it('refuses another paired device in the room than the one it belongs to', async () => {
            const { low, high, enrol, close } = await setup();
            let thirdIdentity = generateIdentity();
            while (thirdIdentity.deviceId < low.id) thirdIdentity = generateIdentity();
            const third = await side(thirdIdentity, {});
            know(low, thirdIdentity);
            know(third, low.identity);
            // The third device learned the room, and even which certificate to expect.
            third.rooms.set(low.id, {
                secret: (low.rooms.get(high.id) as RelayRoom).secret,
                fingerprint: low.rooms.certificate.fingerprint,
            });
            third.access = await enrol('third');
            await third.endpoint.startRelay();
            await until(() => third.statuses.length > 0);
            expect((await codeOf(low.endpoint.connectDevice(high.id, [DEAD]))) === 'resolved').toBe(false);
            expect(firstFailure(low)).toBe('fingerprint-mismatch');
            expect(low.endpoint.channels.length).toBe(0);
            await third.endpoint.close();
            await close();
        });

        await it('pairs nobody over the relay, not even while a pairing is open', async () => {
            const { enrol, close } = await setup();
            const [first, second] = [generateIdentity(), generateIdentity()].sort((a, b) =>
                a.deviceId < b.deviceId ? -1 : 1,
            );
            const { deviceId, fingerprint } = first;
            const session = new PairingSession({ app: APP, deviceId, fingerprint, name: 'n', addresses: [DEAD] });
            const shower = await side(first, { pairing: () => session });
            const stranger = await side(second, {});
            know(stranger, first);
            // The shower waits for a device whose room the stranger learned.
            let paired = generateIdentity();
            // On the stranger's side of the room, or the relay would not join the two.
            while (paired.deviceId < first.deviceId) paired = generateIdentity();
            const secret = shower.rooms.ensureSecret(paired.deviceId);
            know(shower, paired);
            shower.rooms.set(paired.deviceId, { secret, fingerprint: 'ab'.repeat(32) });
            stranger.rooms.set(first.deviceId, { secret, fingerprint: shower.rooms.certificate.fingerprint });
            for (const one of [shower, stranger]) one.access = await enrol(`device ${one.id}`);
            await shower.endpoint.startRelay();
            await until(() => shower.statuses.length > 0);
            expect((await codeOf(stranger.endpoint.connectDevice(first.deviceId, [DEAD]))) === 'resolved').toBe(false);
            await until(() => firstFailure(shower) !== undefined);
            expect(firstFailure(shower)).toBe('fingerprint-mismatch');
            expect(session.state).toBe('open');
            expect(shower.devices.list().length).toBe(1);
            await shower.endpoint.close();
            await stranger.endpoint.close();
            await close();
        });

        await it('a relay that says joined without a device does not make it dial in a loop', async () => {
            const { low, high, close } = await setup();
            let joins = 0;
            const lying = await dishonestRelay((ws) => {
                joins++;
                ws.send('{"t":"waiting"}');
                ws.send(JOINED);
            });
            (low.access as RelayAccess).url = lying.url;
            await low.endpoint.startRelay();
            await until(() => joins >= 4);
            await tick(700);
            expect(joins).toBe(4);
            expect(low.endpoint.channelFor(high.id)).toBeUndefined();
            await close();
            lying.server.close();
        });

        await it('a device revoked during the handshake gets no channel', async () => {
            const { low, high, close } = await setup();
            // TLS still finds the device allowed; it is revoked before the channel opens.
            const get = high.rooms.get.bind(high.rooms);
            let isWaiting = false;
            high.rooms.get = (id) => {
                const room = get(id);
                if (isWaiting) high.devices.revoke(low.id);
                return room;
            };
            await high.endpoint.startRelay();
            await until(() => high.statuses.length > 0);
            isWaiting = true;
            const outcome = await low.endpoint.connectDevice(high.id, [DEAD]).catch(() => undefined);
            await until(() => !(outcome?.channel.isOpen ?? false));
            expect(outcome?.channel.isOpen ?? false).toBe(false);
            expect(high.devices.get(low.id)?.revokedAt === undefined).toBe(false);
            expect(high.endpoint.channels.length).toBe(0);
            await close();
        });

        await it('both sides dialling at once end on one channel', async () => {
            const { low, high, close } = await setup({ handler: async () => 'ok' });
            for (const { endpoint, statuses } of [low, high]) {
                await endpoint.startRelay();
                await until(() => statuses.length > 0);
            }
            await Promise.all([
                low.endpoint.connectDevice(high.id, [DEAD]),
                high.endpoint.connectDevice(low.id, [DEAD]),
            ]);
            await tick(300);
            const ends = [low.endpoint.channelFor(high.id), high.endpoint.channelFor(low.id)];
            for (const end of ends) expect(await end?.request('x')).toBe('ok');
            expect(ends[0]?.dialledByUs === ends[1]?.dialledByUs).toBe(false);
            await close();
        });

        await it('a closed endpoint stays away from the relay when a device is revoked', async () => {
            const { low, high, server, close } = await setup();
            const third = generateIdentity();
            know(high, third);
            high.rooms.set(third.deviceId, { secret: new Uint8Array(32), fingerprint: 'ab'.repeat(32) });
            await high.endpoint.startRelay();
            await until(() => server.stats.waiting === 2);
            await high.endpoint.close();
            await until(() => server.stats.waiting === 0);
            high.statuses.length = 0;
            high.devices.revoke(third.deviceId);
            await tick(200);
            expect(server.stats.waiting).toBe(0);
            expect(high.statuses.length).toBe(0);
            expect(high.rooms.get(third.deviceId)).toBeUndefined();
            expect(high.rooms.get(low.id) === undefined).toBe(false);
            await close();
        });

        await it('a wrong key is refused, and a revoked one loses its channel and its access', async () => {
            const { low, high, store, enrol, close } = await setup();
            const good = high.access as RelayAccess;
            high.access = { ...good, key: generateIdentity().privateKey };
            await low.endpoint.startRelay();
            await until(() => low.statuses.length > 0);
            const failedWith = async (): Promise<string | undefined> => {
                high.statuses.length = 0;
                expect((await codeOf(high.endpoint.connectDevice(low.id, [DEAD]))) === 'resolved').toBe(false);
                return firstFailure(high);
            };
            expect(await failedWith()).toBe('denied');
            high.access = good;
            const { channel } = await high.endpoint.connectDevice(low.id, [DEAD]);
            expect(channel.isOpen).toBe(true);
            store.revoke(store.devices().find(({ name }) => name === 'high')?.id ?? '');
            await until(() => !channel.isOpen);
            expect(channel.isOpen).toBe(false);
            expect(await failedWith()).toBe('denied');
            high.access = await enrol('high again');
            expect((await high.endpoint.connectDevice(low.id, [DEAD])).channel.path).toBe('relayed');
            await close();
        });

        await it('finds the room of yesterday and of tomorrow', async () => {
            for (const shift of [-DAY_MS, DAY_MS]) {
                const { low, high, close } = await setup();
                low.clockMs = shift;
                expect((await relayed(high, low)).path).toBe('relayed');
                await close();
            }
        });

        await it('waits again after the relay was away', async () => {
            const { low, high, server, store, url, close } = await setup();
            await high.endpoint.startRelay();
            await until(() => high.statuses.length > 0);
            await server.close();
            await until(() => high.statuses.some((status) => status.state === 'failed'));
            const again = new RelayServer({ store });
            await again.listen(Number(new URL(url).port));
            await until(() => again.stats.waiting > 0, 10_000);
            expect((await low.endpoint.connectDevice(high.id, [DEAD])).channel.path).toBe('relayed');
            await close();
            await again.close();
        });

        await it('gives a silent direct path a head start, not the whole attempt', async () => {
            const { low, high, close } = await setup();
            const silent = createServer(() => undefined).listen(0, '127.0.0.1');
            await once(silent, 'listening');
            const address = `127.0.0.1:${(silent.address() as AddressInfo).port}`;
            await high.endpoint.startRelay();
            await until(() => high.statuses.length > 0);
            const started = Date.now();
            const { channel } = await low.endpoint.connectDevice(high.id, [address]);
            expect(channel.path).toBe('relayed');
            expect(Date.now() - started < 2900).toBe(true);
            await close();
            silent.close();
        });

        await it('ends an attempt on a silent address after the timeout', async () => {
            const { low, high, close } = await setup({ attemptTimeoutMs: 200, relay: undefined });
            const silent = createServer(() => undefined).listen(0, '127.0.0.1');
            await once(silent, 'listening');
            const address = `127.0.0.1:${(silent.address() as AddressInfo).port}`;
            const started = Date.now();
            expect(await codeOf(low.endpoint.connectDevice(high.id, [address]))).toBe('timeout');
            expect(Date.now() - started < 2000).toBe(true);
            await close();
            silent.close();
        });
    });

    await describe('room secrets between devices', async () => {
        await it('the two agree on a direct channel, whoever dialled', async () => {
            for (const lowDials of [true, false]) {
                const { low, high, close } = await setup();
                low.rooms.delete(high.id);
                high.rooms.delete(low.id);
                const [from, to] = lowDials ? [low, high] : [high, low];
                await from.endpoint.connect('127.0.0.1', to.port);
                await until(() => low.rooms.get(high.id) !== undefined);
                const [mine, theirs] = [low.rooms.get(high.id), high.rooms.get(low.id)] as RelayRoom[];
                expect(Buffer.from(mine.secret).equals(Buffer.from(theirs.secret))).toBe(true);
                expect(mine.fingerprint).toBe(high.rooms.certificate.fingerprint);
                expect(theirs.fingerprint).toBe(low.rooms.certificate.fingerprint);
                await close();
            }
        });

        await it('takes no secret through the relay or from the higher id, and never asks the app', async () => {
            const asked: string[] = [];
            const { low, high, close } = await setup({ handler: async (method) => asked.push(method) });
            const params = { secret: Buffer.alloc(32, 9).toString('base64url'), fingerprint: 'ab'.repeat(32) };
            const overRelay = await relayed(high, low);
            expect(await codeOf(overRelay.request('relay.room', params))).toBe('refused');
            const direct = await high.endpoint.connect('127.0.0.1', low.port);
            expect(await codeOf(direct.request('relay.room', params))).toBe('refused');
            expect(asked.length).toBe(0);
            await close();
        });

        await it('hears nothing more from a device it just revoked, no secret either', async () => {
            const asked: string[] = [];
            const { low, high, close } = await setup({ handler: async (method) => asked.push(method) });
            const direct = await low.endpoint.connect('127.0.0.1', high.port);
            await until(() => high.endpoint.channelFor(low.id) !== undefined);
            await direct.request('before');
            high.devices.revoke(low.id);
            const secret = Buffer.alloc(32, 9).toString('base64url');
            const room = { secret, fingerprint: 'ab'.repeat(32) };
            const late = [direct.request('after'), direct.request('relay.room', room)].map(codeOf);
            expect(await Promise.all(late)).toStrictEqual(['closed', 'closed']);
            expect(asked).toStrictEqual(['before']);
            expect(high.rooms.get(low.id)).toBeUndefined();
            await close();
        });

        await it('revoking a device deletes its secret, stops waiting for it and closes its channel', async () => {
            const { low, high, server, close } = await setup();
            const channel = await relayed(high, low);
            await until(() => server.stats.waiting === 1 && high.endpoint.channelFor(low.id) !== undefined);
            high.devices.revoke(low.id);
            await until(() => server.stats.waiting === 0 && !channel.isOpen);
            expect(server.stats.waiting).toBe(0);
            expect(channel.isOpen).toBe(false);
            expect(high.rooms.get(low.id)).toBeUndefined();
            await close();
        });
    });

    await describe('direct beats relayed', async () => {
        await it('replaces the relayed channel and lets its request finish', async () => {
            for (const lowDials of [true, false]) {
                let answer: (value: string) => void = () => undefined;
                const { low, high, close } = await setup({
                    handler: (method) => (method === 'slow' ? new Promise((resolve) => (answer = resolve)) : 'fast'),
                });
                const old = await relayed(high, low);
                await until(() => high.endpoint.channelFor(low.id) !== undefined);
                const oldBack = high.endpoint.channelFor(low.id) as Channel;
                const reasons: string[] = [];
                for (const channel of [old, oldBack]) channel.once('close', (reason: string) => reasons.push(reason));
                const slow = old.request('slow');
                const [from, to] = lowDials ? [low, high] : [high, low];
                await from.endpoint.connectDirect(to.id, [`127.0.0.1:${to.port}`]);
                await until(() => old.isDraining && oldBack.isDraining);
                expect(low.endpoint.channelFor(high.id)?.path).toBe('direct');
                expect(high.endpoint.channelFor(low.id)?.path).toBe('direct');
                expect(await codeOf(old.request('new'))).toBe('closed');
                expect(await low.endpoint.channelFor(high.id)?.request('new')).toBe('fast');
                await tick(100);
                expect(old.isOpen && oldBack.isOpen).toBe(true);
                answer('done');
                expect(await slow).toBe('done');
                await until(() => reasons.length === 2);
                expect(reasons).toStrictEqual(['replaced', 'replaced']);
                expect(low.endpoint.channels.length).toBe(1);
                expect(high.endpoint.channels.length).toBe(1);
                await close();
            }
        });

        await it('lets a blob transfer on the relayed channel finish', async () => {
            const { low, high, close } = await setup();
            const dir = mkdtempSync(join(tmpdir(), 'gjsify-relayed-'));
            const old = await relayed(high, low);
            await until(() => high.endpoint.channelFor(low.id) !== undefined);
            const receiver = high.endpoint.channelFor(low.id) as Channel;
            receiver.onBlobOffer(() => ({ accept: true, dir, maxBytes: 1_000_000 }));
            let more: () => void = () => undefined;
            const gate = new Promise<void>((resolve) => (more = resolve));
            async function* pieces() {
                yield Buffer.alloc(300_000, 1);
                await gate;
                yield Buffer.alloc(300_000, 2);
            }
            const sending = old.sendBlob({ name: 'x', size: 600_000 }, pieces());
            await tick(100);
            await low.endpoint.connectDirect(high.id, [`127.0.0.1:${high.port}`]);
            await until(() => receiver.isDraining);
            expect(old.isDraining && old.isOpen).toBe(true);
            expect(await codeOf(old.sendBlob({ name: 'y' }, Buffer.alloc(1)))).toBe('closed');
            more();
            expect(typeof (await sending).tid).toBe('string');
            await until(() => !old.isOpen && !receiver.isOpen);
            expect(old.isOpen || receiver.isOpen).toBe(false);
            await close();
            rmSync(dir, { recursive: true, force: true });
        });

        await it('refuses a relayed path beside a working direct channel, and takes it for a dead one', async () => {
            const { low, high, close } = await setup();
            const line = await proxy(`127.0.0.1:${high.port}`);
            await high.endpoint.startRelay();
            await until(() => high.statuses.length > 0);
            const { channel: direct } = await low.endpoint.connectDirect(high.id, [line.address]);
            await until(() => high.endpoint.channelFor(low.id) !== undefined);
            const { channel: kept } = await low.endpoint.connectDevice(high.id, [DEAD]);
            expect(kept === direct).toBe(true);
            expect(high.endpoint.channelFor(low.id)?.path).toBe('direct');
            // Only this side notices that the line is dead.
            line.freeze();
            direct.close('gone');
            const { channel } = await low.endpoint.connectDevice(high.id, [DEAD]);
            expect(channel.path).toBe('relayed');
            await until(() => high.endpoint.channelFor(low.id)?.path === 'relayed');
            expect(high.endpoint.channelFor(low.id)?.path).toBe('relayed');
            await close();
            line.close();
        });

        await it('a link leaves the relay when the device is discovered, on both sides', async () => {
            const { low, high, close } = await setup();
            await high.endpoint.startRelay();
            await until(() => high.statuses.length > 0);
            let candidates = [DEAD];
            const quiet = { baseDelayMs: 20, watch: async () => () => undefined };
            const link = new PeerLink(low.endpoint, high.id, { candidates: () => candidates, ...quiet });
            const back = new PeerLink(high.endpoint, low.id, { candidates: () => [DEAD], ...quiet });
            await link.start();
            await until(() => link.channel !== undefined);
            await back.start();
            await until(() => back.channel !== undefined);
            expect(link.channel?.path).toBe('relayed');
            link.discovered();
            await tick(200);
            expect(link.channel?.path).toBe('relayed');
            candidates = [`127.0.0.1:${high.port}`];
            link.discovered();
            await until(() => link.channel?.path === 'direct' && back.channel?.path === 'direct');
            expect(link.channel?.path).toBe('direct');
            expect(back.channel?.path).toBe('direct');
            const settled = link.channel;
            await tick(300);
            expect(link.channel === settled).toBe(true);
            link.stop();
            back.stop();
            await close();
        });
    });
};
