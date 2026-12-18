import { describe, it, expect } from '@gjsify/unit';
import { once } from 'node:events';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import {
    DeviceList,
    PairingSession,
    PeerEndpoint,
    PeerLink,
    generateIdentity,
    orderCandidates,
    parsePairingUri,
    raceCandidates,
    splitAddress,
} from './index.js';
import type { Channel } from './index.js';

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 5000): Promise<void> {
    const end = Date.now() + ms;
    while (!check() && Date.now() < end) await tick(10);
}

const APP = 'org.example.race';

async function pair() {
    const make = async () => {
        const identity = generateIdentity();
        const devices = new DeviceList();
        const self = {
            identity,
            devices,
            port: 0,
            session: undefined as PairingSession | undefined,
            endpoint: undefined as unknown as PeerEndpoint,
        };
        self.endpoint = new PeerEndpoint({
            identity,
            app: APP,
            name: 'n',
            devices,
            pairing: () => self.session,
            heartbeatMs: 40,
            deadAfterMs: 400,
        });
        self.port = await self.endpoint.listen(0, '127.0.0.1');
        return self;
    };
    const a = await make();
    const b = await make();
    a.session = new PairingSession({
        app: APP,
        deviceId: a.identity.deviceId,
        fingerprint: a.identity.fingerprint,
        name: 'a',
        addresses: [`127.0.0.1:${a.port}`],
    });
    await b.endpoint.pair(parsePairingUri(a.session.uri));
    return { a, b };
}

