// The IPv4 addresses of this machine from procfs, for a system without `ip`.
//
// `/proc/net/if_inet6` names address, prefix and interface in one line; IPv4 has no such file. The
// routing trie knows every local address, the route table which network hangs on which interface.
//
// Reference: https://docs.kernel.org/networking/fib_trie.html

export interface ProcIPv4 {
    device: string;
    address: string;
    prefix: number;
}

interface ConnectedNetwork {
    device: string;
    destination: number;
    mask: number;
    prefix: number;
}

const toNumber = (address: string): number =>
    address.split('.').reduce((number, part) => ((number << 8) | Number(part)) >>> 0, 0);

/** `/proc/net/route` prints the address as the machine holds it in memory: reversed on little-endian. */
function fromKernelHex(hex: string): number {
    const bytes = new Uint8Array(new Uint32Array([Number.parseInt(hex, 16)]).buffer);
    return toNumber(bytes.join('.'));
}

function prefixOf(mask: number): number {
    let prefix = 0;
    while (prefix < 32 && mask & (0x80000000 >>> prefix)) prefix++;
    return prefix;
}

function connectedNetworks(route: string): ConnectedNetwork[] {
    const networks: ConnectedNetwork[] = [];
    for (const line of route.split('\n').slice(1)) {
        const [device, destination, gateway, , , , , mask] = line.trim().split(/\s+/);
        if (!mask || Number.parseInt(gateway, 16) !== 0) continue;
        const bits = fromKernelHex(mask);
        // The default route of a tunnel has no gateway either and says nothing about addresses.
        if (bits !== 0)
            networks.push({ device, destination: fromKernelHex(destination), mask: bits, prefix: prefixOf(bits) });
    }
    return networks.sort((a, b) => b.prefix - a.prefix);
}

/**
 * Every IPv4 address but the loopback ones, with its interface.
 *
 * `devices` are the interfaces there are, without the loopback one. An address outside of every
 * connected network (a tunnel with routes of its own) belongs to the one interface that is left
 * without an address; with several left nobody can tell, and it is not listed.
 */
export function ipv4FromProc(fibTrie: string, route: string, devices: readonly string[]): ProcIPv4[] {
    const local = [...fibTrie.matchAll(/\|-- (\d+\.\d+\.\d+\.\d+)\n\s+\/32 host LOCAL/g)].map((match) => match[1]);
    const networks = connectedNetworks(route);
    const found: ProcIPv4[] = [];
    const homeless: string[] = [];
    for (const address of new Set(local)) {
        if (address.startsWith('127.')) continue;
        const number = toNumber(address);
        const network = networks.find(({ destination, mask }) => (number & mask) >>> 0 === destination);
        if (network) found.push({ device: network.device, address, prefix: network.prefix });
        else homeless.push(address);
    }
    const left = devices.filter((device) => !found.some((each) => each.device === device));
    if (left.length === 1) found.push(...homeless.map((address) => ({ device: left[0], address, prefix: 32 })));
    return found;
}
