// Which sink a pipeline plays through.
//
// Opening an audio device can take for ever: the sink calls into ALSA, PulseAudio or PipeWire, and
// none of them takes a time limit. So no pipeline of this package opens one on the main thread.
// `playsink` builds its sink on a streaming thread, once the first data is there. What the main
// thread must not do meanwhile is in `gst-teardown.ts`.
//
// INCIDENT (2026-12-26): a CI job stood still in `AudioContext.close()`. `pulsesink` found no server,
// so `alsasink` came next, whose default device was PipeWire's ALSA plugin. Up to PipeWire 1.6.11
// `pw_thread_loop_stop()` can miss a loop that is just starting, and then joins its thread for ever.
// It happens only when that plugin finds no server, so `alsasink` is not asked then.

import GLib from 'gi://GLib?version=2.0';
import { Gst } from './gst-init.js';
import type Gst1 from '@girs/gst-1.0';

/** The name of the `playsink` in every pipeline that plays; `playbin` calls its own the same. */
export const PLAY_SINK = 'playsink';

const ALSA_CONFIG_DIR = '/etc/alsa/conf.d';

let alsaRank: number | null = null;
let alsaIsPipeWire: boolean | null = null;

let sinkForTests: (() => Gst1.Element) | null = null;

/** TEST SEAM: what every pipeline plays through from now on, or `null` for the usual choice. */
export function playThroughForTests(make: (() => Gst1.Element) | null): void {
    sinkForTests = make;
}

/** Decide what `pipeline` plays through; `silent` for something that takes as long and is not heard. */
export function chooseOutput(pipeline: Gst1.Element, silent: boolean): void {
    chooseAudioSinks();
    const sink = silent ? silentSink() : sinkForTests?.();
    // On the inner `playsink`: `playbin` opens a sink of its own property on the calling thread.
    if (sink) (pipeline as Gst1.Bin).get_by_name(PLAY_SINK)!.set_property('audio-sink', sink);
}

function silentSink(): Gst1.Element {
    const sink = Gst.ElementFactory.make('fakesink', null)!;
    sink.set_property('sync', true);
    return sink;
}

/** Take `alsasink` out of the choice as long as it could only fail, or hang, in PipeWire's plugin. */
function chooseAudioSinks(): void {
    const alsa = Gst.Registry.get().lookup_feature('alsasink');
    if (!alsa) return;
    alsaRank ??= alsa.get_rank();
    alsaIsPipeWire ??= alsaDefaultIsPipeWire(alsaConfigs());
    // Asked anew for every sound: the server may start, or go away, while the app runs.
    alsa.set_rank(alsaIsPipeWire && !pipeWireSocketExists() ? Gst.Rank.NONE : alsaRank);
}

/** Whether ALSA's default device is PipeWire. `configs` in the order ALSA reads them: the last one wins. */
export function alsaDefaultIsPipeWire(configs: readonly string[]): boolean {
    const definitions = configs
        .join('\n')
        .replace(/#.*$/gm, '')
        .match(/pcm\.!?default\s*(?:=\s*)?(?:\{[^}]*\}|\S+)/g);
    return definitions?.at(-1)?.includes('pipewire') ?? false;
}

function alsaConfigs(): string[] {
    const home = GLib.get_home_dir();
    return [
        ...filesIn(ALSA_CONFIG_DIR),
        '/etc/asound.conf',
        `${home}/.asoundrc`,
        `${GLib.get_user_config_dir()}/alsa/asoundrc`,
    ].map(textOf);
}

function filesIn(path: string): string[] {
    if (!GLib.file_test(path, GLib.FileTest.IS_DIR)) return [];
    const dir = GLib.Dir.open(path, 0);
    const names: string[] = [];
    for (let name = dir.read_name(); name !== null; name = dir.read_name()) {
        if (name.endsWith('.conf')) names.push(`${path}/${name}`);
    }
    dir.close();
    return names.sort();
}

function textOf(path: string): string {
    try {
        return new TextDecoder().decode(GLib.file_get_contents(path)[1]);
    } catch {
        // Absent or not readable, which is the ordinary case and to ALSA the same as empty.
        return '';
    }
}

/** Whether a PipeWire server can be there at all. It looks for its socket in these places. */
function pipeWireSocketExists(): boolean {
    const remote = GLib.getenv('PIPEWIRE_REMOTE') || 'pipewire-0';
    if (remote.startsWith('/')) return GLib.file_test(remote, GLib.FileTest.EXISTS);
    const runtimeDir = GLib.getenv('PIPEWIRE_RUNTIME_DIR') || GLib.get_user_runtime_dir();
    return [runtimeDir, '/run/pipewire'].some((dir) => GLib.file_test(`${dir}/${remote}`, GLib.FileTest.EXISTS));
}
