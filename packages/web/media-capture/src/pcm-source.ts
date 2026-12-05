// A mono PCM audio source for speech recognition (ADR 0127 decision 9):
// the capture chain's microphone, converted and resampled to a fixed format
// and pulled out of an appsink.
//
// The appsink is POLLED, never driven by its `new-sample` signal: that signal
// fires on GStreamer's streaming thread, and GJS refuses to run JS there.

import GLib from 'gi://GLib?version=2.0';
import GstApp from 'gi://GstApp?version=1.0';
import { Gst, ensureGstInit } from './gst-init.js';
import { createAudioSource, isTestSource } from './capture-source.js';

export type PcmFormat = 'S16LE' | 'F32LE';

export interface PcmSourceOptions {
    /** Samples per second. Default 16000, what the recognition engines take. */
    sampleRate?: number;
    /** Sample format. Default `S16LE`. */
    format?: PcmFormat;
    /** A device id as `enumerateDevices()` reports it. Default: the host's default input. */
    deviceId?: string;
    /** Use this element instead of the capture chain — a file, a test tone, a fake. */
    source?: Gst.Element;
    /**
     * Decode this audio file instead of capturing: any container and codec GStreamer's `decodebin`
     * has a plugin for (Ogg/Opus voice notes, M4A, MP3, WAV). A bare `source` element cannot do
     * this, because a demuxer's output pad appears only once the stream is read.
     */
    file?: string;
    /** How often an empty appsink is polled, in ms. Default 10. */
    pollIntervalMs?: number;
}

export interface PcmSource extends AsyncIterable<Uint8Array> {
    readonly sampleRate: number;
    readonly format: PcmFormat;
    readonly channels: 1;
    /** Factory name of the source element, e.g. `pipewiresrc`. */
    readonly label: string;
    /** True when no capture device opened and a test tone stands in. */
    readonly synthetic: boolean;
    /** Start the pipeline. Idempotent; `read()` calls it. Throws if the source cannot start. */
    start(): void;
    /** The next chunk of interleaved little-endian samples, or `null` at end of stream. Rejects on a pipeline error. */
    read(): Promise<Uint8Array | null>;
    /**
     * The next chunk as mono float samples in [-1, 1], whatever {@link format} is, or `null` at end
     * of stream. What a recognizer or a VAD takes, without the byte juggling (an `F32LE` chunk is
     * not guaranteed to be 4-byte aligned, so a bare `Float32Array` view can throw).
     */
    readSamples(): Promise<Float32Array | null>;
    /** Stop and release the pipeline. Idempotent; a pending `read()` resolves `null`. */
    stop(): void;
}

/** Little-endian `bytes` as float samples; a trailing partial sample is dropped. */
export function bytesToFloat32(bytes: Uint8Array, format: PcmFormat): Float32Array {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (format === 'F32LE') {
        const out = new Float32Array(bytes.byteLength >> 2);
        for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);
        return out;
    }
    const out = new Float32Array(bytes.byteLength >> 1);
    for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
    return out;
}

const DEFAULT_SAMPLE_RATE = 16000;
const DEFAULT_POLL_MS = 10;
/** Bounds the queue behind a reader that is slower than the source. */
const MAX_QUEUED_BUFFERS = 200;

interface AppSinkProps extends Gst.Element {
    emit_signals?: boolean;
    sync?: boolean;
    max_buffers?: number;
    caps?: Gst.Caps;
}

/**
 * Make sure the GstApp typelib is LOADED, not merely imported: `appsink`'s
 * `try_pull_sample` only resolves once the namespace is registered, and on the
 * node target an import used for its side effect alone is shaken away. An
 * access inside a called function is honoured on both (same as
 * `@gjsify/webaudio`).
 */
function ensureGstAppLoaded(): void {
    if (GstApp.AppSink === undefined) {
        throw new Error('GstApp typelib is unavailable — install gstreamer1-plugins-base (gst-plugins-base)');
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            resolve();
            return GLib.SOURCE_REMOVE;
        });
    });
}

/**
 * Open a mono PCM source: `source ! audioconvert ! audioresample ! capsfilter ! appsink`.
 * The pipeline is built but not started.
 */
