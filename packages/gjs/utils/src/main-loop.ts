// GLib MainLoop management: an implicit event loop analogous to Node's.

import type GLib from '@girs/glib-2.0';

/** The single loop this module owns. `null` until something first asks for one. */
let _loop: GLib.MainLoop | null = null;

/** Guards double-creation: the arming decision below is made once, at creation. */
let _created = false;

/**
 * Whether `runAsync()` has registered the GJS main-loop hook for {@link _loop}.
 * Separate from "a loop exists": {@link ensureMainLoop} creates one it may
 * decline to arm, and {@link holdMainLoop} then has to arm THAT loop rather than
 * conclude from its existence that the hook is already set.
 */
let _armed = false;

/**
 * Live holds opened by {@link acquireMainLoop} — Node's active-handle count.
 * Only this count reaches {@link releaseMainLoop}'s quit decision; the
 * uncounted {@link ensureMainLoop} / {@link holdMainLoop} callers park
 * forever by contract and leave it untouched. Reset with the loop it
 * describes.
 */
let _holds = 0;

/**
 * Whether the live holds alone own the loop: {@link acquireMainLoop} created it
 * and no uncounted {@link ensureMainLoop} / {@link holdMainLoop} caller has
 * joined since. Only then may the last release end the process; a loop someone
 * else created or also depends on (a listening server, a GTK application) must
 * outlive the holds, as it does on Node.
 */
let _ownsLoop = false;

/**
 * Referenced timers (`setTimeout`/`setInterval`, {@link trackTimer}) and
 * in-flight async requests (an `fs.stat` on `query_info_async`,
 * {@link trackRequest}) pending right now — Node's active timer handles plus
 * its active requests. Never creates or arms a loop: it only DEFERS the exit
 * a drained {@link acquireMainLoop} owner would otherwise take, so a timer or
 * request in an app without counted holds changes nothing. Independent of the
 * loop's lifetime (a timer outlives {@link quitMainLoop}), hence not reset by it.
 *
 * Requests are counted because `loop.is_running()` does NOT mean the entry
 * module settled: gjs 1.88.1 enters the hook's `run()` on the first job drain,
 * while a top-level await is still pending. Measured: `await execFile(…)`
 * followed by `await stat(…)` exited 0 before the stat callback ran, because
 * the child's released hold found the loop running and nothing else counted.
 */
let _pending = 0;

/** An exit is scheduled by {@link exitParked} and re-checks idleness first. */
let _exiting = false;

/**
 * The counted holds drained to 0 on a loop we own, but the exit was postponed
 * (the entry module is still evaluating, or a timer or request is pending). Keeps
 * {@link _ownsLoop} from being recomputed by the next {@link acquireMainLoop}:
 * the loop already exists by then, which would read as "someone else's".
 */
let _owed = false;

/** A poller waiting for the parked hook to start is already scheduled. */
let _polling = false;

/** GJS runtime bootstrap shape we read here. Pre-dates `@girs/*` resolution. */
interface _GjsImports {
    imports?: { gi?: { GLib?: typeof GLib } };
    process?: { versions?: { gjs?: string } };
}

/**
 * The GJS `GLib` binding, or `undefined` when not running under GJS.
 *
 * Keyed on the RUNTIME, not on `imports.gi` being present: `@gjsify/node-gi`
 * injects `imports.gi` on Node, Bun and Deno, whose own event loop already
 * dispatches the default main context, so there is no loop to arm. Keyed on
 * presence, `ensureMainLoop()` called GJS's `GLib.MainLoop.prototype.runAsync`
 * there, an override node-gi does not have, and the TypeError surfaced as
 * `EIO: e.runAsync is not a function` from `net.Server.listen()`.
 *
 * @internal
 */
