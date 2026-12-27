// What an AudioBufferSourceNode sends to its device: loop, rate, offset, duration — GJS-only.
//
// The device is an appsink that takes what comes without a clock, so the cases count and compare
// samples, and a busy machine makes them slower, never red. It takes nothing on its own either: how
// far a sound has got is up to the case. The expected frames are what Chromium renders for the same
// calls in an OfflineAudioContext.

import { describe, it, expect } from '@gjsify/unit';
import GLib from 'gi://GLib?version=2.0';
import { AudioContext } from './audio-context.js';
import type { AudioBuffer } from './audio-buffer.js';
import type { AudioBufferSourceNode } from './audio-buffer-source-node.js';
import { BufferCursor, type LoopSettings } from './buffer-cursor.js';
import { ensureGstInit, Gst } from './gst-init.js';
import { playThroughForTests } from './gst-output.js';
import type Gst1 from '@girs/gst-1.0';
import type GstApp1 from '@girs/gstapp-1.0';

const RATE = 8000;
/** 0.1 s; the value of a frame says which one it is. */
const FRAMES = 800;

function turn(): Promise<void> {
    return new Promise((resolve) => {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        });
    });
}

function ramp(ctx: AudioContext, channels = 1): AudioBuffer {
    const buffer = ctx.createBuffer(channels, FRAMES, RATE);
    for (let c = 0; c < channels; c++) {
        const samples = buffer.getChannelData(c);
        for (let i = 0; i < FRAMES; i++) samples[i] = ((i + 1) / 1024) * (c === 0 ? 1 : -1);
    }
    return buffer;
}

/** `0-799 160-399`: the runs of neighbouring frames in `frames`. */
function runs(frames: readonly number[]): string {
    const found: [number, number][] = [];
    for (const frame of frames) {
        const last = found.at(-1);
        if (last && frame === last[1] + 1) last[1] = frame;
        else found.push([frame, frame]);
    }
    return found.map(([from, to]) => `${from}-${to}`).join(' ');
}

/** A sound of its own context, and what has arrived of it. */
class Listener {
    readonly source: AudioBufferSourceNode;
    readonly samples: number[] = [];
    firstPts = -1;
    ended = 0;
    private readonly _ctx = new AudioContext();
    private _sink: GstApp1.AppSink | null = null;

    constructor(channels = 1) {
        this.source = this._ctx.createBufferSource();
        this.source.buffer = ramp(this._ctx, channels);
        this.source.connect(this._ctx.destination);
        this.source.onended = () => this.ended++;
    }

    get now(): number {
        return this._ctx.currentTime;
    }

    start(...args: Parameters<AudioBufferSourceNode['start']>): this {
        playThroughForTests(() => {
            const sink = Gst.ElementFactory.make('appsink', null)!;
            sink.set_property('sync', false);
            sink.set_property('max-buffers', 1);
            this._sink = sink as GstApp1.AppSink;
            return sink;
        });
        this.source.start(...args);
        playThroughForTests(null);
        return this;
    }

    async hear(samples: number): Promise<this> {
        while (this.samples.length < samples) await this._take();
        return this;
    }

    async hearAll(): Promise<this> {
        while (this.ended === 0) await this._take();
        return this;
    }

    get frames(): number[] {
        return this.samples.map((value) => Math.round(value * 1024) - 1);
    }

    async close(): Promise<void> {
        await this._ctx.close();
    }

    private async _take(): Promise<void> {
        for (let sample = this._pull(); sample; sample = this._pull()) {
            const buffer = sample.get_buffer()!;
            if (this.firstPts < 0) this.firstPts = Number(buffer.pts);
            const bytes = buffer.extract_dup(0, buffer.get_size());
            this.samples.push(...new Float32Array(new Uint8Array(bytes).buffer));
        }
        await turn();
    }

    private _pull(): Gst1.Sample | null {
        return this._sink!.try_pull_sample(0);
    }
}

type Case = { set?: Partial<LoopSettings>; start?: [number, number?, number?]; heard: string };

