// GStreamer playback pipeline: AudioBuffer PCM → audio output
//
// Pipeline: appsrc(F32LE) → audioconvert → audioresample → volume → playsink (why playsink: gst-output.ts)
// Each GstPlayer instance is single-use (matches W3C AudioBufferSourceNode).
//
// The samples go into the appsrc in pieces of 20 ms, up to two seconds ahead of the sink: a loop has
// no seam, takes the same memory after an hour, and outlasts a main loop that stands still for a
// moment. A change of the loop or the rate takes back the pieces nobody has fetched yet. A seek can
// do neither, because an appsrc that is fed like this refuses it.
//
// Another playback rate is another sample rate on the caps, and the resampler makes pitch and length
// of it. The rate behind it never changes, so the device is not opened again.
//
// Reference: GStreamer 1.0 via gi://Gst

import GLib from 'gi://GLib?version=2.0';
import { BufferCursor, type CursorPosition, type LoopSettings, type Run } from './buffer-cursor.js';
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
    /** Read anew for every piece; call {@link GstPlayer.refresh} after a change. */
    loop: LoopSettings;
    /** Seconds until the first sample is due. */
    delay: number;
    offset: number; // start offset in seconds
    duration?: number; // seconds of the buffer to play, rounds included (undefined = to the end)
    playbackRate: number;
    onEnded: () => void;
}

const PIECE_SECONDS = 0.02;
const FEED_EVERY_MS = 50;

/** Pieces pushed at the start and after a change, at each later turn, and kept ahead at most. */
const FIRST_PIECES = 25;
const MORE_PIECES = 10;
const PIECES_AHEAD = 100;

/**
 * `playsink` keeps a second of sound behind the appsrc, which nobody can take back: a change would
 * be heard that much later. It has the queue once its device is open.
 */
const PLAY_SINK_QUEUE = 'aqueue';
const PLAY_SINK_QUEUE_NS = 100_000_000;

/** `GstApp.AppLeakyType`: a value import of GstApp would load it before `ensureGstInit()`. */
const LEAKY_NONE = 0;
const LEAKY_DOWNSTREAM = 2;

/** Six octaves up or down. The filter of the resampler grows with the rate. */
const MAX_RATE = 64;

/** What it takes to play a piece again that was taken back. */
interface Piece {
    readonly position: CursorPosition;
    /** When it is due, in ns. */
    readonly pts: number;
}

/**
 * Manages a single GStreamer playback pipeline for one AudioBufferSourceNode.start() call.
 */
export class GstPlayer {
    private _pipeline: Gst1.Pipeline | null = null;
    private _appsrc: GstApp1.AppSrc | null = null;
    private _volumeElement: Gst1.Element | null = null;
    private _ended = false;
    private _volume = 1;
    private _onEnded: () => void;
    private _audioBuffer: AudioBuffer;
    private _cursor: BufferCursor;
    /** Frames of the buffer per second of sound. */
    private _frameRate = 0;
    private _nextPts: number;
    /** The pieces the appsrc may still have, oldest first. */
    private _queued: Piece[] = [];
    private _feedSource: number | null = null;
    /** The buffer, interleaved, a second each: a piece is a view of it and copies nothing. */
    private _blocks: Gst1.Buffer[] = [];

