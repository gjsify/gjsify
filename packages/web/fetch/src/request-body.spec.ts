// Request bodies of every kind against a real local server — original regression tests.
//
// Regression: only a string or buffer body was handed to libsoup. A Blob, a FormData or a stream
// went out as an EMPTY request, with the Content-Length and boundary of the body that was missing,
// so an upload looked sent and the server answered 400. Runs on Node too: undici is the reference.

import { describe, it, expect, on } from '@gjsify/unit';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';

interface Seen {
    type: string;
    length?: string;
    body: Buffer;
}

/** `/<status>` redirects to `/ok`, everything else answers `ok`. */
async function withServer(run: (base: string, seen: Seen[]) => Promise<void>): Promise<void> {
    const seen: Seen[] = [];
    const server: Server = createServer((req, res) => {
        const chunks: Buffer[] = [];
        // A client that gives up in the middle of its upload is part of the tests.
        req.on('error', () => {});
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
            seen.push({
                type: req.headers['content-type'] ?? '',
                length: req.headers['content-length'],
                body: Buffer.concat(chunks),
            });
            const status = Number(req.url?.slice(1)) || 200;
            res.writeHead(status, { 'Content-Type': 'text/plain', ...(status === 200 ? {} : { Location: '/ok' }) });
            res.end('ok');
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    try {
        await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen);
    } finally {
        server.closeAllConnections?.();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
}

/** Every byte value, so that a detour through text shows. */
const bytes = (size: number): Uint8Array<ArrayBuffer> => Uint8Array.from({ length: size }, (_, i) => i % 256);

const streamOf = (data: Uint8Array<ArrayBuffer>, chunk = 10_000): ReadableStream<Uint8Array> => {
    let at = 0;
    return new ReadableStream({
        pull(controller) {
            if (at >= data.length) return controller.close();
            controller.enqueue(data.slice(at, at + chunk));
            at += chunk;
        },
    });
};

const post = (body: unknown, more: Record<string, unknown> = {}): RequestInit =>
    ({ method: 'POST', body, headers: { Connection: 'close' }, ...more }) as RequestInit;

const streamed = { duplex: 'half' };

/** `true` when it rejected in time; a hang counts as `false`. */
const rejects = (sent: Promise<unknown>): Promise<boolean> =>
    Promise.race([
        sent.then(
            () => false,
            () => true,
        ),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3000)),
    ]);

const form = (): FormData => {
    const data = new FormData();
    data.append('description', 'a cat, größer');
    data.append('file', new Blob([bytes(70_000)], { type: 'image/png' }), 'cat.png');
    return data;
};

const expectForm = ({ type, length, body }: Seen): void => {
    const boundary = type.split('boundary=')[1];
    expect(type.startsWith('multipart/form-data; boundary=')).toBe(true);
    expect(Number(length)).toBe(body.length);
    const text = body.toString('utf8');
    expect(text.startsWith(`--${boundary}`)).toBe(true);
    expect(text.trimEnd().endsWith(`--${boundary}--`)).toBe(true);
    expect(text.includes('a cat, größer')).toBe(true);
    expect(text.includes('filename="cat.png"')).toBe(true);
    expect(body.includes(Buffer.from(bytes(70_000)))).toBe(true);
};

export default async () => {
    await describe('fetch — request bodies', async () => {
        await it('sends a Blob with its type', async () => {
            await withServer(async (base, seen) => {
                await (await fetch(`${base}/ok`, post(new Blob([bytes(70_000)], { type: 'image/png' })))).text();
                expect(seen[0].type).toBe('image/png');
                expect(seen[0].body.equals(Buffer.from(bytes(70_000)))).toBe(true);
            });
        });

        await it('sends a FormData with a file', async () => {
            await withServer(async (base, seen) => {
                await (await fetch(`${base}/ok`, post(form()))).text();
                expectForm(seen[0]);
            });
        });

        await it('sends a FormData held by a Request', async () => {
            await withServer(async (base, seen) => {
                await (await fetch(new Request(`${base}/ok`, post(form())))).text();
                expectForm(seen[0]);
            });
        });

        await it('sends a ReadableStream', async () => {
            await withServer(async (base, seen) => {
                await (await fetch(`${base}/ok`, post(streamOf(bytes(200_000)), streamed))).text();
                expect(seen[0].type).toBe('');
                expect(seen[0].body.equals(Buffer.from(bytes(200_000)))).toBe(true);
            });
        });

        await it('sends a ReadableStream held by a Request', async () => {
            await withServer(async (base, seen) => {
                const request = new Request(`${base}/ok`, post(streamOf(bytes(200_000)), streamed));
                expect(await rejects(fetch(request).then((res) => res.text()))).toBe(false);
                expect(seen.length).toBe(1);
                expect(seen[0]?.body.equals(Buffer.from(bytes(200_000)))).toBe(true);
            });
        });

        await it('sends a Node.js Readable', async () => {
            await withServer(async (base, seen) => {
                const body = Readable.from([Buffer.from('one '), Buffer.from('two')]);
                await (await fetch(`${base}/ok`, post(body, streamed))).text();
                expect(seen[0].body.toString()).toBe('one two');
            });
        });

        await it('repeats a FormData after a 307', async () => {
            await withServer(async (base, seen) => {
                await (await fetch(`${base}/307`, post(form()))).text();
                expect(seen.length).toBe(2);
                expect(seen[1].body.includes(Buffer.from(bytes(70_000)))).toBe(true);
                // undici writes a new boundary into the repeated body and keeps the old one in the header.
                await on('Gjs', async () => expectForm(seen[1]));
            });
        });

        await it('rejects a 307 for a stream, which cannot be read again', async () => {
            await withServer(async (base, seen) => {
                expect(await rejects(fetch(`${base}/307`, post(streamOf(bytes(100)), streamed)))).toBe(true);
                expect(seen.length).toBe(1);
            });
        });

        await it('rejects when the stream fails', async () => {
            await withServer(async (base, seen) => {
                const body = new ReadableStream({
                    pull(controller) {
                        controller.error(new Error('disk gone'));
                    },
                });
                expect(await rejects(fetch(`${base}/ok`, post(body, streamed)))).toBe(true);
                expect(seen.length).toBe(0);
            });
        });

        await it('gives up a stalled upload when it is aborted', async () => {
            await withServer(async (base, seen) => {
                const abort = new AbortController();
                const body = new ReadableStream({
                    start(controller) {
                        controller.enqueue(bytes(10));
                    },
                });
                const sent = fetch(`${base}/ok`, post(body, { ...streamed, signal: abort.signal }));
                setTimeout(() => abort.abort(), 50);
                expect(await rejects(sent)).toBe(true);
                expect(seen.length).toBe(0);
            });
        });
    });
};
