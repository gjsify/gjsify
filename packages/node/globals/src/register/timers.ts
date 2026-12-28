// Registers setImmediate / clearImmediate and — on GJS only — fully replaces
// setTimeout / setInterval / clearTimeout / clearInterval.
//
// Why replace the native timers: GJS's `globalThis.setTimeout` returns a
// GLib.Source BoxedInstance, which is incompatible with Node.js in two ways:
//
//   1. SM GC can finalize the BoxedInstance while GLib still holds an in-flight
//      dispatch ref → double-unref SIGSEGV in g_source_unref_internal.
//   2. Node-compat libraries call `timer.unref()` to mean "don't keep the event
//      loop alive". On the BoxedInstance `.unref()` is g_source_unref — it
//      decrements the GLib refcount and can free the source outright.
//
// Fix: back the timers with GLib.timeout_add (numeric source IDs — no
// BoxedInstance, no GC race, no external-unref hazard) and return a Node-shaped
// Timeout wrapper whose `.ref()` / `.unref()` / `.hasRef()` / `.refresh()` are
// no-ops on keep-alive (GJS apps run their main loop explicitly).

import type GLibNS from '@girs/glib-2.0';
import { bindAsyncContext } from '@gjsify/utils/core';
import { trackTimer, untrackTimer } from '@gjsify/utils/main-loop';

type GjsGlobalThis = typeof globalThis & {
    imports?: { gi?: { GLib?: typeof GLibNS } };
};

function getGLib(): typeof GLibNS | undefined {
    return (globalThis as GjsGlobalThis).imports?.gi?.GLib;
}

// Detect GJS via `imports.gi.GLib` rather than probing setTimeout — calling
// the native GJS setTimeout (even with `clearTimeout` immediately after) leaks
// a GLib.Source BoxedInstance into module scope, whose deferred GC finalize
// hits `g_source_unref` on a freed source ~10 s later (the original Boxed-
// Source race). Detection by API presence is allocation-free.
const _isGjsTimer = getGLib() !== undefined;

type TimerCallback = (...args: unknown[]) => unknown;

/** GJS has no 'uncaughtException'; log the throw on stderr the way
 *  `@gjsify/utils`' nextTick drainer does, rather than swallow it. */
function reportTimerThrow(GLib: typeof GLibNS, err: unknown): void {
    try {
        GLib.log_default_handler(
            'gjsify-timers',
            GLib.LogLevelFlags.LEVEL_WARNING,
            // SpiderMonkey's `stack` carries no message line, unlike V8's.
            `Uncaught exception in a timer callback: ${String(err)}\n${(err as { stack?: string })?.stack ?? ''}`,
            null,
        );
    } catch {
        /* best-effort */
    }
}

/**
 * Node-compatible Timeout returned by our setTimeout / setInterval. Mirrors
 * `NodeJS.Timeout`: `.ref() / .unref() / .hasRef() / .refresh()`, and
 * `Symbol.toPrimitive` so `+timeout` yields the numeric GLib source ID (a few
 * Node-ecosystem libraries key Maps on this coercion).
 */
class GjsifyTimeout {
    _id: number | null = null;
    _refed = true;
    /** Whether this timer is currently counted in the main-loop's pending-timer count. */
    _tracked = false;
    readonly _callback: TimerCallback;
    readonly _delay: number;
    readonly _args: readonly unknown[];
    readonly _repeat: boolean;

    constructor(callback: TimerCallback, delay: number, args: readonly unknown[], repeat: boolean) {
        this._callback = bindAsyncContext(callback);
        this._delay = delay;
        this._args = args;
        this._repeat = repeat;
        this._schedule();
    }

    _schedule(): void {
        const GLib = getGLib();
        if (!GLib) return;
        // The `@girs/glib-2.0` typings list `g_timeout_add` with a 4th
        // `notify: DestroyNotify | null` parameter, but the GJS runtime
        // introspection wraps it as 3-arg `(priority, interval, function)`
        // (notify is auto-managed). Passing an explicit `null` triggers
        // `Too many arguments to function GLib.timeout_add: expected 3,
        // got 4` warnings on every scheduled tick under GJS 1.86+.
        // Drop the `null` (cast away the typing-vs-runtime divergence).
        const timeoutAdd = GLib.timeout_add.bind(GLib) as unknown as (
            priority: number,
            interval: number,
            fn: () => boolean,
        ) => number;
        this._track();
        this._id = timeoutAdd(GLib.PRIORITY_DEFAULT, this._delay, () => {
            try {
                this._callback.apply(globalThis, this._args as unknown[]);
            } catch (err) {
                // Report once and keep the main loop alive. This used to rethrow
                // from `setTimeout(() => { throw err }, 0)` — but `setTimeout` IS
                // this class by the time a timer fires, so the rethrow was caught
                // here again and re-armed: a silent 0 ms timer at PRIORITY_DEFAULT
                // for the rest of the process, which burned a core and starved
                // every lower-priority source (idles never ran again).
                reportTimerThrow(GLib, err);
                // In a worker child the crash contract applies on top of the
                // stderr log: the parent's Worker gets `error`, then this
                // process exits 1 the way Node's worker threads do. On the
                // main thread no such context exists and reporting stays the
                // log above (GJS has no uncaughtException to extend).
                (
                    globalThis as { __gjsify_worker_context?: { crash?(error: unknown): void } }
                ).__gjsify_worker_context?.crash(err);
            }
            if (this._repeat) return GLib.SOURCE_CONTINUE;
            this._id = null;
            this._untrack();
            return GLib.SOURCE_REMOVE;
        });
    }