export function glib(): typeof GLib | undefined {
    const host = globalThis as unknown as _GjsImports;
    // `@gjsify/runtime`'s detectRuntime() GJS branches, inlined: this module
    // sits in build:infra's bundler-free prefix, before @gjsify/runtime is
    // built, and the CLI loads it. A bare GJS program has no `process`; one
    // with @gjsify/process (or just the bundle banner) sets `versions.gjs`,
    // which node-gi never does.
    const isGjs = typeof host.process?.versions?.gjs === 'string' || host.process === undefined;
    if (!isGjs) return undefined;
    return host.imports?.gi?.GLib;
}

/** Register the GJS main-loop hook, once. */
function arm(loop: GLib.MainLoop): void {
    if (_armed) return;
    _armed = true;
    // GJS arms `setMainLoopHook` INSIDE the Promise executor, so an
    // already-registered hook surfaces as a REJECTION here, never as a
    // synchronous throw. Swallow exactly that: whoever registered first
    // (a `Gtk.Application.runAsync()`) is already driving the loop.
    loop.runAsync().catch(() => {
        /* main-loop hook already registered — nothing to do */
    });
}

/**
 * Ensure a GLib MainLoop is running for async I/O dispatch (Soup.Server,
 * Gio.SocketService, …). No-op on Node.js. Idempotent.
 *
 * Called automatically by `http.Server.listen()`, `net.Server.listen()`,
 * `dgram.Socket.bind()`. GTK apps must NOT call it — they use
 * `Gtk.Application.runAsync()` instead. A supervisor that must OUTLIVE its entry
 * module wants {@link holdMainLoop} instead; see there for why this one cannot
 * serve it.
 *
 * Teardown hazard: with a main-loop hook set, GJS's `eval_module` drives the
 * hook's *blocking* `loop.run()`, so terminating from an async continuation with
 * a bare `imports.system.exit()` DEADLOCKS — it only sets GJS's internal exit
 * flag, never calls `loop.quit()`, so the parked `loop.run()` never returns.
 * Microtask draining is unaffected; only the exit hangs
 * (`docs/poc/tla-microtask-draining.md`). Calling {@link quitMainLoop} first
 * does NOT lift it — measured, the bare exit still hangs afterwards. Exit
 * through `process.exit()`, which schedules the syscall on an idle source and
 * then drives the default main context until it fires, so the exit happens
 * from inside a dispatch where it works and the call never returns
 * (`tests/e2e/process-exit-terminates`).
 */
export function ensureMainLoop(): GLib.MainLoop | undefined {
    _ownsLoop = false; // an uncounted caller now depends on this loop too
    return createLoop();
}

function createLoop(): GLib.MainLoop | undefined {
    const GLibModule = glib();
    if (!GLibModule) return undefined; // Not GJS
    if (_created) return _loop!;
    _loop = new GLibModule.MainLoop(null, false);
    _created = true;

    // A loop already running on the default context (test runner's
    // `mainloop.run()`, `Gtk.Application.runAsync()`) already dispatches our async
    // I/O; adding a setMainLoopHook on top gives a `loop.run()` that blocks
    // forever once tests quit it, because g_main_loop_run resets the quit flag on
    // entry.
    if (GLibModule.main_depth() === 0) arm(_loop);

    return _loop;
}

/**
 * Keep this process alive on the GLib main loop AFTER its entry module settles —
 * for a command that SUPERVISES rather than finishes (a watch loop, a daemon).
 * No-op on Node.js, where pending handles do this job. Idempotent.
 *
 * {@link ensureMainLoop} cannot serve that case, and the difference is the whole
 * reason this exists: it declines to arm the hook at `main_depth() !== 0`, and
 * under a GJS *module* entry point that depth is routinely 1. GJS spins the
 * default main context itself while the entry module's top-level await is
 * pending, so every continuation resumed from a dispatched source — a timer, a
 * `Gio` async callback, anything but the first microtask drain — runs inside
 * that spin. `ensureMainLoop()` then silently arms nothing, the spin ends when
 * the module promise settles, and the process exits.
 *
 * Measured on gjs 1.88.1: a module that spawns a child and arms an `fs.watch`
 * from such a continuation prints its startup lines and exits 0 the moment its
 * top-level await settles, orphaning the child; the same code with the spawn
 * BEFORE the first await stays alive. So the depth guard is not a safety net
 * here, it is the defect.
 *
 * Arming regardless of depth is why this is opt-in rather than the default: only
 * a caller that knows it will never unwind may stack a loop under one that may
 * already be running. Exit through `process.exit()` — see {@link ensureMainLoop}
 * for why a bare `imports.system.exit()` deadlocks.
 */
