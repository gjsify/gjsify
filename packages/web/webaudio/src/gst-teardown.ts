// Guaranteed NULL-state teardown for every GStreamer pipeline this package
// creates.
//
// GStreamer requires a pipeline to reach `GST_STATE_NULL` before its last
// reference goes away. Drop a PLAYING one and it prints, per element:
//
//   GStreamer-CRITICAL **: Trying to dispose element src, but it is in PLAYING
//   instead of the NULL state. You need to explicitly set elements to the NULL
//   state before dropping the final reference, to allow them to clean up.
//
// Two ways that happened here, and a per-call-site `set_state(NULL)` fixes
// neither:
//
//  1. `GstPlayer` defers its NULL transition to a LOW-priority GLib idle on
//     purpose — `autoaudiosink` teardown flushes the audio device, which costs
//     several ms and drops frames when SFX fire during gameplay. An idle that
//     the main loop never reaches (the app quit first) simply never runs.
//  2. A pipeline still PLAYING at exit was never handed to a cleanup path at
//     all — the ordinary case of quitting a game while a sound plays.
//
// Both are the same shape: teardown that depends on the process living long
// enough. So ownership moves here — every pipeline is REGISTERED on creation and
// removed only once it has actually reached NULL, and `stopAllPipelines()`
// drains whatever is left. It is wired to `GApplication::shutdown`, which fires
// while the main loop is still alive, so the deferred transitions can complete.
//
// A GTK app is not the only host, though: a plain script or a unit-test bundle
// has no `GApplication` at all, and its pipelines were disposed in PLAYING for
// exactly the same reason (the webaudio spec suite printed one on every run).
// So BOTH exits are covered — `GApplication::shutdown` for an app, and
// `process.on('exit')` for everything else — each registered at most once, and
// both harmless together because `stopPipeline()` is idempotent.
//
// The bus watch belongs here for the same reason. A watch is a GLib source of the main context: it
// keeps its callback, and through it the player, its samples and the pipeline, until somebody
// takes it off. Reaching NULL does not do that.
//
// Nor does the collector come for the two files that every bus holds. It sees a small object there, so
// it does not hurry, and a game that plays short sounds was at the limit of 1024 after some 500 of
// them. A pipeline at NULL therefore gives up its bus: nothing may ask a stopped one for it.
//
// None of this may wait for an audio device that does not open. A pipeline opens its device on a
// streaming thread, between its start and the first ASYNC_DONE, and holds locks meanwhile: a state
// change, a volume, a query from the main thread then wait as long as the device does. So one that
// is still at it is stopped later, once it is through; at the exit, which has no later, all of them
// together get half a second.
//
// Registration is opportunistic and retried: `Gio.Application.get_default()` is
// null until the app is constructed, and `globalThis.process` only exists once
// the `@gjsify/process` polyfill is registered.

import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import { Gst } from './gst-init.js';
import { PLAY_SINK } from './gst-output.js';
import type Gst1 from '@girs/gst-1.0';

interface Live {
    /** When it was started (monotonic, µs). */
    readonly since: number;
    /** Its device is open, or it failed. */
    settled: boolean;
}

/** Pipelines created by this package that have not reached NULL yet. */
const LIVE_PIPELINES = new Map<Gst1.Element, Live>();

/** Those of them with a bus watch: GStreamer logs an error for a watch taken off twice. */
const WATCHED_PIPELINES = new Set<Gst1.Element>();

/** Pipelines whose sound is over, oldest first, waiting to be brought to NULL. */
const ENDED_PIPELINES: Gst1.Element[] = [];

/** Pipelines to be stopped as soon as their device is open. */
const OPENING_PIPELINES = new Set<Gst1.Element>();

/** How often those are looked at. */
const OPENED_POLL_MS = 50;

/** A device that takes longer than this counts as one that never opens. */
const DEVICE_HANGS_AFTER_US = 5_000_000;

