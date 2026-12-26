import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    RelayRooms,
    enrolAtRelay,
    generateIdentity,
    loadRelayAccess,
    parseRelayInvite,
    parseRelayUrl,
    probeRelay,
    saveRelayAccess,
} from './index.js';
import { RelayServer, RelayStore } from './relay/index.js';
import { joinRelay } from './relay-client.js';
import type { JoinOptions } from './relay-client.js';
import { isJoinSigned, keyHint, rawKeyOf, roomFor, signJoin, utcDate } from './relay-protocol.js';
import { WsConnection } from './websocket.js';
import type { WsStream } from './ws-stream.js';

const ROOM = 'ab'.repeat(32);
const NONCE = '00'.repeat(32);
const KEY = generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;

async function inTempDir(run: (dir: string) => void | Promise<void>): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-relay-'));
    try {
        await run(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const codeOf = (promise: Promise<unknown>): Promise<string> =>
    promise.then(
        () => 'resolved',
        (error: { code?: string }) => String(error.code),
    );

/** A relay that greets and then answers a join with whatever the test wants. */
async function fakeRelay(
    answer: (ws: WsConnection) => void,
    hello: object = { t: 'hello', v: 1, nonce: NONCE, beat: 50 },
) {
    const server = createServer((socket) => {
        socket.on('error', () => undefined);
        void WsConnection.accept(socket, '/').then(
            (ws) => {
                ws.once('message', () => answer(ws));
                ws.send(JSON.stringify(hello));
            },
            () => undefined,
        );
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return { server, url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const request = (url: string, extra: Partial<JoinOptions> = {}): JoinOptions => ({
    access: { url, key: KEY },
    room: ROOM,
    side: 'lower',
    mode: 'dial',
    timeoutMs: 1000,
    ...extra,
});

async function readAll(stream: WsStream): Promise<Buffer> {
    const chunks: Buffer[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
    await once(stream, 'end');
    return Buffer.concat(chunks);
}

export default async () => {
    await describe('relay rooms and keys', async () => {
        await it('derives the room of a UTC date as specified', async () => {
            const secret = Uint8Array.from({ length: 32 }, (_, i) => i);
            const now = Date.UTC(2026, 11, 24, 23, 59);
            expect(utcDate(now)).toBe('2026-12-24');
            expect(utcDate(now, 1)).toBe('2026-12-25');
            expect(roomFor(secret, '2026-12-24')).toBe(
                '8b667fc7808df5a8d501f5a1ebbb44951842ba1d41e7fcb8350ac121df15434a',
            );
        });

        await it('a join is good for its nonce, room, side and mode, and names its key to nobody else', async () => {
            const key = createPrivateKey(KEY);
            const raw = rawKeyOf(createPublicKey(key));
            const join = signJoin(key, NONCE, { room: ROOM, side: 'lower', mode: 'wait' });
            const other = '11'.repeat(32);
            expect(isJoinSigned(raw, NONCE, join)).toBe(true);
            expect(isJoinSigned(raw, other, join)).toBe(false);
            for (const change of [{ room: other }, { side: 'higher' }, { mode: 'dial' }])
                expect(isJoinSigned(raw, NONCE, { ...join, ...change } as typeof join)).toBe(false);
            expect(isJoinSigned(randomKey(), NONCE, join)).toBe(false);
            expect(keyHint(raw, NONCE) === keyHint(raw, other)).toBe(false);
            expect(JSON.stringify(join).includes(raw.toString('base64url'))).toBe(false);
        });

        await it('keeps rooms and the certificate for relayed connections in a 0600 file', async () => {
            await inTempDir((dir) => {
                const path = join(dir, 'rooms.json');
                const rooms = new RelayRooms(path);
                const secret = rooms.ensureSecret('dev');
                expect(statSync(path).mode & 0o777).toBe(0o600);
                const again = new RelayRooms(path);
                expect(again.certificate.fingerprint).toBe(rooms.certificate.fingerprint);
                expect(Buffer.from(again.ensureSecret('dev')).equals(Buffer.from(secret))).toBe(true);
                // One side alone knows no certificate to expect yet.
                expect(again.get('dev')).toBeUndefined();
                const fingerprint = 'cd'.repeat(32);
                expect(again.set('dev', { secret, fingerprint })).toBe(true);
                expect(again.set('dev', { secret, fingerprint })).toBe(false);
                expect(new RelayRooms(path).get('dev')?.fingerprint).toBe(fingerprint);
                again.delete('dev');
                expect(new RelayRooms(path).get('dev')).toBeUndefined();
                writeFileSync(path, '{"version":1,"secrets":{}}');
                expect(() => new RelayRooms(path)).toThrow();
            });
        });
    });

    await describe('relay addresses and access', async () => {
        await it('takes ws and wss addresses that carry nothing secret', async () => {
            const { isSecure, host, port, path } = parseRelayUrl('wss://relay.example.org/devices');
            expect([isSecure, host, port, path]).toStrictEqual([true, 'relay.example.org', 443, '/devices']);
            const plain = parseRelayUrl('ws://[2001:db8::1]:47617');
            expect([plain.isSecure, plain.host, plain.port, plain.path]).toStrictEqual([
                false,
                '2001:db8::1',
                47617,
                '/',
            ]);
            for (const bad of [
                'relay.example.org',
                'https://relay.example.org',
                'wss://',
                'wss://me@relay.example.org',
                'wss://relay.example.org/?key=1',
                'wss://relay.example.org#ABCD',
            ])
                expect(() => parseRelayUrl(bad)).toThrow();
        });

        await it('splits an invitation', async () => {
            const invite = parseRelayInvite(' wss://relay.example.org#ABCD-EFGH\n');
            expect(invite).toStrictEqual({ url: 'wss://relay.example.org', code: 'ABCD-EFGH' });
            for (const bad of ['wss://relay.example.org', 'ABCD-EFGH', 'wss://relay.example.org#a#b'])
                expect(() => parseRelayInvite(bad)).toThrow();
        });

        await it('enrols with a code once and keeps the access in a 0600 file', async () => {
            await inTempDir(async (dir) => {
                const store = new RelayStore(join(dir, 'relay'));
                const server = new RelayServer({ store, beatSeconds: 7 });
                const url = `ws://127.0.0.1:${await server.listen(0)}`;
                expect(await probeRelay({ url })).toBe(7);
                const { code } = store.addCode('phone');
                const access = await enrolAtRelay({ url }, code);
                expect(store.devices().map(({ name }) => name)).toStrictEqual(['phone']);
                expect(await codeOf(enrolAtRelay({ url }, code))).toBe('denied');
                const path = join(dir, 'relay.json');
                expect(loadRelayAccess(path)).toBeUndefined();
                saveRelayAccess(path, access);
                expect(statSync(path).mode & 0o777).toBe(0o600);
                expect(readFileSync(path, 'utf8').includes(code)).toBe(false);
                expect(loadRelayAccess(path)?.key).toBe(access.key);
                const { result, cancel } = joinRelay(request(url, { access }));
                expect(await codeOf(result)).toBe('no-peer');
                cancel();
                await server.close();
            });
        });
    });

    await describe('joinRelay', async () => {
        await it('loses nothing the other device sent right behind joined, nor anything written before the end', async () => {
            const early = randomBytes(150_000);
            const late = randomBytes(300_000);
            for (const mode of ['dial', 'wait'] as const) {
                const received: Buffer[] = [];
                let relayed: WsConnection | undefined;
                const { server, url } = await fakeRelay((ws) => {
                    relayed = ws;
                    ws.on('binary', (bytes: Buffer) => received.push(bytes));
                    if (mode === 'wait') ws.send('{"t":"waiting"}');
                    // In one tick, so that they share a read.
                    ws.send('{"t":"joined"}');
                    for (let at = 0; at < early.length; at += 50_000) ws.sendBinary(early.subarray(at, at + 50_000));
                    ws.sendBinary(new Uint8Array(0));
                });
                const stream = await joinRelay(request(url, { mode })).result;
                const closed = once(relayed as WsConnection, 'close');
                stream.write(late);
                expect((await readAll(stream)).equals(early)).toBe(true);
                await closed;
                expect(received.at(-1)?.length).toBe(0);
                expect(Buffer.concat(received).equals(late)).toBe(true);
                server.close();
            }
        });

        await it('a connection that breaks off is no end of the stream', async () => {
            const { server, url } = await fakeRelay((ws) => {
                ws.send('{"t":"joined"}');
                ws.sendBinary(Buffer.from('half'));
                ws.close();
            });
            const stream = await joinRelay(request(url)).result;
            let hasEnded = false;
            stream.on('end', () => (hasEnded = true));
            stream.resume();
            await once(stream, 'close');
            expect(hasEnded).toBe(false);
            server.close();
        });

        await it('gives up on a silent relay, a refusal, an unknown message and one out of order', async () => {
            for (const [answer, code] of [
                [undefined, 'timeout'],
                ['{"t":"err","e":"denied"}', 'denied'],
                ['{"t":"err","e":"constructor"}', 'protocol'],
                ['{"t":"waiting"}', 'protocol'],
                ['nonsense', 'protocol'],
            ] as const) {
                const { server, url } = await fakeRelay((ws) => answer && ws.send(answer));
                expect(await codeOf(joinRelay(request(url, { timeoutMs: 300 })).result)).toBe(code);
                server.close();
            }
            const newer = await fakeRelay(() => undefined, { t: 'hello', v: 2, nonce: NONCE, beat: 50 });
            expect(await codeOf(joinRelay(request(newer.url)).result)).toBe('protocol');
            newer.server.close();
        });

        await it('gives up on a foreign server and a closed port', async () => {
            const foreign = createServer((socket) => void socket.resume().end('SSH-2.0-x\r\n\r\n')).listen(
                0,
                '127.0.0.1',
            );
            await once(foreign, 'listening');
            const url = `ws://127.0.0.1:${(foreign.address() as AddressInfo).port}`;
            expect(await codeOf(joinRelay(request(url)).result)).toBe('unreachable');
            foreign.close();
            await once(foreign, 'close');
            expect(await codeOf(joinRelay(request(url)).result)).toBe('unreachable');
        });

        await it('notices that the relay it waits at fell silent', async () => {
            const hello = { t: 'hello', v: 1, nonce: NONCE, beat: 0.1 };
            const { server, url } = await fakeRelay((ws) => {
                ws.send('{"t":"waiting"}');
                setTimeout(() => ws.ping(), 200);
            }, hello);
            let since = 0;
            const { result } = joinRelay(request(url, { mode: 'wait', onWaiting: () => (since = Date.now()) }));
            expect(await codeOf(result)).toBe('timeout');
            // The ping counted: 200 ms plus two and a half beats.
            expect(Date.now() - since >= 420).toBe(true);
            server.close();
        });

        await it('gives up when asked to', async () => {
            const { server, url } = await fakeRelay((ws) => ws.send('{"t":"waiting"}'));
            const joining = joinRelay(request(url, { mode: 'wait', onWaiting: () => joining.cancel() }));
            expect(await codeOf(joining.result)).toBe('closed');
            server.close();
        });
    });

    await describe('the certificate shown at a relay', async () => {
        await it('names no device', async () => {
            const identity = generateIdentity();
            const { certificate } = new RelayRooms();
            expect(certificate.deviceId === identity.deviceId).toBe(false);
            expect(new RelayRooms().certificate.fingerprint === certificate.fingerprint).toBe(false);
        });
    });
};

function randomKey(): Buffer {
    return rawKeyOf(generateKeyPairSync('ed25519').publicKey);
}
