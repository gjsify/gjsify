// Pins of a peer's public key: SHA-256 over the SubjectPublicKeyInfo of its certificate, which stays the same
// when a certificate is renewed for the same key.
//
// Reference: RFC 5280 § 4.1 (Certificate, TBSCertificate), RFC 7469 § 2.4 (the same digest)

import type Gio from '@girs/gio-2.0';
import GLib from '@girs/glib-2.0';
import { tlsError } from './policy.js';

/** One or more digests; a peer needs to match one, so a next key can be pinned before it is used. */
export type SpkiPins = string | readonly string[];

const SEQUENCE = 0x30;
/** `[0] EXPLICIT Version`, absent in a v1 certificate. */
const VERSION = 0xa0;

interface DerElement {
    tag: number;
    /** Offsets into the input: of the tag, of the content, and behind the content. */
    start: number;
    content: number;
    end: number;
}

function readElement(der: Uint8Array, start: number, limit: number): DerElement {
    const tag = der[start];
    let content = start + 2;
    let length = der[start + 1];
    if (length > 0x7f) {
        const lengthBytes = length & 0x7f;
        if (lengthBytes === 0 || lengthBytes > 4) throw new RangeError('unsupported DER length');
        length = 0;
        for (let i = 0; i < lengthBytes; i++) length = length * 256 + der[content++];
    }
    const end = content + length;
    // Written so that the NaN of a read behind the input fails too.
    if (!(end <= limit)) throw new RangeError('DER element exceeds its container');
    return { tag, start, content, end };
}

function readSequence(der: Uint8Array, start: number, limit: number): DerElement {
    const element = readElement(der, start, limit);
    if (element.tag !== SEQUENCE) throw new TypeError('expected a DER SEQUENCE');
    return element;
}

/** The SubjectPublicKeyInfo of a DER certificate. Throws for anything that is not one. */
export function extractSpki(der: Uint8Array): Uint8Array {
    const certificate = readSequence(der, 0, der.length);
    const tbs = readSequence(der, certificate.content, certificate.end);
    let next = tbs.content;
    if (der[next] === VERSION) next = readElement(der, next, tbs.end).end;
    // serialNumber, signature, issuer, validity, subject
    for (let i = 0; i < 5; i++) next = readElement(der, next, tbs.end).end;
    const spki = readSequence(der, next, tbs.end);
    return der.subarray(spki.start, spki.end);
}

function invalidPin(message: string): Error {
    return Object.assign(new TypeError(`tls: options.pinnedSpkiSha256: ${message}`), { code: 'ERR_INVALID_ARG_VALUE' });
}

function parsePin(pin: unknown): string {
    if (typeof pin === 'string') {
        const hex = pin.replaceAll(':', '').toLowerCase();
        if (/^[0-9a-f]{64}$/.test(hex)) return hex;
        const base64 = /^(?:sha256\/\/?)?([A-Za-z0-9+/]{43}=)$/.exec(pin)?.[1];
        if (base64)
            return Array.from(GLib.base64_decode(base64), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }
    throw invalidPin(`${JSON.stringify(pin)} is not a SHA-256 digest in hex or base64`);
}

/** The digests in lower-case hex, or null without the option. Throws for a pin nothing could match. */
export function parseSpkiPins(pins: SpkiPins | undefined): ReadonlySet<string> | null {
    if (pins === undefined) return null;
    const list = Array.isArray(pins) ? pins : [pins];
    if (list.length === 0) throw invalidPin('names no key');
    return new Set(list.map(parsePin));
}

/** For a client that is about to connect in plain text: nobody shows a key there, so a pin has to stop it. */
export function refusePinWithoutTls(options: { pinnedSpkiSha256?: SpkiPins }): void {
    if (options.pinnedSpkiSha256 !== undefined) throw invalidPin('the connection does not use TLS');
}

/** Null when the peer holds a pinned key. A certificate whose key cannot be read is a mismatch. */
export function pinError(peer: Gio.TlsCertificate, pins: ReadonlySet<string>): Error | null {
    let digest: string | null = null;
    let cause: unknown;
    try {
        const spki = extractSpki(peer.certificate as unknown as Uint8Array);
        digest = GLib.compute_checksum_for_data(GLib.ChecksumType.SHA256, spki);
    } catch (error) {
        cause = error;
    }
    if (digest !== null && pins.has(digest)) return null;
    return tlsError(
        'ERR_GJSIFY_TLS_PIN_MISMATCH',
        `tls: the peer's public key (SPKI SHA-256 ${digest ?? 'unreadable'}) is not pinned`,
        { cause },
    );
}
