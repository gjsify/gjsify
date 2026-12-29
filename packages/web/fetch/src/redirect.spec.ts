// Redirect modes of fetch() against real local servers — original regression tests.
//
// Regression: @gjsify/fetch never set `Soup.MessageFlags.NO_REDIRECT`, so libsoup followed every
// redirect of a GET by itself. `redirect: 'manual'` and `'error'` were ignored, `response.url` and
// `redirected` described the first request, and `Authorization` / `Cookie` reached whatever host
// the redirect named. Runs on Node too: undici is the reference for each expectation.

import { describe, it, expect } from '@gjsify/unit';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

interface Seen {
    method: string;
    path: string;
    authorization?: string;
    cookie?: string;
    accept?: string;
    body: string;
}

interface TestServer {
    base: string;
    seen: Seen[];
    close(): Promise<void>;
}

async function serve(answer: (req: IncomingMessage, res: ServerResponse) => void): Promise<TestServer> {
    const seen: Seen[] = [];
    const server: Server = createServer((req, res) => {
        let body = '';
        req.on('data', (chunk: Buffer) => {
            body += chunk.toString();
        });
        req.on('end', () => {
            const { authorization, cookie, accept } = req.headers;
            seen.push({ method: req.method ?? '', path: req.url ?? '', authorization, cookie, accept, body });
            answer(req, res);
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    return {
        base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        seen,
        close: () => new Promise((resolve) => server.close(() => resolve())),
    };
}

/** `/ok` answers; `/<status>?<url>` redirects there. */
const redirecting = (req: IncomingMessage, res: ServerResponse) => {
    const [path, target] = (req.url ?? '').split('?');
    if (path === '/ok') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('ok');
        return;
    }
    res.writeHead(Number(path.slice(1)), {
        Location: decodeURIComponent(target),
        'Set-Cookie': 'session=1',
        'Content-Type': 'text/plain',
    });
    res.end('moved');
};

const SECRETS = { Authorization: 'Bearer secret', Cookie: 'a=b', Accept: 'text/plain', Connection: 'close' };

export default async () => {
    await describe('fetch — redirect modes', async () => {
        const withServer = async (run: (server: TestServer) => Promise<void>): Promise<void> => {
            const server = await serve(redirecting);
            try {
                await run(server);
            } finally {
                await server.close();
            }
        };

        await it("'manual' hands out the redirect and asks nobody else", async () => {
            await withServer(async ({ base, seen }) => {
                const res = await fetch(`${base}/302?/ok`, { redirect: 'manual', headers: SECRETS });
                expect(res.status).toBe(302);
                expect(res.headers.get('location')).toBe('/ok');
                expect(res.headers.getSetCookie().join()).toBe('session=1');
                expect(res.redirected).toBe(false);
                await res.text();
                expect(seen.length).toBe(1);
            });
        });

        await it("'error' rejects and asks nobody else", async () => {
            await withServer(async ({ base, seen }) => {
                let failed = false;
                await fetch(`${base}/302?/ok`, { redirect: 'error', headers: SECRETS }).catch(() => {
                    failed = true;
                });
                expect(failed).toBe(true);
                expect(seen.length).toBe(1);
            });
        });

        await it("'follow' reports where it ended", async () => {
            await withServer(async ({ base, seen }) => {
                const res = await fetch(`${base}/302?/ok`, { headers: SECRETS });
                expect(await res.text()).toBe('ok');
                expect(res.status).toBe(200);
                expect(res.url).toBe(`${base}/ok`);
                expect(res.redirected).toBe(true);
                // The same origin keeps the credentials.
                expect(seen[1].authorization).toBe('Bearer secret');
            });
        });

        await it('does not send credentials on to another host', async () => {
            await withServer(async (first) => {
                await withServer(async (second) => {
                    const target = `${second.base.replace('127.0.0.1', 'localhost')}/ok`;
                    const res = await fetch(`${first.base}/302?${encodeURIComponent(target)}`, { headers: SECRETS });
                    expect(await res.text()).toBe('ok');
                    expect(second.seen.length).toBe(1);
                    expect(second.seen[0].authorization).toBeUndefined();
                    expect(second.seen[0].cookie).toBeUndefined();
                    // Only what is secret is dropped.
                    expect(second.seen[0].accept).toBe('text/plain');
                });
            });
        });

        await it('does not send credentials on to another port of the same host', async () => {
            await withServer(async (first) => {
                await withServer(async (second) => {
                    const target = encodeURIComponent(`${second.base}/ok`);
                    await (await fetch(`${first.base}/302?${target}`, { headers: SECRETS })).text();
                    expect(second.seen[0].authorization).toBeUndefined();
                    expect(second.seen[0].cookie).toBeUndefined();
                });
            });
        });

        await it('turns a POST into a GET on 302 and 303, and repeats it on 307 and 308', async () => {
            await withServer(async ({ base, seen }) => {
                for (const [status, method, body] of [
                    [302, 'GET', ''],
                    [303, 'GET', ''],
                    [307, 'POST', 'data'],
                    [308, 'POST', 'data'],
                ] as const) {
                    seen.length = 0;
                    const res = await fetch(`${base}/${status}?/ok`, { method: 'POST', body: 'data' });
                    expect(await res.text()).toBe('ok');
                    expect(`${status} ${seen[1].method} ${seen[1].body}`).toBe(`${status} ${method} ${body}`);
                }
            });
        });

        await it('gives up on a server that redirects for ever', async () => {
            const endless = await serve((_req, res) => {
                res.writeHead(302, { Location: '/again' });
                res.end();
            });
            try {
                let failed = false;
                await fetch(endless.base).catch(() => {
                    failed = true;
                });
                expect(failed).toBe(true);
                // The first request and 20 redirects.
                expect(endless.seen.length).toBe(21);
            } finally {
                await endless.close();
            }
        });
    });
};