export function holdMainLoop(): GLib.MainLoop | undefined {
    const loop = ensureMainLoop();
    if (loop) arm(loop);
    return loop;
}

/**
 * Acquire a Node-style counted hold on the running loop — the drain half of
 * Node's event-loop liveness. Acquired again for every handle that must keep
 * the process alive (`worker_threads` spawn, later child/IO migrations); the
 * process is no longer held once the next {@link releaseMainLoop} drops the
 * count to 0.
 *
 * Separate from the uncounted primitives for the same reason they exist:
 * {@link ensureMainLoop} / {@link holdMainLoop} callers park FOREVER and exit
 * via `process.exit()` — a consumer with a drain lifecycle must not be one of
 * them, because releasing has to be reversible here without defeating those
 * callers' expectations. GLib's `loop.run()` blocks until `quit()` — there is
 * no "run until no sources remain" — so a drain cannot be observed by the loop
 * itself; it has to be counted.
 *
 * Known limit, counted holds are only the `worker_threads` and `child_process` consumers today:
 * `net`/`http`/`dgram`/`ws` park via {@link ensureMainLoop}
 * forever (their close paths don't release yet), so an app holding BOTH a
 * live server and a worker stays parked when the worker drains — same as on
 * those packages' pre-existent behavior, and the slot for their migration is
 * exactly this pair. Also inherits the {@link ensureMainLoop} depth note: a
 * hold acquired inside a top-level-await continuation at `main_depth() !== 0`
 * is counted but not armed, and the entry's spin ends at settle like it
 * always did.
 */
export function acquireMainLoop(): GLib.MainLoop | undefined {
    const wasCreated = _created;
    const loop = createLoop();
    if (!loop) return undefined; // not GJS — Node keeps handles natively
    if (_holds === 0 && !_owed) _ownsLoop = !wasCreated;
    _holds += 1;
    return loop;
}

/**
 * Release one hold acquired with {@link acquireMainLoop}. Idempotent beyond
 * the count (calls at 0 are a no-op), no-op on Node.js. At 0, with no
 * referenced timer ({@link trackTimer}) or request ({@link trackRequest})
 * pending and the entry module settled, the loop created by this module is
 * quit and the process exits — the Node "refs drained" moment.
 */
export function releaseMainLoop(): void {
    if (_holds === 0 || !_loop) return;
    _holds -= 1;
    drainIfIdle();
}

/** Count one referenced timer. See {@link _pending}. */
export function trackTimer(): void {
    _pending += 1;
}

/** Drop one referenced timer; the last one may complete a postponed exit. */
export function untrackTimer(): void {
    dropPending();
}

/**
 * Count one in-flight async request (a Gio `*_async` call a Node API is
 * waiting on). See {@link _pending}. Like a timer it only defers an exit, it
 * never arms a loop — safe to call from any Node-layer I/O, GTK apps included.
 */
export function trackRequest(): void {
    _pending += 1;
}

/** Drop one in-flight request after its completion has been delivered. */
export function untrackRequest(): void {
    dropPending();
}

/**
 * Count one request now and wrap its Gio completion callback so the count
 * drops after the callback has run. Pass the wrapped callback straight to the
 * `*_async` call: every Gio async call completes exactly once.
 */
export function trackedCallback<A extends unknown[]>(callback: (...args: A) => void): (...args: A) => void {
    trackRequest();
    return (...args: A) => {
        try {
            callback(...args);
        } finally {
            untrackRequest();
        }
    };
}

