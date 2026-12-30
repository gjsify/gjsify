// The map of animation frame callbacks (HTML § 8.10), shared by the bridges that draw.
// A subpath of its own: the root types name lib.dom, which a GJS consumer of canvas2d does not have.

import { reportException } from '@gjsify/dom-events';

export type AnimationFrameCallback = (time: number) => void;

/**
 * What was asked for with `requestAnimationFrame` and has not run yet. The owner decides when a
 * frame is; this class decides what runs in it.
 */
export class AnimationFrames {
    #callbacks = new Map<number, AnimationFrameCallback>();
    #lastHandle = 0;

    /** Whether anybody waits for a frame. */
    get pending(): boolean {
        return this.#callbacks.size > 0;
    }

    /** The handle is never 0, so that callers can use 0 for "none". */
    request(callback: AnimationFrameCallback): number {
        const handle = ++this.#lastHandle;
        this.#callbacks.set(handle, callback);
        return handle;
    }

    /** A handle that has run, was cancelled or never existed is a no-op. */
    cancel(handle: number): void {
        this.#callbacks.delete(handle);
    }

    /**
     * One frame: everything asked for until now, in that order and with the same time. What a
     * callback asks for belongs to the next frame; what it cancels does not run any more.
     */
    run(time: number): void {
        // A copy: iterating the map itself would also visit what is added during the frame.
        const asked = [...this.#callbacks.keys()];
        for (const handle of asked) {
            const callback = this.#callbacks.get(handle);
            if (!callback) continue;
            this.#callbacks.delete(handle);
            this.invoke(callback, time, handle);
        }
    }

    clear(): void {
        this.#callbacks.clear();
    }

    /** A callback that throws is reported and does not stop the others. */
    protected invoke(callback: AnimationFrameCallback, time: number, _handle: number): void {
        try {
            callback(time);
        } catch (error) {
            reportException(error);
        }
    }
}