export default async () => {
    await describe('orderCandidates (RFC 8305)', async () => {
        await it('keeps the last good first, then alternates IPv6 and IPv4', async () => {
            const out = orderCandidates(['1.1.1.1:1', '2.2.2.2:1', '3.3.3.3:1', '[::2]:1', '[::3]:1', '1.1.1.1:1']);
            expect(out).toStrictEqual(['1.1.1.1:1', '[::2]:1', '2.2.2.2:1', '[::3]:1', '3.3.3.3:1']);
        });
        await it('splits host and port, brackets or not', async () => {
            expect(splitAddress('[fe80::1]:47000')).toStrictEqual({ host: 'fe80::1', port: 47000 });
            expect(splitAddress('host.example:9')).toStrictEqual({ host: 'host.example', port: 9 });
        });
    });

    await describe('raceCandidates', async () => {
        await it('starts the next attempt after the stagger, first to finish wins, the loser is disposed', async () => {
            const started: Array<[string, number]> = [];
            const t0 = Date.now();
            const disposed: string[] = [];
            const result = await raceCandidates(
                ['slow', 'fast'],
                async (c) => {
                    started.push([c, Date.now() - t0]);
                    await tick(c === 'slow' ? 400 : 10);
                    return c;
                },
                (c) => disposed.push(c),
                100,
            );
            expect(result.winner).toBe('fast');
            expect(started[1][1] >= 90).toBe(true);
            await until(() => disposed.length > 0);
            expect(disposed).toStrictEqual(['slow']);
        });
        await it('a failure starts the next at once', async () => {
            const t0 = Date.now();
            const result = await raceCandidates(
                ['bad', 'good'],
                async (c) => {
                    if (c === 'bad') throw new Error('refused');
                    return c;
                },
                () => undefined,
                5000,
            );
            expect(result.candidate).toBe('good');
            expect(Date.now() - t0 < 1000).toBe(true);
        });
        await it('rejects with the last error when all fail, and when there are none', async () => {
            let error: Error | undefined;
            await raceCandidates(
                ['x', 'y'],
                async (c) => Promise.reject(new Error(c)),
                () => undefined,
                10,
            ).catch((e) => (error = e));
            expect(error?.message).toBeDefined();
            error = undefined;
            await raceCandidates(
                [],
                async () => 1,
                () => undefined,
            ).catch((e) => (error = e));
            expect(error !== undefined).toBe(true);
        });
    });

    await describe('PeerEndpoint.connectDevice', async () => {
        await it('skips a refused port and a silent one, and ends with one channel', async () => {
            const { a, b } = await pair();
            const silent = createServer(); // accepts, never speaks TLS
            silent.listen(0, '127.0.0.1');
            await once(silent, 'listening');
            const silentPort = (silent.address() as AddressInfo).port;
            const { channel, address, paths } = await b.endpoint.connectDevice(
                a.identity.deviceId,
                [`127.0.0.1:${silentPort}`, '127.0.0.1:1', `127.0.0.1:${a.port}`],
                50,
            );
            expect(address).toBe(`127.0.0.1:${a.port}`);
            expect(channel.isOpen).toBe(true);
            expect(paths.length).toBe(1);
            await until(() => a.endpoint.channelFor(b.identity.deviceId) !== undefined);
            expect(a.endpoint.channels.length).toBe(1);
            silent.close();
            await a.endpoint.close();
            await b.endpoint.close();
        });
    });

    await describe('PeerLink', async () => {
        await it('reconnects after the channel drops, and on a network change', async () => {
            const { a, b } = await pair();
            let changed: () => void = () => undefined;
            const link = new PeerLink(b.endpoint, a.identity.deviceId, {
                candidates: () => [`127.0.0.1:${a.port}`],
                baseDelayMs: 20,
                staggerMs: 20,
                watch: async (cb) => {
                    changed = cb;
                    return () => undefined;
                },
            });
            const channels: Channel[] = [];
            link.on('channel', (c: Channel) => channels.push(c));
            await link.start();
            await until(() => channels.length === 1);
            expect(link.channel?.isOpen).toBe(true);

            // The far side hangs up.
            a.endpoint.channelFor(b.identity.deviceId)?.close('bye');
            await until(() => channels.length === 2);
            expect(channels[1] !== channels[0]).toBe(true);

            // A network change with a channel that still answers keeps it: a flapping monitor (a VPN,
            // IPv6 privacy addresses) used to tear down a healthy channel every few seconds.
            changed();
            await new Promise((resolve) => setTimeout(resolve, 300));
            expect(channels.length).toBe(2);
            expect(link.channel === channels[1]).toBe(true);

            // An explicit reconnect still races again.
            link.reconnectNow();
            await until(() => channels.length === 3);
            expect(channels[1].isOpen).toBe(false);
            expect(link.channel === channels[2]).toBe(true);
            expect((await channels[2].request('x').catch((e) => e.code)) as string).toBe('no-handler');
            link.stop();
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('backs off while nothing answers, then connects once the listener is there', async () => {
            const { a, b } = await pair();
            const probe = createServer();
            probe.listen(0, '127.0.0.1');
            await once(probe, 'listening');
            const freePort = (probe.address() as AddressInfo).port;
            probe.close();
            await once(probe, 'close');
            let target = `127.0.0.1:${freePort}`;
            const link = new PeerLink(b.endpoint, a.identity.deviceId, {
                candidates: () => [target],
                baseDelayMs: 30,
                maxDelayMs: 120,
                staggerMs: 10,
                watch: async () => () => undefined,
            });
            const delays: number[] = [];
            link.on('retry', (d: number) => delays.push(d));
            const up: Channel[] = [];
            link.on('channel', (c: Channel) => up.push(c));
            await link.start();
            await until(() => delays.length >= 3);
            expect(delays[1] > delays[0] * 1.5).toBe(true);
            expect(delays.every((d) => d <= 120 * 1.25)).toBe(true);
            target = `127.0.0.1:${a.port}`;
            await until(() => up.length === 1);
            expect(up.length).toBe(1);
            link.stop();
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('two links dialling each other settle on one channel and stay there', async () => {
            const { a, b } = await pair();
            const bPort = b.port;
            const linkA = new PeerLink(a.endpoint, b.identity.deviceId, {
                candidates: () => [`127.0.0.1:${bPort}`],
                baseDelayMs: 20,
                staggerMs: 10,
                watch: async () => () => undefined,
            });
            const linkB = new PeerLink(b.endpoint, a.identity.deviceId, {
                candidates: () => [`127.0.0.1:${a.port}`],
                baseDelayMs: 20,
                staggerMs: 10,
                watch: async () => () => undefined,
            });
            const opened = { a: 0, b: 0 };
            a.endpoint.on('channel', () => opened.a++);
            b.endpoint.on('channel', () => opened.b++);
            await Promise.all([linkA.start(), linkB.start()]);
            await until(() => linkA.channel !== undefined && linkB.channel !== undefined);
            await tick(300);
            const settled = { ...opened };
            await tick(700);
            // No new channel once settled: the old loop opened one every retry.
            expect(opened.a).toBe(settled.a);
            expect(opened.b).toBe(settled.b);
            expect(linkA.channel?.isOpen).toBe(true);
            expect(linkB.channel?.isOpen).toBe(true);
            expect(a.endpoint.channels.length).toBe(1);
            expect(b.endpoint.channels.length).toBe(1);
            linkA.stop();
            linkB.stop();
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('a losing path never replaces the winner on the far side', async () => {
            const { a, b } = await pair();
            // Two paths to one listener, both fast: the loser used to finish its upgrade too and
            // displace the winner on the far side, so the link redialled forever.
            const link = new PeerLink(b.endpoint, a.identity.deviceId, {
                candidates: () => [`127.0.0.1:${a.port}`, `[::ffff:127.0.0.1]:${a.port}`],
                baseDelayMs: 20,
                staggerMs: 0,
                watch: async () => () => undefined,
            });
            const up: Channel[] = [];
            link.on('channel', (c: Channel) => up.push(c));
            let accepted = 0;
            a.endpoint.on('channel', () => accepted++);
            await link.start();
            await until(() => up.length === 1);
            await tick(500);
            expect(up.length).toBe(1);
            expect(accepted).toBe(1);
            expect(link.channel?.isOpen).toBe(true);
            link.stop();
            await a.endpoint.close();
            await b.endpoint.close();
        });

        await it('the link races again when the far side closes the channel', async () => {
            const { a, b } = await pair();
            const link = new PeerLink(b.endpoint, a.identity.deviceId, {
                candidates: () => [`127.0.0.1:${a.port}`],
                baseDelayMs: 20,
                staggerMs: 20,
                watch: async () => () => undefined,
            });
            const up: Channel[] = [];
            link.on('channel', (c: Channel) => up.push(c));
            await link.start();
            await until(() => up.length === 1);
            const reasons: string[] = [];
            up[0].on('close', (r: string) => reasons.push(r));
            a.endpoint.channelFor(b.identity.deviceId)?.close('x');
            await until(() => up.length === 2);
            expect(up[1].isOpen).toBe(true);
            link.stop();
            await a.endpoint.close();
            await b.endpoint.close();
        });
    });
};
