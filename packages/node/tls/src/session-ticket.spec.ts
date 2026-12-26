// SPDX-License-Identifier: MIT
// Regression: under TLS 1.3 the server sends its session tickets after the handshake, and the
// client asked GnuTLS for the session right before 'secureConnect'. GnuTLS waits for a ticket
// there, for as long as the handshake took, and the main loop stood still meanwhile.

import { describe, it, expect } from '@gjsify/unit';
import tls from 'node:tls';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Buffer } from 'node:buffer';

// Self-signed, CN=localhost, SAN DNS:localhost + IP:127.0.0.1 (same fixture as starttls-server.spec.ts).
const CERT_PEM = `-----BEGIN CERTIFICATE-----
MIIDJzCCAg+gAwIBAgIUclCFoWAc7RK7XBbd87uc3bCt19UwDQYJKoZIhvcNAQEL
BQAwFDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MDkyNTE2NDU0NloYDzIxMjYw
OTAxMTY0NTQ2WjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwggEiMA0GCSqGSIb3DQEB
AQUAA4IBDwAwggEKAoIBAQDrXoLsjOtOT/iyjIFlVgVHyDPTSnD7+rHsORiJls50
m76mc2YguD7N8AVAVUzXbmJD2ugOv9Mnrsa9Siz08uJqZ9l9x1dgZqw0gq/r9aIq
0E3zFfe56ZbPTprgQPMlY6dd9h+ixKEkD6Sz/VBNPjykcG908R6fdSg1aliFLOHc
w/4a0/+MJCb2D0Wj1JKFaG30HzjfILK9YLdysXmuV2sNo0N1Seq/oT9K9IDrmebz
AtdRd0+YI9j1JCikGZc3uoOHnN2wrL34/c4AS9RI4tfvmLsI9b9BrJ+N0GDSc9wo
k0FwwZiESxE810wQ/O+6ORjTS0GceP47dj8XCeLNMMFjAgMBAAGjbzBtMB0GA1Ud
DgQWBBSzQ2ued8AknJj0lL6KTaF0aaP0sjAfBgNVHSMEGDAWgBSzQ2ued8AknJj0
lL6KTaF0aaP0sjAPBgNVHRMBAf8EBTADAQH/MBoGA1UdEQQTMBGCCWxvY2FsaG9z
dIcEfwAAATANBgkqhkiG9w0BAQsFAAOCAQEAqMONq4El+Mju1ZLY9fMyKnK3urpj
aDEPSkJ2VWa+Jbf+vP46CYmeaqJgSxiQRY2xARxexVgBtye/iJNk9Z/DmDKL27PA
3SyIre99ZFbRHXp9YIA5oG9xImjOs/pHdLxuZf6BUE/5IrZw7BzyPTvlRU2MS+zn
gP2byYMm2DvuwqGS0zITlTi5L1fEOGwwqrKNYs4Z+2x56r+b4xwIEBjgl2PDdpJI
gtqJdmgjz3yXtZem9PBZ1KTkBZg9wdFMmp/UjwMrF9SEMaT2Oq8YXQPD0NToBmMg
ovFq+uBSwKPB1aWLq8uZ22t1E7nv4n+G3tw7vQGG0bXXX3Ae/mxsa7BNUw==
-----END CERTIFICATE-----
`;
const KEY_PEM = `-----BEGIN PRIVATE KEY-----
MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQDrXoLsjOtOT/iy
jIFlVgVHyDPTSnD7+rHsORiJls50m76mc2YguD7N8AVAVUzXbmJD2ugOv9Mnrsa9
Siz08uJqZ9l9x1dgZqw0gq/r9aIq0E3zFfe56ZbPTprgQPMlY6dd9h+ixKEkD6Sz
/VBNPjykcG908R6fdSg1aliFLOHcw/4a0/+MJCb2D0Wj1JKFaG30HzjfILK9YLdy
sXmuV2sNo0N1Seq/oT9K9IDrmebzAtdRd0+YI9j1JCikGZc3uoOHnN2wrL34/c4A
S9RI4tfvmLsI9b9BrJ+N0GDSc9wok0FwwZiESxE810wQ/O+6ORjTS0GceP47dj8X
CeLNMMFjAgMBAAECggEADfM+a/TM5t8DN4SaZWjcIUKyx6gsMCh4roPnz2faeWYt
vkHYC20VfoaRA8d1KXjyZraCdeAADORlWnIbXgfzTCk25nyP0jfjpwJumNv92O8b
Ck2tWXMzLBBVn6BZ3kfHc2CTbsXxYxNw80tlR16+oLnFRrdv1Yr6b3K2fRY0QNhZ
M+dAylFdwNh0k3N/sKdI1WVWO+jK3W2G+cwx23DjS8W8XG1+3EqftyrEbJYn7HgC
NhDtboLKArcSqtUBmDddEbEGXW3dGgICnutGi+ncVaT+hq95ZARLYYNqte9WmjRY
AoI8w8ftG+V5SQQVH0+MgJRX49nQkAWtrohLSxB9AQKBgQD+P7Wo/IP2x8fANPHb
Wcjvqo2EAl5yaGk4z5Adylq568QIE92XyjKG4itUIugcGo2zTCIf11Iw452YCTn/
u6maQGc2IX93hdsVkFFF72BYj2LVZ0JGroZDz/8Dn7uTfRgPSw3lbB7iJ0XBcCIB
JIU5/7BpySQOU9QmN95jdN544wKBgQDs/YNkUdb5IrAsfQzoafi4N7gtCUmSG0Bc
IAhQxskgg3RS8SxPgHCWU+2EFfa32HCogivPEABOLwYiG/XcmumoEl5yTKmxOb8N
LMic28G08iXvwiBuIRwSpIX5nQAscsiqPMCv3SQx0e7JRb/KqYSbOIRLWHV9QvDU
g3l/V+V9gQKBgHDdjWIf/uD9XPI5TqhmWinyl3Hjr1OwgA1lLv/ahZ4FSHehgfxR
GU8BdeSavllDfGX8xSVHa8giMyJ77hBVmXvNXUQNaM2BUXloIHwgQK/vrxs3BJfl
/9p4qidMsHNP0+9uDRQshCU28+NkSOQi9zWBCSpczTHDCumQYZvbFKurAoGBAOBx
O6WfyFtMWdLYX4ghDJfS1U95sz53Jp3ZDGcLzGFJfborhA6LEpWcSJ5GetEkX5WH
KlxAyDlDWaimGFPkNpOhSecv6anZibG9jwTXLv3iMsF9dV83ZjHVtLhw00BFOPvY
65fidKvmKSJfN0OFBfxHKyt8TFDkO9bX6RIMOWCBAoGAAq7xKiQT5osDhoSBPrPW
gOJgz53VZ13ieimqe3njlwSR9dNzP8mnfasw9+m2mnG+PTfsfNTfcGmSPQZEy0JJ
XPbThc36pK/5uQuLxWA4fgjGrvIbY1JkIxoILV4Wj5IwYifHwkOaO2FekopeIPGe
XeP46WXXpYJLgQljoQ159Rk=
-----END PRIVATE KEY-----
`;