function dropPending(): void {
    if (_pending === 0) return;
    _pending -= 1;
    if (_pending === 0) drainIfIdle();
}

/**
 * End the process once nothing is left to wait for: no counted hold, no
 * referenced timer or in-flight request, and the entry module has settled.
 * Node's "event loop is empty" moment, for a loop that {@link acquireMainLoop}
 * owns.
 */
function drainIfIdle(): void {
    if (_holds !== 0 || !_loop || !_ownsLoop) return;
    const loop = _loop;
    if (!_armed) {
        // Unarmed: its owner already drives it and no exit follows, so there is
        // nothing a pending timer could be lost to — just discard the loop.
        quitMainLoop();
        return;
    }
    if (_pending !== 0) {
        _owed = true; // the last timer's or request's untrack finishes the drain
        return;
    }
    // Armed but not running: gjs's eval_module is still evaluating the entry
    // (a pending top-level await spins the default context, not this loop), so
    // exiting now would kill work the program has not finished — measured:
    // `await close; await sleep(300); log('after')` lost 'after'. Wait until
    // the hook enters `run()`. That is only a lower bound for the entry having
    // settled — gjs enters `run()` while a top-level await is still pending —
    // which is why the work that await waits on must be counted in _pending.
    if (!loop.is_running()) {
        _owed = true;
        awaitEntrySettle(loop);
        return;
    }
    exitParked();
}

function awaitEntrySettle(loop: GLib.MainLoop): void {
    const GLibModule = glib();
    if (!GLibModule || _polling) return;
    _polling = true;
    GLibModule.timeout_add(GLibModule.PRIORITY_DEFAULT, 20, () => {
        // Acquired again, a timer or request appeared, or the loop was replaced: whoever
        // changed that re-runs the idle check when it drains.
        if (_loop !== loop || _holds !== 0 || _pending !== 0) {
            _polling = false;
            return GLibModule.SOURCE_REMOVE;
        }
        if (!loop.is_running()) return GLibModule.SOURCE_CONTINUE;
        _polling = false;
        exitParked();
        return GLibModule.SOURCE_REMOVE;
    });
}

function exitParked(): void {
    // gjs's eval_module hook drives loop.run() and quit() does not lift it
    // (measured). Exit through process.exit(), which schedules the syscall on
    // an idle source and drives the default context until it fires — the only
    // reliable teardown from inside a parked hook.
    const proc = (globalThis as { process?: { exit?: (code?: number) => void; exitCode?: number } }).process;
    const GLibModule = glib();
    if (typeof proc?.exit !== 'function' || !GLibModule) {
        quitMainLoop();
        proc?.exit?.(proc.exitCode ?? 0);
        return;
    }
    if (_exiting) return;
    _exiting = true;
    const loop = _loop;
    // Deferred so the releasing call returns to its caller (which may still
    // have code to run, e.g. console.log) before the process exits — and
    // re-checked, because that code may start new work: the untrack that got
    // us here runs before the microtasks of the callback it just delivered.
    GLibModule.timeout_add(GLibModule.PRIORITY_DEFAULT, 0, () => {
        _exiting = false;
        if (_loop !== loop || _holds !== 0) return GLibModule.SOURCE_REMOVE;
        if (_pending !== 0) {
            _owed = true;
            return GLibModule.SOURCE_REMOVE;
        }
        const code = proc.exitCode ?? 0;
        quitMainLoop();
        proc.exit!(code);
        return GLibModule.SOURCE_REMOVE;
    });
}

/**
 * Quit the MainLoop created by `ensureMainLoop()`. Idempotent, no-op on Node.js.
 *
 * Calling `quit()` on a loop that hasn't started yet pre-quits it — when the
 * `setMainLoopHook` later fires and calls `run()`, it returns immediately.
 * This is used by `@gjsify/unit` to prevent the loop from blocking after tests.
 */
export function quitMainLoop(): void {
    if (_loop) {
        _loop.quit();
        _created = false;
        _armed = false;
        _loop = null;
        _holds = 0;
        _ownsLoop = false;
        _owed = false;
    }
}