export function openPcmSource(options: PcmSourceOptions = {}): PcmSource {
    ensureGstInit();
    ensureGstAppLoaded();
    const sampleRate = Math.trunc(options.sampleRate ?? DEFAULT_SAMPLE_RATE);
    const format = options.format ?? 'S16LE';
    const pollMs = options.pollIntervalMs ?? DEFAULT_POLL_MS;
    if (!(sampleRate > 0)) throw new RangeError(`openPcmSource: invalid sampleRate ${options.sampleRate}`);
    if (format !== 'S16LE' && format !== 'F32LE') throw new TypeError(`openPcmSource: unsupported format ${format}`);

    const caps = Gst.Caps.from_string(`audio/x-raw,format=${format},rate=${sampleRate},channels=1,layout=interleaved`);
    let pipeline: Gst.Pipeline;
    let source: Gst.Element;
    let sink: Gst.Element | null;

    if (options.file !== undefined) {
        // One parsed pipeline: `decodebin`'s output pad appears only once the stream is read, and
        // GStreamer links it itself here, not a signal handler on its streaming thread.
        const quoted = `"${options.file.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
        pipeline = Gst.parse_launch(
            `filesrc name=pcmfile location=${quoted} ! decodebin ! audioconvert ! audioresample ! ` +
                `capsfilter name=pcmcaps ! appsink name=pcmsink`,
        ) as Gst.Pipeline;
        source = pipeline.get_by_name('pcmfile')!;
        sink = pipeline.get_by_name('pcmsink');
        const capsfilter = pipeline.get_by_name('pcmcaps');
        if (!source || !sink || !capsfilter) {
            throw new Error('openPcmSource: GStreamer filesrc, decodebin or appsink is missing (gst-plugins-base)');
        }
        (capsfilter as AppSinkProps).caps = caps;
    } else {
        pipeline = new Gst.Pipeline();
        source = options.source ?? createAudioSource({ deviceId: options.deviceId });
        const convert = Gst.ElementFactory.make('audioconvert', null);
        const resample = Gst.ElementFactory.make('audioresample', null);
        const capsfilter = Gst.ElementFactory.make('capsfilter', null);
        sink = Gst.ElementFactory.make('appsink', null);
        if (!convert || !resample || !capsfilter || !sink) {
            throw new Error(
                'openPcmSource: GStreamer audioconvert, audioresample or appsink is missing (gst-plugins-base)',
            );
        }
        (capsfilter as AppSinkProps).caps = caps;
        const chain = [source, convert, resample, capsfilter, sink];
        for (const el of chain) pipeline.add(el);
        for (let i = 0; i < chain.length - 1; i++) {
            if (!chain[i].link(chain[i + 1])) {
                throw new Error(`openPcmSource: cannot link ${chain[i].name} to ${chain[i + 1].name}`);
            }
        }
    }

    const appsink = sink as AppSinkProps & Gst.Element;
    appsink.emit_signals = false;
    // Not a clock-paced sink: a file or test source finishes as fast as it is read,
    // and a live source is already paced by its device.
    appsink.sync = false;
    appsink.max_buffers = MAX_QUEUED_BUFFERS;
    // `drop` stays at its default (false): a reader that falls behind blocks the source, it never loses audio.

    const bus = pipeline.get_bus()!;
    const appSink = sink as unknown as Gst.Element & {
        try_pull_sample(timeout: number): Gst.Sample | null;
        is_eos(): boolean;
    };
    let started = false;
    let stopped = false;

    const failIfBusError = (): void => {
        const msg = bus.pop_filtered(Gst.MessageType.ERROR);
        if (!msg) return;
        const [err, debug] = msg.parse_error();
        throw new Error(`openPcmSource: ${err.message}${debug ? ` (${debug})` : ''}`);
    };

    const pcm: PcmSource = {
        sampleRate,
        format,
        channels: 1,
        label: source.get_factory()?.get_name() ?? source.name,
        synthetic: isTestSource(source),

        start() {
            if (started || stopped) return;
            started = true;
            const ret = pipeline.set_state(Gst.State.PLAYING);
            if (ret === Gst.StateChangeReturn.FAILURE) {
                failIfBusError();
                throw new Error(`openPcmSource: ${pcm.label} failed to start`);
            }
        },

        async read() {
            pcm.start();
            while (!stopped) {
                // An error message outranks any sample still queued: bytes from a dead pipeline are not audio.
                failIfBusError();
                const sample = appSink.try_pull_sample(0);
                if (sample) {
                    const buffer = sample.get_buffer();
                    if (buffer) {
                        const [ok, info] = buffer.map(Gst.MapFlags.READ);
                        if (ok) {
                            const chunk = new Uint8Array(info.data);
                            buffer.unmap(info);
                            if (chunk.length > 0) return chunk;
                        }
                    }
                    continue;
                }
                if (appSink.is_eos()) return null;
                await sleep(pollMs);
            }
            return null;
        },

        async readSamples() {
            const chunk = await pcm.read();
            return chunk === null ? null : bytesToFloat32(chunk, format);
        },

        stop() {
            if (stopped) return;
            stopped = true;
            pipeline.set_state(Gst.State.NULL);
        },

        async *[Symbol.asyncIterator]() {
            try {
                for (let chunk = await pcm.read(); chunk; chunk = await pcm.read()) yield chunk;
            } finally {
                pcm.stop();
            }
        },
    };
    return pcm;
}
