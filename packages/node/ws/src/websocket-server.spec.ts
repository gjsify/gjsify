// oxlint-disable typescript/no-explicit-any -- ws-API-shape spec: verifyClient callbacks (`(info, cb) => …`), the upgrade triple (`(req, socket, head)`), and ws 'connection'/'message' listener payloads are all accepted as `any` here BECAUSE that's the exact shape npm-`ws`-using code writes — the spec demonstrates drop-in consumer usage against both the real npm `ws` (Node) and `@gjsify/ws` (GJS). Narrowing per-callback would mean importing internal `UpgradeRequest`/`UpgradeSocket`/`VerifyClientInfo` types into the spec, which (a) test files in `*.spec.ts` cannot import non-bare specifiers per `@gjsify/unit`'s rules and (b) would defeat the "this is exactly what consumers write" demonstration. Same precedent as the npm-`ws`-shape tests under refs/ws/test/. The Soup.Session websocket_connect_async callback (`(_self: unknown, asyncRes: any)`) is at the GI introspection boundary (Gio.AsyncResult typed via @girs would require coupling the spec to GJS — the file is already `on('Gjs')`-wrapped, but the import would still be hoisted).
// SPDX-License-Identifier: MIT
// Ported from refs/ws/test/websocket-server.test.js
// Original: Copyright (c) 2011+ Einar Otto Stangvik. MIT.
// Rewritten for @gjsify/unit — behavior preserved, scope narrowed to
// verifyClient, handleProtocols, and { server } mode supported by Phase 2.

import { describe, it, expect, on } from '@gjsify/unit';
import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';

