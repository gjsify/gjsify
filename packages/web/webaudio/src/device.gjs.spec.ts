// What happens to the main loop, and to the other sounds, while an audio device does not open — GJS-only.
//
// The device is ALSA's `file` plugin on a named pipe: it blocks inside ALSA, on the thread that opens
// it, until somebody reads the pipe. That is a real driver call that does not come back, and the case
// itself decides when it does. So no case measures time: a call that waited for the device would never
// return, and the run would stand still at the name of the case.

import { describe, it, expect } from '@gjsify/unit';
import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import { AudioContext } from './audio-context.js';
import type { AudioBufferSourceNode } from './audio-buffer-source-node.js';
import { HTMLAudioElement } from './html-audio-element.js';
import { ensureGstInit, Gst } from './gst-init.js';
import { alsaDefaultIsPipeWire, playThroughForTests } from './gst-output.js';
import { livePipelineCount, someDeviceHangs, stopAllPipelines } from './gst-teardown.js';

function after(ms: number): Promise<void> {
    return new Promise((resolve) => {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        });
    });
}

/** Resolves once `done()` holds. It has no limit of its own: the one of the test names the test. */
async function until(done: () => boolean): Promise<void> {
    while (!done()) await after(5);
}

function startSound(ctx: AudioContext, seconds: number): AudioBufferSourceNode {
    const source = ctx.createBufferSource();
    source.buffer = ctx.createBuffer(1, Math.round(seconds * 44100), 44100);
    source.connect(ctx.destination);
    source.start();
    return source;
}

/** A WAV file of silence. */
function wavFile(path: string, seconds: number): string {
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
    GLib.file_set_contents(path, new Uint8Array(view.buffer));
    return path;
}

/** Runs `use` with a device that opens when `open()` is called, and not before. */
async function withStuckDevice(use: (dir: string, open: () => void) => Promise<void>): Promise<void> {
    const dir = GLib.dir_make_tmp('gjsify-device-XXXXXX');
    const readers: Gio.Subprocess[] = [];
    let devices = 0;
    const pipe = (i: number) => `${dir}/device-${i}`;
    playThroughForTests(() => {
        Gio.Subprocess.new(['mkfifo', pipe(devices)], Gio.SubprocessFlags.NONE).wait(null);
        const sink = Gst.ElementFactory.make('alsasink', null)!;
        sink.set_property('device', `file:${pipe(devices++)}`);
        return sink;
    });
    const open = () => {
        while (readers.length < devices) {
            readers.push(Gio.Subprocess.new(['cat', pipe(readers.length)], Gio.SubprocessFlags.STDOUT_SILENCE));
        }
    };
    try {
        await use(dir, open);
    } finally {
        playThroughForTests(null);
        open();
        await until(() => livePipelineCount() === 0);
        for (const reader of readers) reader.force_exit();
        Gio.Subprocess.new(['rm', '-r', dir], Gio.SubprocessFlags.NONE).wait(null);
    }
}

export default async () => {
    ensureGstInit();

    if (Gst.ElementFactory.find('alsasink')) {
        await describe('an audio device that does not open', async () => {
            await it('holds up nobody who starts, changes, stops or closes a sound', async () => {
                stopAllPipelines();
                await withStuckDevice(async (dir, open) => {
                    const ctx = new AudioContext();
                    const gain = ctx.createGain();
                    const source = startSound(ctx, 1);
                    source.connect(gain).connect(ctx.destination);
                    const element = new HTMLAudioElement(wavFile(`${dir}/sound.wav`, 1));
                    void element.play();
                    // Until both threads are inside ALSA. One that is not there yet makes the case
                    // easier, never red.
                    await after(300);
                    gain.gain.value = 0.5;
                    source.loop = true;
                    source.playbackRate.value = 2;
                    element.volume = 0.5;
                    element.pause();
                    void element.play();
                    void element.currentTime;
                    source.stop();
                    startSound(ctx, 1);
                    await ctx.close();
                    element._release();

                    await after(300);
                    expect(livePipelineCount()).toBe(3);
                    open();
                    await until(() => livePipelineCount() === 0);
                });
            });

            await it('does not hold up the exit', async () => {
                await withStuckDevice(async () => {
                    for (let i = 0; i < 4; i++) startSound(new AudioContext(), 1);
                    await after(100);
                    stopAllPipelines();
                    expect(livePipelineCount()).toBe(4);
                });
            });

            await it(
                'leaves the later sounds silent, and they end in their time',
                async () => {
                    await withStuckDevice(async (dir) => {
                        const ctx = new AudioContext();
                        startSound(ctx, 1);
                        await until(someDeviceHangs);
                        let over = 0;
                        startSound(ctx, 0.1).onended = () => over++;
                        const element = new HTMLAudioElement(wavFile(`${dir}/sound.wav`, 0.1));
                        element.addEventListener('ended', () => over++);
                        void element.play();
                        await until(() => over === 2);
                        expect(livePipelineCount()).toBeGreaterThan(0);
                        element._release();
                        await ctx.close();
                    });
                },
                { timeout: 20_000 },
            );
        });
    }

    await describe('AudioContext.close()', async () => {
        await it('leaves the sounds of another context and a free audio element alone', async () => {
            stopAllPipelines();
            const [closed, other] = [new AudioContext(), new AudioContext()];
            const path = wavFile(`${GLib.get_tmp_dir()}/gjsify-close-${GLib.uuid_string_random()}.wav`, 0.4);
            const over: string[] = [];
            startSound(closed, 0.4).onended = () => over.push('closed');
            startSound(other, 0.4).onended = () => over.push('other');
            const element = new HTMLAudioElement(path);
            element.addEventListener('ended', () => over.push('element'));
            void element.play();
            await closed.close();
            await until(() => over.length === 2);
            expect(over.sort().join()).toBe('element,other');
            element._release();
            await until(() => livePipelineCount() === 0);
            GLib.unlink(path);
        });
    });

    await describe('whether ALSA plays through PipeWire', async () => {
        const fedora = '# the default\npcm.!default {\n    type pipewire\n    hint {\n        show on\n    }\n}\n';

        await it('is read from its configuration, and the last definition wins', () => {
            expect(alsaDefaultIsPipeWire([fedora])).toBe(true);
            expect(alsaDefaultIsPipeWire(['pcm.!default pipewire'])).toBe(true);
            expect(alsaDefaultIsPipeWire([fedora, 'pcm.!default { type hw card 0 }'])).toBe(false);
        });

        await it('is not so without a default of that kind', () => {
            expect(alsaDefaultIsPipeWire([])).toBe(false);
            expect(alsaDefaultIsPipeWire(['pcm.pipewire {\n type pipewire\n}'])).toBe(false);
            expect(alsaDefaultIsPipeWire([fedora.replaceAll(/^/gm, '#')])).toBe(false);
        });
    });
};
