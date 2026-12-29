// SPDX-License-Identifier: MIT
// Original work: `pinnedSpkiSha256` has no Node counterpart. The digests come from openssl:
//   openssl x509 -in cert.pem -noout -pubkey | openssl pkey -pubin -outform der | openssl dgst -sha256

import { describe, it, expect, on } from '@gjsify/unit';
import net, { type AddressInfo } from 'node:net';
import tls from 'node:tls';

type Pinned<T> = T & { pinnedSpkiSha256?: string | string[] };
type ServerOptions = Pinned<tls.TlsOptions>;
type ClientOptions = Pinned<tls.ConnectionOptions>;

// Two self-signed certificates of one P-256 key: `openssl req -x509 -key key.pem -subj /CN=… -days 36500`
const SERVER_CERT = `-----BEGIN CERTIFICATE-----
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
const RENEWED_CERT = `-----BEGIN CERTIFICATE-----
MIIBdzCCARygAwIBAgIUNnaYVPQ1kHDByYOxrEs8kJ7cCo8wCgYIKoZIzj0EAwIw
EjEQMA4GA1UEAwwHcmVuZXdlZDAgFw0yNjEyMjgxODEzMjlaGA8yMTI2MTIwNDE4
MTMyOVowEjEQMA4GA1UEAwwHcmVuZXdlZDBZMBMGByqGSM49AgEGCCqGSM49AwEH
A0IABAMw9an4M1O7gJHvJdMw4LhChLV5Hn3lDHhcFdghm06jwgE7lshjluSwRzIg
u74jE1WgHyhMWa276PpF4Lvj+FGjTjBMMB0GA1UdDgQWBBS0kotL3lAuKFAcnyui
0ndQgx14WzAPBgNVHRMBAf8EBTADAQH/MBoGA1UdEQQTMBGCCWxvY2FsaG9zdIcE
fwAAATAKBggqhkjOPQQDAgNJADBGAiEA5TdY+Wn+zoo4KWEb4W/VeYWmTevSMS8A
K4K+7dIyhIACIQC0bnceePLUv16JjJnekZNd84bEr8Sg2nT5poKy1x/ybA==
-----END CERTIFICATE-----
`;
const SERVER_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgI0u8DWYm+Ute4tsC
5lq0t61PSY4N74Nb6UOmFWMZF32hRANCAAQDMPWp+DNTu4CR7yXTMOC4QoS1eR59
5Qx4XBXYIZtOo8IBO5bIY5bksEcyILu+IxNVoB8oTFmtu+j6ReC74/hR
-----END PRIVATE KEY-----
`;
const SERVER_PIN = '7cf7106f6d803ca0c87985b60c9aa100ff7d1f40dcf63fe222fa8a82d76402c8';
const SERVER_PIN_BASE64 = 'fPcQb22APKDIeYW2DJqhAP99H0Dc9j/iIvqKgtdkAsg=';

