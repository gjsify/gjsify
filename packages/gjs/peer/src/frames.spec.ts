import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { FrameError, FrameParser, MAX_MESSAGE_BYTES, OP_TEXT, encodeFrame } from './frames.js';

const text = (s: string) => Buffer.from(s);

function rejects(fn: () => unknown): number | undefined {
    try {
        fn();
    } catch (error) {
        return error instanceof FrameError ? error.code : -1;
    }
    return undefined;
}

export default async () => {
    await describe('websocket frames', async () => {
        await it('round-trips masked and unmasked frames of every length class', async () => {
            for (const size of [0, 5, 125, 126, 65535, 65536, 200_000]) {
                const payload = Buffer.alloc(size, 0x61);
                const masked = new FrameParser(true).push(encodeFrame(OP_TEXT, payload, true));
                const plain = new FrameParser(false).push(encodeFrame(OP_TEXT, payload, false));
                expect(masked.length).toBe(1);
                expect(plain.length).toBe(1);
                expect(masked[0].payload.equals(payload)).toBe(true);
                expect(plain[0].payload.equals(payload)).toBe(true);
            }
        });

        await it('reads a frame delivered byte by byte and two frames in one chunk', async () => {
            const parser = new FrameParser(false);
            const wire = Buffer.concat([
                encodeFrame(OP_TEXT, text('one'), false),
                encodeFrame(OP_TEXT, text('two'), false),
            ]);
            const seen: string[] = [];
            for (const byte of wire) for (const m of parser.push(Buffer.from([byte]))) seen.push(m.payload.toString());
            expect(seen).toStrictEqual(['one', 'two']);
            const both = new FrameParser(false).push(wire);
            expect(both.length).toBe(2);
        });

        await it('joins fragmented messages', async () => {
            const first = encodeFrame(OP_TEXT, text('he'), false);
            first[0] &= 0x7f; // clear FIN
            const last = encodeFrame(0x0, text('llo'), false);
            const out = new FrameParser(false).push(Buffer.concat([first, last]));
            expect(out.length).toBe(1);
            expect(out[0].payload.toString()).toBe('hello');
        });

        await it('joins any number of fragments without keeping an object for each', async () => {
            const fragment = (opcode: number, payload: string, isLast = false): Buffer => {
                const frame = encodeFrame(opcode, text(payload), false);
                if (!isLast) frame[0] &= 0x7f;
                return frame;
            };
            // Joined as they come, no list of buffers is ever longer than what is there and what is new.
            const concat = Buffer.concat;
            let longest = 0;
            Buffer.concat = ((list: Uint8Array[], length?: number) => {
                longest = Math.max(longest, list.length);
                return concat(list, length);
            }) as typeof Buffer.concat;
            try {
                const parser = new FrameParser(false, 1000);
                parser.push(fragment(OP_TEXT, ''));
                for (let i = 0; i < 2000; i++) parser.push(fragment(0x0, i % 2 ? 'x' : ''));
                expect(parser.push(encodeFrame(0x9, text('between'), false)).length).toBe(1);
                const [message, ...others] = parser.push(fragment(0x0, '', true));
                expect(others.length).toBe(0);
                expect(message.opcode).toBe(OP_TEXT);
                expect(message.payload.toString()).toBe('x'.repeat(1000));
                expect(longest <= 2).toBe(true);
                // The next message starts anew, and the limit counts all fragments of one.
                parser.push(fragment(OP_TEXT, 'y'.repeat(999)));
                expect(rejects(() => parser.push(fragment(0x0, 'yy', true)))).toBe(1009);
            } finally {
                Buffer.concat = concat;
            }
        });

        await it('drops everything after a malformed frame', async () => {
            const parser = new FrameParser(false);
            expect(rejects(() => parser.push(Buffer.from([0xff, 0xff])))).toBe(1002);
            expect(rejects(() => parser.push(Buffer.alloc(100, 0xff)))).toBe(undefined);
            expect(parser.push(encodeFrame(OP_TEXT, text('valid'), false)).length).toBe(0);
        });

        await it('refuses a payload over 1 MiB before buffering it', async () => {
            const header = Buffer.from([0x81, 127, 0, 0, 0, 0, 0, 0x10, 0x00, 0x01]); // 1 MiB + 1
            expect(rejects(() => new FrameParser(false).push(header))).toBe(1009);
            const exact = encodeFrame(OP_TEXT, Buffer.alloc(MAX_MESSAGE_BYTES), false);
            expect(new FrameParser(false).push(exact).length).toBe(1);
        });

        await it('enforces the masking rule of the role', async () => {
            expect(rejects(() => new FrameParser(true).push(encodeFrame(OP_TEXT, text('x'), false)))).toBe(1002);
            expect(rejects(() => new FrameParser(false).push(encodeFrame(OP_TEXT, text('x'), true)))).toBe(1002);
        });

        await it('refuses reserved bits and a fragmented control frame', async () => {
            const rsv = encodeFrame(OP_TEXT, text('x'), false);
            rsv[0] |= 0x40;
            expect(rejects(() => new FrameParser(false).push(rsv))).toBe(1002);
            const ping = encodeFrame(0x9, text('x'), false);
            ping[0] &= 0x7f;
            expect(rejects(() => new FrameParser(false).push(ping))).toBe(1002);
        });
    });
};
