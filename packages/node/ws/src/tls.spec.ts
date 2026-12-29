// SPDX-License-Identifier: MIT
// Original work: `wss:` with certificates on both sides. The same expectations run against npm ws on Node.

import { describe, it, expect, on } from '@gjsify/unit';
import { Agent, createServer, type ServerOptions as HttpsOptions } from 'node:https';
import type { IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import tls from 'node:tls';
import { WebSocket, WebSocketServer, type ClientOptions, type ServerOptions } from 'ws';

// Self-signed, valid until 2126: `openssl req -x509 -key key.pem -subj /CN=… -days 36500`. The server's names
// localhost and 127.0.0.1, the client's key is Ed25519.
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
const SERVER_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgI0u8DWYm+Ute4tsC
5lq0t61PSY4N74Nb6UOmFWMZF32hRANCAAQDMPWp+DNTu4CR7yXTMOC4QoS1eR59
5Qx4XBXYIZtOo8IBO5bIY5bksEcyILu+IxNVoB8oTFmtu+j6ReC74/hR
-----END PRIVATE KEY-----
`;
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
/** SHA-256 of the SubjectPublicKeyInfo of each. */
const SERVER_PIN = '7cf7106f6d803ca0c87985b60c9aa100ff7d1f40dcf63fe222fa8a82d76402c8';
const CLIENT_PIN = 'e62a4d59fbbf561295e744949feeea63a67dc97c92c79131f97aabf7ac91c1e7';

const TIMEOUT_MS = 10_000;
const identity: ClientOptions = { ca: SERVER_CERT, cert: CLIENT_CERT, key: CLIENT_KEY };

/** Who a server saw, through `verifyClient` or 'connection'. */
interface Seen {
    secure?: boolean;
    authorized: boolean;
    name: string | undefined;
}

function seen(req: { socket: unknown }): Seen {
    const socket = req.socket as tls.TLSSocket;
    return { authorized: socket.authorized, name: socket.getPeerCertificate().subject?.CN as string | undefined };
}

interface Fixture {
    port: number;
    /** From `verifyClient`. */
    verified: Seen[];
    /** From 'connection'; each connection echoes. */
    connected: Seen[];
}

type Start = (options: HttpsOptions, ws: ServerOptions, fixture: Fixture) => Promise<() => Promise<void>>;

function serve(fixture: Fixture): (ws: WebSocket, req: IncomingMessage) => void {
    return (ws, req) => {
        fixture.connected.push(seen(req));
        ws.on('error', () => {});
        ws.on('message', (data) => ws.send(`echo:${String(data)}`));
    };
}

const listen = async (server: tls.Server, fixture: Fixture): Promise<() => Promise<void>> => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    fixture.port = (server.address() as AddressInfo).port;
    return () => new Promise((resolve) => server.close(() => resolve()));
};

const attached: Start = async (options, ws, fixture) => {
    const server = createServer(options);
    const close = await listen(server, fixture);
    const wss = new WebSocketServer({ ...ws, server });
    wss.on('connection', serve(fixture));
    return async () => {
        wss.close();
        await close();
    };
};

const fromUpgradeEvent: Start = async (options, ws, fixture) => {
    const server = createServer(options);
    const wss = new WebSocketServer({ ...ws, noServer: true });
    server.on('upgrade', (req, socket, head) => wss.handleUpgrade(req, socket, head, serve(fixture)));
    return listen(server, fixture);
};

/** A plain tls.Server that reads the request itself, as a server with a protocol of its own does. */
const fromTlsServer: Start = async (options, ws, fixture) => {
    const wss = new WebSocketServer({ ...ws, noServer: true });
    const server = tls.createServer(options, (socket) => {
        socket.on('error', () => {});
        let text = '';
        const onData = (chunk: Buffer) => {
            text += String(chunk);
            if (!text.includes('\r\n\r\n')) return;
            socket.removeListener('data', onData);
            const [requestLine, ...lines] = text.trimEnd().split('\r\n');
            const [method, url] = requestLine.split(' ');
            const headers = Object.fromEntries(
                lines.map((line) => [line.split(':')[0].toLowerCase(), line.slice(line.indexOf(':') + 1).trim()]),
            );
            const req = { method, url, headers, socket } as unknown as IncomingMessage;
            wss.handleUpgrade(req, socket, Buffer.alloc(0), serve(fixture));
        };
        socket.on('data', onData);
    });
    return listen(server, fixture);
};

async function withServer(
    start: Start,
    options: HttpsOptions,
    body: (fixture: Fixture) => Promise<void>,
    accepts: (info: Seen) => boolean = () => true,
): Promise<void> {
    const fixture: Fixture = { port: 0, verified: [], connected: [] };
    const verifyClient = (info: { secure: boolean; req: IncomingMessage }): boolean => {
        const client = { secure: info.secure, ...seen(info.req) };
        fixture.verified.push(client);
        return accepts(client);
    };
    const close = await start({ cert: SERVER_CERT, key: SERVER_KEY, ...options }, { verifyClient }, fixture);
    try {
        await body(fixture);
    } finally {
        await close();
    }
}

/** The answer to a message, else the error's code, or its message when it has none. */
function ask(port: number, options: ClientOptions, scheme = 'wss'): Promise<string> {
    return new Promise((resolve) => {
        const ws = new WebSocket(`${scheme}://127.0.0.1:${port}/`, options);
        let answer = 'closed';
        ws.on('open', () => ws.send('hello'));
        ws.on('message', (data) => {
            answer = String(data);
            ws.close();
        });
        ws.on('error', (error: NodeJS.ErrnoException) => (answer = error.code ?? error.message));
        ws.on('close', () => resolve(answer));
    });
}

