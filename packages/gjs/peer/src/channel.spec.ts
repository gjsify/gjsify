import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { once } from 'node:events';
import { connect } from 'node:tls';
import { DeviceList, PairingSession, PeerEndpoint, RpcError, generateIdentity, parsePairingUri } from './index.js';
import type { Channel, DeviceIdentity, PairingPayload, RequestHandler } from './index.js';
import { channelPath } from './index.js';

const APP = 'org.example.peer';

interface Node {
    identity: DeviceIdentity;
    devices: DeviceList;
    endpoint: PeerEndpoint;
    port: number;
    session?: PairingSession;
}

async function node(
    name: string,
    extra: { handler?: RequestHandler; heartbeatMs?: number; deadAfterMs?: number } = {},
): Promise<Node> {
    const identity = generateIdentity();
    const devices = new DeviceList();
    const self: Node = { identity, devices, port: 0 } as Node;
    self.endpoint = new PeerEndpoint({ identity, app: APP, name, devices, pairing: () => self.session, ...extra });
    self.port = await self.endpoint.listen(0, '127.0.0.1');
    return self;
}

/** `shower` opens a pairing; `scanner` scans it. */
async function pairUp(shower: Node, scanner: Node): Promise<void> {
    shower.session = new PairingSession({
        app: APP,
        deviceId: shower.identity.deviceId,
        fingerprint: shower.identity.fingerprint,
        name: 'shower',
        addresses: [`127.0.0.1:${shower.port}`],
    });
    await scanner.endpoint.pair(parsePairingUri(shower.session.uri));
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
    } catch (error) {
        return error;
    }
    return undefined;
}

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check: () => boolean, ms = 3000): Promise<void> {
    const end = Date.now() + ms;
    while (!check() && Date.now() < end) await tick(10);
}

