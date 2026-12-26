// GStreamer playback pipeline: AudioBuffer PCM → audio output
//
// Pipeline: appsrc(F32LE) → audioconvert → volume → playsink (the reason is in gst-output.ts)
// Each GstPlayer instance is single-use (matches W3C AudioBufferSourceNode).
//
// Reference: GStreamer 1.0 via gi://Gst

import { ensureGstInit, Gst } from './gst-init.js';
import { chooseOutput, PLAY_SINK } from './gst-output.js';
import { someDeviceHangs, stopPipeline, stopPipelineSoon, trackPipeline, watchPipeline } from './gst-teardown.js';
import type { AudioBuffer } from './audio-buffer.js';
import type Gst1 from '@girs/gst-1.0';
import type GstApp1 from '@girs/gstapp-1.0';

// The GstApp typelib is loaded by ensureGstInit() — see gst-init.ts for why a
// bare `import`/`void` does not do it on the node-gi reverse bridge.

export interface GstPlayerOptions {
    audioBuffer: AudioBuffer;
    volume: number;
    loop: boolean;
    offset: number; // start offset in seconds
    duration?: number; // play duration in seconds (undefined = full)
    playbackRate: number;
    onEnded: () => void;
}

/**
 * Manages a single GStreamer playback pipeline for one AudioBufferSourceNode.start() call.
 */
export class GstPlayer {
    private _pipeline: Gst1.Pipeline | null = null;
    private _volumeElement: Gst1.Element | null = null;
    private _ended = false;
    private _volume = 1;
    private _loop: boolean;
    private _onEnded: () => void;
    private _audioBuffer: AudioBuffer;

    constructor(options: GstPlayerOptions) {
        ensureGstInit();
        this._loop = options.loop;
        this._onEnded = options.onEnded;
        this._audioBuffer = options.audioBuffer;

        const { audioBuffer, volume, offset, duration, playbackRate } = options;
        this._volume = volume;
        const sr = audioBuffer.sampleRate;
        const ch = audioBuffer.numberOfChannels;

        // Build interleaved PCM data
        const pcmData = this._interleave(audioBuffer, offset, duration);
        if (pcmData.length === 0) {
            // Empty buffer — fire ended immediately
            this._fireEnded();
            return;
        }

        // Build pipeline — format=3 (TIME) ensures downstream gets TIME-based
        // segments, preventing gst_segment_to_stream_time assertion failures.
        const capsStr = `audio/x-raw,format=F32LE,rate=${sr},channels=${ch},layout=interleaved`;
        const desc = `appsrc name=src caps="${capsStr}" format=3 ! audioconvert ! volume name=vol ! ${PLAY_SINK}.audio_sink playsink name=${PLAY_SINK}`;
        this._pipeline = Gst.parse_launch(desc) as Gst1.Pipeline;
        chooseOutput(this._pipeline, someDeviceHangs());
        trackPipeline(this._pipeline);
        this._volumeElement = this._pipeline.get_by_name('vol');
        const appsrc = this._pipeline.get_by_name('src')! as GstApp1.AppSrc;

        // Set volume
        this._volumeElement.set_property('volume', Math.max(0, Math.min(volume, 10)));

        // Set up bus watch for EOS/ERROR
        let rateApplied = false;
        watchPipeline(this._pipeline, (msg) => {
            if (msg.type === Gst.MessageType.ASYNC_DONE && playbackRate !== 1.0 && !rateApplied) {
                rateApplied = true;
                this._playAtRate(playbackRate);
            } else if (msg.type === Gst.MessageType.EOS) {
                if (this._loop && !this._ended) {
                    // Restart: push data again
                    this._restartPlayback(appsrc, pcmData);
                } else {
                    this._fireEnded();
                }
            } else if (msg.type === Gst.MessageType.ERROR) {
                // Report what GStreamer said before ending. Swallowing it made a
                // failed pipeline indistinguishable from one that played: on the
                // node-gi reverse bridge the pipeline is now built without a
                // single JS-visible error yet no audio ever reaches the sink
                // (verified against PipeWire — gjs shows a `float32le 2ch
                // 44100Hz` stream, node shows none), and this handler is where
                // that difference was being discarded.
                const [err, debug] = msg.parse_error();
                console.error(
                    `[webaudio] GStreamer playback error: ${err?.message ?? 'unknown'}${debug ? ` (${debug})` : ''}`,
                );
                this._fireEnded();
            }
        });

        // Push PCM data with proper timestamps for TIME-format segments
        const gstBuf = Gst.Buffer.new_wrapped(pcmData);
        const totalFrames = pcmData.length / (4 * ch);
        gstBuf.pts = 0;
        gstBuf.duration = Math.floor((totalFrames / sr) * Number(Gst.SECOND));
        appsrc.push_buffer(gstBuf);
        appsrc.end_of_stream();

        // Another rate takes a seek, and that has to wait until the device is open.
        this._pipeline.set_state(playbackRate === 1.0 ? Gst.State.PLAYING : Gst.State.PAUSED);
    }

