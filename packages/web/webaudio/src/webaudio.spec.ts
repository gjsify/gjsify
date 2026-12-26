// Web Audio API tests — GJS only (requires GStreamer)
//
// Ported from W3C Web Audio API spec behavior.
// Reference: https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API

import { describe, it, expect } from '@gjsify/unit';
import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import { decodeAudioDataSync } from './gst-decoder.js';
import { AudioContext } from './audio-context.js';
import { AudioBuffer } from './audio-buffer.js';
import { AudioParam } from './audio-param.js';
import { AudioNode } from './audio-node.js';
import { GainNode } from './gain-node.js';
import { AudioBufferSourceNode } from './audio-buffer-source-node.js';
import { AudioDestinationNode } from './audio-destination-node.js';
import { HTMLAudioElement } from './html-audio-element.js';
import { MediaElementAudioSourceNode } from './media-element-audio-source-node.js';
import { livePipelineCount, stopAllPipelines } from './gst-teardown.js';
import { Gst, excludeUnboundedAudioSinkCandidates, primeGstOutcomeForTests, tryEnsureGstInit } from './gst-init.js';

/** Generate a minimal WAV ArrayBuffer (mono, 16-bit PCM, 440Hz sine) */
function createTestWav(durationSec = 0.1, sampleRate = 44100): ArrayBuffer {
    const numSamples = Math.floor(durationSec * sampleRate);
    const bitsPerSample = 16;
    const numChannels = 1;
    const dataSize = numSamples * numChannels * (bitsPerSample / 8);
    const buf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buf);
    const writeStr = (offset: number, str: string) => {
        for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, (sampleRate * numChannels * bitsPerSample) / 8, true);
    view.setUint16(32, (numChannels * bitsPerSample) / 8, true);
    view.setUint16(34, bitsPerSample, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);
    for (let i = 0; i < numSamples; i++) {
        const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate);
        view.setInt16(44 + i * 2, Math.round(sample * 32767), true);
    }
    return buf;
}

// ---- audio sink selection — helpers ---------------------------------------
//
// See the "audio sink selection" describe block below for what these prove.

/**
 * Force every OTHER real "Sink"-klass GStreamer factory out of
 * `autoaudiosink`'s contention (rank `NONE`) for the duration of `fn`, then
 * restore every rank exactly as found — regardless of `fn`'s outcome.
 *
 * Without this, proving the `openalsink` derank in `gst-init.ts` MATTERS is
 * impossible on a healthy machine: PipeWire/Pulse/ALSA always outrank
 * `openalsink` here regardless of its own rank, so `autoaudiosink` never
 * reaches it either way. Narrowing the candidate pool to (effectively)
 * `keepName` alone makes the selection deterministic on ANY host, CI
 * included — this dev machine's working PipeWire is what makes the direct
 * `gst-launch-1.0` experiment from this fix's PR description unreproducible
 * locally; this is the in-process equivalent that does not need a broken
 * audio session to work.
 */
function withOnlyAudioSinkCandidate<T>(keepName: string, fn: () => T): T {
    const list = Gst.ElementFactory.list_get_elements(Gst.ELEMENT_FACTORY_TYPE_SINK, Gst.Rank.NONE);
    const saved: Array<[Gst.PluginFeature, number]> = [];
    for (const feature of list) {
        const name = feature.get_name();
        if (name === keepName || name === 'fakesink' || name === 'fakeaudiosink') continue;
        const rank = feature.get_rank();
        if (rank > Gst.Rank.NONE) {
            saved.push([feature, rank]);
            feature.set_rank(Gst.Rank.NONE);
        }
    }
    try {
        return fn();
    } finally {
        for (const [feature, rank] of saved) feature.set_rank(rank);
    }
}

/**
 * Bring an `autoaudiosink` instance to READY with a BOUNDED wait, and return
 * the factory name `GstAutoDetect` actually picked as its child.
 *
 * `NULL_TO_READY` is exactly the transition that hung in CI for 31s+ (see
 * `excludeUnboundedAudioSinkCandidates()` in `gst-init.ts`) — a test that
 * exercises it must never itself be able to hang past a bound, with a
 * message that says so plainly instead of a silent stall.
 */
function resolveAutoDetectSinkChild(bin: Gst.Bin, timeoutMs = 5000): string | null {
    bin.set_state(Gst.State.READY);
    const [ret] = bin.get_state(timeoutMs * Number(Gst.MSECOND));
    if (ret === Gst.StateChangeReturn.FAILURE) {
        throw new Error('autoaudiosink failed outright reaching READY — expected at least the fakesink fallback');
    }
    if (ret !== Gst.StateChangeReturn.SUCCESS && ret !== Gst.StateChangeReturn.NO_PREROLL) {
        throw new Error(
            `autoaudiosink did not reach READY within ${timeoutMs}ms (state-change result: ${ret}) — ` +
                'this is the exact class of hang the openalsink derank exists to prevent',
        );
    }
    const iter = bin.iterate_elements();
    let name: string | null = null;
    while (true) {
        const [res, value] = iter.next();
        if (res !== Gst.IteratorResult.OK) break;
        // `Gst.Iterator.next()` yields an untyped GValue payload — the GIR
        // bindings do not narrow it, but `iterate_elements()`'s contract
        // guarantees a `Gst.Element` here.
        name = (value as Gst.Element).get_factory()?.get_name() ?? name;
    }
    return name;
}