/** How long the exit waits, for all of them together. */
const EXIT_WAIT_US = 500_000;

/** How long a pipeline whose sound is over waits for an idle main loop before it is stopped anyway. */
const STOP_ANYWAY_MS = 250;

let idleSource: number | null = null;
let timerSource: number | null = null;
let openingSource: number | null = null;

let appHookInstalled = false;
let processHookInstalled = false;

/** The `process.on('exit', …)` slice this module uses, when one is registered. */
interface _ProcessExitHost {
    process?: { on?: (event: string, listener: () => void) => unknown };
}

/**
 * Connect `stopAllPipelines()` to whichever exit this host actually has — the
 * default `GApplication`'s `shutdown` signal and/or `process`'s `exit` event.
 * Each is installed at most once and skipped (retried by the next caller) while
 * the corresponding host object does not exist yet.
 */
function ensureShutdownHook(): void {
    if (!appHookInstalled) {
        const app = Gio.Application.get_default();
        if (app) {
            app.connect('shutdown', () => stopAllPipelines());
            appHookInstalled = true;
        }
    }

    if (!processHookInstalled) {
        const proc = (globalThis as unknown as _ProcessExitHost).process;
        if (typeof proc?.on === 'function') {
            proc.on('exit', () => stopAllPipelines());
            processHookInstalled = true;
        }
    }
}

/** Register a pipeline as live. Call right after it is created. */
export function trackPipeline(pipeline: Gst1.Element): void {
    LIVE_PIPELINES.set(pipeline, { since: GLib.get_monotonic_time(), settled: false });
    ensureShutdownHook();
}

/** Hand every bus message of `pipeline` to `onMessage`, on the main thread, until it is stopped. */
export function watchPipeline(pipeline: Gst1.Element, onMessage: (msg: Gst1.Message) => void): void {
    WATCHED_PIPELINES.add(pipeline);
    pipeline.get_bus()!.add_watch(GLib.PRIORITY_DEFAULT, (_bus: Gst1.Bus, msg: Gst1.Message) => {
        // What a pipeline says once it is through with its device, one way or the other.
        if (msg.type === Gst.MessageType.ASYNC_DONE || msg.type === Gst.MessageType.ERROR) {
            LIVE_PIPELINES.get(pipeline)!.settled = true;
        }
        onMessage(msg);
        return GLib.SOURCE_CONTINUE;
    });
}

/** Whether a call into `pipeline` may have to wait for its device. Never waits itself. */
function mayBeOpeningDevice(pipeline: Gst1.Element): boolean {
    if (LIVE_PIPELINES.get(pipeline)?.settled !== false) return false;
    if (!(pipeline as Gst1.Bin).get_by_name(PLAY_SINK)) return false;
    return pipeline.get_state(0)[0] === Gst.StateChangeReturn.ASYNC;
}

/** Whether some sound waits for a device that does not open: the next one would as well. */
export function someDeviceHangs(): boolean {
    const latest = GLib.get_monotonic_time() - DEVICE_HANGS_AFTER_US;
    for (const [pipeline, { since }] of LIVE_PIPELINES) {
        if (since > latest || !mayBeOpeningDevice(pipeline)) continue;
        // Without a pad there it still waits for its data, from a slow server for example.
        if ((pipeline as Gst1.Bin).get_by_name(PLAY_SINK)!.numsinkpads > 0) return true;
    }
    return false;
}

function unwatchPipeline(pipeline: Gst1.Element): void {
    if (WATCHED_PIPELINES.delete(pipeline)) pipeline.get_bus()!.remove_watch();
}

/**
 * Stop a pipeline whose sound is over, without making the caller wait.
 *
 * The way to NULL flushes the audio device and takes several ms, which dropped frames when it ran
 * in the bus callback of every short sound. So it waits for an idle main loop. One that draws
 * without a pause never gets there, and then a timer stops the oldest quarter at each tick: a few
 * at a time, and the queue cannot grow faster than it is worked off.
 *
 * The watch goes at once. That is cheap, also from inside its own callback, and lets go of the
 * player and its samples.
 */
