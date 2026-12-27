// What a sound leaves behind once it is over and nobody holds it any more — GJS-only.
//
// A game plays thousands of sounds in an evening. Counts objects the collector gave back,
// never megabytes: those wobble with the allocator and the machine.

import { describe, it, expect } from '@gjsify/unit';
import GLib from 'gi://GLib?version=2.0';
import System from 'system';
import { AudioContext } from './audio-context.js';
import type { AudioBufferSourceNode } from './audio-buffer-source-node.js';
import { HTMLAudioElement } from './html-audio-element.js';
import { Gst } from './gst-init.js';
import { livePipelineCount, stopAllPipelines } from './gst-teardown.js';
import type Gst1 from '@girs/gst-1.0';

const SOUNDS = 6;

/** Above everything the cases below put on the main loop. */
function after(ms: number): Promise<void> {
    return new Promise((resolve) => {
        GLib.timeout_add(GLib.PRIORITY_HIGH, ms, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        });
    });
}

/** Resolves once `done()` holds, or after three seconds: the assertion behind it then says what is missing. */
async function until(done: () => boolean): Promise<void> {
    const deadline = GLib.get_monotonic_time() + 3_000_000;
    while (!done() && GLib.get_monotonic_time() < deadline) await after(5);
}

/** Runs `use` with `SOUNDS` objects and says how many of them the collector does not give back. */
async function staying<T extends object>(use: () => Promise<T>): Promise<number> {
    let gone = 0;
    const registry = new FinalizationRegistry<number>(() => gone++);
    // In a function of its own: no local of this one may hold the last object.
    const once = async (i: number): Promise<void> => {
        registry.register(await use(), i);
    };
    await Promise.all(Array.from({ length: SOUNDS }, (_, i) => once(i)));
    await until(() => {
        System.gc();
        return gone === SOUNDS;
    });
    return SOUNDS - gone;
}

/** The open files of this process, or null where the system does not list them as Linux does. */
function openFiles(): number | null {
    if (!GLib.file_test('/proc/self/fd', GLib.FileTest.IS_DIR)) return null;
    const dir = GLib.Dir.open('/proc/self/fd', 0);
    let count = 0;
    while (dir.read_name() !== null) count++;
    // Or this counts itself the next time.
    dir.close();
    return count;
}

/**
 * `use` 100 times, ten at a time: how many files more were open at most while every pipeline was
 * stopped. At most, because a collection that comes by chance would hide what waits for it.
 */
async function filesLeft(use: () => unknown): Promise<number> {
    const tenTimes = async () => {
        await Promise.all(Array.from({ length: 10 }, use));
        await until(() => livePipelineCount() === 0);
        return openFiles() ?? 0;
    };
    // The first sounds open what the process keeps, a sound server for example.
    await tenTimes();
    System.gc();
    const before = openFiles() ?? 0;
    let most = before;
    for (let i = 0; i < 10; i++) most = Math.max(most, await tenTimes());
    return most - before;
}

/** A connected source that plays `seconds` of silence. The test holds the buffer, never the node. */
function startSound(ctx: AudioContext, seconds: number, loop = false): AudioBufferSourceNode {
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, Math.round(seconds * 44100), 44100);
    source.loop = loop;
    const gain = ctx.createGain();
    source.connect(gain).connect(ctx.destination);
    source.start();
    return source;
}

/** What a sink does whose device goes away. */
function fail(source: AudioBufferSourceNode): void {
    const { _pipeline: pipeline } = source._player as unknown as { _pipeline: Gst1.Pipeline };
    const error = GLib.Error.new_literal(Gst.ResourceError.quark(), Gst.ResourceError.FAILED, 'the device is gone');
    pipeline.get_bus().post(Gst.Message.new_error(pipeline, error, ''));
}

function ended(source: AudioBufferSourceNode): Promise<void> {
    return new Promise((resolve) => {
        source.onended = () => resolve();
    });
}

function wavFile(name: string, seconds: number): string {
    const samples = Math.round(seconds * 8000);
    const view = new DataView(new ArrayBuffer(44 + samples * 2));
    const text = (at: number, value: string) => {
        for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i));
    };
    text(0, 'RIFF');
    view.setUint32(4, 36 + samples * 2, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 8000, true);
    view.setUint32(28, 16000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, samples * 2, true);
    const path = GLib.build_filenamev([GLib.get_tmp_dir(), `gjsify-lifetime-${name}-${GLib.uuid_string_random()}.wav`]);
    GLib.file_set_contents(path, new Uint8Array(view.buffer));
    return path;
}

const heard = (element: HTMLAudioElement, type: string): Promise<void> =>
    new Promise((resolve) => element.addEventListener(type, () => resolve(), { once: true }));