/** How long the proxy holds back the server's first flight; the old wait for a ticket was at least as long. */
const HANDSHAKE_DELAY_MS = 600;

interface TestServer {
    port: number;
    close(): Promise<void>;
}

function listen(server: net.Server): Promise<number> {
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port));
    });
}

/** A `node:tls` server in this process that sends no application data. */
async function startServer(): Promise<TestServer> {
    const accepted: tls.TLSSocket[] = [];
    const server = tls.createServer({ key: KEY_PEM, cert: CERT_PEM }, (conn) => {
        conn.on('error', () => {});
        accepted.push(conn);
    });
    const port = await listen(server);
    return {
        port,
        close: () => {
            for (const conn of accepted) conn.destroy();
            return new Promise((resolve) => server.close(() => resolve()));
        },
    };
}

/** Relay to `target`, holding back its first bytes so that the handshake takes long. */
async function startSlowProxy(target: number, onDelayOver: () => void): Promise<TestServer> {
    const sockets: net.Socket[] = [];
    const server = net.createServer((inbound) => {
        const outbound = net.connect(target, '127.0.0.1');
        sockets.push(inbound, outbound);
        for (const socket of [inbound, outbound]) socket.on('error', () => {});
        inbound.on('data', (chunk: Buffer) => outbound.write(chunk));
        let isDelayOver = false;
        const held: Buffer[] = [];
        outbound.on('data', (chunk: Buffer) => {
            if (isDelayOver) {
                inbound.write(chunk);
                return;
            }
            held.push(chunk);
            if (held.length > 1) return;
            setTimeout(() => {
                isDelayOver = true;
                onDelayOver();
                if (!inbound.destroyed) inbound.write(Buffer.concat(held));
            }, HANDSHAKE_DELAY_MS);
        });
    });
    const port = await listen(server);
    return {
        port,
        close: () => {
            for (const socket of sockets) socket.destroy();
            return new Promise((resolve) => server.close(() => resolve()));
        },
    };
}

