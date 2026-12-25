// When a Duplex closes itself: only behind both of its sides, and then as destroyed.
// Reference: Node.js lib/internal/streams/readable.js (endReadableNT), writable.js (finish)

import { describe, it, expect } from '@gjsify/unit';
import { Duplex } from 'node:stream';
import type { DuplexOptions } from 'node:stream';

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

function recorded(options: DuplexOptions = {}): { duplex: Duplex; events: string[] } {
    const duplex = new Duplex({ read() {}, write: (_chunk, _encoding, callback) => callback(), ...options });
    const events: string[] = [];
    for (const event of ['end', 'finish', 'close']) {
        duplex.on(event, () => events.push(duplex.destroyed ? `${event} destroyed` : event));
    }
    return { duplex, events };
}

export default async () => {
    await describe('Duplex closing itself', async () => {
        await it('stays open for writing behind the end of its readable side', async () => {
            const { duplex, events } = recorded();
            duplex.resume();
            duplex.push(null);
            await settle();
            expect(events).toStrictEqual(['end']);
            expect(duplex.destroyed).toBe(false);
            duplex.end('late');
            await settle();
            expect(events).toStrictEqual(['end', 'finish', 'close destroyed']);
        });

        await it('stays open for reading behind the end of its writable side', async () => {
            const { duplex, events } = recorded();
            duplex.end();
            await settle();
            expect(events).toStrictEqual(['finish']);
            duplex.resume();
            duplex.push(null);
            await settle();
            expect(events).toStrictEqual(['finish', 'end', 'close destroyed']);
        });

        await it('releases what it holds, once', async () => {
            let released = 0;
            const { duplex, events } = recorded({
                destroy(error, callback) {
                    released++;
                    callback(error);
                },
            });
            duplex.resume();
            duplex.push(null);
            duplex.end();
            await settle();
            duplex.destroy();
            await settle();
            expect(released).toBe(1);
            expect(events.filter((event) => event.startsWith('close')).length).toBe(1);
        });

        await it('ends both sides together without allowHalfOpen', async () => {
            const { duplex, events } = recorded({ allowHalfOpen: false });
            duplex.resume();
            duplex.push(null);
            await settle();
            expect(events).toStrictEqual(['end', 'finish', 'close destroyed']);
        });

        await it('leaves closing to its owner without autoDestroy', async () => {
            const { duplex, events } = recorded({ autoDestroy: false });
            duplex.resume();
            duplex.push(null);
            duplex.end();
            await settle();
            expect(events.includes('close')).toBe(false);
            expect(duplex.destroyed).toBe(false);
        });
    });
};
