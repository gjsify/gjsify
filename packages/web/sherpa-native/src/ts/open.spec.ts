// openAsync() against a stand-in for a Vala `async` method: no model, no prebuild.
// The point of the real thing is that the GTK main loop keeps running while a
// recognizer loads; the stand-in finishes from a later main-loop turn, so a
// wrapper that blocked (or resolved early) would show up here.

import GLib from 'gi://GLib?version=2.0';
import { describe, expect, it } from '@gjsify/unit';

import { openAsync, type AsyncOpenable } from './index.js';

class FakeAsyncOpen implements AsyncOpenable {
    finished = 0;
    constructor(
        private readonly delayMs: number,
        private readonly failure: Error | null = null,
    ) {}
    open_async(callback: (source: unknown, result: unknown) => void): void {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, this.delayMs, () => {
            callback(this, { done: true });
            return GLib.SOURCE_REMOVE;
        });
    }
    open_finish(_result: unknown): void {
        this.finished++;
        if (this.failure) throw this.failure;
    }
}

export default async () => {
    await describe('openAsync', async () => {
        await it('resolves after open_finish, while the main loop keeps ticking', async () => {
            const target = new FakeAsyncOpen(300);
            let ticks = 0;
            const tick = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => {
                ticks++;
                return GLib.SOURCE_CONTINUE;
            });
            const pending = openAsync(target);
            expect(target.finished).toBe(0);
            await pending;
            GLib.source_remove(tick);

            expect(target.finished).toBe(1);
            expect(ticks > 5).toBe(true);
        });

        await it('rejects with the error open_finish throws', async () => {
            const target = new FakeAsyncOpen(10, new Error('sherpa-onnx refused the configuration'));
            let caught: unknown = null;
            try {
                await openAsync(target);
            } catch (error) {
                caught = error;
            }
            expect(caught instanceof Error).toBe(true);
            expect((caught as Error).message).toBe('sherpa-onnx refused the configuration');
        });
    });
};
