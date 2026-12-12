import { describe, it, expect, on } from '@gjsify/unit';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BeaconService, DeviceList, generateIdentity, saveIdentity } from './index.js';

export const CHILD_ENV = 'GJSIFY_PEER_BEACON_CHILD';

interface GioProcess {
    force_exit(): void;
    wait_async(cancellable: null, cb: () => void): void;
}
interface GioModule {
    SubprocessLauncher: new (props: { flags: number }) => {
        setenv(k: string, v: string, o: boolean): boolean;
        spawnv(argv: string[]): GioProcess;
    };
    SubprocessFlags: { NONE: number };
}
interface SystemModule {
    programInvocationName: string;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default async () => {
    await on('Gjs', async () => {
        await describe('beacon between two GJS processes', async () => {
            await it('discovers a paired child over UDP and ignores an unpaired one', async () => {
                const Gio = (await import('gi://Gio?version=2.0' as string)).default as unknown as GioModule;
                const System = (await import('system' as string)).default as unknown as SystemModule;
                const dir = mkdtempSync(join(tmpdir(), 'peer-beacon-'));
                const childId = generateIdentity();
                const keyFile = join(dir, 'child.json');
                saveIdentity(keyFile, childId);

                const base = 48300 + Math.floor(Math.random() * 300) * 2;
                const spawn = (): GioProcess => {
                    const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.NONE });
                    launcher.setenv(CHILD_ENV, JSON.stringify({ keyFile, listen: base + 1, send: base }), true);
                    return launcher.spawnv(['gjs', '-m', System.programInvocationName]);
                };
                const parentId = generateIdentity();
                const listen = async (devices: DeviceList) => {
                    const service = new BeaconService({
                        identity: parentId,
                        app: 'org.example.beacon',
                        devices,
                        port: () => 1,
                        beaconPort: base,
                        sendPort: base + 1,
                        targets: [],
                        ipv4Only: true,
                        bindAddress: '127.0.0.1',
                    });
                    const seen: Array<[string, string]> = [];
                    service.on('discovered', (d: { id: string }, address: string) => seen.push([d.id, address]));
                    await service.start();
                    return { service, seen };
                };

                const paired = new DeviceList();
                paired.add({
                    id: childId.deviceId,
                    name: 'child',
                    fingerprint: childId.fingerprint,
                    publicKey: Buffer.from(childId.publicKey).toString('base64url'),
                });

                let child: GioProcess | undefined;
                try {
                    // Unpaired first: the child beacons, the parent must stay silent about it.
                    const stranger = await listen(new DeviceList());
                    child = spawn();
                    await wait(1500);
                    expect(stranger.seen.length).toBe(0);
                    stranger.service.stop();
                    child.force_exit();

                    const known = await listen(paired);
                    child = spawn();
                    const end = Date.now() + 8000;
                    while (known.seen.length === 0 && Date.now() < end) await wait(50);
                    known.service.stop();
                    expect(known.seen.length > 0).toBe(true);
                    expect(known.seen[0][0]).toBe(childId.deviceId);
                    expect(known.seen[0][1]).toBe('127.0.0.1:5151');
                } finally {
                    child?.force_exit();
                    rmSync(dir, { recursive: true, force: true });
                }
            });
        });
    });
};
