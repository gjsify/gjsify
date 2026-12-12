import { describe, it, expect } from '@gjsify/unit';
import { once } from 'node:events';
import {
    BEACON_WINDOW_MS,
    BeaconService,
    CandidateBook,
    DeviceList,
    NonceCache,
    encodeBeacon,
    generateIdentity,
    verifyBeacon,
} from './index.js';
import type { DeviceIdentity } from './index.js';

const APP = 'org.example.beacon';
const t0 = 1_700_000_000_000;

function listOf(...ids: DeviceIdentity[]): DeviceList {
    const list = new DeviceList();
    for (const id of ids) {
        list.add({
            id: id.deviceId,
            name: id.deviceId,
            fingerprint: id.fingerprint,
            publicKey: Buffer.from(id.publicKey).toString('base64url'),
        });
    }
    return list;
}

const text = (d: Uint8Array) => new TextDecoder().decode(d);
const bytes = (s: string) => new TextEncoder().encode(s);

export default async () => {
    await describe('beacon wire format', async () => {
        await it('carries no device id, fingerprint or key in the clear', async () => {
            const me = generateIdentity();
            const wire = text(encodeBeacon(me, APP, 4711, t0));
            expect(Object.keys(JSON.parse(wire)).sort()).toStrictEqual(['nonce', 'port', 'sig', 'ts', 'v']);
            expect(wire.includes(me.deviceId)).toBe(false);
            expect(wire.includes(me.fingerprint)).toBe(false);
            expect(wire.includes(Buffer.from(me.publicKey).toString('base64url'))).toBe(false);
            expect(wire.includes(APP)).toBe(false);
        });

        await it('differs on every send (fresh nonce)', async () => {
            const me = generateIdentity();
            expect(text(encodeBeacon(me, APP, 1, t0)) === text(encodeBeacon(me, APP, 1, t0))).toBe(false);
        });
    });

    await describe('verifyBeacon', async () => {
        await it('names the paired device and its port', async () => {
            const a = generateIdentity();
            const b = generateIdentity();
            const list = listOf(a, b);
            const hit = verifyBeacon(encodeBeacon(b, APP, 4711, t0), APP, list, new NonceCache(), t0);
            expect(hit?.device.id).toBe(b.deviceId);
            expect(hit?.port).toBe(4711);
        });

        await it('ignores an unknown sender', async () => {
            const stranger = generateIdentity();
            expect(
                verifyBeacon(encodeBeacon(stranger, APP, 1, t0), APP, listOf(generateIdentity()), new NonceCache(), t0),
            ).toBeUndefined();
        });

        await it('ignores a revoked device', async () => {
            const a = generateIdentity();
            const list = listOf(a);
            list.revoke(a.deviceId);
            expect(verifyBeacon(encodeBeacon(a, APP, 1, t0), APP, list, new NonceCache(), t0)).toBeUndefined();
        });

        await it('ignores a beacon of another app', async () => {
            const a = generateIdentity();
            expect(
                verifyBeacon(encodeBeacon(a, 'other.app', 1, t0), APP, listOf(a), new NonceCache(), t0),
            ).toBeUndefined();
        });

        await it('drops a timestamp outside the 30 s window, in both directions', async () => {
            const a = generateIdentity();
            const list = listOf(a);
            const beacon = encodeBeacon(a, APP, 1, t0);
            expect(verifyBeacon(beacon, APP, list, new NonceCache(), t0 + BEACON_WINDOW_MS + 1)).toBeUndefined();
            expect(verifyBeacon(beacon, APP, list, new NonceCache(), t0 - BEACON_WINDOW_MS - 1)).toBeUndefined();
            expect(verifyBeacon(beacon, APP, list, new NonceCache(), t0 + BEACON_WINDOW_MS)?.device.id).toBe(
                a.deviceId,
            );
        });

        await it('drops a replayed nonce, but accepts a fresh one', async () => {
            const a = generateIdentity();
            const list = listOf(a);
            const cache = new NonceCache();
            const beacon = encodeBeacon(a, APP, 1, t0);
            expect(verifyBeacon(beacon, APP, list, cache, t0) !== undefined).toBe(true);
            expect(verifyBeacon(beacon, APP, list, cache, t0 + 1000)).toBeUndefined();
            expect(verifyBeacon(encodeBeacon(a, APP, 1, t0 + 2000), APP, list, cache, t0 + 2000) !== undefined).toBe(
                true,
            );
        });

        await it('rejects a tampered port or timestamp', async () => {
            const a = generateIdentity();
            const list = listOf(a);
            const wire = JSON.parse(text(encodeBeacon(a, APP, 1000, t0)));
            expect(
                verifyBeacon(bytes(JSON.stringify({ ...wire, port: 1001 })), APP, list, new NonceCache(), t0),
            ).toBeUndefined();
            expect(
                verifyBeacon(bytes(JSON.stringify({ ...wire, ts: t0 + 5 })), APP, list, new NonceCache(), t0),
            ).toBeUndefined();
        });

        await it('rejects junk without touching the nonce cache', async () => {
            const a = generateIdentity();
            const list = listOf(a);
            const cache = new NonceCache();
            const good = JSON.parse(text(encodeBeacon(a, APP, 1000, t0)));
            const junk = [
                'not json',
                '[]',
                '{}',
                JSON.stringify({ ...good, v: 2 }),
                JSON.stringify({ ...good, port: 0 }),
                JSON.stringify({ ...good, port: 70000 }),
                JSON.stringify({ ...good, sig: 'AAAA' }),
                JSON.stringify({ ...good, nonce: 5 }),
                'x'.repeat(2000),
            ];
            for (const j of junk) expect(verifyBeacon(bytes(j), APP, list, cache, t0)).toBeUndefined();
            expect(cache.size).toBe(0);
        });

        await it('the nonce cache forgets after its ttl and stays bounded', async () => {
            const cache = new NonceCache(100, 3);
            expect(cache.add('a', 0)).toBe(true);
            expect(cache.add('a', 50)).toBe(false);
            expect(cache.add('a', 101)).toBe(true);
            for (const n of ['b', 'c', 'd', 'e']) cache.add(n, 102);
            expect(cache.size).toBe(3);
        });
    });

    await describe('CandidateBook', async () => {
        await it('orders last good, fresh sightings (newest first), then the other manual addresses', async () => {
            const a = generateIdentity();
            const list = listOf(a);
            list.addAddress(a.deviceId, 'vpn.example:1');
            list.addAddress(a.deviceId, 'typed.example:2');
            list.touch(a.deviceId, t0, 'typed.example:2');
            const book = new CandidateBook(list, 1000);
            book.seen(a.deviceId, '10.0.0.5:9', t0);
            book.seen(a.deviceId, '10.0.0.6:9', t0 + 10);
            expect(book.candidates(a.deviceId, t0 + 20)).toStrictEqual([
                'typed.example:2',
                '10.0.0.6:9',
                '10.0.0.5:9',
                'vpn.example:1',
            ]);
            expect(book.candidates(a.deviceId, t0 + 5000)).toStrictEqual(['typed.example:2', 'vpn.example:1']);
            list.revoke(a.deviceId);
            expect(book.candidates(a.deviceId, t0)).toStrictEqual([]);
        });

        await it('addAddress is idempotent and removeAddress drops it', async () => {
            const a = generateIdentity();
            const list = listOf(a);
            list.addAddress(a.deviceId, 'h:1');
            list.addAddress(a.deviceId, 'h:1');
            expect(list.get(a.deviceId)?.addresses).toStrictEqual(['h:1']);
            list.removeAddress(a.deviceId, 'h:1');
            expect(list.get(a.deviceId)?.addresses).toStrictEqual([]);
        });
    });

    await describe('BeaconService over loopback UDP', async () => {
        await it('one device discovers a paired neighbour; the sender is not told', async () => {
            const a = generateIdentity();
            const b = generateIdentity();
            const base = 47700 + Math.floor(Math.random() * 200) * 2;
            const common = {
                app: APP,
                ipv4Only: true,
                intervalMs: 50,
                targets: ['127.0.0.1'],
                bindAddress: '127.0.0.1',
            };
            const sender = new BeaconService({
                ...common,
                identity: b,
                devices: listOf(a),
                port: () => 5151,
                beaconPort: base,
                sendPort: base + 1,
            });
            const receiver = new BeaconService({
                ...common,
                identity: a,
                devices: listOf(b),
                port: () => 6000,
                beaconPort: base + 1,
                sendPort: base,
            });
            const found = once(receiver, 'discovered');
            await receiver.start();
            await sender.start();
            const [device, address] = (await found) as [{ id: string }, string];
            expect(device.id).toBe(b.deviceId);
            expect(address).toBe('127.0.0.1:5151');
            sender.stop();
            receiver.stop();
        });
    });
};