export default async () => {
    ensureGstInit();
    const part = { loop: true, loopStart: 0.02, loopEnd: 0.05 };

    await describe('AudioBufferSourceNode: which frames are heard', async () => {
        const cases: Record<string, Case> = {
            'the whole buffer without a loop': { heard: '0-799' },
            'an offset and a duration': { start: [0, 0.03, 0.02], heard: '240-399' },
            'nothing behind the end of the buffer': { start: [0, 0.5], heard: '' },
            'whole rounds and the rest of the duration': {
                set: { loop: true },
                start: [0, 0, 0.35],
                heard: '0-799 0-799 0-799 0-399',
            },
            'the part between loopStart and loopEnd': {
                set: part,
                start: [0, 0, 0.2],
                heard: '0-399 160-399 160-399 160-399 160-399 160-399',
            },
            'a start inside that part': { set: part, start: [0, 0.03, 0.1], heard: '240-399 160-399 160-399 160-319' },
            'a start at its end': { set: part, start: [0, 0.05, 0.1], heard: '160-399 160-399 160-399 160-239' },
            'a loopEnd behind the buffer': {
                set: { ...part, loopEnd: 9 },
                start: [0, 0, 0.2],
                heard: '0-799 160-799 160-319',
            },
            'a loopStart behind loopEnd, which counts as none': {
                set: { loop: true, loopStart: 0.05, loopEnd: 0.02 },
                start: [0, 0, 0.2],
                heard: '0-799 0-799',
            },
            'a loop shorter than one piece': {
                set: { loop: true, loopStart: 0, loopEnd: 0.005 },
                start: [0, 0, 0.0125],
                heard: '0-39 0-39 0-19',
            },
        };
        for (const [name, { set, start = [0], heard }] of Object.entries(cases)) {
            await it(name, async () => {
                const listener = new Listener();
                Object.assign(listener.source, set);
                await listener.start(...start).hearAll();
                expect(runs(listener.frames)).toBe(heard);
                await turn();
                expect(listener.ended).toBe(1);
                await listener.close();
            });
        }

        await it('both channels, in step', async () => {
            const listener = new Listener(2);
            listener.source.loop = true;
            await listener.start(0, 0, 0.15).hearAll();
            const left = listener.samples.filter((_, i) => i % 2 === 0);
            const right = listener.samples.filter((_, i) => i % 2 === 1);
            expect(left.length).toBe(1200);
            expect(right.every((value, i) => value === -left[i])).toBe(true);
            await listener.close();
        });

        await it('the start is as late as `when` says', async () => {
            const listener = new Listener();
            const before = listener.now;
            await listener.start(before + 5).hearAll();
            const late = listener.firstPts / 1e9;
            expect(late <= 5 && late > 5 - (listener.now - before)).toBe(true);
            expect(listener.samples.length).toBe(FRAMES);
            await listener.close();
        });

        await it('a negative time is refused, and the node can still be started', async () => {
            const listener = new Listener();
            for (const args of [[-1], [0, -1], [0, 0, -1]] as [number, number?, number?][]) {
                expect(() => listener.source.start(...args)).toThrow();
            }
            await listener.start().hearAll();
            expect(listener.samples.length).toBe(FRAMES);
            await listener.close();
        });
    });

    await describe('AudioBufferSourceNode: a change while it plays', async () => {
        await it('a loop goes on without a seam until it is switched off, and then ends its round', async () => {
            const listener = new Listener();
            listener.source.loop = true;
            await listener.start().hear(100 * FRAMES);
            expect(listener.ended).toBe(0);
            listener.source.loop = false;
            await listener.hearAll();
            const { frames } = listener;
            expect(frames.every((frame, i) => frame === i % FRAMES)).toBe(true);
            expect(frames.length % FRAMES).toBe(0);
            // What the pipeline had fetched already, and never the two seconds that were queued.
            expect(frames.length).toBeLessThan(110 * FRAMES);
            await turn();
            expect(listener.ended).toBe(1);
            await listener.close();
        });

        await it('a loop of a part goes on behind it to the end of the buffer', async () => {
            const listener = new Listener();
            Object.assign(listener.source, part);
            await listener.start().hear(FRAMES);
            listener.source.loop = false;
            await listener.hearAll();
            expect(runs(listener.frames)).toMatch(/^0-399( 160-399)+ 160-799$/);
            await listener.close();
        });

        await it('a loop that is switched on takes the sound back from its end', async () => {
            const listener = new Listener();
            listener.start();
            listener.source.loop = true;
            await listener.hear(3 * FRAMES);
            expect(listener.ended).toBe(0);
            await listener.close();
        });

        await it('another rate changes what is left of the sound', async () => {
            const listener = new Listener();
            listener.source.loop = true;
            await listener.start(0, 0, 2).hear(RATE / 2);
            listener.source.playbackRate.value = 2;
            await listener.hearAll();
            // 2 s of the buffer: a quarter or a little more at rate 1, the rest at rate 2.
            expect(listener.samples.length).toBeGreaterThan(1.24 * RATE);
            expect(listener.samples.length).toBeLessThan(1.45 * RATE);
            await listener.close();
        });

        await it('`ended` comes once for a loop that is stopped, and nothing changes after it', async () => {
            const listener = new Listener();
            listener.source.loop = true;
            await listener.start().hear(FRAMES);
            listener.source.stop();
            listener.source.loop = false;
            listener.source.playbackRate.value = 2;
            listener.source.stop();
            await turn();
            expect(listener.ended).toBe(1);
            await listener.close();
        });
    });

    await describe('AudioBufferSourceNode: playbackRate and detune', async () => {
        const SOUND = 0.5;
        /** How often the wave rises through zero, and how many frames there are. */
        const heardOf = async (rate: number, detune: number, loop: boolean) => {
            const listener = new Listener();
            const buffer = new AudioContext().createBuffer(1, RATE * SOUND, RATE);
            buffer.getChannelData(0).forEach((_, i, all) => (all[i] = Math.sin((2 * Math.PI * 200 * i) / RATE + 0.5)));
            listener.source.buffer = buffer;
            listener.source.loop = loop;
            listener.source.playbackRate.value = rate;
            listener.source.detune.value = detune;
            await listener.start(0, 0, loop ? 2 * SOUND : undefined).hearAll();
            const { samples } = listener;
            await listener.close();
            return { frames: samples.length, waves: samples.filter((v, i) => v >= 0 && samples[i - 1] < 0).length };
        };

        for (const [rate, detune, loop] of [
            [2, 0, false],
            [0.5, 0, false],
            [1, 1200, false],
            [2, -1200, false],
            [1.5, 0, true],
        ] as const) {
            await it(`rate ${rate}, detune ${detune}${loop ? ', two rounds' : ''}: length and pitch`, async () => {
                const seconds = loop ? 2 * SOUND : SOUND;
                const { frames, waves } = await heardOf(rate, detune, loop);
                const speed = rate * 2 ** (detune / 1200);
                // The resampler rounds the last frame.
                expect(Math.abs(frames - (seconds * RATE) / speed)).toBeLessThan(3);
                expect(Math.abs(waves - seconds * 200)).toBeLessThan(2);
            });
        }
    });

    await describe('BufferCursor', async () => {
        await it('gives the same frames again from a position it was given', () => {
            const cursor = new BufferCursor(ramp(new AudioContext()), { ...part }, 0, 0.1);
            cursor.next(300);
            const position = cursor.position;
            const first = cursor.next(200);
            expect(first).toStrictEqual([
                { from: 300, count: 100 },
                { from: 160, count: 100 },
            ]);
            cursor.position = position;
            expect(cursor.next(200)).toStrictEqual(first);
            expect(cursor.next(1000).reduce((sum, run) => sum + run.count, 0)).toBe(300);
            expect(cursor.next(1).length).toBe(0);
        });
    });
};
