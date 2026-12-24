import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { once } from 'node:events';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RelayKeys, RelayServer, RoomSecrets, parseRelayKey } from './index.js';
import type { RelayServerOptions } from './index.js';
import { joinRelay } from './relay-client.js';
import type { JoinOptions } from './relay-client.js';
import { formatJoin, joinMac, parseGreeting, roomFor, utcDate } from './relay-protocol.js';
import type { JoinRequest } from './relay-protocol.js';
import { addressGroup, mostCrowded } from './relay-server.js';

const ROOM = 'ab'.repeat(32);

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check: () => boolean, ms = 3000): Promise<void> {
    const end = Date.now() + ms;
    while (!check() && Date.now() < end) await tick(5);
}

function inTempDir(run: (dir: string) => void): void {
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-relay-'));
    try {
        run(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

/** Speaks the preamble by hand. */
class RawDevice {
    received = '';
    isClosed = false;
    private constructor(readonly socket: Socket) {
        socket.on('data', (chunk: Uint8Array) => (this.received += Buffer.from(chunk).toString('latin1')));
        socket.on('error', () => undefined);
        socket.once('close', () => (this.isClosed = true));
    }

    static async open(port: number): Promise<RawDevice> {
        const device = new RawDevice(connect({ port, host: '127.0.0.1' }));
        await until(() => device.received.includes('\n') || device.isClosed);
        return device;
    }

    static async join(port: number, key: string, request: Partial<JoinRequest>): Promise<RawDevice> {
        const device = await RawDevice.open(port);
        device.say(`${device.joinLine(key, request)}\n`);
        await until(() => device.received !== '' || device.isClosed);
        return device;
    }

    /** The join for the greeting received; `received` starts anew. */
    joinLine(key: string, request: Partial<JoinRequest>): string {
        const nonce = parseGreeting(this.received.trimEnd()) ?? '';
        this.received = '';
        return formatJoin(parseRelayKey(key), nonce, { room: ROOM, side: 'lower', mode: 'wait', ...request });
    }

    say(text: string): void {
        this.socket.write(text);
    }
}

async function relay(options: Partial<RelayServerOptions> = {}) {
    const keys = options.keys ?? new RelayKeys();
    const entry = keys.create('test');
    const server = new RelayServer({ ...options, keys });
    return { keys, entry, server, port: await server.listen(0), key: entry.key };
}

/** A relay that answers whatever the test wants; `answer` gets the socket after the join line. */
async function fakeRelay(answer: (socket: Socket) => void) {
    const server = createServer((socket) => {
        socket.on('error', () => undefined);
        socket.write(`gjsify-relay 1 ${'00'.repeat(32)}\n`);
        socket.once('data', () => answer(socket));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return { server, address: `127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const request = (address: string, extra: Partial<JoinOptions<Socket>> = {}): JoinOptions<Socket> => ({
    access: { address, key: new Uint8Array(32) },
    room: ROOM,
    side: 'lower',
    mode: 'dial',
    timeoutMs: 1000,
    upgrade: (socket) => socket,
    ...extra,
});

const codeOf = (promise: Promise<unknown>): Promise<string> =>
    promise.then(
        () => 'resolved',
        (error: { code?: string }) => String(error.code),
    );

export default async () => {
    await describe('relay rooms and keys', async () => {
        await it('derives the room of a UTC date and the join MAC as specified', async () => {
            const secret = Uint8Array.from({ length: 32 }, (_, i) => i);
            const now = Date.UTC(2026, 11, 24, 23, 59);
            expect(utcDate(now)).toBe('2026-12-24');
            expect(utcDate(now, 1)).toBe('2026-12-25');
            expect(roomFor(secret, '2026-12-24')).toBe(
                '8b667fc7808df5a8d501f5a1ebbb44951842ba1d41e7fcb8350ac121df15434a',
            );
            const join = { room: '02'.repeat(32), side: 'lower', mode: 'dial' } as const;
            expect(joinMac(new Uint8Array(32).fill(7), '01'.repeat(32), join)).toBe(
                '1e0ae423a8239e7ed2ec26e3db904e1a4dd2cb9bf8b89baf0f93ca3dc2f81c11',
            );
        });

        await it('takes only a generated key, not a chosen password', async () => {
            const { key } = new RelayKeys().create('phone');
            expect(parseRelayKey(` ${key}\n`).length).toBe(32);
            for (const text of ['', 'hunter2', key.slice(1), `${key}A`]) expect(() => parseRelayKey(text)).toThrow();
        });

        await it('keeps the keys in a 0600 file, lists none, and sees what another process revoked', async () => {
            inTempDir((dir) => {
                const path = join(dir, 'relay', 'keys.json');
                const running = new RelayKeys(path);
                const cli = new RelayKeys(path);
                const phone = cli.create('phone');
                const laptop = cli.create('laptop');
                expect(statSync(path).mode & 0o777).toBe(0o600);
                expect(JSON.stringify(cli.list()).includes(phone.key)).toBe(false);
                running.reload();
                expect(running.list().length).toBe(2);
                const revoked: string[] = [];
                running.onRevoke((id) => revoked.push(id));
                expect(cli.revoke(phone.id)).toBe(true);
                expect(cli.revoke(phone.id)).toBe(false);
                running.reload();
                expect(revoked).toStrictEqual([phone.id]);
                expect(running.list()[0].id).toBe(laptop.id);
            });
        });

        await it('a damaged key file throws and leaves the keys as they were', async () => {
            inTempDir((dir) => {
                const path = join(dir, 'keys.json');
                const keys = new RelayKeys(path);
                keys.create('phone');
                writeFileSync(path, '{"version":1,"keys":[{"id":"x"}]}');
                expect(() => keys.reload()).toThrow();
                expect(keys.list().length).toBe(1);
            });
        });

        await it('stores room secrets in a 0600 file and deletes them', async () => {
            inTempDir((dir) => {
                const path = join(dir, 'rooms.json');
                const secret = new RoomSecrets(path).ensure('dev');
                expect(statSync(path).mode & 0o777).toBe(0o600);
                const again = new RoomSecrets(path);
                expect(Buffer.from(again.ensure('dev')).equals(Buffer.from(secret))).toBe(true);
                again.delete('dev');
                expect(new RoomSecrets(path).get('dev')).toBeUndefined();
            });
        });

        await it('counts an IPv6 /64 and a mapped IPv4 address as one', async () => {
            expect(addressGroup('::ffff:192.0.2.1')).toBe('192.0.2.1');
            expect(addressGroup('2001:db8:0:1:aaaa::1')).toBe(addressGroup('2001:db8::1:bbbb:0:0:2'));
            expect(addressGroup('2001:db8:0:2::1') === addressGroup('2001:db8:0:1::1')).toBe(false);
            expect(addressGroup('::1')).toBe('0:0:0:0');
            expect(addressGroup('2001:db8:0:2::1', 48)).toBe(addressGroup('2001:db8:0:1::1', 48));
            expect(addressGroup('::ffff:192.0.2.1', 48)).toBe('192.0.2.1');
        });
    });

    await describe('RelayServer', async () => {
        await it('joins the two sides of a room and copies bytes both ways', async () => {
            const { server, port, key } = await relay();
            const waiter = await RawDevice.join(port, key, {});
            expect(waiter.received).toBe('waiting\n');
            const dialler = await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
            dialler.say('ready\nhello');
            await until(() => waiter.received.endsWith('hello'));
            expect(waiter.received).toBe('waiting\njoined\nready\nhello');
            waiter.say('back');
            await until(() => dialler.received.endsWith('back'));
            expect(dialler.received).toBe('joined\nback');
            expect(server.waiting).toBe(0);
            waiter.socket.destroy();
            await until(() => dialler.isClosed);
            expect(dialler.isClosed).toBe(true);
            await server.close();
        });

        await it('never joins a device with itself: the same side finds no peer', async () => {
            const { server, port, key } = await relay();
            const waiter = await RawDevice.join(port, key, {});
            const self = await RawDevice.join(port, key, { mode: 'dial' });
            expect(self.received).toBe('err no-peer\n');
            expect(waiter.received).toBe('waiting\n');
            expect(server.waiting).toBe(1);
            await server.close();
        });

        await it('refuses a wrong key, a replayed join and a malformed line', async () => {
            const { server, port, key } = await relay();
            const wrong = await RawDevice.join(port, new RelayKeys().create('other').key, {});
            expect(wrong.received).toBe('err denied\n');
            const first = await RawDevice.open(port);
            const line = first.joinLine(key, {});
            const second = await RawDevice.open(port);
            second.received = '';
            second.say(`${line}\n`);
            await until(() => second.received !== '');
            expect(second.received).toBe('err denied\n');
            const malformed = await RawDevice.open(port);
            malformed.received = '';
            malformed.say('GET / HTTP/1.1\r\n\r\n');
            await until(() => malformed.isClosed);
            expect(malformed.received).toBe('err protocol\n');
            const long = await RawDevice.open(port);
            long.say('x'.repeat(2000));
            await until(() => long.isClosed);
            expect(long.isClosed).toBe(true);
            expect(server.waiting).toBe(0);
            await server.close();
        });

        await it('drops a device that speaks before it is joined', async () => {
            const { server, port, key } = await relay();
            const waiter = await RawDevice.join(port, key, {});
            waiter.say('early');
            await until(() => waiter.isClosed);
            expect(waiter.isClosed).toBe(true);
            await until(() => server.waiting === 0);
            expect(server.waiting).toBe(0);
            const eager = await RawDevice.open(port);
            eager.say(`${eager.joinLine(key, {})}\nearly`);
            await until(() => eager.isClosed);
            expect(eager.received).toBe('err protocol\n');
            await server.close();
        });

        await it('a newer waiter takes the place of an older one of its side', async () => {
            const { server, port, key } = await relay();
            const older = await RawDevice.join(port, key, {});
            const newer = await RawDevice.join(port, key, {});
            await until(() => older.isClosed);
            expect(older.isClosed).toBe(true);
            expect(server.waiting).toBe(1);
            await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
            await until(() => newer.received.endsWith('joined\n'));
            expect(newer.received).toBe('waiting\njoined\n');
            await server.close();
        });

        await it('drops waiting and joined connections of a revoked key, and only those', async () => {
            const { server, port, key, keys, entry } = await relay();
            const other = keys.create('other');
            const waiting = await RawDevice.join(port, key, { room: 'cd'.repeat(32) });
            const joined = await RawDevice.join(port, key, {});
            await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
            const stays = await RawDevice.join(port, other.key, { room: 'ef'.repeat(32) });
            keys.revoke(entry.id);
            await until(() => waiting.isClosed && joined.isClosed);
            expect(waiting.isClosed && joined.isClosed).toBe(true);
            expect(stays.isClosed).toBe(false);
            expect((await RawDevice.join(port, key, {})).received).toBe('err denied\n');
            await server.close();
        });

        await it('limits waiting per key, silent connections per address, and the time to join', async () => {
            const { server, port, key } = await relay({
                limits: { waitingPerKey: 1, pendingPerAddress: 2 },
                joinTimeoutMs: 300,
            });
            await RawDevice.join(port, key, {});
            const second = await RawDevice.join(port, key, { room: 'cd'.repeat(32) });
            expect(second.received).toBe('err busy\n');
            await until(() => second.isClosed);
            const silent = [await RawDevice.open(port), await RawDevice.open(port)];
            const third = await RawDevice.open(port);
            expect(third.received).toBe('');
            expect(third.isClosed).toBe(true);
            await until(() => silent.every((device) => device.isClosed));
            expect(silent.every((device) => device.isClosed)).toBe(true);
            expect(server.waiting).toBe(1);
            await server.close();
        });

        await it('one key cannot use up the relay by joining itself', async () => {
            const { server, port, key, keys } = await relay({ limits: { connectionsPerKey: 4 } });
            for (const room of ['01', '02']) {
                await RawDevice.join(port, key, { room: room.repeat(32) });
                const dialler = await RawDevice.join(port, key, {
                    room: room.repeat(32),
                    side: 'higher',
                    mode: 'dial',
                });
                expect(dialler.received).toBe('joined\n');
            }
            expect((await RawDevice.join(port, key, {})).received).toBe('err busy\n');
            expect((await RawDevice.join(port, keys.create('other').key, {})).received).toBe('waiting\n');
            await server.close();
        });

        await it('silent strangers cannot keep a device out', async () => {
            const { server, port, key } = await relay({ limits: { pending: 3, connections: 2 } });
            const silent = [await RawDevice.open(port), await RawDevice.open(port), await RawDevice.open(port)];
            const waiter = await RawDevice.join(port, key, {});
            expect(waiter.received).toBe('waiting\n');
            await until(() => silent[0].isClosed);
            expect(silent.map((device) => device.isClosed)).toStrictEqual([true, false, false]);
            await server.close();
        });

        await it('a flood pushes out itself, not a device that has waited longer', async () => {
            const pool = ['device', 'a', 'b', 'b', 'a'].map((network, age) => ({ network, age }));
            expect(mostCrowded(pool).age).toBe(1);
            expect(mostCrowded(pool.slice(0, 4)).age).toBe(2);
        });

        await it('close right after listen leaves nothing listening', async () => {
            const server = new RelayServer({ keys: new RelayKeys() });
            const listening = server.listen(0);
            await server.close();
            const port = await listening;
            const device = await RawDevice.open(port);
            expect(device.isClosed).toBe(true);
            expect(device.received).toBe('');
        });

        await it('limits connections, waiting devices and waiting devices per address', async () => {
            for (const limits of [{ connections: 1 }, { waiting: 1 }, { waitingPerAddress: 1 }]) {
                const { server, port, key, keys } = await relay({ limits });
                await RawDevice.join(port, key, {});
                const other = keys.create('other').key;
                expect((await RawDevice.join(port, other, { room: 'cd'.repeat(32) })).received).toBe('err busy\n');
                // The one it replaces makes room for a newer waiter.
                expect((await RawDevice.join(port, key, {})).received).toBe('waiting\n');
                await server.close();
            }
        });

        await it('closes a joined pair that stays silent', async () => {
            const { server, port, key } = await relay({ idleTimeoutMs: 150 });
            const waiter = await RawDevice.join(port, key, {});
            const dialler = await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
            await until(() => waiter.isClosed && dialler.isClosed);
            expect(waiter.isClosed && dialler.isClosed).toBe(true);
            await server.close();
        });

        await it('does not read ahead of a device that is slow to take the bytes', async () => {
            const { server, port, key } = await relay();
            const slow = await RawDevice.join(port, key, {});
            const fast = await RawDevice.join(port, key, { side: 'higher', mode: 'dial' });
            await until(() => slow.received.endsWith('joined\n'));
            const start = slow.received.length;
            slow.socket.pause();
            const total = 48 * 1024 * 1024;
            const chunk = Buffer.alloc(256 * 1024, 'x');
            let sent = 0;
            let isStuck = false;
            while (sent < total && !isStuck) {
                sent += chunk.length;
                if (fast.socket.write(chunk)) continue;
                isStuck = await Promise.race([
                    once(fast.socket, 'drain').then(() => false),
                    tick(500).then(() => true),
                ]);
            }
            expect(isStuck).toBe(true);
            slow.socket.resume();
            await until(() => slow.received.length - start === sent, 10_000);
            expect(slow.received.length - start).toBe(sent);
            await server.close();
        });

        await it('reports a key file it cannot read, and leaves nothing running when it cannot listen', async () => {
            const dir = mkdtempSync(join(tmpdir(), 'gjsify-relay-'));
            const path = join(dir, 'keys.json');
            const { server, port, keys } = await relay({ keys: new RelayKeys(path), reloadMs: 20 });
            const errors: Error[] = [];
            server.on('error', (error: Error) => errors.push(error));
            writeFileSync(path, '{');
            await until(() => errors.length > 0);
            expect(errors.length > 0).toBe(true);

            const second = new RelayServer({ keys, reloadMs: 20 });
            const late: Error[] = [];
            second.on('error', (error: Error) => late.push(error));
            expect(await codeOf(second.listen(port))).toBe('EADDRINUSE');
            late.length = 0;
            await tick(100);
            expect(late.length).toBe(0);
            await server.close();
            rmSync(dir, { recursive: true, force: true });
        });
    });

    await describe('joinRelay', async () => {
        await it('hands over once when joined and ready arrive in one read', async () => {
            for (const mode of ['dial', 'wait'] as const) {
                const lines = mode === 'wait' ? 'waiting\njoined\nready\n' : 'joined\nready\n';
                const { server, address } = await fakeRelay((socket) => socket.write(lines));
                let handovers = 0;
                const upgrade = (socket: Socket): Socket => {
                    handovers++;
                    return socket;
                };
                const { socket, result } = joinRelay(request(address, { mode, upgrade }));
                expect((await result) === socket).toBe(true);
                expect(handovers).toBe(1);
                socket.destroy();
                server.close();
            }
        });

        await it('fails on bytes that would be lost to TLS, instead of losing them', async () => {
            for (const side of ['lower', 'higher'] as const) {
                const lines = side === 'lower' ? 'joined\nready\n\x16' : 'joined\n\x16';
                const { server, address } = await fakeRelay((socket) => socket.write(lines));
                expect(await codeOf(joinRelay(request(address, { side })).result)).toBe('protocol');
                server.close();
            }
        });

        await it('gives up on a silent relay, a refusal, a foreign server and a closed port', async () => {
            const silent = await fakeRelay(() => undefined);
            expect(await codeOf(joinRelay(request(silent.address, { timeoutMs: 100 })).result)).toBe('timeout');
            silent.server.close();
            const refusing = await fakeRelay((socket) => socket.write('err denied\n'));
            expect(await codeOf(joinRelay(request(refusing.address)).result)).toBe('denied');
            refusing.server.close();
            const foreign = createServer((socket) => socket.end('SSH-2.0-x\r\n')).listen(0, '127.0.0.1');
            await once(foreign, 'listening');
            const { port } = foreign.address() as AddressInfo;
            expect(await codeOf(joinRelay(request(`127.0.0.1:${port}`)).result)).toBe('protocol');
            foreign.close();
            await once(foreign, 'close');
            expect(await codeOf(joinRelay(request(`127.0.0.1:${port}`)).result)).toBe('closed');
        });
    });
};
