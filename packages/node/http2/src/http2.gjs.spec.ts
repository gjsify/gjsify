// oxlint-disable typescript/no-explicit-any -- Spec exercises GJS-only impl-private surface (push streams,
// respondWithFD/File, ServerHttp2Stream pushedChildren) via `(value as any).method` casts because the
// runtime `http2` module is imported through `node:http2` (whose @types/node declarations don't expose
// the gjsify-specific shapes); replacing each cast with a full structural narrow would multiply spec
// noise without improving fidelity. Same precedent as #335/#337/#346/#349 spec headers.
// GJS-only integration tests for http2 server + client (Soup.Server / Soup.Session backed)
// These tests only run on GJS since they require Soup 3.0.
// Wrapped in on('Gjs') — not executed on Node.js.
//
// Phase-2 tests (pushStream, respondWithFD, respondWithFile) ported from:
//   refs/node-test/parallel/test-http2-server-push-stream.js   (MIT, Node.js contributors)
//   refs/node-test/parallel/test-http2-respond-file.js         (MIT, Node.js contributors)
//   refs/node-test/parallel/test-http2-respond-file-fd.js      (MIT, Node.js contributors)
// Rewritten for @gjsify/unit — behavior preserved, assertion dialect adapted.
//
// Type strategy (Workstream G): runtime values come from `node:http2` so the Node
// bundle stays free of `gi://*` imports (this file is loaded by the same `test.mts`
// aggregator that also drives `test:node`, even though the suite body is no-op on
// Node via `on('Gjs', …)`). For static typing we pull the impl-private classes from
// `@gjsify/http2` via type-only imports — stripped at compile time, so the Node
// bundle is unaffected, but TypeScript sees the real shapes (`Http2Server`,
// `Http2ServerRequest/Response`, `ClientHttp2Session/Stream`) and the entire
// `as any` chain that `@types/node`'s narrower declarations would force disappears.

import { describe, it, expect, on } from '@gjsify/unit';
import http2 from 'node:http2';
import { writeFileSync, openSync, closeSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
    Http2Server,
    Http2ServerRequest,
    Http2ServerResponse,
    ClientHttp2Session,
    ClientHttp2Stream,
    ServerHttp2Stream,
} from '@gjsify/http2';

// Local view of `node:http2`'s default export retyped against our impl-private
// classes. `node:http2` is the runtime source on both Node and GJS (alias-mapped
// to `@gjsify/http2` on the GJS target by the build), but its declarations come
// from `@types/node` and don't expose the GJS-only shapes we want to assert
// against. This cast is the single boundary between the two views.
const gjsHttp2 = http2 as unknown as {
    createServer(handler?: (req: Http2ServerRequest, res: Http2ServerResponse) => void): Http2Server;
    connect(authority: string, options?: { rejectUnauthorized: boolean }): ClientHttp2Session;
};

function withServer(
    handler: (req: Http2ServerRequest, res: Http2ServerResponse) => void,
): Promise<{ server: Http2Server; port: number }> {
    return new Promise((resolve, reject) => {
        const server = gjsHttp2.createServer(handler);
        server.once('error', reject);
        server.listen(0, () => {
            const port = server.address()?.port;
            if (!port) return reject(new Error('Could not get server port'));
            resolve({ server, port });
        });
    });
}

function collectBody(stream: ClientHttp2Stream): Promise<string> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        stream.on('data', (chunk: Buffer) => chunks.push(chunk));
        stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        stream.on('error', reject);
    });
}

