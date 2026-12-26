// What a Readable hands on for a pushed string, and what `encoding` / `setEncoding` make of bytes.
// Reference: refs/node/lib/internal/streams/readable.js (readableAddChunkPushByteMode, setEncoding).

import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { Readable, Transform } from 'node:stream';
import type { ReadableOptions } from 'node:stream';

const source = (options: ReadableOptions = {}): Readable => new Readable({ read() {}, ...options });

/** Everything a flowing stream emits until its end. */
async function flowed(readable: Readable): Promise<unknown[]> {
    const chunks: unknown[] = [];
    readable.on('data', (chunk: unknown) => chunks.push(chunk));
    await new Promise((resolve) => readable.on('end', resolve));
    return chunks;
}

const EURO = Buffer.from('€');

export default async () => {
    await describe('Readable: pushed strings', async () => {
        await it('arrive as a Buffer', async () => {
            const readable = source();
            readable.push('héllo');
            expect(readable.readableLength).toBe(6);
            readable.push(null);
            const [chunk] = await flowed(readable);
            expect(Buffer.isBuffer(chunk)).toBe(true);
            expect(String(chunk)).toBe('héllo');
        });

        await it('are read in the encoding given with them', async () => {
            const readable = source();
            readable.push('6869', 'hex');
            expect(String(readable.read())).toBe('hi');
        });

        await it('arrive as a Buffer from a Transform and after unshift', async () => {
            const upper = new Transform({
                transform: (chunk, _encoding, callback) => callback(null, String(chunk).toUpperCase()),
            });
            upper.end('abc');
            const [chunk] = await flowed(upper);
            expect(Buffer.isBuffer(chunk)).toBe(true);
            expect(String(chunk)).toBe('ABC');

            const readable = source();
            readable.push('b');
            readable.unshift('a');
            // Node 26 reads one chunk at a time where Node 24 joins them.
            const read: unknown[] = [];
            for (let next: unknown = readable.read(); next !== null; next = readable.read()) read.push(next);
            expect(read.every((part) => Buffer.isBuffer(part))).toBe(true);
            expect(read.join('')).toBe('ab');
        });

        await it('stay strings in objectMode', async () => {
            const readable = source({ objectMode: true });
            readable.push('text');
            readable.push('');
            readable.push(null);
            expect(await flowed(readable)).toStrictEqual(['text', '']);
        });

        await it('are no data when empty', async () => {
            const readable = source();
            readable.push('');
            readable.push(Buffer.alloc(0));
            readable.push('a');
            readable.push(null);
            expect((await flowed(readable)).map(String)).toStrictEqual(['a']);
        });

        await it('a pushed Uint8Array arrives as a Buffer', async () => {
            const readable = source();
            readable.push(new Uint8Array([1, 104, 105]).subarray(1));
            const chunk: unknown = readable.read();
            expect(Buffer.isBuffer(chunk)).toBe(true);
            expect(String(chunk)).toBe('hi');
        });
    });

    await describe('Readable: encoding', async () => {
        await it('turns bytes into strings and takes strings as they are', async () => {
            const readable = source({ encoding: 'utf8' });
            readable.push(Buffer.from('bytes'));
            readable.push('text');
            readable.push('6869', 'hex');
            readable.push(null);
            expect(await flowed(readable)).toStrictEqual(['bytes', 'text', 'hi']);
        });

        await it('joins a character that is split over chunks', async () => {
            const readable = source();
            readable.setEncoding('utf8');
            for (const byte of EURO) readable.push(Buffer.from([byte]));
            readable.push(null);
            expect(await flowed(readable)).toStrictEqual(['€']);
        });

        await it('joins it for a consumer that reads itself, and for one that iterates', async () => {
            const reading = source({ encoding: 'utf8' });
            reading.push(EURO.subarray(0, 1));
            expect(reading.read()).toBeNull();
            reading.push(EURO.subarray(1));
            expect(reading.read()).toBe('€');

            const parts = [EURO.subarray(0, 2), EURO.subarray(2), null];
            const pulled = new Readable({
                encoding: 'utf8',
                read() {
                    setTimeout(() => this.push(parts.shift() ?? null), 1);
                },
            });
            const chunks: unknown[] = [];
            for await (const chunk of pulled) chunks.push(chunk);
            expect(chunks).toStrictEqual(['€']);
        });

        await it('marks a character that never became whole', async () => {
            const readable = source({ encoding: 'utf8' });
            readable.push(Buffer.concat([Buffer.from('a'), EURO.subarray(0, 2)]));
            readable.push(null);
            expect((await flowed(readable)).join('')).toBe('a\ufffd');
        });

        await it('hands on what is left at the end to a stream that already flows', async () => {
            const readable = source({ encoding: 'base64' });
            const ended = flowed(readable);
            readable.push(Buffer.from('hell'));
            await new Promise((resolve) => setTimeout(resolve, 5));
            readable.push(null);
            expect((await ended).join('')).toBe('aGVsbA==');
        });

        await it('setEncoding converts what is already buffered', async () => {
            const readable = source();
            readable.push(EURO.subarray(0, 1));
            readable.push(EURO.subarray(1));
            expect(readable.readableLength).toBe(3);
            readable.setEncoding('UTF-8' as BufferEncoding);
            expect(readable.readableEncoding).toBe('utf8');
            expect(readable.readableLength).toBe(1);
            expect(readable.read()).toBe('€');
        });

        await it('reads a number of characters over several chunks', async () => {
            const readable = source({ encoding: 'utf8' });
            readable.push('ab');
            readable.push('cd');
            expect(readable.read(3)).toBe('abc');
            expect(readable.read(1)).toBe('d');
        });

        await it('shows in the state that libraries look at', async () => {
            const readable = source();
            const { _readableState: state } = readable as unknown as {
                _readableState: { encoding: unknown; decoder: unknown };
            };
            expect(state.encoding).toBeNull();
            expect(state.decoder).toBeNull();
            readable.setEncoding('latin1');
            expect(state.encoding).toBe('latin1');
            expect(typeof state.decoder).toBe('object');
        });

        await it('refuses an encoding that does not exist', async () => {
            let code: unknown;
            try {
                source().setEncoding('no-such' as BufferEncoding);
            } catch (error) {
                code = (error as { code?: unknown }).code;
            }
            expect(code).toBe('ERR_UNKNOWN_ENCODING');
        });
    });
};