/**
 * A server that issues TLS 1.3 tickets: Node's own does. GIO's never does and has no switch for
 * it, so `@gjsify/tls`, on whichever runtime, talks to `openssl s_server`.
 */
async function startTicketServer(): Promise<TestServer> {
    if (!('_getSessionAccess' in tls.TLSSocket.prototype)) return startServer();
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-tls-ticket-'));
    const cert = join(dir, 'cert.pem');
    const key = join(dir, 'key.pem');
    writeFileSync(cert, CERT_PEM);
    writeFileSync(key, KEY_PEM);
    const child = spawn('openssl', ['s_server', '-accept', '127.0.0.1:0', '-tls1_3', '-cert', cert, '-key', key]);
    const closed = new Promise<void>((resolve) => child.on('close', () => resolve()));
    const port = await new Promise<number>((resolve, reject) => {
        let output = '';
        child.on('error', reject);
        child.stdout!.on('data', (chunk: Buffer) => {
            output += chunk.toString();
            const match = /ACCEPT .*:(\d+)/.exec(output);
            if (match) resolve(Number(match[1]));
        });
    });
    return {
        port,
        close: async () => {
            child.kill('SIGKILL');
            await closed;
            rmSync(dir, { recursive: true, force: true });
        },
    };
}

function connect(port: number, session?: Buffer): tls.TLSSocket {
    return tls.connect({ host: '127.0.0.1', port, servername: 'localhost', ca: CERT_PEM, session });
}

function secured(client: tls.TLSSocket): Promise<void> {
    return new Promise((resolve, reject) => {
        client.once('secureConnect', () => resolve());
        client.once('error', reject);
    });
}

function nextSession(client: tls.TLSSocket): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        client.once('session', resolve);
        client.once('error', reject);
    });
}

export default async () => {
    await describe('tls 1.3 session tickets', async () => {
        await it('keeps the event loop running when a slow handshake completes', async () => {
            const server = await startServer();
            let longestGap = 0;
            let ticker: ReturnType<typeof setInterval> | undefined;
            // Not from the start: GIO loads the system's trust store on the first connection.
            const proxy = await startSlowProxy(server.port, () => {
                let last = Date.now();
                ticker = setInterval(() => {
                    const now = Date.now();
                    longestGap = Math.max(longestGap, now - last);
                    last = now;
                }, 10);
            });
            const client = connect(proxy.port);
            await secured(client);
            expect(client.getProtocol()).toBe('TLSv1.3');
            client.getSession();
            await new Promise<void>((resolve) => setTimeout(resolve, 50));
            clearInterval(ticker);
            client.destroy();
            await proxy.close();
            await server.close();
            expect(longestGap).toBeLessThan(HANDSHAKE_DELAY_MS / 2);
        });

        await it("emits 'session' after 'secureConnect' without any application data", async () => {
            const server = await startTicketServer();
            const client = connect(server.port);
            const events: string[] = [];
            client.once('secureConnect', () => events.push('secureConnect'));
            client.once('session', () => events.push('session'));
            const session = await nextSession(client);
            expect(events).toStrictEqual(['secureConnect', 'session']);
            expect(Buffer.isBuffer(session)).toBe(true);
            expect(session.length).toBeGreaterThan(0);
            expect(Buffer.isBuffer(client.getSession())).toBe(true);
            client.destroy();
            await server.close();
        });

        await it("resumes with the session that 'session' delivered", async () => {
            const server = await startTicketServer();
            const first = connect(server.port);
            const session = await nextSession(first);
            expect(first.isSessionReused()).toBe(false);
            first.destroy();
            const second = connect(server.port, session);
            await secured(second);
            expect(second.isSessionReused()).toBe(true);
            second.destroy();
            await server.close();
        });
    });
};
