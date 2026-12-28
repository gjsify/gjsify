// SPDX-License-Identifier: MIT
// Original work, no Node counterpart: Node restricts what a connection offers, GJS closes one that negotiated
// something else. What both owe the program is the same and is asserted on both: no data over a connection
// that `minVersion`, `maxVersion` or `ciphers` forbid. Which side reports what is GJS's own.

import { describe, it, expect, on } from '@gjsify/unit';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import tls from 'node:tls';

// `openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj /CN=localhost -days 36500`
const CERT = `-----BEGIN CERTIFICATE-----
MIIBeTCCASCgAwIBAgIUQzaFSTjNJQ4AyjgP3Rn1pG3ZgAcwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTIyODE3NTA1MVoYDzIxMjYxMjA0
MTc1MDUxWjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAAQDMPWp+DNTu4CR7yXTMOC4QoS1eR595Qx4XBXYIZtOo8IBO5bIY5bk
sEcyILu+IxNVoB8oTFmtu+j6ReC74/hRo04wTDAdBgNVHQ4EFgQUtJKLS95QLihQ
HJ8rotJ3UIMdeFswDwYDVR0TAQH/BAUwAwEB/zAaBgNVHREEEzARgglsb2NhbGhv
c3SHBH8AAAEwCgYIKoZIzj0EAwIDRwAwRAIgZeTOYnLs4gkZYQcDjlVYWpRQ99dm
/A/bJo6QBYi8tRACIHFKcANqDkQbTQNgyZXkvSJA/uel+AzIxjb0OCyCKdz8
-----END CERTIFICATE-----
`;
const KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgI0u8DWYm+Ute4tsC
5lq0t61PSY4N74Nb6UOmFWMZF32hRANCAAQDMPWp+DNTu4CR7yXTMOC4QoS1eR59
5Qx4XBXYIZtOo8IBO5bIY5bksEcyILu+IxNVoB8oTFmtu+j6ReC74/hR
-----END PRIVATE KEY-----
`;
const ENCRYPTED_KEY = `-----BEGIN ENCRYPTED PRIVATE KEY-----
MIH0MF8GCSqGSIb3DQEFDTBSMDEGCSqGSIb3DQEFDDAkBBDRWLB982Yhm56cDQ9d
5m/XAgIIADAMBggqhkiG9w0CCQUAMB0GCWCGSAFlAwQBKgQQEOZod/o7OSVy0sZ9
NQrRmQSBkMM09AOfmygWpAIMlqY/h4KozfyGyXxPYHEQhYkyVx19F+QU7OudmqXX
FtZDjW0w2Rwd5pgtmvUHCZFuB8TnzqN6b3PitXm2ZFaIvmE9G1v6bb6E4OLO66jk
anffDI+3lVoOd1tjguPU3cBnxSfvUKldRAcX5u6IVOpiaRBvLYLqrEgSLGNMlSEG
oIHm2ZnlHQ==
-----END ENCRYPTED PRIVATE KEY-----
`;

const TIMEOUT_MS = 10_000;

interface Outcome {
    /** The protocol of an accepted connection, else the client's error code or `'closed'`. */
    client: string;
    /** What reached the client. */
    data: string;
}

function connectTo(port: number, options: tls.ConnectionOptions): Promise<Outcome> {
    return new Promise((resolve) => {
        const socket = tls.connect({ port, host: '127.0.0.1', rejectUnauthorized: false, ...options });
        let data = '';
        let client = 'closed';
        socket.write('from the client\n');
        socket.on('secureConnect', () => (client = socket.getProtocol() ?? 'unknown'));
        socket.on('data', (chunk) => {
            data += String(chunk);
            socket.end();
        });
        socket.on('error', (error: NodeJS.ErrnoException) => (client = error.code ?? error.message));
        socket.on('close', () => resolve({ client, data }));
    });
}

interface ServerOutcome extends Outcome {
    /** What reached the server's 'secureConnection' sockets, null when there was none. */
    received: string | null;
    /** Code of the server's 'tlsClientError'. */
    serverError: string | undefined;
}

async function exchange(server: tls.TlsOptions, client: tls.ConnectionOptions): Promise<ServerOutcome> {
    let received: string | null = null;
    let serverError: string | undefined;
    const listener = tls.createServer({ key: KEY, cert: CERT, ...server }, (socket) => {
        received ??= '';
        socket.on('error', () => {});
        socket.on('data', (chunk) => (received += String(chunk)));
        socket.end('from the server');
    });
    listener.on('tlsClientError', (error: NodeJS.ErrnoException) => (serverError = error.code));
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', () => resolve()));
    const outcome = await connectTo((listener.address() as AddressInfo).port, client);
    await new Promise<void>((resolve) => listener.close(() => resolve()));
    return { ...outcome, received, serverError };
}

/** A peer that really speaks nothing newer than TLS 1.2, which GJS's own server cannot be made to do. */
async function withTls12Server(cipher: string, body: (port: number) => Promise<void>): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-tls-negotiation-'));
    const cert = join(dir, 'cert.pem');
    const key = join(dir, 'key.pem');
    writeFileSync(cert, CERT);
    writeFileSync(key, KEY);
    const args = [
        's_server',
        '-accept',
        '127.0.0.1:0',
        '-tls1_2',
        '-cipher',
        cipher,
        '-rev',
        '-cert',
        cert,
        '-key',
        key,
    ];
    const child = spawn('openssl', args);
    try {
        const port = await new Promise<number>((resolve, reject) => {
            let output = '';
            child.once('error', reject);
            child.stdout.on('data', (chunk) => {
                output += String(chunk);
                const match = /ACCEPT 127\.0\.0\.1:(\d+)/.exec(output);
                if (match) resolve(Number(match[1]));
            });
        });
        await body(port);
    } finally {
        child.kill();
        rmSync(dir, { recursive: true });
    }
}

function codeOf(run: () => unknown): string | undefined {
    try {
        run();
    } catch (error) {
        return (error as NodeJS.ErrnoException).code ?? 'thrown without a code';
    }
    return undefined;
}

export default async () => {
    await describe('tls minVersion, maxVersion and ciphers', async () => {
        await it(
            'passes a connection inside the limits',
            async () => {
                const limits = {
                    minVersion: 'TLSv1.2',
                    maxVersion: 'TLSv1.3',
                    ciphers: tls.DEFAULT_CIPHERS,
                } as const;
                const outcome = await exchange(limits, limits);
                expect(outcome.client).toBe('TLSv1.3');
                expect(outcome.data).toBe('from the server');
                expect(outcome.serverError).toBeUndefined();
            },
            TIMEOUT_MS,
        );

        await it(
            'exchanges no data when the versions have nothing in common',
            async () => {
                const outcome = await exchange({ maxVersion: 'TLSv1.2' }, { minVersion: 'TLSv1.3' });
                expect(outcome.data).toBe('');
                expect(outcome.received).toBeNull();
                expect(outcome.serverError).toBe('ERR_SSL_UNSUPPORTED_PROTOCOL');
            },
            TIMEOUT_MS,
        );

        await it(
            'exchanges no data when the cipher lists have nothing in common',
            async () => {
                const outcome = await exchange(
                    { ciphers: 'TLS_CHACHA20_POLY1305_SHA256' },
                    { ciphers: 'TLS_AES_128_GCM_SHA256' },
                );
                expect(outcome.data).toBe('');
                expect(outcome.received ?? '').toBe('');
                expect(outcome.client).not.toBe('TLSv1.3');
            },
            TIMEOUT_MS,
        );

        await it(
            'holds a TLS 1.2 server to minVersion and ciphers',
            async () => {
                await withTls12Server('ECDHE-ECDSA-AES128-GCM-SHA256', async (port) => {
                    const allowed = await connectTo(port, { ciphers: 'ECDHE-ECDSA-AES128-GCM-SHA256' });
                    expect(allowed.client).toBe('TLSv1.2');
                    expect(allowed.data).toContain('tneilc eht morf');

                    const tooOld = await connectTo(port, { minVersion: 'TLSv1.3' });
                    expect(tooOld.client).not.toBe('TLSv1.2');
                    expect(tooOld.data).toBe('');

                    const otherCipher = await connectTo(port, { ciphers: 'ECDHE-ECDSA-AES256-GCM-SHA384' });
                    expect(otherCipher.client).not.toBe('TLSv1.2');
                    expect(otherCipher.data).toBe('');

                    // Without a TLS 1.2 suite Node raises the minimum to TLS 1.3.
                    const onlyTls13 = await connectTo(port, { ciphers: 'TLS_AES_128_GCM_SHA256' });
                    expect(onlyTls13.client).not.toBe('TLSv1.2');
                    expect(onlyTls13.data).toBe('');
                });
            },
            TIMEOUT_MS,
        );

        await it(
            'applies an assigned DEFAULT_MAX_VERSION',
            async () => {
                const before = tls.DEFAULT_MAX_VERSION;
                tls.DEFAULT_MAX_VERSION = 'TLSv1.2';
                try {
                    const outcome = await exchange({}, {});
                    expect(outcome.client).not.toBe('TLSv1.3');
                } finally {
                    tls.DEFAULT_MAX_VERSION = before;
                }
            },
            TIMEOUT_MS,
        );

        await it('throws for a value it cannot read', async () => {
            const version = 'TLSv9' as tls.SecureVersion;
            expect(codeOf(() => tls.createSecureContext({ minVersion: version }))).toBe(
                'ERR_TLS_INVALID_PROTOCOL_VERSION',
            );
            expect(codeOf(() => tls.createServer({ maxVersion: version }))).toBe('ERR_TLS_INVALID_PROTOCOL_VERSION');
            expect(codeOf(() => tls.connect({ port: 1, minVersion: version }))).toBe(
                'ERR_TLS_INVALID_PROTOCOL_VERSION',
            );
            expect(codeOf(() => tls.createSecureContext({ ciphers: 5 as unknown as string }))).toBe(
                'ERR_INVALID_ARG_TYPE',
            );
            expect(codeOf(() => tls.createSecureContext({ ciphers: ':' }))).toBe('ERR_INVALID_ARG_VALUE');
            expect(codeOf(() => tls.createSecureContext({ ciphers: 'NO-SUCH-SUITE' }))).toBeDefined();
        });

        await it('throws for a certificate it cannot read', async () => {
            expect(codeOf(() => tls.createSecureContext({ cert: 'not-pem', key: 'not-pem' }))).toBeDefined();
            expect(codeOf(() => tls.createServer({ cert: 'not-pem', key: 'not-pem' }))).toBeDefined();
            expect(codeOf(() => tls.connect({ port: 1, cert: 'not-pem', key: 'not-pem' }))).toBeDefined();
        });

        await on('Gjs', async () => {
            await it(
                'closes the client side before any data when only the client has a limit',
                async () => {
                    const version = await exchange({}, { maxVersion: 'TLSv1.2' });
                    expect(version.client).toBe('ERR_SSL_UNSUPPORTED_PROTOCOL');
                    expect(version.data).toBe('');
                    expect(version.received ?? '').toBe('');

                    const cipher = await exchange({}, { ciphers: 'TLS_AES_128_CCM_SHA256' });
                    expect(cipher.client).toBe('ERR_SSL_NO_SHARED_CIPHER');
                    expect(cipher.data).toBe('');
                    expect(cipher.received ?? '').toBe('');
                },
                TIMEOUT_MS,
            );

            await it(
                'refuses on the server side when only the server has a limit',
                async () => {
                    const version = await exchange({ maxVersion: 'TLSv1.2' }, {});
                    expect(version.serverError).toBe('ERR_SSL_UNSUPPORTED_PROTOCOL');
                    expect(version.received).toBeNull();
                    expect(version.data).toBe('');

                    const cipher = await exchange({ ciphers: 'TLS_AES_128_CCM_SHA256' }, {});
                    expect(cipher.serverError).toBe('ERR_SSL_NO_SHARED_CIPHER');
                    expect(cipher.received).toBeNull();
                },
                TIMEOUT_MS,
            );

            await it(
                'applies the limits of a given secureContext, and of the connection on top',
                async () => {
                    const limited = tls.createSecureContext({ maxVersion: 'TLSv1.2' });
                    expect((await exchange({}, { secureContext: limited })).client).toBe(
                        'ERR_SSL_UNSUPPORTED_PROTOCOL',
                    );
                    const open = tls.createSecureContext();
                    expect((await exchange({}, { secureContext: open })).client).toBe('TLSv1.3');
                    expect((await exchange({}, { secureContext: open, maxVersion: 'TLSv1.2' })).client).toBe(
                        'ERR_SSL_UNSUPPORTED_PROTOCOL',
                    );
                },
                TIMEOUT_MS,
            );

            await it('throws for what Gio cannot apply instead of dropping it', async () => {
                const context = (options: object) => codeOf(() => tls.createSecureContext(options));
                for (const ciphers of ['HIGH', 'HIGH:!aNULL', 'DEFAULT@SECLEVEL=0']) {
                    expect(context({ ciphers })).toBe('ERR_GJSIFY_TLS_UNSUPPORTED_CIPHER');
                }
                for (const options of [
                    { pfx: 'x' },
                    { crl: 'x' },
                    { secureProtocol: 'TLSv1_2_method' },
                    { secureOptions: 1 },
                    { sigalgs: 'ed25519' },
                    { ecdhCurve: 'X25519' },
                    { dhparam: 'x' },
                    { cert: CERT, key: ENCRYPTED_KEY, passphrase: 'x' },
                ]) {
                    expect(context(options)).toBe('ERR_GJSIFY_TLS_UNSUPPORTED_OPTION');
                }
                expect(context({ ecdhCurve: 'auto', dhparam: 'auto' })).toBeUndefined();
            });

            await it('throws for a ca without a certificate, which would mean the system store', async () => {
                expect(codeOf(() => tls.createSecureContext({ ca: 'garbage' }))).toBe('ERR_GJSIFY_TLS_INVALID_CA');
                expect(codeOf(() => tls.createSecureContext({ ca: [] }))).toBe('ERR_GJSIFY_TLS_INVALID_CA');
            });
        });
    });
};
