// Tests for W3C WebSocket API
// Ported from WHATWG WebSocket spec requirements
// Note: @gjsify/websocket uses Soup 3.0 — tests run only on GJS

import { describe, it, expect } from '@gjsify/unit';
import GLib from '@girs/glib-2.0';
import Gio from '@girs/gio-2.0';
import Soup from '@girs/soup-3.0';
import { WebSocket, MessageEvent, CloseEvent, kClose } from 'websocket';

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
    const [file, stream] = Gio.File.new_tmp('gjsify-ticket-XXXXXX.pem');
    stream.get_output_stream().write_all(new TextEncoder().encode(certAndKey), null);
    stream.close(null);
    const path = file.get_path() as string;
    const args = ['openssl', 's_server', '-accept', '127.0.0.1:0', '-www', '-cert', path, '-key', path];
    const child = Gio.Subprocess.new(args, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
    const lines = Gio.DataInputStream.new(child.get_stdout_pipe() as Gio.InputStream);
    const port = new Promise<number>((resolve, reject) => {
        const next = () =>
            lines.read_line_async(GLib.PRIORITY_DEFAULT, null, (_source, result) => {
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
    // --- WebSocket class ---
    await describe('WebSocket', async () => {
        await it('should be a constructor', async () => {
            expect(typeof WebSocket).toBe('function');
        });

        await it('should have readyState constants', async () => {
            expect(WebSocket.CONNECTING).toBe(0);
            expect(WebSocket.OPEN).toBe(1);
            expect(WebSocket.CLOSING).toBe(2);
            expect(WebSocket.CLOSED).toBe(3);
        });
    });

    // --- MessageEvent ---
    await describe('MessageEvent', async () => {
        await it('should be constructable', async () => {
            const event = new MessageEvent('message', { data: 'hello' });
            expect(event.type).toBe('message');
            expect(event.data).toBe('hello');
        });

        await it('should have origin and lastEventId', async () => {
            const event = new MessageEvent('message', {
                data: 'test',
                origin: 'ws://example.com',
                lastEventId: '42',
            });
            expect(event.origin).toBe('ws://example.com');
            expect(event.lastEventId).toBe('42');
        });

        await it('should default origin and lastEventId to empty string', async () => {
            const event = new MessageEvent('message', { data: 'x' });
            expect(event.origin).toBe('');
            expect(event.lastEventId).toBe('');
        });

        await it('should support ArrayBuffer data', async () => {
            const buffer = new ArrayBuffer(4);
            const event = new MessageEvent('message', { data: buffer });
            expect(event.data).toBe(buffer);
        });
    });

    // --- CloseEvent ---
    await describe('CloseEvent', async () => {
        await it('should be constructable', async () => {
            const event = new CloseEvent('close');
            expect(event.type).toBe('close');
        });

        await it('should have code, reason, wasClean', async () => {
            const event = new CloseEvent('close', {
                code: 1000,
                reason: 'normal',
                wasClean: true,
            });
            expect(event.code).toBe(1000);
            expect(event.reason).toBe('normal');
            expect(event.wasClean).toBe(true);
        });

        await it('should default to 0, empty reason, wasClean=false', async () => {
            const event = new CloseEvent('close');
            expect(event.code).toBe(0);
            expect(event.reason).toBe('');
            expect(event.wasClean).toBe(false);
        });
    });

    // --- WebSocket round-trip ---
    await describe('WebSocket round-trip', async () => {
        await it('should connect, send, receive, and close', async () => {
            const server = new Soup.Server({});
            server.add_websocket_handler(
                '/ws',
                null,
                null,
                (_srv: Soup.Server, _msg: Soup.ServerMessage, _path: string, connection: Soup.WebsocketConnection) => {
                    connection.connect(
                        'message',
                        (_conn: Soup.WebsocketConnection, _type: number, message: GLib.Bytes) => {
                            const text = new TextDecoder().decode(message.toArray());
                            connection.send_text(text);
                        },
                    );
                },
            );
            server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            const port = (server.get_listeners()[0].get_local_address() as Gio.InetSocketAddress).get_port();

            const result = await new Promise<string>((resolve, reject) => {
                const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
                ws.onopen = () => ws.send('hello websocket');
                ws.onmessage = (event: MessageEvent<string>) => {
                    ws.close();
                    resolve(event.data);
                };
                ws.onerror = () => reject(new Error('WebSocket error'));
                setTimeout(() => reject(new Error('Timeout')), 5000);
            });

            expect(result).toBe('hello websocket');
            server.disconnect();
        });

        await it('should handle binary data', async () => {
            const server = new Soup.Server({});
            server.add_websocket_handler(
                '/ws',
                null,
                null,
                (_srv: Soup.Server, _msg: Soup.ServerMessage, _path: string, connection: Soup.WebsocketConnection) => {
                    connection.connect(
                        'message',
                        (_conn: Soup.WebsocketConnection, _type: number, message: GLib.Bytes) => {
                            connection.send_binary(message.toArray());
                        },
                    );
                },
            );
            server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            const port = (server.get_listeners()[0].get_local_address() as Gio.InetSocketAddress).get_port();

            const result = await new Promise<ArrayBuffer>((resolve, reject) => {
                const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
                ws.binaryType = 'arraybuffer';
                ws.onopen = () => ws.send(new Uint8Array([1, 2, 3, 4, 5]).buffer);
                ws.onmessage = (event: MessageEvent<ArrayBuffer>) => {
                    ws.close();
                    resolve(event.data);
                };
                ws.onerror = () => reject(new Error('WebSocket error'));
                setTimeout(() => reject(new Error('Timeout')), 5000);
            });

            const arr = new Uint8Array(result);
            expect(arr.length).toBe(5);
            expect(arr[0]).toBe(1);
            expect(arr[4]).toBe(5);
            server.disconnect();
        });

        await it('should connect when the URL has no path (normalizes to "/")', async () => {
            // Regression: `ws://host:port` (no trailing slash) reached the
            // server with an EMPTY request path — GLib.Uri doesn't normalize a
            // missing path to "/" the way WHATWG URL (and upstream ws) does.
            // The server's handler is registered at "/", the default path, so
            // an unnormalized empty-path request never matched it and the
            // handshake was rejected (close 1006).
            const server = new Soup.Server({});
            server.add_websocket_handler(
                '/',
                null,
                null,
                (_srv: Soup.Server, _msg: Soup.ServerMessage, _path: string, connection: Soup.WebsocketConnection) => {
                    connection.send_text('no-path-ok');
                },
            );
            server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            const port = (server.get_listeners()[0].get_local_address() as Gio.InetSocketAddress).get_port();

            const result = await new Promise<string>((resolve, reject) => {
                // No path, no trailing slash — the exact form that failed.
                const ws = new WebSocket(`ws://127.0.0.1:${port}`);
                ws.onmessage = (event: MessageEvent<string>) => {
                    ws.close();
                    resolve(event.data);
                };
                ws.onerror = () => reject(new Error('WebSocket error'));
                setTimeout(() => reject(new Error('Timeout')), 5000);
            });

            expect(result).toBe('no-path-ok');
            server.disconnect();
        });

        await it('should report close code', async () => {
            const server = new Soup.Server({});
            server.add_websocket_handler(
                '/ws',
                null,
                null,
                (_srv: Soup.Server, _msg: Soup.ServerMessage, _path: string, connection: Soup.WebsocketConnection) => {
                    connection.close(1000, 'server done');
                },
            );
            server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            const port = (server.get_listeners()[0].get_local_address() as Gio.InetSocketAddress).get_port();

            const result = await new Promise<number>((resolve, reject) => {
                const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
                ws.onclose = (event: CloseEvent) => resolve(event.code);
                ws.onerror = () => reject(new Error('WebSocket error'));
                setTimeout(() => reject(new Error('Timeout')), 5000);
            });

            expect(result).toBe(1000);
            server.disconnect();
        });
    });

    // --- WebSocket client options ---
    // Ref: refs/ws/test/websocket.test.js §"options" (headers, origin, handshakeTimeout)
    await describe('WebSocket client options', async () => {
        await it('should send custom headers with the upgrade request', async () => {
            const server = new Soup.Server({});
            let receivedCookieHeader: string | null = null;

            server.add_websocket_handler(
                '/ws',
                null,
                null,
                (_srv: Soup.Server, msg: Soup.ServerMessage, _path: string, connection: Soup.WebsocketConnection) => {
                    receivedCookieHeader = msg.get_request_headers().get_one('Cookie') ?? null;
                    connection.close(1000, 'done');
                },
            );
            server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            const port = (server.get_listeners()[0].get_local_address() as Gio.InetSocketAddress).get_port();

            await new Promise<void>((resolve, reject) => {
                const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, undefined, {
                    headers: { Cookie: 'foo=bar' },
                });
                ws.addEventListener('close', () => resolve(), { once: true });
                ws.addEventListener('error', () => reject(new Error('WebSocket error')), { once: true });
                setTimeout(() => reject(new Error('Timeout')), 5000);
            });

            expect(receivedCookieHeader).toBe('foo=bar');
            server.disconnect();
        });

        await it('should set the Origin header when the origin option is given', async () => {
            const server = new Soup.Server({});
            let receivedOrigin: string | null = null;

            server.add_websocket_handler(
                '/ws',
                null,
                null,
                (_srv: Soup.Server, msg: Soup.ServerMessage, _path: string, connection: Soup.WebsocketConnection) => {
                    receivedOrigin = msg.get_request_headers().get_one('Origin') ?? null;
                    connection.close(1000, 'done');
                },
            );
            server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            const port = (server.get_listeners()[0].get_local_address() as Gio.InetSocketAddress).get_port();

            await new Promise<void>((resolve, reject) => {
                const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, undefined, {
                    origin: 'https://example.com:8000',
                });
                ws.addEventListener('close', () => resolve(), { once: true });
                ws.addEventListener('error', () => reject(new Error('WebSocket error')), { once: true });
                setTimeout(() => reject(new Error('Timeout')), 5000);
            });

            expect(receivedOrigin).toBe('https://example.com:8000');
            server.disconnect();
        });

        await it('should fire error with "Opening handshake has timed out" when handshakeTimeout expires', async () => {
            // Use a raw TCP listener that accepts connections but never sends a 101.
            // Soup's websocket_connect_async will wait for the upgrade response; after
            // handshakeTimeout ms we cancel via Gio.Cancellable.
            const service = new Gio.SocketService();
            const port = service.add_any_inet_port(null);
            const heldConns: Gio.SocketConnection[] = [];
            service.connect('incoming', (_svc: Gio.SocketService, conn: Gio.SocketConnection) => {
                heldConns.push(conn); // Hold reference — never write back
                return true;
            });
            service.start();

            const error = await new Promise<Error>((resolve, reject) => {
                const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, undefined, {
                    handshakeTimeout: 200,
                });
                // The W3C `Event` doesn't model `error`/`message`; the impl attaches them so
                // wrappers (e.g. @gjsify/ws) can surface a typed error. Cast through `unknown`
                // because the consumer's global `Event` and dom-events' internal `Event` are
                // structurally compatible but TS treats them as distinct nominal types.
                const onError = (ev: Event & { error?: Error; message?: string }) => {
                    resolve(ev.error instanceof Error ? ev.error : new Error(ev.message ?? 'unknown'));
                };
                ws.addEventListener('error', onError as unknown as Parameters<typeof ws.addEventListener>[1], {
                    once: true,
                });
                ws.addEventListener('open', () => reject(new Error('Unexpected open')), { once: true });
                setTimeout(() => reject(new Error('Test timeout')), 5000);
            });

            expect(error instanceof Error).toBe(true);
            expect(error.message).toBe('Opening handshake has timed out');

            service.stop();
        });
    });

    // --- Closing handshake ---
    // Regression: Soup answers a peer's Close frame on its own, but 'closed'
    // only fires once the TCP stream ends. readyState stayed OPEN in that
    // window, so a close() or send() reached Soup after its Close frame —
    // `libsoup-CRITICAL: soup_websocket_connection_close: assertion
    // '!priv->close_sent' failed`, ~24 per socket.io suite run (engine.io's
    // failed upgrade probe closes its transport exactly there).
    await describe('WebSocket closing handshake', async () => {
        await it('is CLOSING after the peer closed, and close()/send() stay off Soup', async () => {
            // A hand-rolled server that sends its Close frame and then holds the
            // TCP stream open: the client sits in the closing window for as
            // long as the test needs instead of one loopback round trip.
            const service = new Gio.SocketService();
            const port = service.add_any_inet_port(null);
            const held: Gio.SocketConnection[] = [];
            service.connect('incoming', (_svc: Gio.SocketService, conn: Gio.SocketConnection) => {
                held.push(conn);
                let request = '';
                const readMore = () =>
                    conn.get_input_stream().read_bytes_async(4096, GLib.PRIORITY_DEFAULT, null, (_s, res) => {
                        request += new TextDecoder().decode(conn.get_input_stream().read_bytes_finish(res).toArray());
                        if (!request.includes('\r\n\r\n')) return readMore();
                        const key = /Sec-WebSocket-Key: *(\S+)/i.exec(request)?.[1] ?? '';
                        const sha1 = new GLib.Checksum(GLib.ChecksumType.SHA1);
                        sha1.update(new TextEncoder().encode(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'));
                        const hex = sha1.get_string() ?? '';
                        const digest = new Uint8Array(hex.length / 2).map((_, i) =>
                            parseInt(hex.slice(i * 2, i * 2 + 2), 16),
                        );
                        const head =
                            'HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
                            `Sec-WebSocket-Accept: ${GLib.base64_encode(digest)}\r\n\r\n`;
                        // Close frame, code 4001, reason "bye".
                        const frame = [0x88, 0x05, 0x0f, 0xa1, 0x62, 0x79, 0x65];
                        conn.get_output_stream().write_all(
                            new Uint8Array([...new TextEncoder().encode(head), ...frame]),
                            null,
                        );
                    });
                readMore();
                return true;
            });
            service.start();

            let criticals = 0;
            const levels = GLib.LogLevelFlags.LEVEL_CRITICAL | GLib.LogLevelFlags.LEVEL_WARNING;
            const handler = GLib.log_set_handler('libsoup', levels, () => {
                criticals++;
            });
            // A failed expectation must not leave the handler installed for the
            // specs after this one.
            try {
                const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
                const closed = new Promise<CloseEvent>((resolve) => {
                    ws.onclose = (event: CloseEvent) => resolve(event);
                });
                await new Promise<void>((resolve, reject) => {
                    ws.onopen = () => resolve();
                    ws.onerror = () => reject(new Error('WebSocket error'));
                });
                // Soup's own close timeout is 5 s; give up well before it.
                const deadline = Date.now() + 2000;
                while (ws.readyState === WebSocket.OPEN && Date.now() < deadline) {
                    await new Promise((r) => setTimeout(r, 5));
                }
                expect(ws.readyState).toBe(WebSocket.CLOSING);

                ws.close();
                ws.send('late');
                expect(ws.bufferedAmount).toBe(4);

                for (const conn of held) conn.close(null);
                const event = await closed;

                expect(event.code).toBe(4001);
                expect(event.reason).toBe('bye');
                // The handshake completed; a non-1000 code is still clean.
                expect(event.wasClean).toBe(true);
                expect(criticals).toBe(0);
            } finally {
                GLib.log_remove_handler('libsoup', handler);
                service.stop();
            }
        });

        await it('[kClose](1006) drops the connection without a Close frame (1006)', async () => {
            const server = new Soup.Server({});
            const serverClosed = new Promise<number>((resolve) => {
                server.add_websocket_handler(
                    '/ws',
                    null,
                    null,
                    (_srv: Soup.Server, _msg: Soup.ServerMessage, _path: string, conn: Soup.WebsocketConnection) => {
                        conn.connect('closed', () => resolve(conn.get_close_code()));
                    },
                );
            });
            server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            const port = (server.get_listeners()[0].get_local_address() as Gio.InetSocketAddress).get_port();

            let criticals = 0;
            const levels = GLib.LogLevelFlags.LEVEL_CRITICAL | GLib.LogLevelFlags.LEVEL_WARNING;
            const handler = GLib.log_set_handler('libsoup', levels, () => {
                criticals++;
            });
            try {
                const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
                let closeCount = 0;
                const closed = new Promise<CloseEvent>((resolve) => {
                    ws.onclose = (event: CloseEvent) => {
                        closeCount++;
                        resolve(event);
                    };
                });
                await new Promise<void>((resolve, reject) => {
                    ws.onopen = () => resolve();
                    ws.onerror = () => reject(new Error('WebSocket error'));
                });
                ws[kClose](1006);
                expect(ws.readyState).toBe(WebSocket.CLOSING);
                const event = await closed;
                // No Close frame reached the server: Soup reports no code.
                expect(await serverClosed).toBe(0);
                await new Promise((r) => setTimeout(r, 50));

                expect(event.code).toBe(1006);
                expect(event.wasClean).toBe(false);
                expect(closeCount).toBe(1);
                expect(criticals).toBe(0);
            } finally {
                GLib.log_remove_handler('libsoup', handler);
                server.disconnect();
            }
        });
    });

    // --- close() while CONNECTING ---
    // Regression: close() during the handshake fired 'close' at once but let
    // the connect run on, so 'open' could follow 'close'. The spec says fail
    // the connection: CLOSING now, then error + close (1006), never open.
    await describe('WebSocket close() while CONNECTING', async () => {
        for (const how of ['close', 'kClose(1006)'] as const) {
            await it(`${how} cancels the handshake: error, then close 1006, never open`, async () => {
                // Accepts TCP but never answers the upgrade, so the socket
                // stays CONNECTING until the client gives up.
                const service = new Gio.SocketService();
                const port = service.add_any_inet_port(null);
                const peerEof = new Promise<boolean>((resolve) => {
                    service.connect('incoming', (_svc: Gio.SocketService, conn: Gio.SocketConnection) => {
                        const input = conn.get_input_stream();
                        const drain = () =>
                            input.read_bytes_async(4096, GLib.PRIORITY_DEFAULT, null, (_s, res) => {
                                try {
                                    if (input.read_bytes_finish(res).get_size() === 0) resolve(true);
                                    else drain();
                                } catch {
                                    resolve(true);
                                }
                            });
                        drain();
                        return true;
                    });
                });
                service.start();
                try {
                    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
                    const events: string[] = [];
                    let message = '';
                    ws.addEventListener('open', () => events.push('open'));
                    ws.addEventListener('error', ((ev: Event & { message?: string }) => {
                        events.push('error');
                        message = ev.message ?? '';
                    }) as unknown as Parameters<typeof ws.addEventListener>[1]);
                    const closed = new Promise<CloseEvent>((resolve) => {
                        ws.onclose = (event: CloseEvent) => {
                            events.push('close');
                            resolve(event);
                        };
                    });
                    // Let the TCP connect land so there is a handshake to cancel.
                    await new Promise((r) => setTimeout(r, 50));
                    if (how === 'close') ws.close();
                    else ws[kClose](1006);
                    expect(ws.readyState).toBe(WebSocket.CLOSING);
                    const event = await closed;
                    // The server sees the connection end: the handshake was
                    // cancelled, not merely abandoned.
                    expect(await peerEof).toBe(true);
                    await new Promise((r) => setTimeout(r, 50));
                    expect(events.join(',')).toBe('error,close');
                    expect(message).toBe('WebSocket was closed before the connection was established');
                    expect(event.code).toBe(1006);
                    expect(event.reason).toBe('');
                    expect(event.wasClean).toBe(false);
                    expect(ws.readyState).toBe(WebSocket.CLOSED);
                } finally {
                    service.stop();
                }
            });
        }
    });

    // --- close() codes ---
    await describe('WebSocket close() codes', async () => {
        const startEchoServer = () => {
            const server = new Soup.Server({});
            const closedCode = new Promise<number>((resolve) => {
                server.add_websocket_handler(
                    '/ws',
                    null,
                    null,
                    (_srv: Soup.Server, _msg: Soup.ServerMessage, _path: string, conn: Soup.WebsocketConnection) => {
                        conn.connect('closed', () => resolve(conn.get_close_code()));
                    },
                );
            });
            server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            const port = (server.get_listeners()[0].get_local_address() as Gio.InetSocketAddress).get_port();
            return { server, port, closedCode };
        };
        const open = (port: number) =>
            new Promise<WebSocket>((resolve, reject) => {
                const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
                ws.onopen = () => resolve(ws);
                ws.onerror = () => reject(new Error('WebSocket error'));
            });

        await it('close() keeps the W3C rules: 1000 or 3000-4999, reason up to 123 bytes', async () => {
            const { server, port } = startEchoServer();
            try {
                const ws = await open(port);
                let name = '';
                try {
                    ws.close(1001);
                } catch (e) {
                    name = (e as DOMException).name;
                }
                expect(name).toBe('InvalidAccessError');
                try {
                    ws.close(1000, 'x'.repeat(124));
                } catch (e) {
                    name = (e as DOMException).name;
                }
                expect(name).toBe('SyntaxError');
                expect(ws.readyState).toBe(WebSocket.OPEN);
                ws.close();
            } finally {
                server.disconnect();
            }
        });

        await it('[kClose] sends the codes the W3C API withholds (1001)', async () => {
            const { server, port, closedCode } = startEchoServer();
            try {
                const ws = await open(port);
                const closed = new Promise<CloseEvent>((resolve) => {
                    ws.onclose = (event: CloseEvent) => resolve(event);
                });
                ws[kClose](1001, 'away');
                expect(ws.readyState).toBe(WebSocket.CLOSING);
                expect(await closedCode).toBe(1001);
                const event = await closed;
                expect(event.code).toBe(1001);
                expect(event.wasClean).toBe(true);
            } finally {
                server.disconnect();
            }
        });
    });

    await describe('WebSocket User-Agent', async () => {
        await it('is sent, and the one of the caller goes first', async () => {
            const seen: (string | null)[] = [];
            const server = new Soup.Server({});
            server.add_handler(null, (_server, msg) => {
                seen.push(msg.get_request_headers().get_one('User-Agent'));
                msg.set_status(400, null);
            });
            server.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            try {
                const url = `ws://127.0.0.1:${server.get_uris()[0].get_port()}/`;
                for (const options of [undefined, { headers: { 'user-agent': 'mine' } }]) {
                    await new Promise<void>((resolve) => {
                        new WebSocket(url, [], options).addEventListener('close', () => resolve());
                    });
                }
                expect(seen.join()).toBe('gjsify-websocket,mine');
            } finally {
                server.disconnect();
            }
        });
    });

    await describe('WebSocket redirects', async () => {
        // Regression: libsoup followed the redirect and sent the subprotocol on, which often is a token.
        await it('fails on a redirect and asks no other host', async () => {
            const seen: string[] = [];
            const second = new Soup.Server({});
            second.add_handler(null, (_server, msg) => {
                seen.push(msg.get_request_headers().get_one('Sec-WebSocket-Protocol') ?? '');
                msg.set_status(400, null);
            });
            second.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            const first = new Soup.Server({});
            first.add_handler(null, (_server, msg) => {
                msg.set_redirect(302, second.get_uris()[0].to_string());
            });
            first.listen_local(0, Soup.ServerListenOptions.IPV4_ONLY);
            try {
                const url = `ws://127.0.0.1:${first.get_uris()[0].get_port()}/`;
                const code = await new Promise<number>((resolve) => {
                    const ws = new WebSocket(url, ['secret-token'], { headers: { Cookie: 'a=b' } });
                    ws.addEventListener('close', (event) => resolve((event as CloseEvent).code));
                });
                expect(code).toBe(1006);
                expect(seen.length).toBe(0);
            } finally {
                first.disconnect();
                second.disconnect();
            }
        });
    });

    await describe('WebSocket certificate check', async () => {
        await it('does not resume the TLS session of a connection that accepted anything', async () => {
            // s_server answers the upgrade with a page. What counts is how far a connection gets: to that page,
            // or only to the certificate.
            const failure = (url: string, options?: { rejectUnauthorized: boolean }) =>
                new Promise<string>((resolve) => {
                    const ws = new WebSocket(url, [], options);
                    ws.addEventListener('error', (event) => resolve(String((event as { message?: string }).message)));
                });
            const { port, stop } = startTicketServer(SELF_SIGNED_CERT_AND_KEY);
            try {
                const url = `wss://127.0.0.1:${await port}/`;
                const refused = await failure(url);
                expect(await failure(url, { rejectUnauthorized: false })).not.toBe(refused);
                expect(await failure(url)).toBe(refused);
            } finally {
                stop();
            }
        });
    });

    // --- Module exports ---
    await describe('WebSocket module exports', async () => {
        await it('should export WebSocket class', async () => {
            expect(typeof WebSocket).toBe('function');
        });

        await it('should export MessageEvent class', async () => {
            expect(typeof MessageEvent).toBe('function');
        });

        await it('should export CloseEvent class', async () => {
            expect(typeof CloseEvent).toBe('function');
        });
    });
};
