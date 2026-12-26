import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { Channel } from './channel.js';
import type { RequestHandler } from './channel.js';
import { OP_TEXT, encodeFrame } from './frames.js';
import { accepted } from './websocket.spec.js';
import type { StuckSocket } from './websocket.spec.js';

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

const wire = (frame: object): Buffer => encodeFrame(OP_TEXT, Buffer.from(JSON.stringify(frame)), true);

async function open(handler: RequestHandler): Promise<{ socket: StuckSocket; channel: Channel; reasons: string[] }> {
    const { socket, ws } = await accepted();
    const device = {
        id: 'AAAA',
        name: 'Phone',
        fingerprint: '00',
        publicKey: '',
        rights: [],
        addedAt: 0,
        addresses: [],
    };
    const channel = new Channel(ws, device, false, '00');
    channel.handler = handler;
    const reasons: string[] = [];
    channel.on('close', (reason: string) => reasons.push(reason));
    return { socket, channel, reasons };
}

export default async () => {
    await describe('Channel to a device that does not read', async () => {
        await it('keeps one pong waiting, and then answers the latest ping', async () => {
            const { socket, channel } = await open(() => undefined);
            socket.isStuck = true;
            for (let n = 1; n <= 500; n++) socket.push(wire({ t: 'ping', n }));
            await tick(50);
            socket.release();
            await tick();
            expect(socket.frames).toStrictEqual([`${OP_TEXT} {"t":"pong","n":1}`, `${OP_TEXT} {"t":"pong","n":500}`]);
            channel.close();
        });

        await it('ends when the answers pile up, and not while they are read', async () => {
            const answer = 'x'.repeat(1_000_000);
            const { socket, channel, reasons } = await open(() => answer);
            const ask = async (count: number): Promise<void> => {
                for (let id = 1; id <= count; id++) socket.push(wire({ t: 'req', id, m: 'big' }));
                await tick(100);
            };
            for (let i = 0; i < 4; i++) await ask(20);
            expect(channel.isOpen).toBe(true);
            socket.isStuck = true;
            await ask(20);
            expect(channel.isOpen).toBe(true);
            await ask(20);
            expect(reasons).toStrictEqual(['overloaded']);
            expect(socket.writableLength < 34 * 1024 * 1024).toBe(true);
            socket.destroy();
        });

        await it('ends when very many small requests wait for their answer', async () => {
            let running = 0;
            const { socket, reasons } = await open(() => {
                running++;
                return new Promise(() => undefined);
            });
            const thousand = Buffer.concat(Array.from({ length: 1000 }, (_, id) => wire({ t: 'req', id, m: 'wait' })));
            for (let i = 0; i < 40; i++) socket.push(thousand);
            await tick(100);
            expect(reasons).toStrictEqual(['overloaded']);
            expect(running < 33_000).toBe(true);
            socket.destroy();
        });

        await it('ends when the events it is sent pile up', async () => {
            const { socket, channel, reasons } = await open(() => undefined);
            socket.isStuck = true;
            for (let i = 0; i < 40; i++) channel.publish('news', 'x'.repeat(1_000_000));
            expect(reasons).toStrictEqual(['overloaded']);
            socket.destroy();
        });

        await it('starts one timer however often it hears that the other side is done', async () => {
            const { socket, channel } = await open(() => undefined);
            const { setTimeout: original } = globalThis;
            let grace = 0;
            globalThis.setTimeout = ((run: () => void, ms?: number) => {
                if (ms === 5000) grace++;
                return original(run, ms);
            }) as typeof setTimeout;
            try {
                for (let i = 0; i < 50; i++) socket.push(wire({ t: 'drained' }));
                await tick(50);
            } finally {
                globalThis.setTimeout = original;
            }
            expect(grace).toBe(1);
            channel.close();
        });
    });
};
