import { Buffer } from 'node:buffer';
import { isIP } from 'node:net';

/** An address as 16 bytes, an IPv4 one in its `::ffff:` form. Undefined when it is none. */
function addressBytes(address: string): number[] | undefined {
    const [plain] = address.split('%');
    const kind = isIP(plain);
    if (kind === 0) return undefined;
    // An IPv6 address may end in dotted IPv4.
    const at = plain.lastIndexOf(':');
    const dotted = plain.includes('.')
        ? plain
              .slice(at + 1)
              .split('.')
              .map(Number)
        : [];
    if (kind === 4) return [...zeros(10), 255, 255, ...dotted];
    const groups = dotted.length > 0 ? plain.slice(0, plain[at - 1] === ':' ? at + 1 : at) : plain;
    const bytesOf = (text: string): number[] =>
        text === '' ? [] : text.split(':').flatMap((group) => [parseInt(group, 16) >> 8, parseInt(group, 16) & 255]);
    const [head, tail = ''] = groups.split('::');
    const [first, last] = [bytesOf(head), [...bytesOf(tail), ...dotted]];
    return [...first, ...zeros(16 - first.length - last.length), ...last];
}

const zeros = (length: number): number[] => Array.from({ length }, () => 0);

const isMappedV4 = (bytes: number[]): boolean =>
    bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 255 && bytes[11] === 255;

/** The unit an address limit counts: an IPv4 address, or an IPv6 network, by default the /64 one host has. */
export function addressGroup(address: string, prefix = 64): string {
    const bytes = addressBytes(address);
    if (!bytes) return address;
    if (isMappedV4(bytes)) return bytes.slice(12).join('.');
    return Buffer.from(bytes.slice(0, prefix / 8)).toString('hex');
}

/** Whether an address is in one of `networks` (`10.0.0.0/8`, `fd00::/8` or a single address). Throws on a malformed one. */
export function networkMatcher(networks: readonly string[]): (address: string) => boolean {
    const parsed = networks.map((network) => {
        const [address, length] = network.split('/');
        const bytes = addressBytes(address);
        const longest = isIP(address) === 4 ? 32 : 128;
        const prefix = length === undefined ? longest : Number(length);
        if (!bytes || !Number.isInteger(prefix) || prefix < 0 || prefix > longest || length === '')
            throw new Error(`not a network: ${network}`);
        return { bytes, bits: prefix + 128 - longest };
    });
    return (address) => {
        const bytes = addressBytes(address);
        if (!bytes) return false;
        return parsed.some((network) =>
            bytes.every((byte, i) => {
                const bits = Math.min(8, Math.max(0, network.bits - i * 8));
                return byte >> (8 - bits) === network.bytes[i] >> (8 - bits);
            }),
        );
    };
}

/**
 * The address a request came from. `X-Forwarded-For` counts only when the connection itself comes from
 * a trusted proxy, and only up to the first address that is none: everything left of it is a claim.
 */
export function clientAddress(
    connection: string,
    forwardedFor: string | undefined,
    isTrusted: (address: string) => boolean,
): string {
    let address = connection;
    const hops = (forwardedFor ?? '').split(',').map((hop) => hop.trim());
    while (isTrusted(address)) {
        const hop = hops.pop();
        if (hop === undefined || isIP(hop) === 0) return address;
        address = hop;
    }
    return address;
}
