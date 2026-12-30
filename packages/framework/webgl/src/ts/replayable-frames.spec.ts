// What a repaint replays, without a widget. The rules of a frame itself are in
// `@gjsify/bridge-types`.

import { describe, it, expect } from '@gjsify/unit';
import { ReplayableFrames } from './replayable-frames.js';

/** A frame loop that logs its name and asks for the next frame, like a game engine's. */
function loop(frames: ReplayableFrames, name: string, log: string[]) {
    const state = { handle: 0, asking: true };
    const step = (time: number) => {
        log.push(`${name}${time}`);
        if (state.asking) state.handle = frames.request(step);
    };
    state.handle = frames.request(step);
    return state;
}

export default async () => {
    await describe('ReplayableFrames', async () => {
        await it('replays all callbacks of the last frame, in order, with its time', async () => {
            const frames = new ReplayableFrames();
            const log: string[] = [];
            frames.request(() => log.push('older'));
            frames.run(1);
            for (const name of ['a', 'b']) frames.request((time) => log.push(name + time));
            frames.run(2);
            log.length = 0;
            frames.replay();
            frames.replay();
            expect(log).toStrictEqual(['a2', 'b2', 'a2', 'b2']);
        });

        await it('schedules nothing while it replays, and the handle it gives cancels nothing', async () => {
            const frames = new ReplayableFrames();
            const log: string[] = [];
            const a = loop(frames, 'a', log);
            a.asking = false;
            frames.run(1);
            a.asking = true;
            frames.replay();
            expect(frames.pending).toBe(false);
            frames.cancel(a.handle);
            frames.replay();
            expect(log).toStrictEqual(['a1', 'a1', 'a1']);
        });

        await it('does not replay a loop whose next frame was cancelled, but still the others', async () => {
            const frames = new ReplayableFrames();
            const log: string[] = [];
            const a = loop(frames, 'a', log);
            const b = loop(frames, 'b', log);
            b.asking = false;
            frames.run(1);
            frames.cancel(a.handle);
            log.length = 0;
            frames.replay();
            expect(log).toStrictEqual(['b1']);
        });

        await it('takes a new closure for each frame as the same loop', async () => {
            const frames = new ReplayableFrames();
            let runs = 0;
            let handle = 0;
            const ask = () => {
                handle = frames.request(() => {
                    runs++;
                    ask();
                });
            };
            ask();
            frames.run(1);
            frames.cancel(handle);
            frames.replay();
            expect(runs).toBe(1);
        });

        await it('keeps a loop that only gave up another frame it had asked for', async () => {
            const frames = new ReplayableFrames();
            const log: string[] = [];
            let extra = 0;
            const step = () => {
                log.push('loop');
                extra = frames.request(() => log.push('extra'));
                frames.request(step);
            };
            frames.request(step);
            frames.run(1);
            frames.cancel(extra);
            frames.replay();
            expect(log).toStrictEqual(['loop', 'loop']);
        });

        await it('does not replay a callback that was asked for again and cancelled', async () => {
            const frames = new ReplayableFrames();
            let runs = 0;
            const draw = () => runs++;
            frames.request(draw);
            frames.run(1);
            frames.cancel(frames.request(draw));
            frames.replay();
            expect(runs).toBe(1);
        });

        await it('takes a stale cancel as nothing', async () => {
            const frames = new ReplayableFrames();
            const log: string[] = [];
            const stale = frames.request((time) => log.push(`a${time}`));
            frames.run(1);
            frames.cancel(stale);
            frames.replay();
            const b = loop(frames, 'b', log);
            frames.cancel(stale);
            frames.run(2);
            expect(b.handle).toBeGreaterThan(stale);
            expect(log).toStrictEqual(['a1', 'a1', 'b2']);
        });

        await it('replays the others when one throws, and nothing after clear', async () => {
            const g = globalThis as { reportError?: (error: unknown) => void };
            const before = g.reportError;
            let errors = 0;
            g.reportError = () => errors++;
            try {
                const frames = new ReplayableFrames();
                const log: string[] = [];
                frames.request(() => {
                    throw new Error('boom');
                });
                frames.request(() => log.push('b'));
                frames.run(1);
                frames.replay();
                frames.clear();
                frames.replay();
                expect(errors).toBe(2);
                expect(log).toStrictEqual(['b', 'b']);
            } finally {
                if (before === undefined) delete g.reportError;
                else g.reportError = before;
            }
        });
    });
};