export default async () => {
    await describe('what a sound leaves behind', async () => {
        const ctx = new AudioContext();

        await it('nothing, when it ends', async () => {
            const stay = await staying(async () => {
                const source = startSound(ctx, 0.05);
                await ended(source);
                return source;
            });
            expect(stay).toBe(0);
        });

        await it('nothing, when it is stopped early', async () => {
            const stay = await staying(async () => {
                const source = startSound(ctx, 5);
                await after(20);
                source.stop();
                return source;
            });
            expect(stay).toBe(0);
        });

        await it('nothing, when it loops and is stopped', async () => {
            const stay = await staying(async () => {
                const source = startSound(ctx, 0.05, true);
                await after(120);
                source.stop();
                return source;
            });
            expect(stay).toBe(0);
        });

        await it('nothing, when it was connected and never started', async () => {
            const stay = await staying(async () => {
                const source = ctx.createBufferSource();
                source.connect(ctx.destination);
                return source;
            });
            expect(stay).toBe(0);
        });

        await it('nothing, when its pipeline reports an error', async () => {
            const report = console.error;
            const reported: unknown[] = [];
            console.error = (message: unknown) => reported.push(message);
            try {
                const stay = await staying(async () => {
                    const source = startSound(ctx, 5);
                    const over = ended(source);
                    fail(source);
                    await over;
                    return source;
                });
                expect(stay).toBe(0);
                expect(reported.length).toBe(SOUNDS);
            } finally {
                console.error = report;
            }
        });

        await it('nothing, when the context is closed while it plays', async () => {
            const stay = await staying(async () => {
                const own = new AudioContext();
                const source = startSound(own, 5);
                await after(20);
                await own.close();
                return source;
            });
            expect(stay).toBe(0);
        });

        await it('a sound nobody holds still plays to its end', async () => {
            let over = 0;
            const play = () => {
                startSound(ctx, 0.3).onended = () => over++;
            };
            for (let i = 0; i < SOUNDS; i++) play();
            await until(() => {
                System.gc();
                return over === SOUNDS;
            });
            expect(over).toBe(SOUNDS);
        });
    });

    // Without a collection: none may be needed. Only Linux lists the files, elsewhere these cases only play.
    await describe('the files a sound opens', async () => {
        const ctx = new AudioContext();
        const path = wavFile('files', 0.05);
        // Two for each of 100 sounds stayed open.
        const FEW = 20;

        await it('are closed when it ends', async () => {
            expect(await filesLeft(() => ended(startSound(ctx, 0.02)))).toBeLessThan(FEW);
        });

        await it('are closed when it is stopped', async () => {
            expect(await filesLeft(() => startSound(ctx, 5).stop())).toBeLessThan(FEW);
        });

        await it('are closed when its pipeline reports an error', async () => {
            const report = console.error;
            console.error = () => {};
            try {
                const left = await filesLeft(() => {
                    const source = startSound(ctx, 5);
                    const over = ended(source);
                    fail(source);
                    return over;
                });
                expect(left).toBeLessThan(FEW);
            } finally {
                console.error = report;
            }
        });

        await it('are closed when its context is closed', async () => {
            const left = await filesLeft(() => {
                const own = new AudioContext();
                startSound(own, 5);
                return own.close();
            });
            expect(left).toBeLessThan(FEW);
        });

        await it('are closed when it was only decoded', async () => {
            const [, wav] = GLib.file_get_contents(path);
            expect(await filesLeft(() => ctx.decodeAudioData(new Uint8Array(wav).buffer))).toBeLessThan(FEW);
        });

        await it('are closed when an element takes another file, also from inside its own event', async () => {
            const left = await filesLeft(async () => {
                const element = new HTMLAudioElement(path);
                const over = heard(element, 'ended');
                element.addEventListener('ended', () => {
                    element.src = '';
                });
                await element.play();
                await over;
            });
            expect(left).toBeLessThan(FEW);
        });

        GLib.unlink(path);
    });

    await describe('a sound that ends while the main loop never rests', async () => {
        await it('has its pipeline stopped all the same', async () => {
            stopAllPipelines();
            const ctx = new AudioContext();
            // A game that draws all the time: always ready, and before every idle of low priority.
            const busy = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => GLib.SOURCE_CONTINUE);
            try {
                for (let i = 0; i < SOUNDS; i++) startSound(ctx, 5).stop();
                await until(() => livePipelineCount() === 0);
                expect(livePipelineCount()).toBe(0);
            } finally {
                GLib.source_remove(busy);
            }
        });
    });

    await describe('what an HTMLAudioElement leaves behind', async () => {
        const short = wavFile('short', 0.05);
        const long = wavFile('long', 5);

        await it('nothing, when it is paused and forgotten', async () => {
            const stay = await staying(async () => {
                const element = new HTMLAudioElement(long);
                await heard(element, 'canplaythrough');
                await element.play();
                element.pause();
                return element;
            });
            expect(stay).toBe(0);
            await until(() => livePipelineCount() === 0);
            expect(livePipelineCount()).toBe(0);
        });

        await it('nothing, when it has ended', async () => {
            const stay = await staying(async () => {
                const element = new HTMLAudioElement(short);
                const over = heard(element, 'ended');
                await element.play();
                await over;
                return element;
            });
            expect(stay).toBe(0);
        });

        await it('nothing, when its file cannot be played', async () => {
            const report = console.error;
            console.error = () => {};
            try {
                const stay = await staying(async () => {
                    const element = new HTMLAudioElement('/nonexistent/gjsify.wav');
                    await heard(element, 'error');
                    return element;
                });
                expect(stay).toBe(0);
            } finally {
                console.error = report;
            }
        });

        await it('one nobody holds still loads and plays to its end', async () => {
            let loaded = 0;
            let over = 0;
            const play = () => {
                const element = new HTMLAudioElement(short);
                element.addEventListener('canplaythrough', () => loaded++);
                element.addEventListener('ended', () => over++);
                void element.play();
            };
            const load = () => {
                new HTMLAudioElement(long).addEventListener('canplaythrough', () => loaded++);
            };
            for (let i = 0; i < SOUNDS; i++) {
                play();
                load();
            }
            await until(() => {
                System.gc();
                return loaded === 2 * SOUNDS && over === SOUNDS;
            });
            expect(loaded).toBe(2 * SOUNDS);
            expect(over).toBe(SOUNDS);
        });

        for (const path of [short, long]) GLib.unlink(path);
    });
};
