// `process.nextTick` semantics on GJS, with cross-runtime fallbacks.

import { bindAsyncContext } from './async-context.js';
import { trackRequest, untrackRequest } from './main-loop.js';

declare const queueMicrotask: ((cb: () => void) => void) | undefined;

// Burst-yield scheduler. GTK input events (move, click, scroll) are dispatched from
// GLib's main context at PRIORITY_DEFAULT (0), so when every nextTick was its own
// immediately-ready `timeout_add(PRIORITY_DEFAULT, 0)` source, a tight loop of
// hundreds (webtorrent DHT bootstrap, streamx pipe bursts) made GLib dispatch the
// whole batch before collecting input again — a frozen window.
//
// So: one module-owned FIFO queue and one drainer, which after CHUNK_SIZE callbacks, or
// BUSY_US inside of them, re-arms with delay=1 ms to let everything else have a turn; when
// the queue empties the drainer goes idle. The time is for redraws, which GTK does at a
// lower priority: by count alone, ticks of 2 ms left a window 130 ms without a frame. A tick
// queued BY a tick waits for the next iteration, so that promises and I/O get in between,
// but not for the 1 ms: a stream write chains two or three of them, which held every
// write to a message per 2-3 ms.
// An empty queue does not start the count again: a flowing stream over a web stream
// queues its next tick from a promise, so the queue is empty after every one, and an
// endless body kept a Soup server in the same process from ever answering.
// `timeout_add` rather than `idle_add` keeps this to one numeric source ID for the
// whole burst — no per-call BoxedInstance to lose to the GC race.
const CHUNK_SIZE = 64;
const BUSY_US = 4000;
const YIELD_DELAY_MS = 1;
const _queue: Array<() => void> = [];
let _drainerArmed = false;
let _sinceYield = 0;
let _busyUs = 0;

// A queued tick is pending work, like a timer: without the count, the main loop's
// exit check (`drainIfIdle`) saw nothing pending between a child's `close` and the
// continuations execa queues on nextTick, and exited 0 under them.
function setDrainerArmed(armed: boolean): void {
    if (_drainerArmed === armed) return;
    _drainerArmed = armed;
    if (armed) trackRequest();
    else untrackRequest();
}

function drainOnce(GLib: GLibShape): void {
    // Per-callback catch, because Node's `process.nextTick` guarantees later ticks
    // still run when an earlier one throws (it delivers the throw asynchronously via
    // 'uncaughtException'), and this keeps that contract.
    const end = Math.min(CHUNK_SIZE - _sinceYield, _queue.length);
    let startedAt = GLib.get_monotonic_time();
    for (let i = 0; i < end && _busyUs < BUSY_US; i++) {
        _sinceYield++;
        const cb = _queue.shift()!;
        try {
            cb();
        } catch (err) {
            // GJS has no 'uncaughtException', so the throw is logged on stderr via
            // GLib rather than swallowed.
            try {
                GLib.log_default_handler(
                    'gjsify-nextTick',
                    GLib.LogLevelFlags.LEVEL_WARNING,
                    String((err as { stack?: string })?.stack || err),
                    null,
                );
            } catch {
                /* best-effort */
            }
        }
        const endedAt = GLib.get_monotonic_time();
        _busyUs += endedAt - startedAt;
        startedAt = endedAt;
    }
    if (_queue.length > 0) scheduleDrain(GLib);
    else setDrainerArmed(false);
}

function scheduleDrain(GLib: GLibShape): void {
    const isYieldDue = _sinceYield >= CHUNK_SIZE || _busyUs >= BUSY_US;
    if (isYieldDue) _sinceYield = _busyUs = 0;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, isYieldDue ? YIELD_DELAY_MS : 0, () => {
        drainOnce(GLib);
        return false;
    });
}

// On GJS, nextTick goes through the GLib main loop instead of the JS microtask
// queue, so I/O events interleave between stream/pipe steps.
//
// PRIORITY_DEFAULT (0) is required: while promise jobs are pending, GJS's internal
// microtask-drain source at priority 0 starves every source at a numerically higher
// priority — measured on 1.88.1, a PRIORITY_HIGH_IDLE (100) source does not
// dispatch at all under a continuous promise chain. PRIORITY_DEFAULT puts nextTick
// callbacks in the same dispatch band as I/O events.
type GLibShape = {
    timeout_add: (priority: number, delay: number, cb: () => boolean) => number;
    PRIORITY_DEFAULT: number;
    get_monotonic_time: () => number;
    LogLevelFlags: { LEVEL_WARNING: number };
    log_default_handler: (domain: string, flags: number, msg: string, data: null) => void;
};

function tryGLibTimeout(cb: () => void): boolean {
    const GLib = (globalThis as Record<string, unknown> & { imports?: { gi?: { GLib?: GLibShape } } }).imports?.gi
        ?.GLib;
    if (!GLib?.timeout_add) return false;
    _queue.push(bindAsyncContext(cb));
    if (!_drainerArmed) {
        setDrainerArmed(true);
        scheduleDrain(GLib);
    }
    return true;
}

/** @internal Test helper: reset burst state. */
export function __resetBurstStateForTests(): void {
    _queue.length = 0;
    _sinceYield = _busyUs = 0;
    setDrainerArmed(false);
}

/**
 * Schedule a function on the next turn of the event loop: the burst-yield drainer on
 * GJS, otherwise `process.nextTick` → `queueMicrotask` → `Promise.resolve().then()`.
 */
export const nextTick = (fn: (...args: unknown[]) => void, ...args: unknown[]): void => {
    const cb = args.length > 0 ? () => fn(...args) : (fn as () => void);
    if (tryGLibTimeout(cb)) return;
    if (typeof globalThis.process?.nextTick === 'function') {
        globalThis.process.nextTick(fn, ...args);
        return;
    }
    if (typeof queueMicrotask === 'function') {
        queueMicrotask(cb);
        return;
    }
    Promise.resolve().then(cb);
};