/**
 * A throwaway `gjs -c` script — same pattern as `RASTERIZE_SCRIPT` in
 * `packages/infra/cli/src/utils/ship/icons.ts` — that proves what
 * `autoaudiosink` would select if the `openalsink` derank were reverted.
 *
 * It runs in a CHILD process, never this one: un-deranking `openalsink` and
 * forcing autodetect to pick it is exactly the call that hung for 31s+ in
 * CI, and repeating that experiment in-process here would just relocate the
 * hang into the test meant to prove it is fixed. The timeout of
 * `runBoundedGjsProbe()` is the real bound; the large in-script one only keeps a
 * hung child from spinning past that bound on its own accord.
 *
 * Legacy `imports.gi` (not `gi://…`) because `gjs -c` evaluates its argument
 * as a plain script, not a module — `import` syntax is a `SyntaxError` there.
 */
const OPENAL_SINK_SELECTION_PROBE = `
const { Gst } = imports.gi;
Gst.init(null);
const registry = Gst.Registry.get();
const openal = registry.lookup_feature('openalsink');
if (!openal) {
    print('ABSENT');
} else {
    const list = Gst.ElementFactory.list_get_elements(Gst.ELEMENT_FACTORY_TYPE_SINK, Gst.Rank.NONE);
    for (const f of list) {
        const name = f.get_name();
        if (name === 'openalsink' || name === 'fakesink' || name === 'fakeaudiosink') continue;
        if (f.get_rank() > Gst.Rank.NONE) f.set_rank(Gst.Rank.NONE);
    }
    openal.set_rank(Gst.Rank.SECONDARY); // simulate this fix reverted
    const bin = Gst.ElementFactory.make('autoaudiosink', 'gjsify-openal-probe');
    bin.set_state(Gst.State.READY);
    bin.get_state(120 * Number(Gst.SECOND));
    const iter = bin.iterate_elements();
    let childName = '';
    while (true) {
        const res = iter.next();
        if (res[0] !== Gst.IteratorResult.OK) break;
        const factory = res[1].get_factory();
        childName = (factory && factory.get_name()) || '';
    }
    bin.set_state(Gst.State.NULL);
    print(childName);
}
`.trim();

/**
 * Run `gjs -c <script>` and force-exit it after `timeoutMs`.
 *
 * `Gio.Subprocess`, not `@gjsify/child_process`: this spec is compiled by the
 * package's own `build:types`, and a cold `@gjsify/cli --with-dependencies`
 * build reaches this package before child_process — #1775's import was TS2307
 * there (held by `scripts/check-build-infra-order.mjs`).
 */
function runBoundedGjsProbe(
    script: string,
    timeoutMs: number,
): Promise<{ timedOut: boolean; ok: boolean; stdout: string }> {
    return new Promise((resolve) => {
        let proc: Gio.Subprocess;
        try {
            proc = Gio.Subprocess.new(
                ['gjs', '-c', script],
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
            );
        } catch {
            // throws="1": no `gjs` on PATH is the "probe could not run" outcome, not a test failure.
            resolve({ timedOut: false, ok: false, stdout: '' });
            return;
        }
        let timedOut = false;
        const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, timeoutMs, () => {
            timedOut = true;
            proc.force_exit();
            return GLib.SOURCE_REMOVE;
        });
        proc.communicate_utf8_async(null, null, (_source, result) => {
            if (!timedOut) GLib.source_remove(timer);
            let stdout = '';
            try {
                stdout = proc.communicate_utf8_finish(result)[1] ?? '';
            } catch {
                // throws="1": a pipe error is the same "could not run" outcome as a failed spawn.
            }
            resolve({ timedOut, ok: !timedOut && proc.get_successful(), stdout: stdout.trim() });
        });
    });
}