export default async () => {
    for (const [title, start] of [
        ['{ server: https.Server }', attached],
        ["handleUpgrade() from an https.Server's 'upgrade'", fromUpgradeEvent],
        ['handleUpgrade() on a tls.Server socket', fromTlsServer],
    ] as const) {
        await describe(`WebSocketServer with client certificates: ${title}`, async () => {
            const mutual = { requestCert: true, ca: CLIENT_CERT };
            const known = { authorized: true, name: 'client' };

            // With a version limit GJS accepts the connections itself instead of leaving that to libsoup.
            for (const limits of [{}, { minVersion: 'TLSv1.2' } as const]) {
                await it(
                    `shows the client to verifyClient and 'connection' (${JSON.stringify(limits)})`,
                    async () => {
                        await withServer(start, { ...mutual, ...limits }, async ({ port, verified, connected }) => {
                            expect(await ask(port, identity)).toBe('echo:hello');
                            expect(verified).toStrictEqual([{ secure: true, ...known }]);
                            expect(connected).toStrictEqual([known]);
                        });
                    },
                    TIMEOUT_MS,
                );
            }

            await it(
                'refuses a client without a certificate, or with one its ca did not sign',
                async () => {
                    await withServer(start, mutual, async ({ port, verified, connected }) => {
                        expect(await ask(port, { ca: SERVER_CERT })).not.toBe('echo:hello');
                        const other = { ca: SERVER_CERT, cert: SERVER_CERT, key: SERVER_KEY };
                        expect(await ask(port, other)).not.toBe('echo:hello');
                        expect(verified).toStrictEqual([]);
                        expect(connected).toStrictEqual([]);
                    });
                },
                TIMEOUT_MS,
            );

            await it(
                'leaves the decision to verifyClient with rejectUnauthorized: false',
                async () => {
                    const options = { ...mutual, rejectUnauthorized: false };
                    await withServer(
                        start,
                        options,
                        async ({ port, verified, connected }) => {
                            const other = { ca: SERVER_CERT, cert: SERVER_CERT, key: SERVER_KEY };
                            expect(await ask(port, other)).not.toBe('echo:hello');
                            expect(await ask(port, { ca: SERVER_CERT })).not.toBe('echo:hello');
                            expect(await ask(port, identity)).toBe('echo:hello');
                            expect(verified).toStrictEqual([
                                { secure: true, authorized: false, name: 'localhost' },
                                { secure: true, authorized: false, name: undefined },
                                { secure: true, ...known },
                            ]);
                            expect(connected).toStrictEqual([known]);
                        },
                        (client) => client.authorized,
                    );
                },
                TIMEOUT_MS,
            );
        });
    }

    await describe('WebSocket TLS client options', async () => {
        await it(
            'verifies the server against ca and the name',
            async () => {
                await withServer(attached, {}, async ({ port, connected }) => {
                    expect(await ask(port, {})).toBe('DEPTH_ZERO_SELF_SIGNED_CERT');
                    expect(await ask(port, { ca: CLIENT_CERT })).toBe('DEPTH_ZERO_SELF_SIGNED_CERT');
                    expect(await ask(port, { ca: SERVER_CERT, servername: 'other.example' } as ClientOptions)).toBe(
                        'ERR_TLS_CERT_ALTNAME_INVALID',
                    );
                    const checkServerIdentity = (() => new Error('not this one')) as never;
                    expect(await ask(port, { ca: SERVER_CERT, checkServerIdentity })).toBe('not this one');
                    expect(connected).toStrictEqual([]);

                    expect(await ask(port, { ca: SERVER_CERT })).toBe('echo:hello');
                    expect(await ask(port, { rejectUnauthorized: false })).toBe('echo:hello');
                    // Not what the connection before it accepted.
                    expect(await ask(port, {})).toBe('DEPTH_ZERO_SELF_SIGNED_CERT');
                });
            },
            TIMEOUT_MS,
        );

        await it(
            'takes them from an https.Agent',
            async () => {
                await withServer(attached, {}, async ({ port }) => {
                    expect(await ask(port, { agent: new Agent({ ca: SERVER_CERT }) })).toBe('echo:hello');
                    expect(await ask(port, { agent: new Agent({ ca: CLIENT_CERT }) })).toBe(
                        'DEPTH_ZERO_SELF_SIGNED_CERT',
                    );
                });
            },
            TIMEOUT_MS,
        );

        await it(
            "shows the server's certificate with 'upgrade'",
            async () => {
                await withServer(attached, {}, async ({ port }) => {
                    const ws = new WebSocket(`wss://127.0.0.1:${port}/`, { ca: SERVER_CERT });
                    const events: string[] = [];
                    let server: Seen | undefined;
                    ws.on('upgrade', (response) => {
                        events.push(`upgrade ${response.statusCode} ${response.headers.upgrade}`);
                        server = seen(response);
                    });
                    await new Promise<void>((resolve, reject) => {
                        ws.on('open', () => {
                            events.push('open');
                            ws.close();
                        });
                        ws.on('error', reject);
                        ws.on('close', () => resolve());
                    });
                    expect(events).toStrictEqual(['upgrade 101 websocket', 'open']);
                    expect(server).toStrictEqual({ authorized: true, name: 'localhost' });
                });
            },
            TIMEOUT_MS,
        );

        await it('reports a certificate it cannot read', async () => {
            await withServer(attached, {}, async ({ port, connected }) => {
                const code = await ask(port, { ca: SERVER_CERT, cert: 'not-pem', key: 'not-pem' });
                expect(code).toMatch(/^ERR_/);
                expect(connected).toStrictEqual([]);
            });
        });

        await on('Gjs', async () => {
            await it('reports an option Gio cannot apply', async () => {
                await withServer(attached, {}, async ({ port, connected }) => {
                    const refused = (options: object) => ask(port, { ca: SERVER_CERT, ...options });
                    expect(await refused({ pfx: 'x' })).toBe('ERR_GJSIFY_TLS_UNSUPPORTED_OPTION');
                    expect(await refused({ ciphers: 'HIGH' })).toBe('ERR_GJSIFY_TLS_UNSUPPORTED_CIPHER');
                    expect(await refused({ pinnedSpkiSha256: 'abc' })).toBe('ERR_INVALID_ARG_VALUE');
                    expect(connected).toStrictEqual([]);
                });
            });

            await it('refuses a pin for a ws: URL', async () => {
                const wss = new WebSocketServer({ port: 0 });
                let connections = 0;
                wss.on('connection', () => connections++);
                await new Promise<void>((resolve) => wss.on('listening', resolve));
                const { port } = wss.address() as { port: number };
                const pin = { pinnedSpkiSha256: SERVER_PIN };
                expect(await ask(port, pin as ClientOptions, 'ws')).toBe('ERR_INVALID_ARG_VALUE');
                expect(await ask(port, { agent: { options: pin } } as never, 'ws')).toBe('ERR_INVALID_ARG_VALUE');
                expect(connections).toBe(0);
                await new Promise<void>((resolve) => wss.close(() => resolve()));
            });

            await it(
                'holds the server to pinnedSpkiSha256 and to the protocol limits',
                async () => {
                    await withServer(attached, {}, async ({ port, connected }) => {
                        const pinned = (pin: string, options: ClientOptions = { ca: SERVER_CERT }) =>
                            ask(port, { ...options, pinnedSpkiSha256: pin } as ClientOptions);
                        expect(await pinned(CLIENT_PIN)).toBe('ERR_GJSIFY_TLS_PIN_MISMATCH');
                        expect(await pinned(CLIENT_PIN, { rejectUnauthorized: false })).toBe(
                            'ERR_GJSIFY_TLS_PIN_MISMATCH',
                        );
                        expect(await ask(port, { ca: SERVER_CERT, maxVersion: 'TLSv1.2' })).toBe(
                            'ERR_SSL_UNSUPPORTED_PROTOCOL',
                        );
                        expect(connected).toStrictEqual([]);
                        expect(await pinned(SERVER_PIN)).toBe('echo:hello');
                    });
                },
                TIMEOUT_MS,
            );
        });
    });

    await on('Gjs', async () => {
        await describe('WebSocketServer refuses what would leave it without TLS', async () => {
            await it('throws for TLS options of its own', async () => {
                for (const options of [{ cert: SERVER_CERT, key: SERVER_KEY }, { requestCert: true }]) {
                    expect(() => new WebSocketServer({ port: 0, ...options } as ServerOptions)).toThrow();
                }
            });

            await it('throws for a tls.Server', async () => {
                const server = tls.createServer({ cert: SERVER_CERT, key: SERVER_KEY });
                expect(() => new WebSocketServer({ server: server as never })).toThrow();
            });
        });
    });
};
