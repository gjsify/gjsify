import { describe, expect, it, on } from '@gjsify/unit';
import GLib from '@girs/glib-2.0';

import { getAsyncContext, installAsyncContextHooks, runInAsyncContext } from './async-context.js';
import { runChunked, sliced } from './idle-work.js';
import { monotonicMs } from './main-loop.js';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Hold the thread for `ms`: a step with a cost. */
function busy(ms: number): void {
    const end = monotonicMs() + ms;
    while (monotonicMs() < end) {
        /* that is the step */
    }
}

export default async () => {
    await describe('runChunked', async () => {
        await it('finishes short work before it returns, however many steps', async () => {
            let count = 0;
            let isDone = false;
            runChunked(
                Array.from({ length: 500 }, () => () => void count++),
                () => (isDone = true),
                { budgetMs: 1000 },
            );
            expect(count).toBe(500);
            expect(isDone).toBe(true);
        });

        await it('calls done for no steps', async () => {
            let calls = 0;
            runChunked([], () => void calls++);
            expect(calls).toBe(1);
        });

        await it('ends a turn on the clock and goes on in order', async () => {
            const ran: number[] = [];
            await new Promise<void>((resolve) => {
                const steps = Array.from({ length: 12 }, (_, i) => () => {
                    busy(3);
                    ran.push(i);
                });
                runChunked(steps, resolve, { budgetMs: 4 });
                // Two steps of 3 ms reach the 4 ms; a slow host may need only one.
                expect(ran.length === 1 || ran.length === 2).toBe(true);
            });
            expect(ran).toStrictEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
        });

        await it('cancel stops the steps and done', async () => {
            let count = 0;
            let isDone = false;
            const steps = Array.from({ length: 5 }, () => () => {
                busy(2);
                count++;
            });
            const cancel = runChunked(steps, () => (isDone = true), { budgetMs: 1 });
            expect(count).toBe(1);
            cancel();
            cancel();
            await sleep(40);
            expect(count).toBe(1);
            expect(isDone).toBe(false);
        });

        await it('cancel from inside a step', async () => {
            const ran: string[] = [];
            await new Promise<void>((resolve) => {
                const cancel: () => void = runChunked(
                    [
                        () => busy(2),
                        () => {
                            ran.push('cancels');
                            cancel();
                            setTimeout(resolve, 40);
                        },
                        () => ran.push('after'),
                    ],
                    () => ran.push('done'),
                    { budgetMs: 1 },
                );
            });
            expect(ran).toStrictEqual(['cancels']);
        });

        await it('a throw in the first turn reaches the caller and ends the work', async () => {
            let hasRun = false;
            expect(() =>
                runChunked([
                    () => {
                        throw new Error('expected');
                    },
                    () => (hasRun = true),
                ]),
            ).toThrow('expected');
            await sleep(20);
            expect(hasRun).toBe(false);
        });

        await it('later turns keep the async context', async () => {
            installAsyncContextHooks();
            const key = {};
            const context = new Map([[key, 'A']]);
            const seen: unknown[] = [];
            const step = () => {
                busy(2);
                seen.push(getAsyncContext()?.get(key));
            };
            await new Promise<void>((resolve) =>
                runInAsyncContext(context, () => runChunked([step, step], resolve, { budgetMs: 1 })),
            );
            expect(seen).toStrictEqual(['A', 'A']);
        });

        await on('Gjs', async () => {
            await it('lets a redraw through between two turns', async () => {
                const GDK_PRIORITY_REDRAW = GLib.PRIORITY_HIGH_IDLE + 20;
                const order: string[] = [];
                await new Promise<void>((resolve) => {
                    const step = () => {
                        busy(2);
                        order.push('step');
                        GLib.idle_add(GDK_PRIORITY_REDRAW, () => {
                            order.push('draw');
                            return GLib.SOURCE_REMOVE;
                        });
                    };
                    runChunked([step, step, step], resolve, { budgetMs: 1 });
                });
                expect(order).toStrictEqual(['step', 'draw', 'step', 'draw', 'step']);
            });
        });
    });

    await describe('sliced', async () => {
        await it('hands out every item once, a turn between slices', async () => {
            const items: number[] = [];
            let slices = 0;
            let turns = 0;
            // Not 0 ms: a source that is always ready never lets an idle source run.
            const timer = setInterval(() => void turns++, 1);
            for await (const slice of sliced([0, 1, 2, 3, 4, 5], { budgetMs: 1 })) {
                slices++;
                for (const item of slice) {
                    busy(2);
                    items.push(item);
                }
            }
            clearInterval(timer);
            expect(items).toStrictEqual([0, 1, 2, 3, 4, 5]);
            expect(slices).toBe(6);
            expect(turns > 0).toBe(true);
        });

        await it('a slice left early loses nothing', async () => {
            const items: number[] = [];
            for await (const slice of sliced([0, 1, 2])) {
                for (const item of slice) {
                    items.push(item);
                    break;
                }
            }
            expect(items).toStrictEqual([0, 1, 2]);
        });

        await it('break closes the source', async () => {
            let isClosed = false;
            function* rows() {
                try {
                    yield 1;
                    yield 2;
                    yield 3;
                } finally {
                    isClosed = true;
                }
            }
            for await (const slice of sliced(rows())) {
                for (const _ of slice) break;
                break;
            }
            expect(isClosed).toBe(true);
        });
    });
};