// CN=localhost, SAN DNS:localhost + IP:127.0.0.1; the pair of @gjsify/fetch's tls-abort.gjs.spec.ts.
const SELF_SIGNED_CERT_AND_KEY = `-----BEGIN CERTIFICATE-----
MIIDJzCCAg+gAwIBAgIUKYxN2Fykn0Sr0YIq7h11xSofpYQwDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MDcxMTA4MzcwN1oYDzIxMjYw
NjE3MDgzNzA3WjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwggEiMA0GCSqGSIb3DQEB
AQUAA4IBDwAwggEKAoIBAQC9S/lXTWdjIpw7dI2v2095KssX99/Kh6xznHZ9Ed3D
gGGivMXSkPJfFeEj/LecSTJn0YVxGtu/tdon3Gnswk3JfFBuzm0MG5ks4puRkKsu
JV8+TtpcsBHVglTVnTqiw44yfk+VZdLomZHdcd61sTG7r97+TtVHbjZqQ0rKjhwB
fv3TysLrvE07rrB1UbagISroYg+G5EysQH0Yu9JbRsvefOKaK9vwq/jbrdSWFrez
R6xePGZsInr38Zt57O32ok0HMsT+DOeB+2GE0xd4+gEgr3XXHSP2PrWOtDtq74d0
25H9kFpp7C4kypY/lt6/i6D7CKu685zK68EKyb3EvyubAgMBAAGjbzBtMB0GA1Ud
DgQWBBTkl+nvQOXFs4mOZRQFIXy9MCCjJjAfBgNVHSMEGDAWgBTkl+nvQOXFs4mO
ZRQFIXy9MCCjJjAPBgNVHRMBAf8EBTADAQH/MBoGA1UdEQQTMBGCCWxvY2FsaG9z
dIcEfwAAATANBgkqhkiG9w0BAQsFAAOCAQEAfkpo3YBTfdLAGBcrkDo0WSJYpPAK
4rIZ3zk8aWeMzockt9NZ3/1+1OwtFDmL2bHHxHJF03DuPbgQR4uq3EBNPWGP72dy
+WsTGe6NJakt3QVYq5+73mtxy7fu/e4IF0vPQ9O/euDZoPQiplT7u/AcBcVZvlRv
t/TGdolGlGT7lzx6WYXrAmpCyQnQu/CU/OM9DBFVy22i+QbtJpd6HJdr68Nry56V
exU4w6PAIpKdAY4fayvooSDBCOetDuYJ8sIeiFM4xNwK55h/dedvEZWbsHr5OwJ6
dW8IEugXvvXvGrs3QJjSOd1B9HFsmZLyzZ5Ym3s6jl96DaTEvqBM5kKMVw==
-----END CERTIFICATE-----
-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC9S/lXTWdjIpw7
dI2v2095KssX99/Kh6xznHZ9Ed3DgGGivMXSkPJfFeEj/LecSTJn0YVxGtu/tdon
3Gnswk3JfFBuzm0MG5ks4puRkKsuJV8+TtpcsBHVglTVnTqiw44yfk+VZdLomZHd
cd61sTG7r97+TtVHbjZqQ0rKjhwBfv3TysLrvE07rrB1UbagISroYg+G5EysQH0Y
u9JbRsvefOKaK9vwq/jbrdSWFrezR6xePGZsInr38Zt57O32ok0HMsT+DOeB+2GE
0xd4+gEgr3XXHSP2PrWOtDtq74d025H9kFpp7C4kypY/lt6/i6D7CKu685zK68EK
yb3EvyubAgMBAAECggEABQaKqFFuUYIiKaUafByGSqXIlLmVsdwSMQfqlFX9l7uj
m/Hhs68YGSG9x0lPOcgBd+aMcMZtcfwUL1u7P9ZF0Fm8d2YLSaDqTB28njywrzZU
nI2LFGJ2v6/QQvFWo8yXAVulLTAuLy2R+bey0hodSt55l0/wL3FS4pGgubjyTgr+
ZY4DWjxwdPqZSC29nBN6HtOU0LMt+0UZS4QoSkb4LP/OSG7ZfZk2ssuVJioZnNwS
Gh6XB7YjzDkMcYtZ9Os8rvFdeECqM53N3DT8RHImbQZpkamodhJR5/Y7MNFAfg0l
yISz8u47iS2ZJV/3ePbxOotRtAPLbyErfo1PVkOsgQKBgQDz53RUbKTvEzXTVcTW
MhDc4pNtT7FWNmAhYCaVboJk6jisWOagzUHSZyJd+KFOPCwW0TZAd3DXbAjBCVg7
/Yuxu0K3tvYsDRAyaKrDrF4I03aS3d7GlbaNBxNmWZXwd6UloLmXQvmWooX7FlfM
WXV2BgfEc/RaQV4e+CcZgd96GwKBgQDGrz0HsgaiqBknWtDjVJEEnU3DMEEWPF6u
NQ+YZ3gOJE7yIIs/aJXK1TJE+i+CMI9y+O50eyHIqE6xbF/aM0gTgAzzWPVwan4z
P+8MZcHrRrLUWCi/hULQXjzKAh33zUc8+npEewIIaIe2SQp/j4NTYKjYqXS6Vkvh
cR6oQNIsgQKBgQCExsJ4VzCuiZmqs61VIao2ZQ322wRiN3W7lZlLjf5kK3GwuTDL
5xFnFggKehht+6nQvhG3pI4EZ+aYF5s2BT/wAE5ArtRyhKYFmx8jKImEaoHJUAk/
uC7JtUllVW2fm7KGumluI+K1k0I2vyIKt8SO/Jdr5efm3mD7oQHADAh5cwKBgHUq
slrvaWpSp0LGE5l8LWkDOvB4bGmogE1LjT7bBbmRP90ZxARIsM1EnLiAsbOc33t1
wWl/k5S5bG7E8mHDDCYzxW9cbqE0q+edNGOjPpB4yMzgkGchNx2Z9U9LoFCaBgC3
1ZK8154NxrqAqGhBQbjRr8DVbbjVWzo/c0zVrRwBAoGBAJ8USM/06E60u0Tq8zU9
q1z0p3hu++Gude5e9IHp3tnS2/MLIbJDyfvkVkx5gLJXKYdEykP10CLOqu8DC1c5
9FvsYKlRm0GzDlTtX12jXGWHaQXy9Di69Sd3J6StLf04IEl3W4e9KTg7zDA9cg94
StMiAiohwWMqIzCc88GovQMF
-----END PRIVATE KEY-----
`;

