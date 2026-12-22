// Subresource-Integrity (SRI) verification of downloaded bytes via SubtleCrypto.

/** Strongest first. Everything the registry has ever published under `dist.integrity`. */
const ALGORITHMS = [
    { name: 'sha512', webCrypto: 'SHA-512', bytes: 64 },
    { name: 'sha384', webCrypto: 'SHA-384', bytes: 48 },
    { name: 'sha256', webCrypto: 'SHA-256', bytes: 32 },
    { name: 'sha1', webCrypto: 'SHA-1', bytes: 20 },
] as const;

export interface StrongestIntegrity {
    algorithm: (typeof ALGORITHMS)[number]['name'];
    /** Base64 digests of that algorithm. Each has the full length; a malformed one is left out. */
    digests: string[];
}

/**
 * The hashes of an SRI string that decide: those of the strongest algorithm it names, or
 * `null` when it names no known one. A weaker hash beside them says nothing, or a forged
 * sha1 would vouch for bytes the sha512 refuses. So an algorithm whose digests are all
 * malformed still decides, with no digest that can match.
 */
export function strongestIntegrity(integrity: string): StrongestIntegrity | null {
    const parts = integrity.trim().split(/\s+/);
    for (const { name, bytes } of ALGORITHMS) {
        const digests = parts.filter((part) => part.toLowerCase().startsWith(`${name}-`));
        if (digests.length === 0) continue;
        return {
            algorithm: name,
            digests: digests
                .map((part) => part.slice(name.length + 1).split('?', 1)[0]!)
                .filter((digest) => isBase64Of(digest, bytes)),
        };
    }
    return null;
}

/** The SRI form of the hex sha1 in `dist.shasum`, all that registries published before `integrity`. */
export function integrityFromShasum(shasum: string): string | undefined {
    if (!/^[0-9a-f]{40}$/i.test(shasum)) return undefined;
    const bytes = shasum.match(/../g)!.map((pair) => Number.parseInt(pair, 16));
    return `sha1-${bytesToBase64(Uint8Array.from(bytes))}`;
}

/** Verify bytes against an SRI string, by its {@link strongestIntegrity} hashes only. */
export async function verifyIntegrity(data: Uint8Array, integrity: string): Promise<boolean> {
    const strongest = strongestIntegrity(integrity);
    if (!strongest || strongest.digests.length === 0) return false;
    const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
    if (!subtle) throw new Error('@gjsify/npm-registry: globalThis.crypto.subtle is missing');
    const { webCrypto } = ALGORITHMS.find(({ name }) => name === strongest.algorithm)!;
    const digest = await subtle.digest(webCrypto, dataAsArrayBuffer(data));
    return strongest.digests.includes(bytesToBase64(new Uint8Array(digest)));
}

function isBase64Of(digest: string, bytes: number): boolean {
    const padding = (3 - (bytes % 3)) % 3;
    return (
        digest.length === Math.ceil(bytes / 3) * 4 &&
        /^[A-Za-z0-9+/]+=*$/.test(digest) &&
        digest.endsWith('='.repeat(padding))
    );
}

function dataAsArrayBuffer(data: Uint8Array): ArrayBuffer {
    if (data.byteOffset === 0 && data.byteLength === data.buffer.byteLength) {
        return data.buffer as ArrayBuffer;
    }
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    return copy.buffer;
}

function bytesToBase64(bytes: Uint8Array): string {
    // Standard base64 — no URL-safe variant. Cross-platform: btoa exists in
    // both Node and GJS (the latter via @gjsify/web-globals).
    let bin = '';
    for (let i = 0; i < bytes.length; i++) {
        bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin);
}
