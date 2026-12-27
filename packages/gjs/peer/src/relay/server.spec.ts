import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { createPublicKey, generateKeyPairSync } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeEnrolment, parseHello, parseMessage, rawKeyOf, signJoin } from '../relay-protocol.js';
import type { JoinRequest } from '../relay-protocol.js';
import { WsConnection } from '../websocket.js';
import { addressGroup, clientAddress, networkMatcher } from './address.js';
import { CODE_TTL_MS, RelayServer, RelayStore } from './index.js';
import type { RelayServerOptions } from './index.js';
import { mostCrowded } from './server.js';
import { UsageError, readSettings } from './settings.js';

const ROOM = 'ab'.repeat(32);

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 3000): Promise<void> {
    const end = Date.now() + ms;
    while (!check() && Date.now() < end) await tick(5);
}

async function inTempDir(run: (dir: string) => void | Promise<void>): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-relay-'));
    try {
        await run(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

/** Put a new device into the store, as `add` and the device's enrolment do. */
function enrolled(store: RelayStore, name = 'test'): { id: string; key: KeyObject } {
    const { privateKey } = generateKeyPairSync('ed25519');
    const nonce = '00'.repeat(32);
    const device = store.enrol(nonce, makeEnrolment(store.addCode(name).code, nonce, rawOf(privateKey)));
    if (!device) throw new Error('not enrolled');
    return { id: device.id, key: privateKey };
}
const rawOf = (key: KeyObject): Buffer => rawKeyOf(createPublicKey(key));

/** Speaks the relay's messages by hand. */
class RawDevice {
    /** Text messages by their `t`, or by the error code. */
    readonly texts: string[] = [];
    readonly chunks: Buffer[] = [];
    nonce = '';
    beat = 0;
    isClosed = false;
    ws!: WsConnection;
    private constructor(readonly socket: Socket) {
        socket.on('error', () => undefined);
        socket.once('close', () => (this.isClosed = true));
    }

    static async open(port: number, forwardedFor?: string): Promise<RawDevice> {
        const socket = connect({ port, host: '127.0.0.1' });
        const device = new RawDevice(socket);
        // Not `once()`: it rejects on the error of a refused connection.
        await new Promise<void>((resolve) => {
            for (const event of ['connect', 'close']) socket.once(event, () => resolve());
        });
        if (device.isClosed) return device;
        const path = forwardedFor === undefined ? '/' : `/ HTTP/1.1\r\nX-Forwarded-For: ${forwardedFor}\r\nX-Rest:`;
        const ws = await WsConnection.connect(socket, 'relay', path).catch(() => undefined);
        if (!ws) return device;
        device.ws = ws;
        ws.on('error', () => undefined);
        ws.on('binary', (bytes: Buffer) => device.chunks.push(bytes));
        ws.on('message', (text: string) => {
            const message = parseMessage(text) ?? {};
            const hello = parseHello(message);
            if (hello) [device.nonce, device.beat] = [hello.nonce, hello.beat];
            else device.texts.push(String(message.t === 'err' ? message.e : message.t));
        });
        await until(() => device.nonce !== '' || device.isClosed);
        return device;
    }

    static async join(port: number, key: KeyObject, request: Partial<JoinRequest> = {}): Promise<RawDevice> {
        const device = await RawDevice.open(port);
        device.ws.send(device.joinText(key, request));
        await until(() => device.texts.length > 0 || device.isClosed);
        return device;
    }

    joinText(key: KeyObject, request: Partial<JoinRequest> = {}): string {
        const signed = signJoin(key, this.nonce, { room: ROOM, side: 'lower', mode: 'wait', ...request });
        return JSON.stringify({ t: 'join', ...signed });
    }

    get received(): string {
        return Buffer.concat(this.chunks).toString();
    }
}

async function withRelay(
    options: Partial<RelayServerOptions>,
    run: (relay: { server: RelayServer; store: RelayStore; port: number; key: KeyObject; id: string }) => Promise<void>,
): Promise<void> {
    await inTempDir(async (dir) => {
        const store = options.store ?? new RelayStore(dir);
        const { id, key } = enrolled(store);
        const server = new RelayServer({ ...options, store });
        const port = await server.listen(0);
        try {
            await run({ server, store, port, key, id });
        } finally {
            await server.close();
        }
    });
}

export default async () => {
    await describe('RelayStore', async () => {
        await it('keeps public keys and digests only, in 0600 files', async () => {
            await inTempDir((dir) => {
                const store = new RelayStore(join(dir, 'state'));
                const { key } = enrolled(store, 'phone');
                const { code } = store.addCode('laptop');
                expect(/^([0-9A-Z]{4}-){3}[0-9A-Z]{4}$/.test(code)).toBe(true);
                const files = ['devices', 'codes'].flatMap((kind) => {
                    const at = join(dir, 'state', kind);
                    expect(statSync(at).mode & 0o777).toBe(0o700);
                    return readdirSync(at).map((file) => join(at, file));
                });
                expect(files.length).toBe(2);
                const secret = (key.export({ format: 'jwk' }) as { d: string }).d;
                for (const file of files) {
                    expect(statSync(file).mode & 0o777).toBe(0o600);
                    const text = readFileSync(file, 'utf8');
                    expect(
                        text.includes(secret) || text.includes(code) || text.includes(code.replaceAll('-', '')),
                    ).toBe(false);
                }
            });
        });

        await it('takes a code once, in time, and however it was typed', async () => {
            await inTempDir((dir) => {
                const store = new RelayStore(dir);
                const nonce = '01'.repeat(32);
                const raw = () => rawOf(generateKeyPairSync('ed25519').privateKey);
                const { code } = store.addCode('phone');
                expect(store.enrol(nonce, makeEnrolment('0000-0000-0000-0000', nonce, raw()))).toBeUndefined();
                // Bound to this connection's nonce and to the key.
                expect(store.enrol('02'.repeat(32), makeEnrolment(code, nonce, raw()))).toBeUndefined();
                const good = makeEnrolment(code, nonce, raw());
                const other = raw().toString('base64url');
                expect(store.enrol(nonce, { ...good, key: other })).toBeUndefined();
                const typed = ` ${code.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o').replaceAll('1', 'l')}`;
                expect(store.enrol(nonce, makeEnrolment(typed, nonce, raw()))?.name).toBe('phone');
                expect(store.enrol(nonce, good)).toBeUndefined();
                const late = store.addCode('tablet');
                const enrolment = makeEnrolment(late.code, nonce, raw());
                expect(store.enrol(nonce, enrolment, Date.now() + CODE_TTL_MS + 1)).toBeUndefined();
                expect(store.codes().length).toBe(0);
                expect(store.devices().map(({ name }) => name)).toStrictEqual(['phone']);
            });
        });

        await it('sees what another process added and revoked, and takes nothing back', async () => {
            await inTempDir((dir) => {
                const running = new RelayStore(dir);
                const command = new RelayStore(dir);
                const revoked: string[] = [];
                running.onRevoke((id) => revoked.push(id));
                const { id } = enrolled(command, 'phone');
                running.reload();
                expect(running.devices().length).toBe(1);
                expect(command.revoke(id)).toBe(true);
                expect(command.revoke(id)).toBe(false);
                expect(command.revoke('../devices/x')).toBe(false);
                // The running relay writes another device before it noticed.
                enrolled(running, 'laptop');
                expect(revoked).toStrictEqual([id]);
                expect(new RelayStore(dir).devices().map(({ name }) => name)).toStrictEqual(['laptop']);
            });
        });

        await it('a key enrolled again leaves no second entry behind', async () => {
            await inTempDir((dir) => {
                const store = new RelayStore(dir);
                const nonce = '03'.repeat(32);
                const raw = rawOf(generateKeyPairSync('ed25519').privateKey);
                for (const name of ['old', 'new'])
                    store.enrol(nonce, makeEnrolment(store.addCode(name).code, nonce, raw));
                expect(store.devices().map(({ name }) => name)).toStrictEqual(['new']);
            });
        });

        await it('a damaged or unreadable entry is reported and costs no other device its access', async () => {
            await inTempDir((dir) => {
                const store = new RelayStore(dir);
                enrolled(store, 'phone');
                writeFileSync(join(dir, 'devices', '0badc0de.json'), '{');
                expect(() => store.reload()).toThrow();
                expect(store.devices().length).toBe(1);
                rmSync(join(dir, 'devices'), { recursive: true });
                expect(() => store.reload()).toThrow();
                expect(store.devices().length).toBe(1);
            });
        });
    });

    await describe('addresses', async () => {
        await it('counts an IPv6 /64 and a mapped IPv4 address as one', async () => {
            expect(addressGroup('::ffff:192.0.2.1')).toBe('192.0.2.1');
            expect(addressGroup('::ffff:c000:201')).toBe('192.0.2.1');
            expect(addressGroup('2001:db8:0:1:aaaa::1')).toBe(addressGroup('2001:db8::1:bbbb:0:0:2'));
            expect(addressGroup('2001:db8:0:2::1') === addressGroup('2001:db8:0:1::1')).toBe(false);
            expect(addressGroup('::1')).toBe('00'.repeat(8));
            expect(addressGroup('fe80::1%eth0')).toBe(`fe80${'00'.repeat(6)}`);
            expect(addressGroup('2001:db8:0:2::1', 48)).toBe(addressGroup('2001:db8:0:1::1', 48));
            expect(addressGroup('::ffff:192.0.2.1', 48)).toBe('192.0.2.1');
        });

        await it('matches networks of both kinds and refuses malformed ones', async () => {
            const isInside = networkMatcher(['10.1.0.0/20', 'fd00::/8', '192.0.2.7']);
            const inside = ['10.1.15.255', '::ffff:10.1.0.1', 'fd12::1', '192.0.2.7'];
            const outside = ['10.1.16.0', 'fe80::1', '192.0.2.8', '::a01:1', 'x'];
            expect(inside.filter(isInside)).toStrictEqual(inside);
            expect(outside.filter(isInside)).toStrictEqual([]);
            expect(networkMatcher(['0.0.0.0/0'])('fd00::1')).toBe(false);
            for (const bad of ['10.0.0.0/33', '10.0.0.0/', 'proxy', '10.0.0.0/-1', ''])
                expect(() => networkMatcher([bad])).toThrow();
        });

        await it('believes X-Forwarded-For only as far as trusted proxies go', async () => {
            const isTrusted = networkMatcher(['10.0.0.0/8']);
            const from = (connection: string, header?: string) => clientAddress(connection, header, isTrusted);
            expect(from('203.0.113.5', '198.51.100.1')).toBe('203.0.113.5');
            expect(from('10.0.0.1', '198.51.100.1')).toBe('198.51.100.1');
            expect(from('10.0.0.1', '192.0.2.99, 198.51.100.1, 10.0.0.2')).toBe('198.51.100.1');
            expect(from('10.0.0.1')).toBe('10.0.0.1');
            expect(from('10.0.0.1', 'unknown')).toBe('10.0.0.1');
        });
    });

    await describe('RelayServer', async () => {
        await it('joins the two sides of a room and passes messages both ways', async () => {
            await withRelay({}, async ({ server, port, key }) => {
                const waiter = await RawDevice.join(port, key);
                expect(waiter.texts).toStrictEqual(['waiting']);
                const dialler = await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
                dialler.ws.sendBinary(Buffer.from('hello'));
                await until(() => waiter.chunks.length > 0);
                expect(waiter.received).toBe('hello');
                expect(waiter.texts).toStrictEqual(['waiting', 'joined']);
                waiter.ws.sendBinary(Buffer.from('back'));
                await until(() => dialler.chunks.length > 0);
                expect(dialler.received).toBe('back');
                expect(dialler.texts).toStrictEqual(['joined']);
                const { waiting, joined, bytes, joins } = server.stats;
                expect([waiting, joined, bytes, joins]).toStrictEqual([0, 2, 9, 1]);
                waiter.socket.destroy();
                await until(() => dialler.isClosed);
                expect(dialler.isClosed).toBe(true);
            });
        });

        await it('never joins a device with itself: the same side finds no peer', async () => {
            await withRelay({}, async ({ server, port, key }) => {
                const waiter = await RawDevice.join(port, key);
                const self = await RawDevice.join(port, key, { mode: 'dial' });
                expect(self.texts).toStrictEqual(['no-peer']);
                expect(waiter.texts).toStrictEqual(['waiting']);
                expect(server.stats.waiting).toBe(1);
            });
        });

        await it('refuses a stranger, a replayed join, a changed one and a malformed message', async () => {
            await withRelay({}, async ({ server, port, key }) => {
                const stranger = await RawDevice.join(port, generateKeyPairSync('ed25519').privateKey);
                expect(stranger.texts).toStrictEqual(['denied']);
                const answers: string[] = [];
                const first = await RawDevice.open(port);
                const mine = first.joinText(key);
                for (const text of [
                    mine,
                    mine.replace('lower', 'higher'),
                    'x',
                    '[]',
                    '{"t":"join"}',
                    'x'.repeat(2000),
                ]) {
                    // The second one is sent on the connection it was signed for.
                    const device =
                        text === mine
                            ? await RawDevice.open(port)
                            : first.isClosed
                              ? await RawDevice.open(port)
                              : first;
                    device.ws.send(text);
                    await until(() => device.isClosed);
                    answers.push(...device.texts);
                }
                expect(answers).toStrictEqual(['denied', 'denied', ...Array(4).fill('protocol')]);
                expect(server.stats.waiting).toBe(0);
                expect(server.stats.refused).toStrictEqual({ denied: 3, 'no-peer': 0, busy: 0, protocol: 4 });
            });
        });

        await it('tells a browser what it is, and drops one that sends no request', async () => {
            await withRelay({ joinTimeoutMs: 200 }, async ({ port }) => {
                const browser = connect({ port, host: '127.0.0.1' });
                let answer = '';
                browser.on('data', (chunk: Uint8Array) => (answer += Buffer.from(chunk).toString()));
                browser.write('GET / HTTP/1.1\r\nHost: x\r\n\r\n');
                await once(browser, 'close');
                expect(answer.startsWith('HTTP/1.1 426 ')).toBe(true);
                const silent = connect({ port, host: '127.0.0.1' });
                silent.resume();
                await once(silent, 'close');
                expect(silent.destroyed).toBe(true);
            });
        });

        await it('drops a device that sends bytes before it is joined, or speaks after', async () => {
            await withRelay({}, async ({ server, port, key }) => {
                const waiter = await RawDevice.join(port, key);
                waiter.ws.sendBinary(Buffer.from('early'));
                await until(() => waiter.isClosed);
                expect(waiter.texts).toStrictEqual(['waiting', 'protocol']);
                expect(server.stats.waiting).toBe(0);
                const chatty = await RawDevice.join(port, key);
                chatty.ws.send(chatty.joinText(key));
                await until(() => chatty.isClosed);
                expect(chatty.texts).toStrictEqual(['waiting', 'protocol']);
            });
        });

        await it('enrols a device with a code from another process, which can then join', async () => {
            await inTempDir(async (dir) => {
                await withRelay({ store: new RelayStore(dir), reloadMs: 20 }, async ({ server, port }) => {
                    const { code } = new RelayStore(dir).addCode('phone');
                    const { privateKey } = generateKeyPairSync('ed25519');
                    for (const answer of ['enrolled', 'denied']) {
                        const device = await RawDevice.open(port);
                        const enrolment = makeEnrolment(code, device.nonce, rawOf(privateKey));
                        device.ws.send(JSON.stringify({ t: 'enrol', ...enrolment }));
                        await until(() => device.isClosed);
                        expect(device.texts).toStrictEqual([answer]);
                    }
                    expect((await RawDevice.join(port, privateKey)).texts).toStrictEqual(['waiting']);
                    expect(server.stats.enrolled).toBe(1);
                });
            });
        });

        await it('a newer waiter takes the place of an older one of its side', async () => {
            await withRelay({}, async ({ server, port, key }) => {
                const older = await RawDevice.join(port, key);
                const newer = await RawDevice.join(port, key);
                await until(() => older.isClosed);
                expect(older.isClosed).toBe(true);
                expect(server.stats.waiting).toBe(1);
                await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
                await until(() => newer.texts.length === 2);
                expect(newer.texts).toStrictEqual(['waiting', 'joined']);
            });
        });

        await it('drops waiting and joined connections of a device revoked elsewhere, and only those', async () => {
            await inTempDir(async (dir) => {
                await withRelay({ store: new RelayStore(dir), reloadMs: 20 }, async ({ store, port, key, id }) => {
                    const other = enrolled(store, 'other');
                    const waiting = await RawDevice.join(port, key, { room: 'cd'.repeat(32) });
                    const joined = await RawDevice.join(port, key);
                    await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
                    const stays = await RawDevice.join(port, other.key, { room: 'ef'.repeat(32) });
                    new RelayStore(dir).revoke(id);
                    await until(() => waiting.isClosed && joined.isClosed);
                    expect(waiting.isClosed && joined.isClosed).toBe(true);
                    expect(stays.isClosed).toBe(false);
                    expect((await RawDevice.join(port, key)).texts).toStrictEqual(['denied']);
                });
            });
        });

        await it('limits connections, waiting and joined ones, per device, per address and in total', async () => {
            for (const limits of [{ connections: 1 }, { waiting: 1 }, { waitingPerAddress: 1 }, { waitingPerKey: 1 }]) {
                await withRelay({ limits }, async ({ store, port, key }) => {
                    await RawDevice.join(port, key);
                    const other = 'waitingPerKey' in limits ? key : enrolled(store, 'other').key;
                    const second = await RawDevice.join(port, other, { room: 'cd'.repeat(32) });
                    expect(second.texts).toStrictEqual(['busy']);
                    // The one it replaces makes room for a newer waiter.
                    expect((await RawDevice.join(port, key)).texts).toStrictEqual(['waiting']);
                });
            }
        });

        await it('one device cannot use up the relay by joining itself', async () => {
            await withRelay({ limits: { connectionsPerKey: 4 } }, async ({ store, port, key }) => {
                for (const digits of ['01', '02']) {
                    const room = digits.repeat(32);
                    await RawDevice.join(port, key, { room });
                    const dialler = await RawDevice.join(port, key, { room, side: 'higher', mode: 'dial' });
                    expect(dialler.texts).toStrictEqual(['joined']);
                }
                expect((await RawDevice.join(port, key)).texts).toStrictEqual(['busy']);
                expect((await RawDevice.join(port, enrolled(store, 'other').key)).texts).toStrictEqual(['waiting']);
            });
        });

        await it('silent strangers cannot keep a device out, not from its own address either', async () => {
            for (const limits of [{ pending: 3 }, { pendingPerAddress: 3 }])
                await withRelay({ limits: { ...limits, connections: 2 } }, async ({ port, key }) => {
                    const silent = [await RawDevice.open(port), await RawDevice.open(port), await RawDevice.open(port)];
                    expect((await RawDevice.join(port, key)).texts).toStrictEqual(['waiting']);
                    await until(() => silent[0].isClosed);
                    expect(silent.map((device) => device.isClosed)).toStrictEqual([true, false, false]);
                });
        });

        await it('counts strangers by the address a trusted proxy names, and by no other', async () => {
            const limits = { pendingPerAddress: 1 };
            const open = (port: number) =>
                ['198.51.100.1', '198.51.100.2', '198.51.100.2'].map((a) => () => RawDevice.open(port, a));
            for (const [trustedProxies, closed] of [
                [['127.0.0.0/8'], [false, true, false]],
                [[], [true, true, false]],
            ] as const)
                await withRelay({ limits, trustedProxies }, async ({ server, port }) => {
                    let warnings = 0;
                    server.on('untrusted-proxy', () => warnings++);
                    const devices: RawDevice[] = [];
                    for (const next of open(port)) devices.push(await next());
                    await until(() => devices[1].isClosed);
                    expect(devices.map((device) => device.isClosed)).toStrictEqual(closed);
                    expect(server.stats.untrustedForwards).toBe(trustedProxies.length === 0 ? 3 : 0);
                    expect(warnings).toBe(trustedProxies.length === 0 ? 1 : 0);
                });
        });

        await it('a flood pushes out itself, not a device that has waited longer', async () => {
            const pool = ['device', 'a', 'b', 'b', 'a'].map((network, age) => ({ network, age }));
            expect(mostCrowded(pool).age).toBe(1);
            expect(mostCrowded(pool.slice(0, 4)).age).toBe(2);
        });

        await it('pings, keeps who answers and drops who does not, waiting or joined', async () => {
            await withRelay({ beatSeconds: 0.1 }, async ({ server, port, key }) => {
                const alive = await RawDevice.join(port, key);
                expect(alive.beat).toBe(0.1);
                const dead = await RawDevice.join(port, key, { room: 'cd'.repeat(32) });
                dead.socket.pause();
                await until(() => server.stats.waiting === 1);
                expect(server.stats.waiting).toBe(1);
                await tick(300);
                expect(alive.isClosed).toBe(false);
                const dialler = await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
                dialler.socket.pause();
                await until(() => alive.isClosed);
                expect(alive.isClosed).toBe(true);
            });
        });

        await it('does not read ahead of a device that is slow to take the bytes', async () => {
            await withRelay({}, async ({ port, key }) => {
                const slow = await RawDevice.join(port, key);
                const fast = await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
                await until(() => slow.texts.length === 2);
                slow.socket.pause();
                const chunk = Buffer.alloc(64 * 1024, 'x');
                let sent = 0;
                let isStuck = false;
                while (sent < 48 * 1024 * 1024 && !isStuck) {
                    sent += chunk.length;
                    if (fast.ws.sendBinary(chunk)) continue;
                    isStuck = await Promise.race([
                        once(fast.ws, 'drain').then(() => false),
                        tick(500).then(() => true),
                    ]);
                }
                expect(isStuck).toBe(true);
                slow.socket.resume();
                const total = () => slow.chunks.reduce((sum, { length }) => sum + length, 0);
                await until(() => total() === sent, 15_000);
                expect(total()).toBe(sent);
            });
        });

        await it('delivers everything sent before one side closes', async () => {
            await withRelay({}, async ({ port, key }) => {
                const waiter = await RawDevice.join(port, key);
                const dialler = await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
                await until(() => waiter.texts.length === 2);
                waiter.socket.pause();
                for (let i = 0; i < 20; i++) dialler.ws.sendBinary(Buffer.alloc(10_000, i));
                dialler.ws.close();
                await tick(1200);
                waiter.socket.resume();
                await until(() => waiter.isClosed);
                expect(waiter.received.length).toBe(200_000);
            });
        });

        await it('lets go of a device it had stopped reading from when the slow one leaves', async () => {
            await withRelay({}, async ({ server, port, key }) => {
                const slow = await RawDevice.join(port, key);
                const fast = await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
                slow.socket.pause();
                // Until neither the relay nor the sockets on the way take any more.
                let isStuck = false;
                while (!isStuck)
                    isStuck =
                        !fast.ws.sendBinary(Buffer.alloc(64 * 1024)) &&
                        (await Promise.race([once(fast.ws, 'drain').then(() => false), tick(300).then(() => true)]));
                slow.socket.destroy();
                // Well before the 15 s after which the relay drops it in any case.
                await until(() => fast.isClosed && server.stats.joined === 0, 5000);
                expect(fast.isClosed).toBe(true);
                expect(server.stats.joined).toBe(0);
            });
        });

        await it('closes a connection that sent more than it may, and refuses a message that is too large', async () => {
            await withRelay({ limits: { bytesPerConnection: 1000 } }, async ({ port, key }) => {
                for (const size of [1001, 70_000]) {
                    const waiter = await RawDevice.join(port, key);
                    const dialler = await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
                    dialler.ws.sendBinary(Buffer.alloc(size));
                    await until(() => waiter.isClosed && dialler.isClosed);
                    expect(waiter.isClosed && dialler.isClosed).toBe(true);
                    expect(waiter.chunks.length).toBe(0);
                }
            });
        });

        await it('close right after listen leaves nothing listening', async () => {
            await inTempDir(async (dir) => {
                const server = new RelayServer({ store: new RelayStore(dir) });
                const listening = server.listen(0);
                await server.close();
                const device = await RawDevice.open(await listening);
                expect(device.isClosed).toBe(true);
            });
        });

        await it('reports a store it cannot read, and leaves nothing running when it cannot listen', async () => {
            await inTempDir(async (dir) => {
                await withRelay({ store: new RelayStore(dir), reloadMs: 20 }, async ({ server, store, port }) => {
                    const errors: Error[] = [];
                    server.on('error', (error: Error) => errors.push(error));
                    writeFileSync(join(dir, 'devices', '0badc0de.json'), '{');
                    await until(() => errors.length > 0);
                    expect(errors.length > 0).toBe(true);
                    const second = new RelayServer({ store, reloadMs: 20 });
                    const late: Error[] = [];
                    second.on('error', (error: Error) => late.push(error));
                    const code = await second.listen(port).then(
                        () => 'listening',
                        (error: { code?: string }) => error.code,
                    );
                    expect(code).toBe('EADDRINUSE');
                    late.length = 0;
                    await tick(100);
                    expect(late.length).toBe(0);
                });
            });
        });
    });

    await describe('settings', async () => {
        await it('takes flags before variables before defaults', async () => {
            const env = { RELAY_PORT: '1000', RELAY_TRUSTED_PROXIES: '10.0.0.0/8, fd00::/8', RELAY_MAX_PENDING: '' };
            const { settings, rest } = readSettings(['add', '--port', '2000', 'my phone', '--heartbeat=30'], env);
            expect(rest).toStrictEqual(['add', 'my phone']);
            const { port, heartbeat, trustedProxies, maxPending, host } = settings;
            expect([port, heartbeat, maxPending]).toStrictEqual([2000, 30, 128]);
            expect(trustedProxies).toStrictEqual(['10.0.0.0/8', 'fd00::/8']);
            expect(host).toBe('127.0.0.1');
        });

        await it('refuses what it does not understand instead of ignoring it', async () => {
            const messageOf = (args: string[], env = {}): string => {
                try {
                    readSettings(args, env);
                    return '';
                } catch (error) {
                    expect(error instanceof UsageError).toBe(true);
                    return (error as Error).message;
                }
            };
            expect(messageOf(['--prot', '1']).includes('--prot')).toBe(true);
            expect(messageOf(['--port']).includes('--port')).toBe(true);
            expect(messageOf([], { RELAY_PORT: '99999' }).includes('RELAY_PORT')).toBe(true);
            expect(messageOf([], { RELAY_HEARTBEAT: 'soon' }).includes('RELAY_HEARTBEAT')).toBe(true);
            expect(messageOf([], { RELAY_TRUSTED_PROXIES: 'nginx' }).includes('nginx')).toBe(true);
        });
    });
};