/** An HTTPS server that hands out TLS 1.3 session tickets, which a Soup.Server does not. */
function startTicketServer(certAndKey: string): { port: Promise<number>; stop(): void } {
    const { Gio, GLib } = (globalThis as any).imports.gi;
    const [file, stream] = Gio.File.new_tmp('gjsify-ticket-XXXXXX.pem');
    stream.get_output_stream().write_all(new TextEncoder().encode(certAndKey), null);
    stream.close(null);
    const path = file.get_path() as string;
    const args = ['openssl', 's_server', '-accept', '127.0.0.1:0', '-www', '-cert', path, '-key', path];
    const child = Gio.Subprocess.new(args, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    const lines = Gio.DataInputStream.new(child.get_stdout_pipe());
    const port = new Promise<number>((resolve, reject) => {
        const next = () =>
            lines.read_line_async(GLib.PRIORITY_DEFAULT, null, (_source: unknown, result: unknown) => {
                const [line] = lines.read_line_finish_utf8(result);
                if (line === null) return reject(new Error('openssl s_server did not start'));
                const match = /ACCEPT 127\.0\.0\.1:(\d+)/.exec(line);
                if (match) resolve(Number(match[1]));
                else next();
            });
        next();
    });
    return {
        port,
        stop() {
            child.force_exit();
            GLib.unlink(path);
        },
    };
}

export default async () => {
    await on('Gjs', async () => {
        await describe('gjsHttp2.createServer()', async () => {
            await it('returns an server instance with listen/close', async () => {
                const server = gjsHttp2.createServer();
                expect(server).toBeDefined();
                expect(typeof server.listen).toBe('function');
                expect(typeof server.close).toBe('function');
            });

            await it('listen() starts listening and emits listening', async () => {
                const server = gjsHttp2.createServer();
                await new Promise<void>((resolve, reject) => {
                    server.once('error', reject);
                    server.listen(0, resolve);
                });
                expect(server.listening).toBeTruthy();
                const addr = server.address();
                expect(addr).toBeDefined();
                expect((addr?.port ?? 0) > 0).toBeTruthy();
                server.close();
            });

            await it('close() stops listening', async () => {
                const server = gjsHttp2.createServer();
                await new Promise<void>((res) => server.listen(0, res));
                await new Promise<void>((res) => server.close(() => res()));
                expect(server.listening).toBeFalsy();
            });
        });

        await describe('http2 compat API: request event', async () => {
            await it('emits request with req and res objects', async () => {
                const { server, port } = await withServer((req, res) => {
                    expect(req).toBeDefined();
                    expect(res).toBeDefined();
                    expect(typeof req.method).toBe('string');
                    res.writeHead(200);
                    res.end();
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true });

                await new Promise<void>((resolve, reject) => {
                    stream.on('response', () => resolve());
                    stream.on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });

                session.close();
                server.close();
            });

            await it('req.method and req.url are populated', async () => {
                let capturedMethod = '';
                let capturedUrl = '';

                const { server, port } = await withServer((req, res) => {
                    capturedMethod = req.method;
                    capturedUrl = req.url;
                    res.writeHead(204);
                    res.end();
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/hello?foo=bar' }, { endStream: true });

                await new Promise<void>((resolve, reject) => {
                    stream.on('response', () => resolve());
                    stream.on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });

                expect(capturedMethod).toBe('GET');
                expect(capturedUrl).toBe('/hello?foo=bar');

                session.close();
                server.close();
            });

            await it('req.headers contains custom request headers', async () => {
                let capturedHeaders: Record<string, string | string[]> = {};

                const { server, port } = await withServer((req, res) => {
                    capturedHeaders = req.headers;
                    res.writeHead(200);
                    res.end();
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request(
                    { ':method': 'GET', ':path': '/', 'x-custom': 'test-value' },
                    { endStream: true },
                );

                await new Promise<void>((resolve, reject) => {
                    stream.on('response', () => resolve());
                    stream.on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });

                expect(capturedHeaders['x-custom']).toBe('test-value');

                session.close();
                server.close();
            });
        });

        await describe('http2 compat API: response body', async () => {
            await it('response body text is received by client stream', async () => {
                const { server, port } = await withServer((_req, res) => {
                    res.writeHead(200, { 'content-type': 'text/plain' });
                    res.end('Hello HTTP/2');
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true });

                await new Promise<void>((resolve, reject) => {
                    stream.on('response', () => resolve());
                    stream.on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });
                const body = await collectBody(stream);

                expect(body).toBe('Hello HTTP/2');

                session.close();
                server.close();
            });

            await it(':status is included in response headers', async () => {
                const { server, port } = await withServer((_req, res) => {
                    res.writeHead(201);
                    res.end('created');
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'POST', ':path': '/items' }, { endStream: true });

                let responseHeaders: Record<string, string | string[]> = {};
                await new Promise<void>((resolve, reject) => {
                    stream.on('response', (headers: Record<string, string | string[]>) => {
                        responseHeaders = headers;
                        resolve();
                    });
                    stream.on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });
                await collectBody(stream);

                expect(responseHeaders[':status']).toBe('201');

                session.close();
                server.close();
            });
        });

        await describe('http2 compat API: request body', async () => {
            await it('server receives POST body via async iteration on req', async () => {
                let capturedBody = '';

                const { server, port } = await withServer(async (req, res) => {
                    const chunks: Buffer[] = [];
                    for await (const chunk of req) {
                        chunks.push(chunk as Buffer);
                    }
                    capturedBody = Buffer.concat(chunks).toString('utf8');
                    res.writeHead(200);
                    res.end('ok');
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({
                    ':method': 'POST',
                    ':path': '/upload',
                    'content-type': 'text/plain',
                });

                stream.write('Hello');
                stream.end(' World');

                await new Promise<void>((resolve, reject) => {
                    stream.on('response', () => resolve());
                    stream.on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });

                expect(capturedBody).toBe('Hello World');

                session.close();
                server.close();
            });
        });

        await describe('http2 session API: stream event', async () => {
            await it('server emits stream event with headers', async () => {
                let streamEventFired = false;

                const server = gjsHttp2.createServer();
                server.on('stream', (stream: ServerHttp2Stream, headers: Record<string, string | string[]>) => {
                    streamEventFired = true;
                    expect(stream).toBeDefined();
                    expect(typeof stream.respond).toBe('function');
                    expect(typeof headers).toBe('object');
                    stream.respond({ ':status': 200, 'content-type': 'text/plain' });
                    stream.end('stream API response');
                });

                await new Promise<void>((res) => server.listen(0, res));
                const port = server.address()?.port ?? 0;

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true });

                const body = await new Promise<string>((resolve, reject) => {
                    const chunks: Buffer[] = [];
                    stream.on('response', () => {});
                    stream.on('data', (chunk: Buffer) => chunks.push(chunk));
                    stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
                    stream.on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });

                expect(body).toBe('stream API response');
                expect(streamEventFired).toBeTruthy();

                session.close();
                server.close();
            });
        });

        await describe('gjsHttp2.connect()', async () => {
            await it('returns a session with request() method', async () => {
                const session: ClientHttp2Session = gjsHttp2.connect('http://localhost:19999');
                expect(session).toBeDefined();
                expect(typeof session.request).toBe('function');
                expect(typeof session.close).toBe('function');
                session.close();
            });

            await it('session.request() returns a stream with on()', async () => {
                const session = gjsHttp2.connect('http://localhost:19999');
                const stream = session.request({ ':method': 'GET', ':path': '/' });
                expect(stream).toBeDefined();
                expect(typeof stream.on).toBe('function');
                session.close();
            });
        });

        // Ported from refs/node-test/parallel/test-http2-respond-file.js
        //              refs/node-test/parallel/test-http2-respond-file-fd.js
        // Original: Copyright (c) Node.js contributors. MIT.

        await describe('http2 respondWithFile()', async () => {
            let tmpDir = '';
            let fname = '';
            const data = 'Hello from a file served by http2.respondWithFile!\n';

            tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-http2-'));
            fname = join(tmpDir, 'sample.txt');
            writeFileSync(fname, data);

            await it('streams a file by path through the response body', async () => {
                const { server, port } = await withServer((_req, res) => {
                    (res as any).respondWithFile(fname, { 'content-type': 'text/plain' });
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true } as any);

                let captured: Record<string, string | string[]> = {};
                await new Promise<void>((resolve, reject) => {
                    (stream as any).on('response', (h: any) => {
                        captured = h;
                        resolve();
                    });
                    (stream as any).on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });
                const body = await collectBody(stream);

                expect(body).toBe(data);
                expect(captured['content-type']).toBe('text/plain');

                session.close();
                (server as any).close();
            });

            await it('statCheck() can mutate response headers based on file stat', async () => {
                let statSeen: any = null;
                const { server, port } = await withServer((_req, res) => {
                    (res as any).respondWithFile(
                        fname,
                        { 'content-type': 'text/plain' },
                        {
                            statCheck: (stat: any, headers: any) => {
                                statSeen = stat;
                                headers['content-length'] = String(stat.size);
                                headers['x-stat-mtime'] = String(stat.mtimeMs ?? stat.mtime?.getTime?.() ?? 0);
                            },
                        },
                    );
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true } as any);

                let captured: Record<string, string | string[]> = {};
                await new Promise<void>((resolve, reject) => {
                    (stream as any).on('response', (h: any) => {
                        captured = h;
                        resolve();
                    });
                    (stream as any).on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });
                await collectBody(stream);

                expect(statSeen).toBeTruthy();
                expect(Number(captured['content-length'])).toBe(data.length);
                expect(typeof captured['x-stat-mtime']).toBe('string');

                session.close();
                (server as any).close();
            });

            // Cleanup. Best-effort — tmpdir lives under /tmp so test failures don't pollute.
            await it('cleanup', async () => {
                // `force: true` already makes this non-throwing for the only
                // expected failure (tmpDir never created) — no catch needed.
                rmSync(tmpDir, { recursive: true, force: true });
            });
        });

        await describe('http2 respondWithFD()', async () => {
            let tmpDir = '';
            let fname = '';
            const data = 'FD-streamed body\n';

            tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-http2-fd-'));
            fname = join(tmpDir, 'fd.txt');
            writeFileSync(fname, data);

            await it('streams an open file descriptor through the response body', async () => {
                const fd = openSync(fname, 'r');
                const { server, port } = await withServer((_req, res) => {
                    (res as any).respondWithFD(fd, {
                        'content-type': 'text/plain',
                        'content-length': String(data.length),
                    });
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true } as any);

                let captured: Record<string, string | string[]> = {};
                await new Promise<void>((resolve, reject) => {
                    (stream as any).on('response', (h: any) => {
                        captured = h;
                        resolve();
                    });
                    (stream as any).on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });
                const body = await collectBody(stream);

                expect(body).toBe(data);
                expect(Number(captured['content-length'])).toBe(data.length);

                session.close();
                (server as any).close();
                try {
                    closeSync(fd);
                } catch {
                    // EBADF when the response path already closed the fd —
                    // a double-close must not fail the teardown.
                }
            });

            await it('cleanup', async () => {
                // `force: true` already makes this non-throwing for the only
                // expected failure (tmpDir never created) — no catch needed.
                rmSync(tmpDir, { recursive: true, force: true });
            });
        });

        // Ported from refs/node-test/parallel/test-http2-server-push-stream.js
        // Original: Copyright (c) Node.js contributors. MIT.
        //
        // Soup does not expose the underlying nghttp2 session, so the
        // PUSH_PROMISE frame the bridge constructs cannot be delivered to the
        // client over the active Soup connection. These tests verify the
        // server-side API contract instead: callback fired, ServerHttp2Stream
        // synthesised, even stream-id allocated, headers + frame bytes
        // observable. See status/open-todos.md → "http2 PUSH_PROMISE wire
        // delivery" for the wire-level follow-up.

        await describe('http2 pushStream() — API contract', async () => {
            await it('callback fires with a ServerHttp2Stream + push headers', async () => {
                let pushedStream: any = null;
                let pushedHeaders: any = null;

                const { server, port } = await withServer((_req, res) => {
                    (res as any).pushStream(
                        {
                            ':path': '/foobar',
                            ':authority': `localhost:${port}`,
                            ':scheme': 'http',
                        },
                        (err: Error | null, stream: any, hdrs: any) => {
                            if (err) {
                                res.writeHead(500);
                                res.end();
                                return;
                            }
                            pushedStream = stream;
                            pushedHeaders = hdrs;
                            stream.respond({ ':status': 200, 'content-type': 'text/plain' });
                            stream.end('pushed body');
                            res.writeHead(200);
                            res.end('main body');
                        },
                    );
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true } as any);

                await new Promise<void>((resolve, reject) => {
                    (stream as any).on('response', () => resolve());
                    (stream as any).on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });
                await collectBody(stream);

                expect(pushedStream).toBeTruthy();
                expect(typeof pushedStream.respond).toBe('function');
                expect(pushedHeaders).toBeTruthy();
                expect(pushedHeaders[':path']).toBe('/foobar');
                // Even server-allocated stream id (RFC 7540 §5.1.1).
                expect(pushedStream.id % 2 === 0).toBeTruthy();
                expect(pushedStream.id >= 2).toBeTruthy();

                session.close();
                (server as any).close();
            });

            await it('pushStream on a pushed stream rejects with ERR_HTTP2_NESTED_PUSH', async () => {
                let nestedError: any = null;

                const { server, port } = await withServer((_req, res) => {
                    (res as any).pushStream(
                        { ':path': '/lvl1', ':authority': `localhost:${port}`, ':scheme': 'http' },
                        (err: Error | null, stream: any) => {
                            if (err) {
                                res.writeHead(500);
                                res.end();
                                return;
                            }
                            // Nested push must fail per RFC 7540 §8.2.
                            stream.pushStream(
                                { ':path': '/lvl2', ':authority': `localhost:${port}`, ':scheme': 'http' },
                                (innerErr: any) => {
                                    nestedError = innerErr;
                                },
                            );
                            stream.respond({ ':status': 200 });
                            stream.end('lvl1 body');
                            res.writeHead(200);
                            res.end('main');
                        },
                    );
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true } as any);
                await new Promise<void>((resolve, reject) => {
                    (stream as any).on('response', () => resolve());
                    (stream as any).on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });
                await collectBody(stream);

                // Allow the async push callback chain to settle.
                await new Promise((r) => setTimeout(r, 20));

                expect(nestedError).toBeTruthy();
                expect((nestedError as any).code).toBe('ERR_HTTP2_NESTED_PUSH');

                session.close();
                (server as any).close();
            });

            await it('allocates monotonically-increasing even ids across multiple pushes', async () => {
                const ids: number[] = [];
                const { server, port } = await withServer(async (_req, res) => {
                    await new Promise<void>((res2) => {
                        (res as any).pushStream(
                            { ':path': '/a', ':authority': `localhost:${port}`, ':scheme': 'http' },
                            (err: any, s1: any) => {
                                if (s1) ids.push(s1.id);
                                if (s1) {
                                    s1.respond({ ':status': 200 });
                                    s1.end('a');
                                }
                                (res as any).pushStream(
                                    { ':path': '/b', ':authority': `localhost:${port}`, ':scheme': 'http' },
                                    (err2: any, s2: any) => {
                                        if (s2) ids.push(s2.id);
                                        if (s2) {
                                            s2.respond({ ':status': 200 });
                                            s2.end('b');
                                        }
                                        res2();
                                    },
                                );
                            },
                        );
                    });
                    res.writeHead(200);
                    res.end('main');
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true } as any);
                await new Promise<void>((resolve, reject) => {
                    (stream as any).on('response', () => resolve());
                    (stream as any).on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });
                await collectBody(stream);

                expect(ids.length).toBe(2);
                expect(ids[0] % 2 === 0).toBeTruthy();
                expect(ids[1] % 2 === 0).toBeTruthy();
                expect(ids[1] > ids[0]).toBeTruthy();

                session.close();
                (server as any).close();
            });

            await it('createPushResponse() yields a usable Http2ServerResponse', async () => {
                let pushRes: any = null;
                const { server, port } = await withServer((_req, res) => {
                    (res as any).createPushResponse(
                        { ':path': '/aux', ':authority': `localhost:${port}`, ':scheme': 'http' },
                        (err: any, child: any) => {
                            if (child) {
                                pushRes = child;
                                child.writeHead(200, { 'content-type': 'text/plain' });
                                child.end('pushed');
                            }
                            res.writeHead(200);
                            res.end('parent');
                        },
                    );
                });

                const session = gjsHttp2.connect(`http://localhost:${port}`);
                const stream = session.request({ ':method': 'GET', ':path': '/' }, { endStream: true } as any);
                await new Promise<void>((resolve, reject) => {
                    (stream as any).on('response', () => resolve());
                    (stream as any).on('error', reject);
                    setTimeout(() => reject(new Error('timeout')), 5000);
                });
                await collectBody(stream);

                await new Promise((r) => setTimeout(r, 20));

                expect(pushRes).toBeTruthy();
                expect(pushRes.statusCode).toBe(200);
                // The detached body is observable on push responses.
                const buf = pushRes.detachedBody;
                expect(buf).toBeTruthy();
                if (buf) expect(buf.toString('utf8')).toBe('pushed');

                session.close();
                (server as any).close();
            });
        });

        await describe('http2.connect certificate check', async () => {
            await it('does not resume the TLS session of a connection that accepted anything', async () => {
                const { port, stop } = startTicketServer(SELF_SIGNED_CERT_AND_KEY);
                const outcome = async (options?: { rejectUnauthorized: boolean }) => {
                    const session = gjsHttp2.connect(`https://127.0.0.1:${await port}`, options);
                    const headers = { ':method': 'GET', ':path': '/', connection: 'close' };
                    const stream = session.request(headers, { endStream: true });
                    return new Promise<string>((resolve) => {
                        // Read to the end: s_server serves one connection at a time.
                        (stream as any).on('data', () => {});
                        (stream as any).on('end', () => resolve('response'));
                        (stream as any).on('error', () => resolve('error'));
                    }).finally(() => session.close());
                };
                try {
                    expect(await outcome()).toBe('error');
                    expect(await outcome({ rejectUnauthorized: false })).toBe('response');
                    expect(await outcome()).toBe('error');
                } finally {
                    stop();
                }
            });
        });
    });
};