    private _playAtRate(rate: number): void {
        this._pipeline?.seek(
            rate,
            Gst.Format.TIME,
            Gst.SeekFlags.FLUSH | Gst.SeekFlags.ACCURATE,
            Gst.SeekType.SET,
            0,
            Gst.SeekType.NONE,
            -1,
        );
        this._pipeline?.set_state(Gst.State.PLAYING);
    }

    /** Last volume applied to the pipeline */
    get volume(): number {
        return this._volume;
    }

    /** Update volume on a running pipeline */
    setVolume(value: number): void {
        this._volume = Math.max(0, Math.min(value, 10));
        if (this._volumeElement && !this._ended) {
            this._volumeElement.set_property('volume', Math.max(0, Math.min(value, 10)));
        }
    }

    /** Update loop flag */
    setLoop(value: boolean): void {
        this._loop = value;
    }

    /** Stop playback and clean up */
    stop(): void {
        if (this._ended) return;
        this._fireEnded();
    }

    /** Let go of the pipeline now and never report an end: the context is closed */
    discard(): void {
        this._ended = true;
        this._cleanup(stopPipeline);
    }

    /** Whether playback has ended */
    get ended(): boolean {
        return this._ended;
    }

    private _restartPlayback(_appsrc: GstApp1.AppSrc, _pcmData: Uint8Array): void {
        // For looping: seek pipeline to start
        if (this._pipeline) {
            this._pipeline.seek_simple(Gst.Format.TIME, Gst.SeekFlags.FLUSH, 0);
        }
    }

    private _fireEnded(): void {
        if (this._ended) return;
        this._ended = true;
        // Not at once: this may run inside the bus callback of a game that is drawing.
        this._cleanup(stopPipelineSoon);
        this._onEnded();
    }

    private _cleanup(stop: (pipeline: Gst1.Element) => void): void {
        const pipeline = this._pipeline;
        // It may live on until its device is open, and must not be heard then.
        this._volumeElement?.set_property('volume', 0);
        this._pipeline = null;
        this._volumeElement = null;
        if (pipeline) stop(pipeline);
    }

    /**
     * Interleave AudioBuffer's per-channel Float32Arrays into a single Uint8Array.
     * Applies offset (seconds) and optional duration (seconds).
     */
    private _interleave(buf: AudioBuffer, offsetSec: number, durationSec?: number): Uint8Array {
        const ch = buf.numberOfChannels;
        const startFrame = Math.min(Math.floor(offsetSec * buf.sampleRate), buf.length);
        const maxFrames = buf.length - startFrame;
        const frames =
            durationSec !== undefined ? Math.min(Math.floor(durationSec * buf.sampleRate), maxFrames) : maxFrames;

        if (frames <= 0) return new Uint8Array(0);

        const interleaved = new Float32Array(frames * ch);
        for (let frame = 0; frame < frames; frame++) {
            for (let c = 0; c < ch; c++) {
                interleaved[frame * ch + c] = buf._channelData[c][startFrame + frame];
            }
        }

        return new Uint8Array(interleaved.buffer);
    }
}
