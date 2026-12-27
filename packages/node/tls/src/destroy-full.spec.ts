// `destroy()` while the other side no longer reads, as when a phone leaves the network in the middle
// of a transfer. Node drops the connection at once. On GJS the close waited for room to send a last
// alert, and with it the whole program: over a Duplex for ever, as nothing else could make that room.

import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { once } from 'node:events';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { Duplex } from 'node:stream';
import tls from 'node:tls';
import type { TLSSocket } from 'node:tls';
import { CERT_PEM, KEY_PEM } from './given-socket.spec.js';

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Bytes to and from `socket`, until `isStalled`: then nothing more leaves. */
class Line extends Duplex {
    isStalled = false;

    constructor(private readonly socket: net.Socket) {
        super();
        socket.on('data', (chunk) => this.push(chunk));
        socket.on('end', () => this.push(null));
        socket.on('error', () => undefined);
    }

    override _read(): void {}

    override _write(chunk: Buffer, _encoding: string, done: (error?: Error | null) => void): void {
        if (!this.isStalled) this.socket.write(chunk, done);
    }

    override _destroy(error: Error | null, done: (error?: Error | null) => void): void {
        this.socket.destroy();
        done(error);
    }
}

/** A client whose writes no longer get through: more than any buffer takes, in pieces of `size`. */
async function stalledClient(isOverLine: boolean, size: number) {
    const server = tls.createServer({ cert: CERT_PEM, key: KEY_PEM });
    const accepted: TLSSocket[] = [];
    server.on('secureConnection', (socket) => {
        socket.on('error', () => undefined);
        accepted.push(socket.pause());
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const raw = net.connect((server.address() as AddressInfo).port, '127.0.0.1');
    await once(raw, 'connect');
    const line = isOverLine ? new Line(raw) : undefined;
    const client = tls.connect({ socket: line ?? raw, rejectUnauthorized: false });
    client.on('error', () => undefined);
    await once(client, 'secureConnect');
    if (line) line.isStalled = true;
    let waiting = Math.ceil((32 * 1024 * 1024) / size);
    for (let i = waiting; i > 0; i--) client.write(Buffer.alloc(size), (error) => error ?? waiting--);
    await pause(500);
    return {
        client,
        waiting: () => waiting,
        stop: async () => {
            for (const socket of accepted) socket.destroy();
            await new Promise<void>((resolve) => server.close(() => resolve()));
        },
    };
}

export default async () => {
    await describe('tls: destroy() with a full send buffer', async () => {
        // A TLS record takes 16 KiB. Written in smaller pieces, the last one stops in the middle.
        for (const [isOverLine, size] of [
            [false, 5000],
            [false, 1024 * 1024],
            [true, 5000],
        ] as const)
            await it(`closes at once over ${isOverLine ? 'a Duplex' : 'a socket'}, ${size} bytes a time`, async () => {
                const { client, waiting, stop } = await stalledClient(isOverLine, size);
                try {
                    expect(waiting() > 0).toBe(true);
                    let hasClosed = false;
                    client.once('close', () => (hasClosed = true));
                    const start = Date.now();
                    client.destroy();
                    while (!hasClosed && Date.now() - start < 2000) await pause(10);
                    expect(hasClosed).toBe(true);
                    expect(Date.now() - start < 1000).toBe(true);
                } finally {
                    await stop();
                }
            });

        await it('still ends the other side cleanly when there is room', async () => {
            const server = tls.createServer({ cert: CERT_PEM, key: KEY_PEM });
            const heard: string[] = [];
            const closed = new Promise<void>((resolve) =>
                server.on('secureConnection', (socket) => {
                    socket.on('error', (error) => heard.push(error.message));
                    socket.on('end', () => heard.push('end'));
                    socket.on('close', () => resolve());
                    socket.resume();
                }),
            );
            server.listen(0, '127.0.0.1');
            await once(server, 'listening');
            const { port } = server.address() as AddressInfo;
            const client = tls.connect({ port, host: '127.0.0.1', rejectUnauthorized: false });
            await once(client, 'secureConnect');
            await new Promise<void>((resolve) => client.write('all of it', () => resolve()));
            client.destroy();
            await closed;
            expect(heard).toStrictEqual(['end']);
            await new Promise<void>((resolve) => server.close(() => resolve()));
        });
    });
};