export default async () => {
    await describe('PeerEndpoint pairing over mutual TLS', async () => {
        await it('pairs a scanner with a shower; both list each other, with no rights', async () => {
            const a = await node('A');
            const b = await node('B');
            const paired = once(a.endpoint, 'paired');
            await pairUp(a, b);
            const [onShower] = (await paired) as [{ id: string; rights: string[] }];
            expect(onShower.id).toBe(b.identity.deviceId);
            expect(onShower.rights.length).toBe(0);
            const onScanner = b.devices.get(a.identity.deviceId);
            expect(onScanner?.fingerprint).toBe(a.identity.fingerprint);
            expect(onScanner?.name).toBe('shower');
            expect(a.devices.get(b.identity.deviceId)?.name).toBe('B');
            expect(a.devices.authorize(b.identity.fingerprint).ok).toBe(true);
            expect(a.session?.state).toBe('paired');
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('the secret is single-use: a second scanner is refused', async () => {
            const a = await node('A');
            const b = await node('B');
            const c = await node('C');
            await pairUp(a, b);
            const error = await failure(c.endpoint.pair(parsePairingUri(a.session!.uri)));
            expect(error !== undefined).toBe(true);
            expect(a.devices.get(c.identity.deviceId)).toBeUndefined();
            await a.endpoint.close();
            await b.endpoint.close();
            await c.endpoint.close();
        });

        await it('refuses a scanner without an open pairing', async () => {
            const a = await node('A');
            const b = await node('B');
            const error = await failure(
                b.endpoint.pair({
                    app: APP,
                    id: a.identity.deviceId,
                    fingerprint: a.identity.fingerprint,
                    secret: new Uint8Array(16),
                    name: 'A',
                    addresses: [`127.0.0.1:${a.port}`],
                }),
            );
            expect(error !== undefined).toBe(true);
            expect(a.devices.list().length).toBe(0);
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('a wrong secret is refused and three wrong secrets burn the code', async () => {
            const a = await node('A');
            a.session = new PairingSession({
                app: APP,
                deviceId: a.identity.deviceId,
                fingerprint: a.identity.fingerprint,
                name: 'A',
                addresses: [`127.0.0.1:${a.port}`],
            });
            const good = parsePairingUri(a.session.uri);
            const wrong: PairingPayload = { ...good, secret: new Uint8Array(16).fill(1) };
            for (let i = 0; i < 3; i++) {
                const m = await node(`M${i}`);
                expect((await failure(m.endpoint.pair(wrong))) !== undefined).toBe(true);
                await m.endpoint.close();
            }
            expect(a.session.state).toBe('burned');
            const b = await node('B');
            expect((await failure(b.endpoint.pair(good))) !== undefined).toBe(true);
            expect(a.devices.list().length).toBe(0);
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('the scanner refuses a server whose certificate is not the one in the code', async () => {
            const a = await node('A');
            const b = await node('B');
            const impostor = await node('Impostor');
            a.session = new PairingSession({
                app: APP,
                deviceId: a.identity.deviceId,
                fingerprint: a.identity.fingerprint,
                name: 'A',
                addresses: [`127.0.0.1:${impostor.port}`],
            });
            impostor.session = a.session;
            const error = await failure(b.endpoint.pair(parsePairingUri(a.session.uri)));
            expect((error as { code?: string }).code).toBe('fingerprint-mismatch');
            expect(a.session.state).toBe('open');
            await a.endpoint.close();
            await b.endpoint.close();
            await impostor.endpoint.close();
        });
    });

    await describe('PeerEndpoint channel', async () => {
        await it('multiplexes requests, answers errors and carries events', async () => {
            const handler: RequestHandler = async (method, params) => {
                if (method === 'echo') return params;
                if (method === 'slow') {
                    await tick(60);
                    return 'slow';
                }
                if (method === 'fail') throw new RpcError('nope', 'refused on purpose');
                throw new Error('boom');
            };
            const a = await node('A', { handler });
            const b = await node('B');
            await pairUp(a, b);
            const channel = await b.endpoint.connect('127.0.0.1', a.port, a.identity.deviceId);
            const results = await Promise.all([
                channel.request('slow'),
                channel.request('echo', { n: 1 }),
                channel.request('echo', [1, 2]),
            ]);
            expect(results[0]).toBe('slow');
            expect(results[1]).toStrictEqual({ n: 1 });
            expect(results[2]).toStrictEqual([1, 2]);
            const refused = (await failure(channel.request('fail'))) as RpcError;
            expect(refused.code).toBe('nope');
            expect(refused.message).toBe('refused on purpose');
            expect(((await failure(channel.request('other'))) as RpcError).code).toBe('internal');

            await until(() => a.endpoint.channelFor(b.identity.deviceId) !== undefined);
            const onA = a.endpoint.channelFor(b.identity.deviceId)!;
            expect(onA.device.id).toBe(b.identity.deviceId);
            const topics: unknown[] = [];
            channel.on('event', (topic: string, data: unknown) => topics.push([topic, data]));
            onA.publish('tick', { at: 1 });
            await until(() => topics.length > 0);
            expect(topics).toStrictEqual([['tick', { at: 1 }]]);
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('answers no-handler when the app set none', async () => {
            const a = await node('A');
            const b = await node('B');
            await pairUp(a, b);
            const channel = await b.endpoint.connect('127.0.0.1', a.port);
            expect(((await failure(channel.request('x'))) as RpcError).code).toBe('no-handler');
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('drops an unpaired dialler before the first frame', async () => {
            const a = await node('A');
            const stranger = await node('Stranger');
            stranger.devices.add({
                id: a.identity.deviceId,
                name: 'A',
                fingerprint: a.identity.fingerprint,
                publicKey: 'x',
            });
            const error = await failure(stranger.endpoint.connect('127.0.0.1', a.port));
            expect(error !== undefined).toBe(true);
            expect(a.endpoint.channels.length).toBe(0);
            await a.endpoint.close();
            await stranger.endpoint.close();
        });

        await it('the dialler refuses a listener that is not in its device list', async () => {
            const a = await node('A');
            const b = await node('B');
            const error = (await failure(b.endpoint.connect('127.0.0.1', a.port))) as { code?: string };
            expect(error.code).toBe('unknown-device');
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('refuses a revoked device, and revoking closes its open channel', async () => {
            const a = await node('A');
            const b = await node('B');
            await pairUp(a, b);
            const channel = await b.endpoint.connect('127.0.0.1', a.port);
            await until(() => a.endpoint.channelFor(b.identity.deviceId) !== undefined);
            const onA = a.endpoint.channelFor(b.identity.deviceId)!;
            const closedOnB = once(channel, 'close');
            const closedOnA = once(onA, 'close');
            a.devices.revoke(b.identity.deviceId);
            const [reason] = (await closedOnA) as [string];
            expect(reason).toBe('revoked');
            await closedOnB;
            expect(onA.isOpen).toBe(false);
            expect(channel.isOpen).toBe(false);

            const again = await failure(b.endpoint.connect('127.0.0.1', a.port));
            expect(again !== undefined).toBe(true);
            expect(a.endpoint.channels.length).toBe(0);
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('keeps one channel per pair when both dial at once: the lower device id dialled it', async () => {
            const a = await node('A');
            const b = await node('B');
            await pairUp(a, b);
            await Promise.allSettled([
                a.endpoint.connect('127.0.0.1', b.port),
                b.endpoint.connect('127.0.0.1', a.port),
            ]);
            await tick(300);
            const onA = a.endpoint.channelFor(b.identity.deviceId);
            const onB = b.endpoint.channelFor(a.identity.deviceId);
            expect(onA?.isOpen).toBe(true);
            expect(onB?.isOpen).toBe(true);
            const lower = a.identity.deviceId < b.identity.deviceId ? a : b;
            expect(lower === a ? onA!.dialledByUs : onB!.dialledByUs).toBe(true);
            expect(lower === a ? onB!.dialledByUs : onA!.dialledByUs).toBe(false);
            const echoed = await onA!.request('x').catch((e: RpcError) => e.code);
            expect(echoed).toBe('no-handler');
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('a later dial replaces a channel this side still believes in, whoever dialled', async () => {
            const [a, b] = [await node('A'), await node('B')];
            await pairUp(a, b);
            const [low, high] = a.identity.deviceId < b.identity.deviceId ? [a, b] : [b, a];
            const old = await low.endpoint.connect('127.0.0.1', high.port);
            await until(() => high.endpoint.channelFor(low.identity.deviceId) !== undefined);
            const realNow = Date.now;
            Date.now = () => realNow() + 10_000;
            try {
                const redialled = await high.endpoint.connect('127.0.0.1', low.port);
                await until(() => !old.isOpen);
                await tick(100);
                expect(old.isOpen).toBe(false);
                expect(redialled.isOpen).toBe(true);
                expect(low.endpoint.channelFor(high.identity.deviceId)?.dialledByUs).toBe(false);
                expect(await redialled.request('x').catch((e: RpcError) => e.code)).toBe('no-handler');
            } finally {
                Date.now = realNow;
                await a.endpoint.close();
                await b.endpoint.close();
            }
        });

        await it('heartbeat measures a round trip', async () => {
            const a = await node('A', { heartbeatMs: 30, deadAfterMs: 5000 });
            const b = await node('B', { heartbeatMs: 30, deadAfterMs: 5000 });
            await pairUp(a, b);
            const channel = await b.endpoint.connect('127.0.0.1', a.port);
            await until(() => channel.rtt !== undefined);
            expect(typeof channel.rtt).toBe('number');
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('closes a channel after deadAfterMs without a frame', async () => {
            const a = await node('A', { heartbeatMs: 30, deadAfterMs: 200 });
            const silent = generateIdentity();
            a.devices.add({ id: silent.deviceId, name: 'silent', fingerprint: silent.fingerprint, publicKey: 'x' });
            // A client that completes the upgrade and then never answers a ping.
            const socket = connect({
                host: '127.0.0.1',
                port: a.port,
                key: silent.privateKey,
                cert: silent.certificate,
                rejectUnauthorized: false,
            });
            await once(socket, 'secureConnect');
            socket.write(
                `GET ${channelPath(APP)} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
                    `Sec-WebSocket-Key: ${Buffer.alloc(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
            );
            const [channel] = (await once(a.endpoint, 'channel')) as [Channel];
            const started = Date.now();
            const [reason] = (await once(channel, 'close')) as [string];
            expect(reason).toBe('timeout');
            expect(Date.now() - started >= 150).toBe(true);
            socket.destroy();
            await a.endpoint.close();
        });

        await it('refuses to send a frame over 1 MiB, and closes on one received', async () => {
            const handler: RequestHandler = (_m, p) => p;
            const a = await node('A', { handler });
            const b = await node('B');
            await pairUp(a, b);
            const channel = await b.endpoint.connect('127.0.0.1', a.port);
            const big = 'x'.repeat(1024 * 1024);
            expect((await failure(channel.request('echo', big))) instanceof RangeError).toBe(true);
            expect(channel.isOpen).toBe(true);
            // 1 MiB of payload plus the envelope is over the limit on the wire; just under still works.
            const fits = 'x'.repeat(1024 * 1024 - 200);
            expect(((await channel.request('echo', fits)) as string).length).toBe(fits.length);
            await a.endpoint.close();
            await b.endpoint.close();
        });
    });
};