export default async () => {
    await on('Gjs', async () => {
        // ── verifyClient ──────────────────────────────────────────────────────

        await describe('WebSocketServer verifyClient sync', async () => {
            await it('sync reject: client receives error, server never emits connection', async () => {
                const wss = new WebSocketServer({
                    port: 0,
                    verifyClient: () => false,
                });

                await new Promise<void>((resolve) => {
                    wss.on('listening', () => {
                        const addr = wss.address() as { address: string; family: string; port: number };
                        let connectionEmitted = false;
                        wss.on('connection', () => {
                            connectionEmitted = true;
                        });

                        const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/`);
                        ws.on('error', () => {
                            setTimeout(() => {
                                expect(connectionEmitted).toBe(false);
                                wss.close();
                                resolve();
                            }, 50);
                        });
                    });
                });
            });

            await it('sync accept: server emits connection', async () => {
                const wss = new WebSocketServer({
                    port: 0,
                    verifyClient: () => true,
                });

                await new Promise<void>((resolve) => {
                    wss.on('listening', () => {
                        const addr = wss.address() as { address: string; family: string; port: number };
                        wss.on('connection', () => {
                            wss.close();
                            resolve();
                        });
                        const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/`);
                        ws.on('error', () => {});
                    });
                });
            });
        });

        await describe('WebSocketServer verifyClient async', async () => {
            await it('async reject with 403: client receives error, no connection emitted', async () => {
                const wss = new WebSocketServer({
                    port: 0,
                    verifyClient: (_info: any, cb: any) => {
                        cb(false, 403);
                    },
                });

                await new Promise<void>((resolve) => {
                    wss.on('listening', () => {
                        const addr = wss.address() as { address: string; family: string; port: number };
                        let connectionEmitted = false;
                        wss.on('connection', () => {
                            connectionEmitted = true;
                        });

                        const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/`);
                        ws.on('error', () => {
                            setTimeout(() => {
                                expect(connectionEmitted).toBe(false);
                                wss.close();
                                resolve();
                            }, 50);
                        });
                    });
                });
            });

            await it('async accept: server emits connection', async () => {
                const wss = new WebSocketServer({
                    port: 0,
                    verifyClient: (_info: any, cb: any) => {
                        cb(true);
                    },
                });

                await new Promise<void>((resolve) => {
                    wss.on('listening', () => {
                        const addr = wss.address() as { address: string; family: string; port: number };
                        wss.on('connection', () => {
                            wss.close();
                            resolve();
                        });
                        const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/`);
                        ws.on('error', () => {});
                    });
                });
            });

            await it('populates verifyClient info fields (origin, req.url, req.headers)', async () => {
                let capturedInfo: any = null;

                const wss = new WebSocketServer({
                    port: 0,
                    verifyClient: (info: any) => {
                        capturedInfo = info;
                        return true;
                    },
                });

                await new Promise<void>((resolve) => {
                    wss.on('listening', () => {
                        const addr = wss.address() as { address: string; family: string; port: number };
                        wss.on('connection', () => {
                            expect(typeof capturedInfo).toBe('object');
                            expect(capturedInfo).not.toBeNull();
                            expect(typeof capturedInfo.origin).toBe('string');
                            expect(typeof capturedInfo.secure).toBe('boolean');
                            expect(capturedInfo.secure).toBe(false);
                            expect(typeof capturedInfo.req).toBe('object');
                            expect(typeof capturedInfo.req.url).toBe('string');
                            expect(typeof capturedInfo.req.method).toBe('string');
                            expect(capturedInfo.req.method).toBe('GET');
                            expect(typeof capturedInfo.req.headers).toBe('object');
                            wss.close();
                            resolve();
                        });

                        const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/`);
                        ws.on('error', () => {});
                    });
                });
            });
        });

        // ── handleProtocols ───────────────────────────────────────────────────

        await describe('WebSocketServer handleProtocols', async () => {
            await it('server-side ws.protocol reflects selected subprotocol', async () => {
                let serverProtocol = '';

                const wss = new WebSocketServer({
                    port: 0,
                    handleProtocols: (protocols: Set<string>) => {
                        // Prefer 'bar' over 'foo'
                        if (protocols.has('bar')) return 'bar';
                        return false;
                    },
                });

                await new Promise<void>((resolve) => {
                    wss.on('listening', () => {
                        const addr = wss.address() as { address: string; family: string; port: number };
                        wss.on('connection', (ws: any) => {
                            serverProtocol = ws.protocol;
                            ws.close();
                            wss.close();
                            resolve();
                        });

                        const ws = new WebSocket(`ws://127.0.0.1:${addr.port}/`, ['foo', 'bar']);
                        ws.on('error', () => {});
                    });
                });

                expect(serverProtocol).toBe('bar');
            });
        });

        // ── noServer + handleUpgrade ──────────────────────────────────────────

        await describe('WebSocketServer noServer + handleUpgrade', async () => {
            await it('echo works end-to-end via handleUpgrade', async () => {
                const { createServer } = await import('node:http');
                const server = createServer();
                const wss = new WebSocketServer({ noServer: true });
                server.on('upgrade', (req: any, socket: any, head: any) => {
                    wss.handleUpgrade(req, socket, head, (ws: any) => wss.emit('connection', ws, req));
                });
                await new Promise<void>((resolve, reject) => {
                    wss.on('connection', (ws: any) => {
                        ws.on('message', (msg: any) => {
                            ws.send(String(msg));
                        });
                    });
                    server.listen(0, () => {
                        const addr = server.address() as { address: string; family: string; port: number };
                        const client = new WebSocket(`ws://127.0.0.1:${addr.port}/`);
                        client.on('open', () => client.send('hello'));
                        client.on('message', (data: any) => {
                            expect(String(data)).toBe('hello');
                            client.close();
                            server.close();
                            wss.close();
                            resolve();
                        });
                        client.on('error', reject);
                    });
                });
            });

            await it('verifyClient reject via handleUpgrade closes client', async () => {
                const { createServer } = await import('node:http');
                const server = createServer();
                const wss = new WebSocketServer({ noServer: true, verifyClient: () => false });
                server.on('upgrade', (req: any, socket: any, head: any) => {
                    wss.handleUpgrade(req, socket, head, () => {});
                });
                await new Promise<void>((resolve) => {
                    server.listen(0, () => {
                        const addr = server.address() as { address: string; family: string; port: number };
                        const client = new WebSocket(`ws://127.0.0.1:${addr.port}/`);
                        const done = () => {
                            server.close();
                            wss.close();
                            resolve();
                        };
                        client.on('error', done);
                        client.on('unexpected-response', done);
                    });
                });
            });

            await it('handleProtocols selection appears in client ws.protocol via handleUpgrade', async () => {
                const { createServer } = await import('node:http');
                const server = createServer();
                const wss = new WebSocketServer({
                    noServer: true,
                    handleProtocols: (protocols: Set<string>) => (protocols.has('bar') ? 'bar' : false),
                });
                server.on('upgrade', (req: any, socket: any, head: any) => {
                    wss.handleUpgrade(req, socket, head, (ws: any) => wss.emit('connection', ws, req));
                });
                let clientProtocol = '';
                await new Promise<void>((resolve, reject) => {
                    wss.on('connection', (ws: any) => {
                        ws.close();
                    });
                    server.listen(0, () => {
                        const addr = server.address() as { address: string; family: string; port: number };
                        const client = new WebSocket(`ws://127.0.0.1:${addr.port}/`, ['foo', 'bar']);
                        client.on('open', () => {
                            clientProtocol = (client as any).protocol;
                        });
                        client.on('close', () => {
                            server.close();
                            wss.close();
                            resolve();
                        });
                        client.on('error', reject);
                    });
                });
                expect(clientProtocol).toBe('bar');
            });

            await it('headers event allows injecting custom response headers', async () => {
                const { createServer } = await import('node:http');
                const server = createServer();
                const wss = new WebSocketServer({ noServer: true });
                let headersEventFired = false;
                wss.on('headers', (headers: string[]) => {
                    headersEventFired = true;
                    headers.push('X-Custom: gjsify');
                });
                server.on('upgrade', (req: any, socket: any, head: any) => {
                    wss.handleUpgrade(req, socket, head, (ws: any) => wss.emit('connection', ws, req));
                });
                await new Promise<void>((resolve, reject) => {
                    wss.on('connection', (ws: any) => {
                        ws.close();
                    });
                    server.listen(0, () => {
                        const addr = server.address() as { address: string; family: string; port: number };
                        const client = new WebSocket(`ws://127.0.0.1:${addr.port}/`);
                        client.on('open', () => {
                            expect(headersEventFired).toBe(true);
                            client.close();
                        });
                        client.on('close', () => {
                            server.close();
                            wss.close();
                            resolve();
                        });
                        client.on('error', reject);
                    });
                });
            });
        });

        // ── GC guard ─────────────────────────────────────────────────────────

        await describe('WebSocketServer GC guard', async () => {
            await it('a WebSocketServer kept alive only by its own listeners survives GC', async () => {
                // Regression, measured 2026-09-25: a `WebSocketServer({ host, port })`
                // created inside an async function that returns — rooted only by its
                // own 'listening'/'connection' listeners, exactly the shape an
                // `app.listen()`-style one-liner leaves behind — stopped listening
                // after ~10-15s under GJS: `ss -ltn` still showed the port at t=8s,
                // gone at t=10s, the process kept running, and new clients got
                // ECONNREFUSED. @gjsify/http and @gjsify/net already hold a
                // module-level strong-reference Set for exactly this; this proves
                // the same guard on @gjsify/ws's WebSocketServer.
                async function createUnreferencedServer(): Promise<number> {
                    const wss = new WebSocketServer({ port: 0, host: '127.0.0.1' });
                    await new Promise<void>((r) => wss.once('listening', () => r()));
                    return (wss.address() as { port: number }).port;
                    // `wss` falls out of scope here — nothing outside this function
                    // holds a reference to it.
                }

                const port = await createUnreferencedServer();

                // `imports` is read through `globalThis` (not a bare identifier) so
                // this file's Node bundle stays clean — same pattern as
                // packages/web/fetch/src/soup-session.gjs.spec.ts.
                const gjsSystem = (globalThis as unknown as { imports: { system: { gc(): void } } }).imports.system;
                gjsSystem.gc();
                gjsSystem.gc();
                await new Promise<void>((r) => setTimeout(r, 50));
                gjsSystem.gc();

                const opened = await new Promise<boolean>((resolve) => {
                    const client = new WebSocket(`ws://127.0.0.1:${port}/`);
                    client.on('open', () => {
                        client.close();
                        resolve(true);
                    });
                    client.on('error', () => resolve(false));
                    setTimeout(() => resolve(false), 3_000);
                });

                expect(opened).toBe(true);
            });
        });

        // ── { server } mode ───────────────────────────────────────────────────

        await describe('WebSocketServer { server } mode', async () => {
            await it('attaches to a shared Soup.Server; WebSocket echo works', async () => {
                // We test the { server } mode by creating a WebSocketServer and attaching it
                // to an existing Soup.Server via the soupServer getter.
                // The WebSocketServer emits 'connection' with a ServerSideWebSocket for each
                // new connection. We verify that message echo works end-to-end.
                const Soup3 = (await import('@girs/soup-3.0')).default;
                const GLib2 = (await import('@girs/glib-2.0')).default;

                // Create the raw server, register our handler, THEN listen — matching
                // the standalone WebSocketServer initialization order.
                const rawSoup = new Soup3.Server({});

                let actualPort = 0;
                const fakeHttpServer: any = {
                    soupServer: rawSoup,
                    address: () => (actualPort ? { address: '127.0.0.1', family: 'IPv4', port: actualPort } : null),
                };

                const wss = new WebSocketServer({ server: fakeHttpServer, path: '/ws' });

                rawSoup.listen_local(0, Soup3.ServerListenOptions.IPV4_ONLY);
                actualPort = (rawSoup.get_listeners()[0].get_local_address() as any).get_port();

                // Use a raw Soup.Session for the client to avoid any @gjsify/ws wrapper effects
                await new Promise<void>((resolve, reject) => {
                    wss.on('connection', (ws: any) => {
                        ws.on('error', (err: Error) => reject(err));
                        ws.on('message', (msg: any) => {
                            ws.send(String(msg));
                        });
                    });

                    wss.on('listening', () => {
                        // Use a raw Soup.Session WebSocket client to sidestep any wrapper
                        const session = new Soup3.Session();
                        const uri = GLib2.Uri.parse(`ws://127.0.0.1:${actualPort}/ws`, GLib2.UriFlags.NONE);
                        const soupMsg = new Soup3.Message({ method: 'GET', uri });
                        session.websocket_connect_async(
                            soupMsg,
                            null,
                            null,
                            GLib2.PRIORITY_DEFAULT,
                            null,
                            (_self: unknown, asyncRes: any) => {
                                try {
                                    const conn = session.websocket_connect_finish(asyncRes);
                                    // Send 'hello-shared' after connection
                                    const bytes = new TextEncoder().encode('hello-shared');
                                    conn.send_message(Soup3.WebsocketDataType.TEXT, new GLib2.Bytes(bytes));

                                    conn.connect('message', (_c: any, type: number, data: any) => {
                                        const text = new TextDecoder().decode(data.toArray());
                                        expect(text).toBe('hello-shared');
                                        conn.close(1000, null);
                                        wss.close();
                                        rawSoup.disconnect();
                                        resolve();
                                    });

                                    conn.connect('error', (_c: any, err: any) => {
                                        wss.close();
                                        rawSoup.disconnect();
                                        reject(new Error(err.message));
                                    });
                                } catch (err: any) {
                                    wss.close();
                                    rawSoup.disconnect();
                                    reject(err instanceof Error ? err : new Error(String(err)));
                                }
                            },
                        );
                    });

                    wss.on('error', (err: Error) => {
                        rawSoup.disconnect();
                        reject(err);
                    });
                });
            });
        });
    });

    await describe('WebSocketServer { server: http.Server }', async () => {
        for (const order of ['before', 'after'] as const) {
            await it(`shares an http.Server with its requests, attached ${order} listen()`, async () => {
                const server = createServer((_req, res) => res.end('plain'));
                const listening = () => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
                if (order === 'after') await listening();
                const wss = new WebSocketServer({ server: server as any });
                if (order === 'before') await listening();
                try {
                    const { port } = server.address() as AddressInfo;
                    expect((wss.address() as AddressInfo).port).toBe(port);
                    wss.on('connection', (ws: any, req: any) => ws.send(`hello ${req.url}`));
                    const answer = await new Promise<string>((resolve, reject) => {
                        const client = new WebSocket(`ws://127.0.0.1:${port}/chat`);
                        client.on('message', (data: any) => {
                            client.close();
                            resolve(String(data));
                        });
                        client.on('error', reject);
                    });
                    expect(answer).toBe('hello /chat');
                    const body = await new Promise<string>((resolve, reject) => {
                        get({ host: '127.0.0.1', port }, (res) => {
                            let text = '';
                            res.on('data', (chunk) => (text += String(chunk)));
                            res.on('end', () => resolve(text));
                        }).on('error', reject);
                    });
                    expect(body).toBe('plain');
                } finally {
                    wss.close();
                    server.close();
                }
            });
        }
    });
};