// An Ed25519 client.
const CLIENT_CERT = `-----BEGIN CERTIFICATE-----
MIIBFzCByqADAgECAhQBy9og1eHbN46aOA/IE+zkwwS/KzAFBgMrZXAwETEPMA0G
A1UEAwwGY2xpZW50MCAXDTI2MTIyODE4MTMyOVoYDzIxMjYxMjA0MTgxMzI5WjAR
MQ8wDQYDVQQDDAZjbGllbnQwKjAFBgMrZXADIQCLZVilqrjHptAtYG9eGkYJuYY3
zDp7OwEKEjKw8TSZW6MyMDAwHQYDVR0OBBYEFGXOElKdvmXqvEmsXCtWM3SES+nx
MA8GA1UdEwEB/wQFMAMBAf8wBQYDK2VwA0EAo66MdmAE699o/ie7qbKJhR3nz8a+
NN8juL7lkAo7X5Rq/5Atk03fqaopf4Qop1ucOGCoRZRVZoMGkFiZW8M5DA==
-----END CERTIFICATE-----
`;
const CLIENT_KEY = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIMvCb1T3tJSd5N5TVqWKbapRjAYbJwmzTpbVdGLheXwp
-----END PRIVATE KEY-----
`;
const CLIENT_PIN = 'e62a4d59fbbf561295e744949feeea63a67dc97c92c79131f97aabf7ac91c1e7';

const MISMATCH = 'ERR_GJSIFY_TLS_PIN_MISMATCH';
const TIMEOUT_MS = 10_000;
const client = { cert: CLIENT_CERT, key: CLIENT_KEY };

interface Outcome {
    /** `'secure'`, else the client's error code or `'closed'`. */
    client: string;
    data: string;
    /** What the server's accepted sockets read, null when it accepted none. */
    received: string | null;
    /** `authorized`, or the reason it is not, of the accepted socket. */
    authorized: boolean | string | undefined;
    serverError: string | undefined;
}

type Accept = (socket: tls.TLSSocket) => void;
type Listen = (options: ServerOptions, accept: Accept, refuse: (error: NodeJS.ErrnoException) => void) => net.Server;

const withTlsServer: Listen = (options, accept, refuse) =>
    tls.createServer(options, accept).on('tlsClientError', refuse) as net.Server;

const withStarttls: Listen = (options, accept, refuse) =>
    net.createServer((plain) => {
        const socket = new tls.TLSSocket(plain, { ...options, isServer: true });
        socket.on('error', refuse);
        socket.on('secure', () => accept(socket));
    });

async function exchange(listen: Listen, serverOptions: ServerOptions, options: ClientOptions): Promise<Outcome> {
    const outcome: Outcome = {
        client: 'closed',
        data: '',
        received: null,
        authorized: undefined,
        serverError: undefined,
    };
    const server = listen(
        { cert: SERVER_CERT, key: SERVER_KEY, ...serverOptions },
        (socket) => {
            outcome.received ??= '';
            outcome.authorized = socket.authorized || (socket.authorizationError as unknown as string) || false;
            socket.on('error', () => {});
            socket.on('data', (chunk) => (outcome.received += String(chunk)));
            socket.end('from the server');
        },
        (error) => (outcome.serverError ??= error.code ?? error.message),
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const { port } = server.address() as AddressInfo;
    await new Promise<void>((resolve) => {
        const socket = tls.connect({ port, host: '127.0.0.1', ca: SERVER_CERT, ...options });
        socket.write('from the client');
        socket.on('secureConnect', () => (outcome.client = 'secure'));
        socket.on('data', (chunk) => {
            outcome.data += String(chunk);
            socket.end();
        });
        socket.on('error', (error: NodeJS.ErrnoException) => (outcome.client = error.code ?? error.message));
        socket.on('close', () => resolve());
    });
    await new Promise<void>((resolve) => server.close(() => resolve()));
    return outcome;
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
    await on('Gjs', async () => {
        await describe('tls pinnedSpkiSha256: the server, seen by a client', async () => {
            const connect = (options: ClientOptions, server: ServerOptions = {}) =>
                exchange(withTlsServer, server, options);

            await it(
                'accepts the pinned key in every spelling',
                async () => {
                    for (const pinnedSpkiSha256 of [
                        SERVER_PIN,
                        SERVER_PIN.toUpperCase().replace(/..(?=.)/g, '$&:'),
                        SERVER_PIN_BASE64,
                        `sha256/${SERVER_PIN_BASE64}`,
                        `sha256//${SERVER_PIN_BASE64}`,
                        [CLIENT_PIN, SERVER_PIN],
                    ]) {
                        const outcome = await connect({ pinnedSpkiSha256 });
                        expect(outcome.client).toBe('secure');
                        expect(outcome.data).toBe('from the server');
                    }
                },
                TIMEOUT_MS,
            );

            await it(
                'accepts a renewed certificate of the same key',
                async () => {
                    const outcome = await connect(
                        { pinnedSpkiSha256: SERVER_PIN, ca: RENEWED_CERT },
                        { cert: RENEWED_CERT },
                    );
                    expect(outcome.client).toBe('secure');
                },
                TIMEOUT_MS,
            );

            await it(
                'refuses another key before any data, though ca and name are right',
                async () => {
                    const outcome = await connect({ pinnedSpkiSha256: CLIENT_PIN });
                    expect(outcome.client).toBe(MISMATCH);
                    expect(outcome.data).toBe('');
                    expect(outcome.received ?? '').toBe('');
                },
                TIMEOUT_MS,
            );

            await it(
                'refuses another key with rejectUnauthorized: false',
                async () => {
                    const options = { pinnedSpkiSha256: CLIENT_PIN, rejectUnauthorized: false, ca: undefined };
                    expect((await connect(options)).client).toBe(MISMATCH);
                    // The pin alone: nothing else about the certificate is trusted.
                    expect((await connect({ ...options, pinnedSpkiSha256: SERVER_PIN })).client).toBe('secure');
                },
                TIMEOUT_MS,
            );

            await it(
                'does not let the pin replace ca or the host name',
                async () => {
                    const pin = { pinnedSpkiSha256: SERVER_PIN };
                    expect((await connect({ ...pin, ca: CLIENT_CERT })).client).toBe('DEPTH_ZERO_SELF_SIGNED_CERT');
                    expect((await connect({ ...pin, servername: 'other.example' })).client).toBe(
                        'ERR_TLS_CERT_ALTNAME_INVALID',
                    );
                },
                TIMEOUT_MS,
            );

            await it(
                'takes the pin of a secureContext, and of the connection over it',
                async () => {
                    const secureContext = tls.createSecureContext({
                        ca: SERVER_CERT,
                        pinnedSpkiSha256: CLIENT_PIN,
                    } as tls.SecureContextOptions);
                    expect((await connect({ secureContext })).client).toBe(MISMATCH);
                    expect((await connect({ secureContext, pinnedSpkiSha256: SERVER_PIN })).client).toBe('secure');
                },
                TIMEOUT_MS,
            );

            await it(
                'verifies in full instead of resuming a given session',
                async () => {
                    const session = Buffer.from('not a session');
                    expect((await connect({ session, pinnedSpkiSha256: CLIENT_PIN })).client).toBe(MISMATCH);
                },
                TIMEOUT_MS,
            );

            await it('throws for a pin that nothing could match', async () => {
                const invalid = ['', 'abc', SERVER_PIN.slice(2), `${SERVER_PIN}00`, `sha1/${SERVER_PIN_BASE64}`, []];
                for (const pin of [...invalid, [SERVER_PIN, 'abc'], null, 5]) {
                    const options = { pinnedSpkiSha256: pin } as object;
                    expect(codeOf(() => tls.createSecureContext(options))).toBe('ERR_INVALID_ARG_VALUE');
                    expect(codeOf(() => tls.connect({ port: 1, ...options }))).toBe('ERR_INVALID_ARG_VALUE');
                    expect(codeOf(() => tls.createServer({ requestCert: true, ...options }))).toBe(
                        'ERR_INVALID_ARG_VALUE',
                    );
                }
            });
        });

        for (const [title, listen] of [
            ['tls.createServer', withTlsServer],
            ['new TLSSocket({ isServer: true })', withStarttls],
        ] as const) {
            await describe(`${title}: the client certificate`, async () => {
                const required = { requestCert: true, ca: CLIENT_CERT };

                await it(
                    'accepts the pinned client',
                    async () => {
                        const outcome = await exchange(listen, { ...required, pinnedSpkiSha256: CLIENT_PIN }, client);
                        expect(outcome.data).toBe('from the server');
                        expect(outcome.authorized).toBe(true);
                    },
                    TIMEOUT_MS,
                );

                await it(
                    'refuses another key, with and without rejectUnauthorized',
                    async () => {
                        for (const rejectUnauthorized of [true, false]) {
                            const options = { ...required, rejectUnauthorized, pinnedSpkiSha256: SERVER_PIN };
                            const outcome = await exchange(listen, options, client);
                            expect(outcome.serverError).toBe(MISMATCH);
                            expect(outcome.received).toBeNull();
                            expect(outcome.data).toBe('');
                        }
                    },
                    TIMEOUT_MS,
                );

                await it(
                    'refuses a client without a certificate',
                    async () => {
                        for (const rejectUnauthorized of [true, false]) {
                            const options = { ...required, rejectUnauthorized, pinnedSpkiSha256: CLIENT_PIN };
                            const outcome = await exchange(listen, options, {});
                            expect(outcome.serverError).toBeDefined();
                            expect(outcome.received).toBeNull();
                            expect(outcome.data).toBe('');
                        }
                    },
                    TIMEOUT_MS,
                );

                await it(
                    'does not let the pin replace ca',
                    async () => {
                        const options = { requestCert: true, pinnedSpkiSha256: CLIENT_PIN };
                        const wrongCa = await exchange(listen, { ...options, ca: SERVER_CERT }, client);
                        expect(wrongCa.serverError).toBe('DEPTH_ZERO_SELF_SIGNED_CERT');
                        expect(wrongCa.received).toBeNull();
                        const noCa = await exchange(listen, options, client);
                        expect(noCa.serverError).toBe('UNABLE_TO_GET_ISSUER_CERT_LOCALLY');
                        expect(noCa.received).toBeNull();
                    },
                    TIMEOUT_MS,
                );
            });
        }

        await it('refuses a pin on a server that asks for no certificate', async () => {
            const options = { cert: SERVER_CERT, key: SERVER_KEY, pinnedSpkiSha256: CLIENT_PIN };
            expect(codeOf(() => tls.createServer(options))).toBe('ERR_INVALID_ARG_VALUE');
            const starttls = await exchange(withStarttls, options, client);
            expect(starttls.serverError).toBe('ERR_INVALID_ARG_VALUE');
            expect(starttls.received).toBeNull();
        });
    });

    // Not about pins and the same on Node: `authorized` once was true for every client.
    await describe('tls.createServer socket.authorized', async () => {
        await it(
            'is true only for a client certificate that verified',
            async () => {
                const verdict = async (server: ServerOptions, options: ClientOptions) =>
                    (await exchange(withTlsServer, server, options)).authorized;
                const lenient = { requestCert: true, rejectUnauthorized: false };
                expect(await verdict({ ...lenient, ca: CLIENT_CERT }, client)).toBe(true);
                expect(await verdict({ ...lenient, ca: SERVER_CERT }, client)).toBe('DEPTH_ZERO_SELF_SIGNED_CERT');
                expect(await verdict({ ...lenient, ca: CLIENT_CERT }, {})).not.toBe(true);
                expect(await verdict({}, client)).toBe(false);
            },
            TIMEOUT_MS,
        );
    });
};
