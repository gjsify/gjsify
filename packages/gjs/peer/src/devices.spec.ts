import { describe, it, expect } from '@gjsify/unit';
import { DeviceList } from './index.js';
import type { Device } from './index.js';

const FP_A = 'aa'.repeat(32);
const FP_B = 'bb'.repeat(32);

const input = (id: string, fingerprint: string) => ({ id, name: `Device ${id}`, fingerprint, publicKey: 'cHVi' });

export default async () => {
    await describe('DeviceList', async () => {
        await it('add grants no right', async () => {
            const list = new DeviceList();
            const device = list.add(input('a', FP_A), 1000);
            expect(device.rights).toStrictEqual([]);
            expect(device.addedAt).toBe(1000);
            expect(list.hasRight('a', 'run')).toBe(false);
        });

        await it('authorize: known, unknown, revoked; fingerprint form does not matter', async () => {
            const list = new DeviceList();
            list.add(input('a', FP_A));
            const known = list.authorize(FP_A.toUpperCase().match(/../g)!.join(':'));
            expect(known.ok).toBe(true);
            const unknown = list.authorize(FP_B);
            expect(unknown.ok === false && unknown.reason).toBe('unknown');
            list.revoke('a');
            const revoked = list.authorize(FP_A);
            expect(revoked.ok === false && revoked.reason).toBe('revoked');
        });

        await it('rights are opaque, set by the app, and void when revoked', async () => {
            const list = new DeviceList();
            list.add(input('a', FP_A));
            list.setRights('a', ['exec', 'anything:goes']);
            expect(list.hasRight('a', 'exec')).toBe(true);
            expect(list.hasRight('a', 'other')).toBe(false);
            list.revoke('a');
            expect(list.hasRight('a', 'exec')).toBe(false);
        });

        await it('revoke keeps the entry, is idempotent and notifies once', async () => {
            const list = new DeviceList();
            list.add(input('a', FP_A));
            const seen: Device[] = [];
            const off = list.onRevoke((d) => seen.push(d));
            list.revoke('a', 5);
            list.revoke('a', 9);
            expect(seen.length).toBe(1);
            expect(seen[0].id).toBe('a');
            expect(list.get('a')?.revokedAt).toBe(5);
            off();
            list.add(input('b', FP_B));
            list.revoke('b');
            expect(seen.length).toBe(1);
        });

        await it('re-adding replaces the entry: rights reset, revocation cleared', async () => {
            const list = new DeviceList();
            list.add(input('a', FP_A));
            list.setRights('a', ['exec']);
            list.revoke('a');
            list.add(input('a', FP_A));
            expect(list.get('a')?.revokedAt).toBeUndefined();
            expect(list.get('a')?.rights).toStrictEqual([]);
            expect(list.authorize(FP_A).ok).toBe(true);
        });

        await it('touch records lastSeen and moves the address to the front', async () => {
            const list = new DeviceList();
            list.add({ ...input('a', FP_A), addresses: ['x:1', 'y:2'] });
            list.touch('a', 77, 'y:2');
            expect(list.get('a')?.lastSeen).toBe(77);
            expect(list.get('a')?.addresses).toStrictEqual(['y:2', 'x:1']);
            list.touch('a', 78, 'z:3');
            expect(list.get('a')?.addresses).toStrictEqual(['z:3', 'y:2', 'x:1']);
        });

        await it('unknown ids throw, returned devices are copies', async () => {
            const list = new DeviceList();
            expect(() => list.revoke('nope')).toThrow();
            expect(() => list.setRights('nope', [])).toThrow();
            list.add(input('a', FP_A));
            list.get('a')!.rights.push('sneaky');
            expect(list.get('a')?.rights).toStrictEqual([]);
        });

        await it('round-trips through JSON, revocation included', async () => {
            const list = new DeviceList();
            list.add({ ...input('a', FP_A), addresses: ['h:1'] }, 10);
            list.add(input('b', FP_B), 20);
            list.setRights('a', ['r1', 'r2']);
            list.touch('a', 30);
            list.revoke('b', 40);
            const back = DeviceList.fromJSON(JSON.stringify(list));
            expect(back.list()).toStrictEqual(list.list());
            expect(back.authorize(FP_B).ok).toBe(false);
        });

        await it('fromJSON rejects malformed files', async () => {
            expect(() => DeviceList.fromJSON('{}')).toThrow();
            expect(() => DeviceList.fromJSON('{"version":2,"devices":[]}')).toThrow();
            expect(() => DeviceList.fromJSON('{"version":1,"devices":[{"id":"a"}]}')).toThrow();
            expect(() =>
                DeviceList.fromJSON({
                    version: 1,
                    devices: [
                        {
                            id: 'a',
                            name: 'n',
                            fingerprint: FP_A,
                            publicKey: 'k',
                            rights: 'exec',
                            addedAt: 0,
                            addresses: [],
                        } as unknown as Device,
                    ],
                }),
            ).toThrow();
        });
    });
};