    constructor(options: GstPlayerOptions) {
        ensureGstInit();
        const { audioBuffer, volume, loop, delay, offset, duration, playbackRate } = options;
        this._onEnded = options.onEnded;
        this._audioBuffer = audioBuffer;
        this._volume = volume;
        this._cursor = new BufferCursor(audioBuffer, loop, offset, duration);
        this._nextPts = delay * Number(Gst.SECOND);

        // format=3 (TIME) ensures downstream gets TIME-based segments, preventing
        // gst_segment_to_stream_time assertion failures.
        const desc =
            'appsrc name=src format=3 ! audioconvert ! audioresample ! ' +
            `audio/x-raw,rate=${audioBuffer.sampleRate} ! volume name=vol ! ` +
            `${PLAY_SINK}.audio_sink playsink name=${PLAY_SINK}`;
        this._pipeline = Gst.parse_launch(desc) as Gst1.Pipeline;
        chooseOutput(this._pipeline, someDeviceHangs());
        trackPipeline(this._pipeline);
        this._volumeElement = this._pipeline.get_by_name('vol')!;
        this._appsrc = this._pipeline.get_by_name('src')! as GstApp1.AppSrc;

        // Set volume
        this._volumeElement.set_property('volume', Math.max(0, Math.min(volume, 10)));

        // Set up bus watch for EOS/ERROR
        watchPipeline(this._pipeline, (msg) => {
            if (msg.type === Gst.MessageType.ASYNC_DONE) {
                this._pipeline?.get_by_name(PLAY_SINK_QUEUE)?.set_property('max-size-time', PLAY_SINK_QUEUE_NS);
            } else if (msg.type === Gst.MessageType.EOS) {
                this._fireEnded();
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

        this._setRate(playbackRate);
        this._push(FIRST_PIECES);
        this._feedSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, FEED_EVERY_MS, () => this._feed());
        this._pipeline.set_state(Gst.State.PLAYING);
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

    /** The loop settings or the rate changed: go on with the new ones from the first piece nobody has fetched. */
    refresh(playbackRate: number): void {
        // Without a feed the last sample is on its way already.
        if (!this._appsrc || this._feedSource === null) return;
        const end: Piece = { position: this._cursor.position, pts: this._nextPts };
        this._setRate(playbackRate);
        // From here on a push drops everything that is still queued.
        this._appsrc.set_property('leaky-type', LEAKY_DOWNSTREAM);
        this._appsrc.set_property('max-buffers', 1);
        let runs: Run[];
        // The thread of the pipeline fetches on meanwhile, so look again right before the push. One
        // that comes in between even then makes 20 ms sound twice.
        do {
            this._forgetFetched();
            const { position, pts } = this._queued[0] ?? end;
            this._cursor.position = position;
            this._nextPts = pts;
            runs = this._cursor.next(this._pieceFrames);
        } while (this._queuedCount() !== this._queued.length);
        const [first] = this._queued;
        // Only a push drops anything, so a sound that is over now takes one silent frame.
        const silence = first && runs.length === 0;
        this._queued = [];
        if (silence) this._pushBuffer(Gst.Buffer.new_wrapped(new Uint8Array(this._bytesPerFrame)), 1, first.position);
        else this._pushRuns(runs, (first ?? end).position);
        this._appsrc.set_property('max-buffers', 0);
        this._appsrc.set_property('leaky-type', LEAKY_NONE);
        this._push(FIRST_PIECES);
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

    private _setRate(playbackRate: number): void {
        const { sampleRate, numberOfChannels } = this._audioBuffer;
        const rate = Math.max(1 / MAX_RATE, Math.min(playbackRate, MAX_RATE));
        const frameRate = Math.max(1, Math.round(sampleRate * rate));
        if (frameRate === this._frameRate) return;
        this._frameRate = frameRate;
        this._appsrc!.set_caps(
            Gst.Caps.from_string(
                `audio/x-raw,format=F32LE,rate=${frameRate},channels=${numberOfChannels},layout=interleaved`,
            ),
        );
    }

    private _feed(): boolean {
        this._forgetFetched();
        this._push(Math.min(MORE_PIECES, PIECES_AHEAD - this._queued.length));
        if (this._queued.length > 0) return GLib.SOURCE_CONTINUE;
        // Only now, because nothing can be taken back or added after it. What the pipeline has
        // fetched, and the device has not played yet, is longer than one turn.
        this._feedSource = null;
        this._appsrc!.end_of_stream();
        return GLib.SOURCE_REMOVE;
    }

    /** Push up to `count` pieces, fewer when the sound ends before. */
    private _push(count: number): void {
        for (let i = 0; i < count; i++) {
            const { position } = this._cursor;
            const runs = this._cursor.next(this._pieceFrames);
            if (runs.length === 0) return;
            this._pushRuns(runs, position);
        }
    }

    private get _pieceFrames(): number {
        return Math.max(1, Math.round(this._frameRate * PIECE_SECONDS));
    }

    private get _bytesPerFrame(): number {
        return this._audioBuffer.numberOfChannels * Float32Array.BYTES_PER_ELEMENT;
    }

    private _pushRuns(runs: readonly Run[], position: CursorPosition): void {
        const [first] = runs;
        if (!first) return;
        const { sampleRate } = this._audioBuffer;
        const block = Math.floor(first.from / sampleRate);
        const offset = first.from - block * sampleRate;
        if (runs.length === 1 && offset + first.count <= sampleRate) {
            const view = this._block(block).copy_region(
                Gst.BufferCopyFlags.MEMORY,
                offset * this._bytesPerFrame,
                first.count * this._bytesPerFrame,
            )!;
            this._pushBuffer(view, first.count, position);
            return;
        }
        // The seam of a loop, or of two blocks.
        const frames = runs.reduce((sum, run) => sum + run.count, 0);
        this._pushBuffer(Gst.Buffer.new_wrapped(this._interleave(runs, frames)), frames, position);
    }

    private _block(index: number): Gst1.Buffer {
        const { sampleRate, length } = this._audioBuffer;
        const from = index * sampleRate;
        const count = Math.min(sampleRate, length - from);
        return (this._blocks[index] ??= Gst.Buffer.new_wrapped(this._interleave([{ from, count }], count)));
    }

    private _interleave(runs: readonly Run[], frames: number): Uint8Array {
        const { numberOfChannels, _channelData } = this._audioBuffer;
        const out = new Float32Array(frames * numberOfChannels);
        let at = 0;
        for (const { from, count } of runs) {
            for (let frame = from; frame < from + count; frame++) {
                for (let c = 0; c < numberOfChannels; c++) out[at++] = _channelData[c][frame];
            }
        }
        return new Uint8Array(out.buffer);
    }

    private _pushBuffer(buffer: Gst1.Buffer, frames: number, position: CursorPosition): void {
        const duration = (frames / this._frameRate) * Number(Gst.SECOND);
        buffer.pts = Math.round(this._nextPts);
        buffer.duration = Math.round(duration);
        this._appsrc!.push_buffer(buffer);
        this._queued.push({ position, pts: this._nextPts });
        this._nextPts += duration;
    }

    private _queuedCount(): number {
        return Number(this._appsrc!.get_current_level_buffers());
    }

    private _forgetFetched(): void {
        this._queued.splice(0, this._queued.length - this._queuedCount());
    }

    private _fireEnded(): void {
        if (this._ended) return;
        this._ended = true;
        // Not at once: this may run inside the bus callback of a game that is drawing.
        this._cleanup(stopPipelineSoon);
        this._onEnded();
    }

    private _cleanup(stop: (pipeline: Gst1.Element) => void): void {
        if (this._feedSource !== null) GLib.source_remove(this._feedSource);
        this._feedSource = null;
        const pipeline = this._pipeline;
        // It may live on until its device is open, and must not be heard then.
        this._volumeElement?.set_property('volume', 0);
        this._pipeline = null;
        this._appsrc = null;
        this._volumeElement = null;
        if (pipeline) stop(pipeline);
    }
}