export function stopPipelineSoon(pipeline: Gst1.Element): void {
    unwatchPipeline(pipeline);
    ENDED_PIPELINES.push(pipeline);
    idleSource ??= GLib.idle_add(GLib.PRIORITY_LOW, () => {
        stopOldest(1);
        if (ENDED_PIPELINES.length > 0) return GLib.SOURCE_CONTINUE;
        idleSource = null;
        return GLib.SOURCE_REMOVE;
    });
    timerSource ??= GLib.timeout_add(GLib.PRIORITY_DEFAULT, STOP_ANYWAY_MS, () => {
        stopOldest(Math.ceil(ENDED_PIPELINES.length / 4));
        if (ENDED_PIPELINES.length > 0) return GLib.SOURCE_CONTINUE;
        timerSource = null;
        return GLib.SOURCE_REMOVE;
    });
}

/** Stop those now, for a caller after whom the main loop may not turn again. */
export function stopEndedPipelines(): void {
    stopOldest(ENDED_PIPELINES.length);
}

function stopOldest(count: number): void {
    for (const pipeline of ENDED_PIPELINES.splice(0, count)) stopPipeline(pipeline);
}

/**
 * Bring one tracked pipeline to NULL and forget it, or have that done as soon as its device is
 * open. Idempotent, and a no-op for a pipeline that some other path already tore down — which is
 * what makes the deferred {@link stopPipelineSoon} safe to race against shutdown.
 */
export function stopPipeline(pipeline: Gst1.Element): void {
    if (!LIVE_PIPELINES.has(pipeline)) return;
    unwatchPipeline(pipeline);
    if (!mayBeOpeningDevice(pipeline)) {
        bringToNull(pipeline);
        return;
    }
    OPENING_PIPELINES.add(pipeline);
    openingSource ??= GLib.timeout_add(GLib.PRIORITY_DEFAULT, OPENED_POLL_MS, () => {
        for (const opening of OPENING_PIPELINES) {
            // Nobody watches its bus any more.
            const failed = opening.get_bus()!.pop_filtered(Gst.MessageType.ERROR) !== null;
            if (failed || !mayBeOpeningDevice(opening)) bringToNull(opening);
        }
        if (OPENING_PIPELINES.size > 0) return GLib.SOURCE_CONTINUE;
        openingSource = null;
        return GLib.SOURCE_REMOVE;
    });
}

function bringToNull(pipeline: Gst1.Element): void {
    LIVE_PIPELINES.delete(pipeline);
    OPENING_PIPELINES.delete(pipeline);
    pipeline.set_state(Gst.State.NULL);
    // Its threads are gone and its watch is off, so nobody else uses the bus. The dispose closes its
    // files, which dropping the reference would not do before the collector drops the wrapper.
    const bus = pipeline.get_bus();
    pipeline.set_bus(null);
    bus?.run_dispose();
}

/**
 * Bring every still-live pipeline to NULL: for the exit, so it waits a little for a device that is
 * just opening. One that does not open in that time is left as it is. Safe to call more than once.
 */
export function stopAllPipelines(): void {
    const deadline = GLib.get_monotonic_time() + EXIT_WAIT_US;
    // oxlint-disable-next-line unicorn/no-useless-spread -- the COPY is the point: a Map iterator is live, and `set_state(NULL)` can dispatch a bus message that re-enters `stopPipeline` for a DIFFERENT pipeline mid-iteration
    for (const pipeline of [...LIVE_PIPELINES.keys()]) {
        while (mayBeOpeningDevice(pipeline) && GLib.get_monotonic_time() < deadline) GLib.usleep(1000);
        stopPipeline(pipeline);
    }
}

/** How many pipelines are currently tracked — for tests. */
export function livePipelineCount(): number {
    return LIVE_PIPELINES.size;
}
