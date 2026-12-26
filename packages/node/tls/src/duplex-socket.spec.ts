// TLS over a Duplex that is no net.Socket. Node's contract, there via lib/internal/js_stream_socket.js;
// here `@gjsify/tls` bridges the Duplex to a private socket pair.

import { describe, it, expect } from '@gjsify/unit';
import tls from 'node:tls';
import { Buffer } from 'node:buffer';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { Duplex } from 'node:stream';
import type { TLSSocket } from 'node:tls';
import { CERT_PEM, KEY_PEM } from './given-socket.spec.js';

const TIMEOUT_MS = 20_000;

/** One end of an in-memory pipe that holds a chunk back until the other end asks for more. */
class PipeEnd extends Duplex {
    other!: PipeEnd;
    bytesCarried = 0;
    #release: (() => void) | undefined;
    #hasEndedOther = false;

    override _read(): void {
        const release = this.#release;
        this.#release = undefined;
        release?.();
    }

    override _write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void): void {
        this.bytesCarried += chunk.length;
        // Never in the same tick: a real transport does not answer before `write` returns.
        setImmediate(() => {
            if (this.other.destroyed) return callback();
            if (this.other.push(Buffer.from(chunk))) callback();
            else this.other.#release = callback;
        });
    }

    override _final(callback: () => void): void {
        setImmediate(() => {
            this.#endOther();
            callback();
        });
    }

    override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
        this.#endOther();
        callback(error);
    }

    #endOther(): void {
        if (this.#hasEndedOther || this.other.destroyed) return;
        this.#hasEndedOther = true;
        this.other.push(null);
    }
}

function pipe(): [PipeEnd, PipeEnd] {
    const ends: [PipeEnd, PipeEnd] = [new PipeEnd(), new PipeEnd()];
    ends[0].other = ends[1];
    ends[1].other = ends[0];
    return ends;
}

const credentials = { key: KEY_PEM, cert: CERT_PEM, rejectUnauthorized: false };

async function connectOver(near: Duplex, far: Duplex): Promise<{ client: TLSSocket; server: TLSSocket }> {
    const server = new tls.TLSSocket(far, { isServer: true, requestCert: true, ...credentials });
    const client = tls.connect({ socket: near, ...credentials });
    for (const socket of [client, server]) socket.on('error', () => undefined);
    await Promise.all([once(client, 'secureConnect'), once(server, 'secure')]);
    return { client, server };
}

/**
 * `socket` learned that the line is gone. Not `once()`, which rejects on 'error': GnuTLS calls a
 * line cut without close_notify an error, over TCP too, where Node only ends.
 */
const over = (socket: Duplex) =>
    new Promise<void>((resolve) => {
        for (const event of ['end', 'close']) socket.once(event, () => resolve());
    });

/** SHA-256 and length of everything until 'end'. */
async function digest(socket: Duplex): Promise<string> {
    const hash = createHash('sha256');
    let bytes = 0;
    socket.on('data', (chunk: Buffer) => {
        bytes += chunk.length;
        hash.update(chunk);
    });
    await once(socket, 'end');
    return `${bytes} ${hash.digest('hex')}`;
}

const digestOf = (data: Buffer): string => `${data.length} ${createHash('sha256').update(data).digest('hex')}`;

export default async () => {
    await describe('tls over a Duplex', async () => {
        await it(
            'shakes hands in both roles and shows each side the other certificate',
            async () => {
                const { client, server } = await connectOver(...pipe());
                expect(client.getPeerCertificate().subject.CN).toBe('localhost');
                expect(server.getPeerCertificate().subject.CN).toBe('localhost');
                server.once('data', (chunk: Buffer) => server.write(`echo:${chunk.toString()}`));
                client.write('hello');
                const [answer] = (await once(client, 'data')) as [Buffer];
                expect(answer.toString()).toBe('echo:hello');
                client.destroy();
                server.destroy();
            },
            TIMEOUT_MS,
        );

        await it(
            'carries megabytes both ways at once, whole up to the last byte before end()',
            async () => {
                const { client, server } = await connectOver(...pipe());
                const up = randomBytes(3 * 1024 * 1024 + 7);
                const down = randomBytes(2 * 1024 * 1024 + 3);
                const received = Promise.all([digest(server), digest(client)]);
                client.end(up);
                server.end(down);
                expect(await received).toStrictEqual([digestOf(up), digestOf(down)]);
            },
            TIMEOUT_MS,
        );

        await it(
            'takes over bytes the Duplex buffered before TLS was attached',
            async () => {
                const [near, far] = pipe();
                const client = tls.connect({ socket: near, ...credentials });
                client.on('error', () => undefined);
                // The ClientHello waits in `far` while nobody reads it.
                await new Promise((resolve) => setTimeout(resolve, 100));
                expect(near.bytesCarried > 0).toBe(true);
                const server = new tls.TLSSocket(far, { isServer: true, ...credentials });
                server.on('error', () => undefined);
                await once(client, 'secureConnect');
                client.destroy();
                server.destroy();
            },
            TIMEOUT_MS,
        );

        await it(
            'a destroyed socket destroys its Duplex and ends the other side',
            async () => {
                const [near, far] = pipe();
                const { client, server } = await connectOver(near, far);
                const ended = Promise.all([over(server), once(near, 'close')]);
                server.resume();
                client.destroy();
                await ended;
                expect(near.destroyed).toBe(true);
                server.destroy();
            },
            TIMEOUT_MS,
        );

        await it(
            'closes when the Duplex is destroyed under it',
            async () => {
                const [near, far] = pipe();
                const { client, server } = await connectOver(near, far);
                const closed = new Promise<void>((resolve) => client.once('close', () => resolve()));
                client.resume();
                near.destroy();
                await closed;
                expect(client.destroyed).toBe(true);
                server.destroy();
            },
            TIMEOUT_MS,
        );

        await it(
            'reports an error of the Duplex as its own',
            async () => {
                const [near, far] = pipe();
                const { client, server } = await connectOver(near, far);
                const failed = once(client, 'error');
                near.destroy(new Error('the line broke'));
                const [error] = (await failed) as [Error];
                expect(error.message).toBe('the line broke');
                server.destroy();
            },
            TIMEOUT_MS,
        );
    });
};
