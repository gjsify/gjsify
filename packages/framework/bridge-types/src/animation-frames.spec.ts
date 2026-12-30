// "Run the animation frame callbacks" (HTML § 8.10), without a widget.

import { describe, expect, it } from '@gjsify/unit';

import { AnimationFrames } from './animation-frames.js';

/** Runs `body` with `reportError` replaced, and returns what was reported. */
function reported(body: () => void): unknown[] {
    const g = globalThis as { reportError?: (error: unknown) => void };
    const before = g.reportError;
    const errors: unknown[] = [];
    g.reportError = (error) => errors.push(error);
    try {
        body();
    } finally {
        if (before === undefined) delete g.reportError;
        else g.reportError = before;
    }
    return errors;
}

export default async () => {
    await describe('AnimationFrames', async () => {
        await it('runs every callback once, in the order of asking, with one time', async () => {
            const frames = new AnimationFrames();
            const log: string[] = [];
            for (const name of ['a', 'b', 'c']) frames.request((time) => log.push(`${name}${time}`));
            frames.run(16);
            frames.run(32);
            expect(log).toStrictEqual(['a16', 'b16', 'c16']);
        });

        await it('runs a callback twice when it was asked for twice', async () => {
            const frames = new AnimationFrames();
            let runs = 0;
            const callback = () => runs++;
            expect(frames.request(callback)).not.toBe(frames.request(callback));
            frames.run(0);
            expect(runs).toBe(2);
        });

        await it('leaves what is asked for during a frame to the next one', async () => {
            const frames = new AnimationFrames();
            const log: string[] = [];
            frames.request(() => {
                log.push('a');
                frames.request(() => log.push('next'));
            });
            frames.request(() => log.push('b'));
            frames.run(0);
            expect(log).toStrictEqual(['a', 'b']);
            expect(frames.pending).toBe(true);
            frames.run(1);
            expect(log).toStrictEqual(['a', 'b', 'next']);
            expect(frames.pending).toBe(false);
        });

        await it('cancels the one handle only, and hands out no zero', async () => {
            const frames = new AnimationFrames();
            const log: string[] = [];
            const a = frames.request(() => log.push('a'));
            frames.request(() => log.push('b'));
            expect(a).toBeGreaterThan(0);
            frames.cancel(a);
            frames.cancel(a);
            frames.cancel(0);
            frames.cancel(999);
            frames.run(0);
            expect(log).toStrictEqual(['b']);
        });

        await it('does not run a callback an earlier one of the same frame cancelled', async () => {
            const frames = new AnimationFrames();
            const log: string[] = [];
            let b = 0;
            frames.request(() => {
                log.push('a');
                frames.cancel(b);
            });
            b = frames.request(() => log.push('b'));
            frames.request(() => log.push('c'));
            frames.run(0);
            expect(log).toStrictEqual(['a', 'c']);
        });

        await it('reports a callback that throws and runs the others', async () => {
            const frames = new AnimationFrames();
            const log: string[] = [];
            const error = new Error('boom');
            const errors = reported(() => {
                frames.request(() => {
                    throw error;
                });
                frames.request(() => log.push('b'));
                frames.run(0);
            });
            expect(errors.length).toBe(1);
            expect(errors[0]).toBe(error);
            expect(log).toStrictEqual(['b']);
        });

        await it('forgets everything on clear, also in the middle of a frame', async () => {
            const frames = new AnimationFrames();
            const log: string[] = [];
            frames.request(() => {
                log.push('a');
                frames.clear();
            });
            frames.request(() => log.push('b'));
            frames.run(0);
            expect(log).toStrictEqual(['a']);
            expect(frames.pending).toBe(false);
        });
    });
};