    /**
     * Records the request that this timer not hold the loop open.
     *
     * Honoured on GJS by NOT being honoured: `Gtk.Application` / `GLib.MainLoop`
     * own the loop, and the only GSource operation that releases liveness
     * (`g_source_unref`) also destroys the source — which is the crash this
     * module exists to prevent. So the flag is recorded, `hasRef()` reports it
     * truthfully, and the timer keeps firing.
     */
    unref(): this {
        this._refed = false;
        this._untrack();
        return this;
    }
    ref(): this {
        this._refed = true;
        if (this._id !== null) this._track();
        return this;
    }

    /**
     * Report this timer to the main loop as an active handle, so a counted-hold
     * exit (child_process, worker_threads) waits for it like Node does. Only
     * counts; it never creates or arms a loop, so an app without counted holds
     * behaves exactly as before. An unref'd timer is not counted.
     */
    _track(): void {
        if (this._tracked || !this._refed) return;
        this._tracked = true;
        trackTimer();
    }
    _untrack(): void {
        if (!this._tracked) return;
        this._tracked = false;
        untrackTimer();
    }
    hasRef(): boolean {
        return this._refed;
    }

    refresh(): this {
        this._cancel();
        this._schedule();
        return this;
    }

    _cancel(): void {
        if (this._id === null) return;
        // g_source_remove has no throw path (no `throws` in the GIR): a stale
        // source ID logs a GLib CRITICAL and returns false, it never raises.
        getGLib()?.Source.remove(this._id);
        this._id = null;
        this._untrack();
    }

    /** Cancels this timer; returns `this`, matching `@types/node`. */
    close(): this {
        this._cancel();
        return this;
    }

    [Symbol.toPrimitive](): number | null {
        return this._id;
    }
    [Symbol.dispose](): void {
        this._cancel();
    }
}

function removeById(timeout: unknown): void {
    if (timeout instanceof GjsifyTimeout) {
        timeout._cancel();
    } else if (typeof timeout === 'object' && timeout !== null && '_cancel' in timeout) {
        // A `Timeout` from `@gjsify/timers` (which wraps OUR globals, so its `_id`
        // is a GjsifyTimeout and its own `close()` cancels through it) or another
        // copy of this module in the bundle. Duck-type rather than `instanceof`,
        // which fails across a duplicated module — the situation that made
        // consumers cast the handle in the first place.
        (timeout as { _cancel(): void })._cancel();
    } else if (
        typeof timeout === 'object' &&
        timeout !== null &&
        typeof (timeout as { close?: unknown }).close === 'function'
    ) {
        // Any other Node-shaped handle (`@gjsify/timers`' own Timeout, a
        // `worker_threads` timer). `close()` is how Node cancels one.
        (timeout as { close(): void }).close();
    } else if (typeof timeout === 'number') {
        // Legacy: GJS's native setTimeout returned a source whose numeric ID was
        // recoverable via `+timer`. Accept bare numbers for callers still holding
        // a pre-patch reference. g_source_remove never raises (see _cancel).
        getGLib()?.Source.remove(timeout);
    }
}

if (_isGjsTimer) {
    // Node's setTimeout/setInterval overloads don't admit our return type; assign
    // via a permissive cast rather than fight the TimerHandler / Timeout intersection.
    type TimerFn = (cb: TimerCallback, delay?: number, ...args: unknown[]) => GjsifyTimeout;
    const setT: TimerFn = (cb, delay = 0, ...args) => new GjsifyTimeout(cb, Math.max(0, delay | 0), args, false);
    const setI: TimerFn = (cb, delay = 0, ...args) => new GjsifyTimeout(cb, Math.max(0, delay | 0), args, true);
    const g = globalThis as unknown as Record<string, unknown>;
    g.setTimeout = setT;
    g.clearTimeout = removeById;
    g.setInterval = setI;
    g.clearInterval = removeById;
}

function setImmediate<T extends unknown[]>(callback: (...args: T) => void, ...args: T): ReturnType<typeof setTimeout> {
    return setTimeout(callback, 0, ...args);
}

function clearImmediate(id: ReturnType<typeof setTimeout>): void {
    clearTimeout(id);
}

if (!('setImmediate' in globalThis)) {
    Object.defineProperty(globalThis, 'setImmediate', {
        value: setImmediate,
        enumerable: true,
        writable: true,
        configurable: true,
    });
}

if (!('clearImmediate' in globalThis)) {
    Object.defineProperty(globalThis, 'clearImmediate', {
        value: clearImmediate,
        enumerable: true,
        writable: true,
        configurable: true,
    });
}