/** Monotonic clock in milliseconds: `GLib.get_monotonic_time()` under GJS (~0.1 µs), `performance.now()` elsewhere. */
export function monotonicMs(): number {
    const GLibModule = glib();
    return GLibModule
        ? GLibModule.get_monotonic_time() / 1000
        : (globalThis as unknown as { performance: { now(): number } }).performance.now();
}

export interface LagMonitorOptions {
    /** Tick interval. Default 10 ms: fine enough to time a 16 ms frame budget, 100 wakeups/s while armed. */
    intervalMs?: number;
    /** A tick later than this is a stall, reported to `onStall`. Default 50 ms. */
    thresholdMs?: number;
    /** Called for every tick with its lateness in ms. */
    onSample?: (latenessMs: number) => void;
    /** Called for a tick whose lateness exceeds `thresholdMs`. */
    onStall?: (latenessMs: number) => void;
    /** Samples kept for {@link LagMonitor.samples}; the oldest are overwritten. Default 100 000. */
    maxSamples?: number;
}

export interface LagMonitor {
    /** Lateness of every kept tick in ms, oldest first. */
    samples(): number[];
    /** Ticks seen since start, including ones no longer kept. */
    readonly ticks: number;
    /** Ticks later than `thresholdMs`. */
    readonly stalls: number;
    /** Largest lateness seen, ms. */
    readonly maxMs: number;
    /** Remove the timer. Idempotent. */
    stop(): void;
}

/**
 * Measure how late the main loop runs a short timer: `lateness = elapsed − interval`.
 *
 * A source that fires again only after the code that blocked it has returned,
 * so this reports THAT the loop stopped and for how long — never which
 * function. Attribute with spans, or the profiler (`gjs --profile`).
 *
 * Under GJS the source is `GLib.PRIORITY_HIGH`, above GTK's own frame work, so
 * a busy redraw does not starve it, and it does not keep the process alive.
 * Elsewhere an unref'd `setInterval` stands in, so the same code and test run
 * on Node. Armed it wakes the process `1000 / intervalMs` times a second:
 * a debugging and test mode, not a production default.
 */
export function startLagMonitor(options: LagMonitorOptions = {}): LagMonitor {
    const intervalMs = options.intervalMs ?? 10;
    const thresholdMs = options.thresholdMs ?? 50;
    const cap = options.maxSamples ?? 100_000;
    const ring: number[] = [];
    let ticks = 0;
    let stalls = 0;
    let maxMs = 0;
    let last = monotonicMs();

    const tick = (): void => {
        const now = monotonicMs();
        const lateness = Math.max(0, now - last - intervalMs);
        last = now;
        ring[ticks % cap] = lateness;
        ticks += 1;
        if (lateness > maxMs) maxMs = lateness;
        options.onSample?.(lateness);
        if (lateness > thresholdMs) {
            stalls += 1;
            options.onStall?.(lateness);
        }
    };

    let stop: () => void;
    const GLibModule = glib();
    if (GLibModule) {
        const id = GLibModule.timeout_add(GLibModule.PRIORITY_HIGH, intervalMs, () => {
            tick();
            return GLibModule.SOURCE_CONTINUE;
        });
        stop = () => {
            if (id !== 0 && GLibModule.MainContext.default().find_source_by_id(id)) GLibModule.source_remove(id);
        };
    } else {
        const timer = setInterval(tick, intervalMs);
        (timer as { unref?: () => void }).unref?.();
        stop = () => clearInterval(timer);
    }

    let stopped = false;
    return {
        samples: () => (ticks <= cap ? ring.slice() : [...ring.slice(ticks % cap), ...ring.slice(0, ticks % cap)]),
        get ticks() {
            return ticks;
        },
        get stalls() {
            return stalls;
        },
        get maxMs() {
            return maxMs;
        },
        stop: () => {
            if (stopped) return;
            stopped = true;
            stop();
        },
    };
}
