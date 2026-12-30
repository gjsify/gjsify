// Animation frames that can be shown again. GTK repaints a GLArea on its own (an offscreen snapshot
// via Gtk.WidgetPaintable, an expose, an occlusion change) into a cleared framebuffer, and an app
// that renders on demand has no frame pending then: without a replay the widget goes blank.

import { AnimationFrames, type AnimationFrameCallback } from '@gjsify/bridge-types/animation-frames';

/** One callback of the last frame. */
interface Ran {
    readonly callback: AnimationFrameCallback;
}

export class ReplayableFrames extends AnimationFrames {
    /** The last frame, kept until the next one, a cancel or `clear()`. */
    #ran: Ran[] = [];
    #time = 0;
    #running: Ran | null = null;
    #replaying = false;
    /** Which callback of the last frame each pending request continues. */
    #continues = new Map<number, { callback: AnimationFrameCallback; from: Ran }>();

    /**
     * During a replay it hands out a handle and schedules nothing: a callback that asks for its
     * next frame must not start a loop again that the app has paused.
     */
    override request(callback: AnimationFrameCallback): number {
        const handle = super.request(callback);
        if (this.#replaying) {
            super.cancel(handle);
            return handle;
        }
        const from = this.#running ?? this.#ran.find((ran) => ran.callback === callback);
        if (from) this.#continues.set(handle, { callback, from });
        return handle;
    }

    /**
     * An explicit cancel is a loop that stops, so it is not replayed any more, and its closure
     * (scene, renderer, GL buffers) is released. A callback that gave up only one of several
     * frames it had asked for goes on, unless that one was its own next run.
     */
    override cancel(handle: number): void {
        super.cancel(handle);
        const cancelled = this.#continues.get(handle);
        if (!cancelled) return;
        this.#continues.delete(handle);
        const { callback, from } = cancelled;
        const goesOn = callback !== from.callback && [...this.#continues.values()].some((next) => next.from === from);
        if (!goesOn) this.#ran = this.#ran.filter((ran) => ran !== from);
    }

    override run(time: number): void {
        this.#ran = [];
        this.#time = time;
        super.run(time);
    }

    /**
     * Shows the last frame again, with ITS time and not the current one: whoever integrates over
     * the time between frames sees 0 instead of the idle gap.
     */
    replay(): void {
        this.#replaying = true;
        for (const { callback } of this.#ran) super.invoke(callback, this.#time, 0);
        this.#replaying = false;
    }

    override clear(): void {
        super.clear();
        this.#continues.clear();
        this.#ran = [];
    }

    protected override invoke(callback: AnimationFrameCallback, time: number, handle: number): void {
        this.#continues.delete(handle);
        this.#running = { callback };
        this.#ran.push(this.#running);
        super.invoke(callback, time, handle);
        this.#running = null;
    }
}
