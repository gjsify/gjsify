import { describe, expect, it } from '@gjsify/unit';

import { ipv4FromProc } from './proc-ipv4.js';

/** As the machine that runs this would print it, so the test holds on either byte order. */
const hex = (address: string): string =>
    new Uint32Array(new Uint8Array(address.split('.').map(Number)).buffer)[0]
        .toString(16)
        .toUpperCase()
        .padStart(8, '0');
const HEAD = 'Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT';
const route = (device: string, to: string, gateway: string, mask: string): string =>
    [device, hex(to), hex(gateway), '0001', '0', '0', '600', hex(mask), '0', '0', '0'].join('\t');
const routes = (...lines: string[]): string => [HEAD, ...lines, ''].join('\n');

/** The kernel prints the local addresses once for each table. */
const trie = (...addresses: string[]): string => {
    const table = [
        '  +-- 0.0.0.0/0 3 0 5',
        '     |-- 0.0.0.0',
        '        /0 universe UNICAST',
        '     +-- 127.0.0.0/8 2 0 2',
        '        |-- 127.0.0.0',
        '           /8 host LOCAL',
        '        |-- 127.0.0.1',
        '           /32 host LOCAL',
        '        |-- 127.255.255.255',
        '           /32 link BROADCAST',
        ...addresses.flatMap((address) => [`     |-- ${address}`, '        /32 host LOCAL']),
    ];
    return ['Main:', ...table, 'Local:', ...table, ''].join('\n');
};

export default async () => {
    await describe('os: IPv4 addresses from procfs', async () => {
        const lan = [
            route('eth0', '0.0.0.0', '192.168.2.1', '0.0.0.0'),
            route('eth0', '192.168.2.0', '0.0.0.0', '255.255.255.0'),
        ];

        await it('names address, interface and prefix, each address once', async () => {
            expect(ipv4FromProc(trie('192.168.2.7'), routes(...lan), ['eth0'])).toStrictEqual([
                { device: 'eth0', address: '192.168.2.7', prefix: 24 },
            ]);
        });

        await it('takes the narrowest network an address is in', async () => {
            const text = routes(
                route('eth0', '10.0.0.0', '0.0.0.0', '255.0.0.0'),
                route('docker0', '10.88.0.0', '0.0.0.0', '255.255.0.0'),
            );
            expect(ipv4FromProc(trie('10.88.0.1', '10.1.2.3'), text, ['eth0', 'docker0'])).toStrictEqual([
                { device: 'docker0', address: '10.88.0.1', prefix: 16 },
                { device: 'eth0', address: '10.1.2.3', prefix: 8 },
            ]);
        });

        await it('gives an address outside of every network to the one interface without any', async () => {
            const text = trie('192.168.2.7', '100.64.0.5');
            expect(ipv4FromProc(text, routes(...lan), ['eth0', 'tun0'])[1]).toStrictEqual({
                device: 'tun0',
                address: '100.64.0.5',
                prefix: 32,
            });
            expect(ipv4FromProc(text, routes(...lan), ['eth0', 'tun0', 'tun1']).length).toBe(1);
        });

        await it('finds nothing on a machine without a network', async () => {
            expect(ipv4FromProc(trie(), routes(), [])).toStrictEqual([]);
        });
    });
};