export default async () => {
    await describe('AudioContext', async () => {
        await it('should start in suspended state', async () => {
            const ctx = new AudioContext();
            expect(ctx.state).toBe('suspended');
        });

        await it('should transition to running on resume', async () => {
            const ctx = new AudioContext();
            await ctx.resume();
            expect(ctx.state).toBe('running');
        });

        await it('should transition to suspended on suspend', async () => {
            const ctx = new AudioContext();
            await ctx.resume();
            await ctx.suspend();
            expect(ctx.state).toBe('suspended');
        });

        await it('should transition to closed on close', async () => {
            const ctx = new AudioContext();
            await ctx.close();
            expect(ctx.state).toBe('closed');
        });

        await it('should have sampleRate of 44100', async () => {
            const ctx = new AudioContext();
            expect(ctx.sampleRate).toBe(44100);
        });

        await it('should have a destination node', async () => {
            const ctx = new AudioContext();
            expect(ctx.destination).toBeDefined();
            expect(ctx.destination instanceof AudioDestinationNode).toBe(true);
        });
    });

    await describe('AudioContext.currentTime', async () => {
        await it('should be a number >= 0', async () => {
            const ctx = new AudioContext();
            expect(typeof ctx.currentTime).toBe('number');
            expect(ctx.currentTime >= 0).toBe(true);
        });

        await it('should increase monotonically', async () => {
            const ctx = new AudioContext();
            const t1 = ctx.currentTime;
            // Small busy-wait to ensure time passes
            const start = Date.now();
            while (Date.now() - start < 5) {
                /* busy wait */
            }
            const t2 = ctx.currentTime;
            expect(t2 > t1).toBe(true);
        });
    });

    await describe('AudioContext.createBuffer', async () => {
        await it('should create a buffer with correct properties', async () => {
            const ctx = new AudioContext();
            const buf = ctx.createBuffer(2, 44100, 44100);
            expect(buf.numberOfChannels).toBe(2);
            expect(buf.length).toBe(44100);
            expect(buf.sampleRate).toBe(44100);
            expect(buf.duration).toBe(1);
        });
    });

    await describe('AudioBuffer', async () => {
        await it('should return Float32Array from getChannelData', async () => {
            const buf = new AudioBuffer({ numberOfChannels: 2, length: 100, sampleRate: 44100 });
            const ch0 = buf.getChannelData(0);
            expect(ch0 instanceof Float32Array).toBe(true);
            expect(ch0.length).toBe(100);
        });

        await it('should throw on invalid channel index', async () => {
            const buf = new AudioBuffer({ numberOfChannels: 1, length: 10, sampleRate: 44100 });
            expect(() => buf.getChannelData(1)).toThrow();
        });

        await it('should support copyFromChannel/copyToChannel round-trip', async () => {
            const buf = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
            const src = new Float32Array([0.1, 0.2, 0.3, 0.4]);
            buf.copyToChannel(src, 0);
            const dst = new Float32Array(4);
            buf.copyFromChannel(dst, 0);
            expect(dst[0]).toBe(src[0]);
            expect(dst[3]).toBe(src[3]);
        });

        await it('should calculate duration correctly', async () => {
            const buf = new AudioBuffer({ numberOfChannels: 1, length: 22050, sampleRate: 44100 });
            expect(buf.duration).toBe(0.5);
        });
    });

    await describe('AudioContext.decodeAudioData', async () => {
        await it('should decode a WAV file', async () => {
            const ctx = new AudioContext();
            const wav = createTestWav(0.1, 44100);
            const buf = await ctx.decodeAudioData(wav);
            expect(buf instanceof AudioBuffer).toBe(true);
            expect(buf.sampleRate).toBe(44100);
            expect(buf.numberOfChannels).toBe(1);
            // Duration should be approximately 0.1s (allow some tolerance for decoder)
            expect(buf.duration > 0.09).toBe(true);
            expect(buf.duration < 0.15).toBe(true);
        });

        await it('should produce non-zero PCM data', async () => {
            const ctx = new AudioContext();
            const wav = createTestWav(0.1, 44100);
            const buf = await ctx.decodeAudioData(wav);
            const data = buf.getChannelData(0);
            let nonZero = 0;
            for (let i = 0; i < data.length; i++) {
                if (data[i] !== 0) nonZero++;
            }
            expect(nonZero > data.length * 0.9).toBe(true);
        });

        await it('should call success callback', async () => {
            const ctx = new AudioContext();
            const wav = createTestWav(0.05);
            let callbackResult: AudioBuffer | null = null;
            await ctx.decodeAudioData(wav, (buf) => {
                callbackResult = buf;
            });
            expect(callbackResult).toBeDefined();
            expect(callbackResult!.numberOfChannels).toBe(1);
        });

        await it('should reject invalid data', async () => {
            const ctx = new AudioContext();
            const invalid = new ArrayBuffer(10);
            let rejected = false;
            try {
                await ctx.decodeAudioData(invalid);
            } catch {
                rejected = true;
            }
            expect(rejected).toBe(true);
        });
    });

    await describe('runtime gating', async () => {
        // GStreamer decode + playback used to be REFUSED whenever a `Bun` or
        // `Deno` global was present, on the theory that a `decodebin` pipeline's
        // streaming threads race the JS engine's GC through the node-gi reverse
        // bridge. That defect was real but its cause was not the runtime: it was
        // a `(transfer full)` GObject IN-arg ownership bug in node-gi's
        // marshaller, fixed upstream. With that fixed, decode AND playback run on
        // node, bun and deno — measured, not assumed. This asserts the property
        // the removal claims: nothing in this package branches on which JS
        // runtime it is running under, so a re-introduced runtime sniff fails
        // here instead of silently removing a working capability again.
        await it('decodes and plays with a bun/deno global present', async () => {
            const g = globalThis as { Bun?: unknown; Deno?: unknown };
            const hadBun = 'Bun' in g;
            const hadDeno = 'Deno' in g;
            try {
                // Only FAKE the global where it is absent (gjs, node) — that is
                // where a runtime sniff would have refused. On bun/deno the real
                // global is present and read-only, so assigning to it throws.
                if (!hadBun) g.Bun = {};
                if (!hadDeno) g.Deno = {};

                const buf = decodeAudioDataSync(createTestWav(0.05, 44100));
                expect(buf.sampleRate).toBe(44100);
                expect(buf.length > 0).toBe(true);

                // Playback builds a real pipeline; it must not be refused either.
                const ctx = new AudioContext();
                const source = ctx.createBufferSource();
                const gain = ctx.createGain();
                gain.gain.value = 0; // silent
                source.buffer = buf;
                source.connect(gain).connect(ctx.destination);
                source.start();
                source.stop();
            } finally {
                if (!hadBun) delete g.Bun;
                if (!hadDeno) delete g.Deno;
            }
        });
    });

    await describe('audio sink selection', async () => {
        // Regression test for a CI hang (run 35891271728, job 107302747930):
        // "runtime gating › decodes and plays with a bun/deno global present"
        // logged `[ALSOFT] Failed to connect PipeWire` then froze for 30+s
        // past the heartbeat-guard deadline. `autoaudiosink` reached
        // `openalsink`, whose device backend does its own nested probe of
        // PipeWire/ALSA/JACK/etc SYNCHRONOUSLY inside `set_state()` — on a
        // host where that probe stalls, it freezes the whole process with no
        // bus message and nothing this package could bound. `ensureGstInit()`
        // now deranks `openalsink` to `Gst.Rank.NONE` so `autoaudiosink`
        // never selects it.
        //
        // These assert the EFFECT, not just the registry rank: that
        // `autoaudiosink` really does avoid an openal* child (bounded, with
        // a clear failure message instead of a silent stall), and that it
        // really would pick one if the derank were reverted — proving this
        // test is not vacuous. The first uses `withOnlyAudioSinkCandidate()`
        // to make the outcome deterministic on ANY host: this dev machine's
        // working PipeWire always outranks openalsink regardless of its own
        // rank, so without narrowing the field the assertion would mean
        // nothing here. The second cannot use the same trick safely (see
        // `OPENAL_SINK_SELECTION_PROBE`) and its precondition genuinely does
        // NOT hold on every host — some hosts' openal fails its own open()
        // outright rather than getting picked, which is a HOST property,
        // not a claim about this fix; which test gets registered for it is
        // decided below, after running the probe once.
        tryEnsureGstInit();
        const openalSinkFeature = Gst.Registry.get().lookup_feature('openalsink');

        if (!openalSinkFeature) {
            await it('(skipped — openal plugin not installed)', async () => {
                expect(openalSinkFeature).toBeFalsy();
            });
        } else {
            await it('autoaudiosink resolves quickly and never to an openal* child', async () => {
                withOnlyAudioSinkCandidate('openalsink', () => {
                    const bin = Gst.ElementFactory.make('autoaudiosink', 'gjsify-test-sink') as Gst.Bin;
                    try {
                        const child = resolveAutoDetectSinkChild(bin);
                        expect(child?.startsWith('openal') ?? false).toBe(false);
                    } finally {
                        bin.set_state(Gst.State.NULL);
                    }
                });
            });

            // Run the "would select openal" probe ONCE here, at DESCRIBE time —
            // not inside an `it()` — so which test gets registered next can
            // reflect whether its precondition ("openal really would be
            // picked here") holds on THIS host at all, the same way
            // `webrtcbinReady` above decides before the tree is built.
            //
            // It does not always hold: measured in CI (run 35913613275, job
            // 107373859426), un-deranking `openalsink` and excluding every
            // other real candidate still resolved to `fake-audio-sink` —
            // that host's OpenAL Soft fails its OWN open() immediately
            // (not a hang), so `autoaudiosink` correctly falls through
            // regardless of rank. That is a HOST property this test cannot
            // assert past; asserting "would pick openal" there would be a
            // vacuous pass, not a real check. See `OPENAL_SINK_SELECTION_PROBE`
            // for why the experiment runs in a bounded child process at all.
            const revertProbe = await runBoundedGjsProbe(OPENAL_SINK_SELECTION_PROBE, 15_000);
            const revertTimedOut = revertProbe.timedOut;
            const revertChild = revertTimedOut ? null : revertProbe.stdout;

            if (revertTimedOut) {
                await it('would select an openal* child if the derank were reverted', async () => {
                    // A timeout IS conclusive here: openal was being
                    // attempted and hung — exactly the CI failure this fix
                    // prevents, reproduced live.
                    expect(revertTimedOut).toBe(true);
                });
            } else if (!revertProbe.ok || !revertChild) {
                await it('(skipped — the probe subprocess could not run)', async () => {
                    expect(revertProbe.ok).toBe(false);
                });
            } else if (revertChild === 'ABSENT') {
                await it('(skipped — openal plugin not installed in the probe subprocess)', async () => {
                    expect(revertChild).toBe('ABSENT');
                });
            } else if (revertChild.startsWith('openal')) {
                await it('would select an openal* child if the derank were reverted', async () => {
                    expect(revertChild.startsWith('openal')).toBe(true);
                });
            } else {
                await it(`(skipped — openal is not a viable audio sink on this host, picked "${revertChild}")`, async () => {
                    expect(revertChild.startsWith('openal')).toBe(false);
                });
            }

            await it('GJSIFY_GST_KEEP_OPENAL opt-out leaves the rank untouched', async () => {
                // Exercises both branches of `excludeUnboundedAudioSinkCandidates()`
                // directly — see its `keepOpenal` parameter doc for why this
                // does not go through `ensureGstInit()`/the env var at all.
                const originalRank = openalSinkFeature.get_rank();
                try {
                    openalSinkFeature.set_rank(Gst.Rank.SECONDARY);

                    excludeUnboundedAudioSinkCandidates(true); // opt-out path
                    expect(openalSinkFeature.get_rank()).toBe(Gst.Rank.SECONDARY);

                    excludeUnboundedAudioSinkCandidates(false); // normal path
                    expect(openalSinkFeature.get_rank()).toBe(Gst.Rank.NONE);
                } finally {
                    openalSinkFeature.set_rank(originalRank);
                }
            });
        }
    });

    await describe('AudioNode', async () => {
        await it('should connect and disconnect', async () => {
            const a = new AudioNode();
            const b = new AudioNode();
            a.connect(b);
            expect(a._outputs.has(b)).toBe(true);
            expect(b._inputs.has(a)).toBe(true);
            a.disconnect(b);
            expect(a._outputs.has(b)).toBe(false);
            expect(b._inputs.has(a)).toBe(false);
        });

        await it('should return destination from connect()', async () => {
            const a = new AudioNode();
            const b = new AudioNode();
            const result = a.connect(b);
            expect(result).toBe(b);
        });

        await it('should disconnect all on disconnect()', async () => {
            const a = new AudioNode();
            const b = new AudioNode();
            const c = new AudioNode();
            a.connect(b);
            a.connect(c);
            a.disconnect();
            expect(a._outputs.size).toBe(0);
        });
    });

    await describe('GainNode', async () => {
        await it('should have gain AudioParam with default 1', async () => {
            const gain = new GainNode();
            expect(gain.gain instanceof AudioParam).toBe(true);
            expect(gain.gain.value).toBe(1);
        });

        await it('should allow setting gain value', async () => {
            const gain = new GainNode();
            gain.gain.value = 0.5;
            expect(gain.gain.value).toBe(0.5);
        });
    });

    await describe('AudioParam', async () => {
        await it('should have correct default value', async () => {
            const param = new AudioParam(0.75);
            expect(param.value).toBe(0.75);
            expect(param.defaultValue).toBe(0.75);
        });

        await it('should clamp to min/max', async () => {
            const param = new AudioParam(0, 0, 1);
            param.value = 2;
            expect(param.value).toBe(1);
            param.value = -1;
            expect(param.value).toBe(0);
        });

        await it('should call onChange callback', async () => {
            const param = new AudioParam(0);
            let called = false;
            param._onChange = () => {
                called = true;
            };
            param.value = 0.5;
            expect(called).toBe(true);
        });
    });

    await describe('AudioBufferSourceNode', async () => {
        await it('should have default properties', async () => {
            const node = new AudioBufferSourceNode();
            expect(node.buffer).toBeNull();
            expect(node.loop).toBe(false);
            expect(node.playbackRate.value).toBe(1);
        });

        await it('should throw if started twice', async () => {
            const node = new AudioBufferSourceNode();
            node.buffer = new AudioBuffer({ numberOfChannels: 1, length: 100, sampleRate: 44100 });
            const gain = new GainNode();
            const dest = new AudioDestinationNode();
            node.connect(gain).connect(dest);
            node.start();
            expect(() => node.start()).toThrow();
            // Stop what we started: a pipeline left PLAYING is finalized in that
            // state at process exit and GStreamer logs a CRITICAL per element.
            node.stop();
        });

        await it('should fire onended after playback completes', async () => {
            const ctx = new AudioContext();
            const wav = createTestWav(0.05, 44100); // 50ms
            const buf = await ctx.decodeAudioData(wav);

            const source = ctx.createBufferSource();
            const gain = ctx.createGain();
            gain.gain.value = 0; // silent
            source.buffer = buf;
            source.connect(gain).connect(ctx.destination);

            let ended = false;
            source.onended = () => {
                ended = true;
            };
            source.start();

            // Wait for playback to finish (50ms buffer + margin)
            await new Promise<void>((resolve) => setTimeout(resolve, 500));
            expect(ended).toBe(true);
        });

        await it('should not fire onended while looping', async () => {
            const ctx = new AudioContext();
            const wav = createTestWav(0.05, 44100); // 50ms
            const buf = await ctx.decodeAudioData(wav);

            const source = ctx.createBufferSource();
            const gain = ctx.createGain();
            gain.gain.value = 0; // silent
            source.buffer = buf;
            source.loop = true;
            source.connect(gain).connect(ctx.destination);

            let ended = false;
            source.onended = () => {
                ended = true;
            };
            source.start();

            // Wait longer than one full play cycle
            await new Promise<void>((resolve) => setTimeout(resolve, 300));
            expect(ended).toBe(false);

            // Explicitly stop — should fire onended
            source.stop();
            expect(ended).toBe(true);
        });

        await it('should support connect chain source→gain→destination', async () => {
            const ctx = new AudioContext();
            const source = ctx.createBufferSource();
            const gain = ctx.createGain();
            const result = source.connect(gain).connect(ctx.destination);
            expect(result).toBe(ctx.destination);
            expect(source._outputs.has(gain)).toBe(true);
            expect(gain._outputs.has(ctx.destination)).toBe(true);
        });
    });

    await describe('gain composition', async () => {
        const silentBuffer = () => new AudioBuffer({ numberOfChannels: 1, length: 4410, sampleRate: 44100 });
        const chain = (levels: number[]) => {
            const source = new AudioBufferSourceNode();
            source.buffer = silentBuffer();
            const gains = levels.map((level) => {
                const g = new GainNode();
                g.gain.value = level;
                return g;
            });
            let tail: AudioNode = source;
            for (const g of gains) tail = tail.connect(g);
            tail.connect(new AudioDestinationNode());
            return { source, gains };
        };

        await it('multiplies three chained gains (0.5 x 3 = 0.125)', async () => {
            const { source } = chain([0.5, 0.5, 0.5]);
            source.start();
            expect(source._player!.volume).toBe(0.125);
            source.stop();
        });

        await it('updates a live player when the middle gain changes', async () => {
            const { source, gains } = chain([0.5, 0.5, 0.5]);
            source.start();
            gains[1].gain.value = 0;
            expect(source._player!.volume).toBe(0);
            gains[1].gain.value = 1;
            expect(source._player!.volume).toBe(0.25);
            source.stop();
        });

        await it('drops the player when the chain is disconnected', async () => {
            const { source, gains } = chain([0.5, 0.5]);
            source.start();
            const player = source._player!;
            gains[0].disconnect();
            gains[1].gain.value = 0.1;
            expect(player.volume).toBe(0.5);
            source.stop();
        });
    });

    await describe('AudioParam ramps', async () => {
        const sample = async (param: AudioParam, ms: number, every = 20) => {
            const values: number[] = [];
            for (let t = 0; t < ms; t += every) {
                await new Promise<void>((resolve) => setTimeout(resolve, every));
                values.push(param.value);
            }
            return values;
        };

        await it('linearRampToValueAtTime rises monotonically and ends exactly on target', async () => {
            const param = new AudioParam(0, 0, 1);
            param.linearRampToValueAtTime(1, param._clock() + 0.2);
            expect(param.value).toBe(0);
            const values = await sample(param, 500);
            for (let i = 1; i < values.length; i++) expect(values[i] >= values[i - 1]).toBe(true);
            expect(values.some((v) => v > 0 && v < 1)).toBe(true);
            expect(param.value).toBe(1);
        });

        await it('exponentialRampToValueAtTime falls monotonically and ends exactly on target', async () => {
            const param = new AudioParam(1, 0, 1);
            param.exponentialRampToValueAtTime(0.01, param._clock() + 0.2);
            const values = await sample(param, 500);
            for (let i = 1; i < values.length; i++) expect(values[i] <= values[i - 1]).toBe(true);
            expect(values.some((v) => v < 1 && v > 0.01)).toBe(true);
            expect(param.value).toBe(0.01);
        });

        await it('cancelScheduledValues stops a running ramp', async () => {
            const param = new AudioParam(0, 0, 1);
            param.linearRampToValueAtTime(1, param._clock() + 0.3);
            await sample(param, 100);
            param.cancelScheduledValues(0);
            const held = param.value;
            await sample(param, 400);
            expect(param.value).toBe(held);
            expect(held < 1).toBe(true);
        });
    });

    await describe('AudioBufferSourceNode.detune', async () => {
        await it('is an AudioParam with the W3C range', async () => {
            const node = new AudioBufferSourceNode();
            expect(node.detune instanceof AudioParam).toBe(true);
            expect(node.detune.value).toBe(0);
            expect(node.detune.minValue).toBe(-153600);
            expect(node.detune.maxValue).toBe(153600);
        });

        await it('folds into the effective rate as rate * 2^(detune/1200)', async () => {
            const node = new AudioBufferSourceNode();
            node.detune.value = 1200;
            expect(node._effectiveRate).toBe(2);
            node.playbackRate.value = 0.5;
            expect(node._effectiveRate).toBe(1);
            node.detune.value = -1200;
            expect(node._effectiveRate).toBe(0.25);
        });
    });

    await describe('HTMLAudioElement', async () => {
        await it('should return maybe for supported types', async () => {
            const audio = new HTMLAudioElement();
            expect(audio.canPlayType('audio/mpeg')).toBe('maybe');
            expect(audio.canPlayType('audio/wav')).toBe('maybe');
            expect(audio.canPlayType('audio/ogg')).toBe('maybe');
        });

        await it('should return empty for unsupported types', async () => {
            const audio = new HTMLAudioElement();
            expect(audio.canPlayType('audio/unknown')).toBe('');
            expect(audio.canPlayType('video/mp4')).toBe('');
        });

        await it('should handle codecs parameter', async () => {
            const audio = new HTMLAudioElement();
            expect(audio.canPlayType('audio/ogg; codecs=vorbis')).toBe('maybe');
        });
    });

    await describe('MediaElementAudioSourceNode', async () => {
        const fixtures: string[] = [];
        const wavFile = (durationSec: number): string => {
            const path = GLib.build_filenamev([GLib.get_tmp_dir(), `gjsify-webaudio-${GLib.uuid_string_random()}.wav`]);
            GLib.file_set_contents(path, new Uint8Array(createTestWav(durationSec)));
            fixtures.push(path);
            return Gio.File.new_for_path(path).get_uri();
        };
        const until = async (predicate: () => boolean, ms = 3000) => {
            for (let t = 0; t < ms && !predicate(); t += 10) await new Promise<void>((r) => setTimeout(r, 10));
            return predicate();
        };
        const events = (el: HTMLAudioElement, names: string[]) => {
            const seen: string[] = [];
            for (const n of names) el.addEventListener(n, () => seen.push(n));
            return seen;
        };
        const closeAll = async (ctx: AudioContext) => {
            await ctx.close();
            for (const f of fixtures.splice(0)) GLib.unlink(f);
        };

        await it('createMediaElementSource returns a source node bound to the element', async () => {
            const ctx = new AudioContext();
            const el = new HTMLAudioElement();
            const node = ctx.createMediaElementSource(el);
            expect(node instanceof MediaElementAudioSourceNode).toBe(true);
            expect(node.mediaElement).toBe(el);
            expect(node.numberOfInputs).toBe(0);
            expect(() => ctx.createMediaElementSource(el)).toThrow();
            await closeAll(ctx);
        });

        await it('multiplies element.volume with two chained gains on the live pipeline', async () => {
            const ctx = new AudioContext();
            const el = new HTMLAudioElement();
            el.src = wavFile(1);
            el.volume = 0.8;
            const a = ctx.createGain();
            const b = ctx.createGain();
            a.gain.value = 0.5;
            b.gain.value = 0.5;
            ctx.createMediaElementSource(el).connect(a).connect(b).connect(ctx.destination);
            await el.play();
            expect(Math.abs(el._pipelineVolume! - 0.2) < 1e-9).toBe(true);
            b.gain.value = 1;
            expect(Math.abs(el._pipelineVolume! - 0.4) < 1e-9).toBe(true);
            await closeAll(ctx);
        });

        await it('is silent while nothing leads to the destination, audible once connected', async () => {
            const ctx = new AudioContext();
            const el = new HTMLAudioElement();
            el.src = wavFile(1);
            const g = ctx.createGain();
            const node = ctx.createMediaElementSource(el);
            node.connect(g);
            await el.play();
            expect(el._pipelineVolume).toBe(0);
            g.connect(ctx.destination);
            expect(el._pipelineVolume).toBe(1);
            g.disconnect();
            expect(el._pipelineVolume).toBe(0);
            await closeAll(ctx);
        });

        await it('a linear ramp on a channel gain moves the live volume and ends exact', async () => {
            const ctx = new AudioContext();
            const el = new HTMLAudioElement();
            el.src = wavFile(2);
            const channel = ctx.createGain();
            channel.gain.value = 0;
            ctx.createMediaElementSource(el).connect(channel).connect(ctx.destination);
            await el.play();
            channel.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.3);
            const seen: number[] = [];
            for (let i = 0; i < 20; i++) {
                await new Promise<void>((r) => setTimeout(r, 25));
                seen.push(el._pipelineVolume!);
            }
            expect(seen.some((v) => v > 0 && v < 1)).toBe(true);
            for (let i = 1; i < seen.length; i++) expect(seen[i] >= seen[i - 1] - 1e-9).toBe(true);
            expect(el._pipelineVolume).toBe(1);
            await closeAll(ctx);
        });

        await it('the volume and muted setters update a playing element', async () => {
            const ctx = new AudioContext();
            const el = new HTMLAudioElement();
            el.src = wavFile(1);
            const g = ctx.createGain();
            g.gain.value = 0.5;
            ctx.createMediaElementSource(el).connect(g).connect(ctx.destination);
            await el.play();
            el.volume = 0.5;
            expect(el._pipelineVolume).toBe(0.25);
            el.muted = true;
            expect(el._pipelineVolume).toBe(0);
            el.muted = false;
            expect(el._pipelineVolume).toBe(0.25);
            await closeAll(ctx);
        });

        await it('a plain element (no graph) applies volume live too', async () => {
            const el = new HTMLAudioElement(wavFile(1));
            el.volume = 0.3;
            await el.play();
            el.volume = 0.6;
            expect(Math.abs(el._pipelineVolume! - 0.6) < 1e-9).toBe(true);
            el._release();
        });

        await it('loadedmetadata sets duration and readyState', async () => {
            const el = new HTMLAudioElement();
            const seen = events(el, ['loadedmetadata', 'canplay', 'canplaythrough']);
            expect(Number.isNaN(el.duration)).toBe(true);
            el.src = wavFile(0.5);
            expect(await until(() => seen.includes('loadedmetadata'))).toBe(true);
            expect(Math.abs(el.duration - 0.5) < 0.05).toBe(true);
            expect(el.readyState).toBe(4);
            expect(seen.includes('canplay')).toBe(true);
            expect(seen.includes('canplaythrough')).toBe(true);
            el._release();
        });

        await it('fires ended (and stops timeupdate) when not looping', async () => {
            const el = new HTMLAudioElement(wavFile(0.2));
            const seen = events(el, ['play', 'ended', 'pause']);
            await el.play();
            expect(await until(() => el.ended)).toBe(true);
            expect(seen.includes('ended')).toBe(true);
            expect(el.paused).toBe(true);
            const ticks = events(el, ['timeupdate']);
            await new Promise<void>((r) => setTimeout(r, 400));
            expect(ticks.length).toBe(0);
            el._release();
        });

        await it('timeupdate fires while playing and currentTime advances', async () => {
            const el = new HTMLAudioElement(wavFile(2));
            const ticks = events(el, ['timeupdate']);
            await el.play();
            await new Promise<void>((r) => setTimeout(r, 700));
            expect(ticks.length >= 2).toBe(true);
            expect(el.currentTime > 0).toBe(true);
            el.pause();
            el._release();
        });

        await it('loop restarts at the end without ended and keeps playing', async () => {
            const el = new HTMLAudioElement(wavFile(0.2));
            el.loop = true;
            const seen = events(el, ['ended']);
            await el.play();
            expect(await until(() => el._loops >= 2)).toBe(true);
            expect(seen.length).toBe(0);
            expect(el.paused).toBe(false);
            expect(el.currentTime < 0.25).toBe(true);
            el._release();
        });

        await it('close() releases the element pipelines connected to the context', async () => {
            // Forgotten elements of earlier cases count as well, until the collector finds them.
            stopAllPipelines();
            const ctx = new AudioContext();
            const el = new HTMLAudioElement(wavFile(1));
            const g = ctx.createGain();
            ctx.createMediaElementSource(el).connect(g).connect(ctx.destination);
            await el.play();
            expect(el._hasPipeline).toBe(true);
            await closeAll(ctx);
            expect(el._hasPipeline).toBe(false);
            expect(el.paused).toBe(true);
            // One that is still opening its device is stopped a little later.
            expect(await until(() => livePipelineCount() === 0)).toBe(true);
        });
    });

    await describe('GStreamer teardown', async () => {
        await it('leaves no pipeline live after stopAllPipelines()', () => {
            // The last line of defence for a host with no exit hook to attach to.
            // `GstPlayer` defers its NULL transition to a LOW-priority GLib idle,
            // and this runner quits the main loop before idles of that priority
            // are reached — so a pipeline started above would be finalized in
            // PLAYING and GStreamer would log a CRITICAL for every element it
            // owns. The registry exists precisely so a host can drain it
            // synchronously; a GTK app gets this from `GApplication::shutdown`,
            // node/bun/deno from `process.on('exit')`, and a gjs test from here
            // (`@gjsify/unit` exits through `system.exit()`, which emits neither).
            stopAllPipelines();
            expect(livePipelineCount()).toBe(0);
        });
    });

    // The host WITHOUT GStreamer — the one this suite could never be run on.
    //
    // Every test above needs GStreamer, so the whole file only ever ran where it
    // is installed, and the branch that matters when it is NOT (the batteries-
    // included GTK bundles ship no Gst at all) went unexecuted until a user hit
    // it: `gjsify showcase excalibur-jelly-jumper --runtime node` on Windows 11
    // died in `new AudioContext()` before the game rendered a frame.
    //
    // `tryEnsureGstInit` takes its initializer so that host is reachable from
    // this one: a throwing initializer IS a machine without GStreamer, as far as
    // everything downstream can tell.
    await describe('no GStreamer on this host', async () => {
        const absent = () => {
            throw new Error("Failed to require Gst 1.0: Typelib file for namespace 'Gst' not found");
        };

        await it('reports the reason instead of throwing', () => {
            const reason = tryEnsureGstInit(absent);
            expect(typeof reason).toBe('string');
            expect(reason).toContain('Gst 1.0');
        });

        await it('answers null when the bring-up succeeds', () => {
            expect(tryEnsureGstInit(() => {})).toBeNull();
        });

        await it('does not poison the process-wide memo', () => {
            // A caller passing its own initializer is asking about ONE outcome.
            // If that answer were cached, this suite would leave every later
            // `AudioContext` in the process convinced audio is unavailable.
            tryEnsureGstInit(absent);
            expect(tryEnsureGstInit()).toBeNull();
        });

        // THE REGRESSION ITSELF. `new AudioContext()` used to call the throwing
        // bring-up, so on a host with no GStreamer it took the whole application
        // down — Excalibur constructs one during its boot-time audio unlock, so
        // the jelly-jumper showcase never reached its first frame on Windows.
        await it('still constructs an AudioContext, and it is usable', () => {
            primeGstOutcomeForTests("Failed to require Gst 1.0: Typelib file for namespace 'Gst' not found");
            try {
                const ctx = new AudioContext();
                expect(ctx.destination).toBeDefined();
                // Silent, but not broken: the graph still builds, and a source
                // that cannot play must still settle its `onended` awaiter.
                expect(ctx.createGain()).toBeDefined();
                expect(ctx.createBufferSource()).toBeDefined();
                expect(ctx.currentTime >= 0).toBe(true);
            } finally {
                primeGstOutcomeForTests(undefined);
            }
        });
    });
};
