import { describe, it, expect } from '@gjsify/unit';
import { X509Certificate } from 'node:crypto';
import { mkdtempSync, rmSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    base32,
    deviceIdOf,
    generateIdentity,
    loadIdentity,
    loadOrCreateIdentity,
    normalizeFingerprint,
    saveIdentity,
} from './index.js';

export default async () => {
    await describe('base32', async () => {
        await it('matches the RFC 4648 vectors (lower case, no padding)', async () => {
            const enc = (s: string) => base32(new TextEncoder().encode(s));
            expect(enc('')).toBe('');
            expect(enc('f')).toBe('my');
            expect(enc('fo')).toBe('mzxq');
            expect(enc('foo')).toBe('mzxw6');
            expect(enc('foob')).toBe('mzxw6yq');
            expect(enc('fooba')).toBe('mzxw6ytb');
            expect(enc('foobar')).toBe('mzxw6ytboi');
        });
    });

    await describe('identity', async () => {
        await it('derives the device id from the raw Ed25519 public key', async () => {
            const id = generateIdentity();
            expect(id.publicKey.length).toBe(32);
            expect(id.x25519PublicKey.length).toBe(32);
            expect(id.deviceId).toBe(deviceIdOf(id.publicKey));
            expect(id.deviceId).toMatch(/^[a-z2-7]{26}$/);
        });

        await it('builds a certificate X509Certificate accepts, subject CN=<device id>', async () => {
            const id = generateIdentity();
            const x509 = new X509Certificate(id.certificate);
            expect(x509.subject).toContain(`CN=${id.deviceId}`);
            expect(x509.issuer).toContain(`CN=${id.deviceId}`);
            expect(normalizeFingerprint(x509.fingerprint256)).toBe(id.fingerprint);
            expect(id.fingerprint).toMatch(/^[0-9a-f]{64}$/);
        });

        await it('is valid for 100 years', async () => {
            const now = new Date('2026-12-12T00:00:00Z');
            const x509 = new X509Certificate(generateIdentity(now).certificate);
            const from = new Date(x509.validFrom);
            const to = new Date(x509.validTo);
            expect(from.getTime()).toBeLessThan(now.getTime());
            expect(to.getUTCFullYear()).toBe(2126);
        });

        await it('gives every identity its own keys, id and fingerprint', async () => {
            const a = generateIdentity();
            const b = generateIdentity();
            expect(a.deviceId === b.deviceId).toBe(false);
            expect(a.fingerprint === b.fingerprint).toBe(false);
        });
    });

    await describe('key file', async () => {
        const withDir = async (fn: (dir: string) => void | Promise<void>) => {
            const dir = mkdtempSync(join(tmpdir(), 'gjsify-peer-'));
            try {
                await fn(dir);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        };

        await it('round-trips through disk', async () => {
            await withDir((dir) => {
                const path = join(dir, 'keys', 'device.json');
                const id = generateIdentity();
                saveIdentity(path, id);
                const back = loadIdentity(path);
                expect(back.deviceId).toBe(id.deviceId);
                expect(back.fingerprint).toBe(id.fingerprint);
                expect(back.certificate).toBe(id.certificate);
                expect(Buffer.from(back.x25519PublicKey).toString('hex')).toBe(
                    Buffer.from(id.x25519PublicKey).toString('hex'),
                );
            });
        });

        await it('writes the file 0600 in a 0700 directory', async () => {
            await withDir((dir) => {
                const path = join(dir, 'keys', 'device.json');
                saveIdentity(path, generateIdentity());
                expect(statSync(path).mode & 0o777).toBe(0o600);
                expect(statSync(join(dir, 'keys')).mode & 0o777).toBe(0o700);
            });
        });

        await it('tightens a file that already exists with a wider mode', async () => {
            await withDir((dir) => {
                const path = join(dir, 'device.json');
                writeFileSync(path, '{}', { mode: 0o644 });
                saveIdentity(path, generateIdentity());
                expect(statSync(path).mode & 0o777).toBe(0o600);
            });
        });

        await it('loadOrCreateIdentity creates once, then returns the same identity', async () => {
            await withDir((dir) => {
                const path = join(dir, 'device.json');
                const first = loadOrCreateIdentity(path);
                const text = readFileSync(path, 'utf8');
                const second = loadOrCreateIdentity(path);
                expect(second.deviceId).toBe(first.deviceId);
                expect(readFileSync(path, 'utf8')).toBe(text);
            });
        });

        await it('rejects an incomplete or foreign key file', async () => {
            await withDir((dir) => {
                const path = join(dir, 'device.json');
                writeFileSync(path, JSON.stringify({ version: 1 }));
                expect(() => loadIdentity(path)).toThrow();
                writeFileSync(path, JSON.stringify({ version: 2 }));
                expect(() => loadIdentity(path)).toThrow();
            });
        });
    });
};
