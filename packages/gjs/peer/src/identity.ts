import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign } from 'node:crypto';
import type { KeyObject } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { derToPem, pemToDer } from '@gjsify/crypto/asn1';
import { base32 } from './base32.js';
import { buildSelfSignedCertificate, certificateFingerprint } from './certificate.js';

const KEY_FILE_VERSION = 1;

/** What a device key file holds on disk. */
interface KeyFile {
    version: number;
    /** Ed25519 PKCS#8 PEM: signing and the TLS key. */
    ed25519PrivateKey: string;
    /** X25519 PKCS#8 PEM, for an app that encrypts at rest. */
    x25519PrivateKey: string;
    /** Self-signed certificate PEM. */
    certificate: string;
}

export interface DeviceIdentity {
    /** base32 (lower case) of the first 16 bytes of SHA-256 over the raw Ed25519 public key. */
    deviceId: string;
    /** SHA-256 over the certificate DER, lower-case hex. */
    fingerprint: string;
    /** Raw 32-byte Ed25519 public key. */
    publicKey: Uint8Array;
    /** Raw 32-byte X25519 public key. */
    x25519PublicKey: Uint8Array;
    /** Certificate, PEM (TLS `cert`). */
    certificate: string;
    /** Certificate, DER. */
    certificateDer: Uint8Array;
    /** Ed25519 private key, PKCS#8 PEM (TLS `key`). */
    privateKey: string;
    /** X25519 private key, PKCS#8 PEM. */
    x25519PrivateKey: string;
}

/** Raw public key of an Ed25519/X25519 SubjectPublicKeyInfo: its last 32 bytes. */
function rawPublicKey(key: KeyObject): Uint8Array {
    const spki = key.export({ type: 'spki', format: 'der' });
    return new Uint8Array(spki.subarray(spki.length - 32));
}

export function deviceIdOf(ed25519PublicKey: Uint8Array): string {
    return base32(createHash('sha256').update(ed25519PublicKey).digest().subarray(0, 16));
}

function assemble(ed25519PrivateKey: string, x25519PrivateKey: string, certificate: string): DeviceIdentity {
    const edKey = createPrivateKey(ed25519PrivateKey);
    const publicKey = rawPublicKey(createPublicKey(edKey));
    const certificateDer = pemToDer(certificate).der;
    return {
        deviceId: deviceIdOf(publicKey),
        fingerprint: certificateFingerprint(certificateDer),
        publicKey,
        x25519PublicKey: rawPublicKey(createPublicKey(createPrivateKey(x25519PrivateKey))),
        certificate,
        certificateDer,
        privateKey: ed25519PrivateKey,
        x25519PrivateKey,
    };
}

/** Generate a fresh identity: Ed25519 + X25519 keys and a self-signed certificate. */
export function generateIdentity(now?: Date): DeviceIdentity {
    const ed = generateKeyPairSync('ed25519');
    const x = generateKeyPairSync('x25519');
    const publicKey = rawPublicKey(ed.publicKey);
    const der = buildSelfSignedCertificate({
        privateKey: ed.privateKey,
        publicKeySpki: new Uint8Array(ed.publicKey.export({ type: 'spki', format: 'der' })),
        commonName: deviceIdOf(publicKey),
        now,
    });
    return assemble(
        ed.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
        x.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
        derToPem(der, 'CERTIFICATE'),
    );
}

/** Sign `data` with the device's Ed25519 key. */
export function signWithIdentity(identity: DeviceIdentity, data: Uint8Array): Uint8Array {
    return new Uint8Array(sign(null, data, createPrivateKey(identity.privateKey)));
}

function writePrivate(path: string, content: string): void {
    const dir = dirname(path);
    const created = mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (created) chmodSync(dir, 0o700);
    const tmp = `${path}.${process.pid}.tmp`;
    writeFileSync(tmp, content, { mode: 0o600 });
    chmodSync(tmp, 0o600);
    renameSync(tmp, path);
}

/** Write the identity to `path` as JSON, mode 0600 in a 0700 directory (created if missing). */
export function saveIdentity(path: string, identity: DeviceIdentity): void {
    const file: KeyFile = {
        version: KEY_FILE_VERSION,
        ed25519PrivateKey: identity.privateKey,
        x25519PrivateKey: identity.x25519PrivateKey,
        certificate: identity.certificate,
    };
    writePrivate(path, JSON.stringify(file, null, 2) + '\n');
}

/** Read a key file written by {@link saveIdentity}. */
export function loadIdentity(path: string): DeviceIdentity {
    const file = JSON.parse(readFileSync(path, 'utf8')) as Partial<KeyFile>;
    if (file.version !== KEY_FILE_VERSION) throw new Error(`unsupported device key file version: ${file.version}`);
    if (!file.ed25519PrivateKey || !file.x25519PrivateKey || !file.certificate) {
        throw new Error('device key file is incomplete');
    }
    return assemble(file.ed25519PrivateKey, file.x25519PrivateKey, file.certificate);
}

/** Load the identity at `path`, or generate and save one if the file does not exist. */
export function loadOrCreateIdentity(path: string): DeviceIdentity {
    if (existsSync(path)) return loadIdentity(path);
    const identity = generateIdentity();
    saveIdentity(path, identity);
    return identity;
}
