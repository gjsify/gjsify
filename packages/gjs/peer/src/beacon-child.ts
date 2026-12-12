import { BeaconService, DeviceList, loadIdentity } from './index.js';

/** Entry of the second process in `beacon.gjs.spec.ts`: beacon at the parent until killed. */
export async function beaconChild(spec: string): Promise<void> {
    const { keyFile, listen, send } = JSON.parse(spec) as { keyFile: string; listen: number; send: number };
    const service = new BeaconService({
        identity: loadIdentity(keyFile),
        app: 'org.example.beacon',
        devices: new DeviceList(),
        port: () => 5151,
        beaconPort: listen,
        sendPort: send,
        intervalMs: 100,
        targets: ['127.0.0.1'],
        ipv4Only: true,
        bindAddress: '127.0.0.1',
    });
    await service.start();
    // Safety net: never outlive the test by long if the parent dies.
    setTimeout(() => {
        service.stop();
        process.exit(0);
    }, 30_000);
}
