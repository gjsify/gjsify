import { describe, expect, it } from '@gjsify/unit';
import { readSources } from './eds/read-sources.js';

/** A connect that settles only when the test says so, to observe what runs at the same time. */
function gate() {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => (open = resolve));
    return { opened, open };
}

export default async () => {
    await describe('EDS readSources', async () => {
        await it('connects to every source before any connect settles', async () => {
            const sources = ['a', 'b', 'c'];
            const gates = sources.map(() => gate());
            let started = 0;
            const done = readSources(
                sources,
                async (s) => {
                    started++;
                    await gates[sources.indexOf(s)].opened;
                    return s;
                },
                async (client) => [client],
            );
            // Sequential connects would have started one; the slowest source must not queue the rest.
            await Promise.resolve();
            expect(started).toBe(3);
            for (const g of gates.reverse()) g.open();
            expect((await done).items).toStrictEqual(['a', 'b', 'c']);
        });

        await it('keeps source order when the sources answer out of order', async () => {
            const gates = [gate(), gate()];
            const done = readSources(
                [0, 1],
                async (i) => {
                    await gates[i].opened;
                    return i;
                },
                async (i) => [`item${i}`],
            );
            gates[1].open();
            gates[0].open();
            expect((await done).items).toStrictEqual(['item0', 'item1']);
        });

        await it('skips a source that fails to connect and reports the last such error', async () => {
            const result = await readSources(
                ['ok', 'down1', 'down2'],
                async (s) => {
                    if (s.startsWith('down')) throw new Error(s);
                    return s;
                },
                async (s) => [s],
            );
            expect(result.items).toStrictEqual(['ok']);
            expect(result.opened).toBe(1);
            expect((result.lastError as Error).message).toBe('down2');
        });

        await it('rejects when a connected source fails to read', async () => {
            let message = '';
            try {
                await readSources(
                    ['a', 'b'],
                    async (s) => s,
                    async (s) => {
                        if (s === 'b') throw new Error('read b');
                        return [s];
                    },
                );
            } catch (err) {
                message = (err as Error).message;
            }
            expect(message).toBe('read b');
        });
    });
};
