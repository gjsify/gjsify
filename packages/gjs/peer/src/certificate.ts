import { createHash, randomBytes, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import {
    bigintToAsn1Integer,
    encodeBitString,
    encodeBoolean,
    encodeContextExplicit,
    encodeOctetString,
    encodeOidString,
    encodeSequence,
    encodeSet,
    encodeTime,
    encodeTlv,
    encodeUtf8String,
} from '@gjsify/crypto/asn1';

const OID_ED25519 = '1.3.101.112';
const OID_COMMON_NAME = '2.5.4.3';
const OID_BASIC_CONSTRAINTS = '2.5.29.19';
const OID_KEY_USAGE = '2.5.29.15';
const OID_EXT_KEY_USAGE = '2.5.29.37';
const OID_SERVER_AUTH = '1.3.6.1.5.5.7.3.1';
const OID_CLIENT_AUTH = '1.3.6.1.5.5.7.3.2';

/** Validity of a device certificate. Expiry is meaningless for a pinned key; rotation is re-pairing. */
export const CERTIFICATE_VALIDITY_YEARS = 100;

export interface SelfSignedCertificateOptions {
    /** Ed25519 private key; signs the certificate. */
    privateKey: KeyObject;
    /** Ed25519 public key as SubjectPublicKeyInfo DER. */
    publicKeySpki: Uint8Array;
    /** Subject common name (the device id). */
    commonName: string;
    /** Clock, for tests. */
    now?: Date;
}

function extension(oid: string, critical: boolean, value: Uint8Array): Uint8Array {
    const parts = [encodeOidString(oid)];
    if (critical) parts.push(encodeBoolean(true));
    parts.push(encodeOctetString(value));
    return encodeSequence(parts);
}

/** Minimal X.509 v3 Ed25519 self-signed certificate (DER): CA:false, digitalSignature, TLS server+client auth. */
export function buildSelfSignedCertificate(options: SelfSignedCertificateOptions): Uint8Array {
    const now = options.now ?? new Date();
    const notBefore = new Date(now.getTime() - 24 * 3600 * 1000);
    const notAfter = new Date(notBefore);
    notAfter.setUTCFullYear(notAfter.getUTCFullYear() + CERTIFICATE_VALIDITY_YEARS);

    // 127-bit positive serial; the top byte is never zero so the encoding is minimal.
    const serialBytes = randomBytes(16);
    serialBytes[0] = (serialBytes[0] & 0x7f) | 0x10;
    const serial = bigintToAsn1Integer(BigInt('0x' + serialBytes.toString('hex')));

    const signatureAlgorithm = encodeSequence([encodeOidString(OID_ED25519)]);
    const name = encodeSequence([
        encodeSet([encodeSequence([encodeOidString(OID_COMMON_NAME), encodeUtf8String(options.commonName)])]),
    ]);

    const extensions = encodeSequence([
        extension(OID_BASIC_CONSTRAINTS, true, encodeSequence([])),
        // 7 unused bits, bit 0 = digitalSignature
        extension(OID_KEY_USAGE, true, encodeTlv(0x03, new Uint8Array([7, 0x80]))),
        extension(
            OID_EXT_KEY_USAGE,
            false,
            encodeSequence([encodeOidString(OID_SERVER_AUTH), encodeOidString(OID_CLIENT_AUTH)]),
        ),
    ]);

    const tbs = encodeSequence([
        encodeContextExplicit(0, bigintToAsn1Integer(2n)), // v3
        serial,
        signatureAlgorithm,
        name,
        encodeSequence([encodeTime(notBefore), encodeTime(notAfter)]),
        name,
        options.publicKeySpki,
        encodeContextExplicit(3, extensions),
    ]);

    const signature = sign(null, tbs, options.privateKey);
    return encodeSequence([tbs, signatureAlgorithm, encodeBitString(signature)]);
}

/** SHA-256 over the certificate DER, lower-case hex without separators. */
export function certificateFingerprint(der: Uint8Array): string {
    return createHash('sha256').update(der).digest('hex');
}

/** Accept `AA:BB:…` (as `X509Certificate.fingerprint256`) or plain hex, return lower-case hex. */
export function normalizeFingerprint(fingerprint: string): string {
    return fingerprint.replaceAll(':', '').toLowerCase();
}

/** SubjectPublicKeyInfo prefix of an Ed25519 key: SEQUENCE { SEQUENCE { OID 1.3.101.112 }, BIT STRING }. */
const ED25519_SPKI_PREFIX = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];

/** Raw Ed25519 public key of a certificate DER, or `undefined` when it carries another key type. */
export function ed25519KeyOfCertificate(der: Uint8Array): Uint8Array | undefined {
    const end = der.length - ED25519_SPKI_PREFIX.length - 32;
    for (let i = 0; i <= end; i++) {
        let match = true;
        for (let j = 0; j < ED25519_SPKI_PREFIX.length; j++) {
            if (der[i + j] !== ED25519_SPKI_PREFIX[j]) {
                match = false;
                break;
            }
        }
        if (match)
            return new Uint8Array(der.subarray(i + ED25519_SPKI_PREFIX.length, i + ED25519_SPKI_PREFIX.length + 32));
    }
    return undefined;
}
