// HTMLAudioElement — format detection + streaming playback via GStreamer playbin.
// Used by Excalibur.js for canPlayType() format sniffing and for streamed music.
//
// The element OWNS its playbin. Playback state (`currentTime`, `duration`, `readyState`, `ended`)
// is driven by the pipeline's bus, which GLib dispatches on the main thread — no signal handler is
// ever connected to a streaming thread, and there is no poll of our own beyond the 250 ms
// `timeupdate` timer the HTML spec mandates while playing.
//
// Routed through `AudioContext.createMediaElementSource()`, the element's volume becomes
// `volume · every GainNode on the path to the destination` (see media-element-audio-source-node.ts).
//
// Reference: https://developer.mozilla.org/en-US/docs/Web/API/HTMLAudioElement

import GLib from 'gi://GLib?version=2.0';
import { Event, EventTarget } from '@gjsify/dom-events';
import { tryEnsureGstInit, Gst } from './gst-init.js';
import { chooseOutput } from './gst-output.js';
import { someDeviceHangs, stopPipeline, trackPipeline, watchPipeline } from './gst-teardown.js';
import type { MediaElementAudioSourceNode } from './media-element-audio-source-node.js';
import type Gst1 from '@girs/gst-1.0';

// GStreamer-supported MIME types (common on GNOME systems)
const SUPPORTED_TYPES = new Set([
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/x-wav',
    'audio/ogg',
    'audio/webm',
    'audio/flac',
    'audio/x-flac',
    'audio/aac',
    'audio/mp4',
]);

/** HTML spec: `timeupdate` fires every 15–250 ms while playing. */
const TIMEUPDATE_MS = 250;
const NS_PER_SECOND = 1_000_000_000;

/** playbin takes a URI; a bare filesystem path is what a page would never write but a host might. */
function toUri(src: string): string {
    if (Gst.uri_is_valid(src)) return src;
    try {
        return Gst.filename_to_uri(src);
    } catch {
        return src;
    }
}

/**
 * Elements that must live although nobody holds them: one that plays, seeks or still loads has
 * events to fire. Every other one may be collected, and its pipeline goes with it.
 */
const BUSY_ELEMENTS = new Set<HTMLAudioElement>();
const FORGOTTEN_ELEMENTS = new FinalizationRegistry<Gst1.Element>((pipeline) => stopPipeline(pipeline));

export class HTMLAudioElement extends EventTarget {
    paused = true;
    duration = NaN;
    readyState = 0;

    /** @internal how many times a looping element wrapped from its end back to 0 */
    _loops = 0;

    private _src = '';
    private _volume = 1;
    private _muted = false;
    private _loop = false;
    private _ended = false;

    private _pipeline: Gst1.Element | null = null;
    private _metadataLoaded = false;
    /**
     * From the first look at the file until its metadata or an error arrived. The playbin opens its
     * audio device in that time, and nearly every call into it waits for that (`gst-teardown.ts`). So
     * whatever is asked for meanwhile is only noted, and done in `_onAsyncDone()`.
     */
    private _loading = false;
    private _pipelineVolumeWanted = 1;
    private _seeking = false;
    private _segmentMode = false;
    private _timeUpdateId: number | null = null;
    private _source: MediaElementAudioSourceNode | null = null;

    constructor(src?: string) {
        super();
        if (src) this.src = src;
    }

    get src(): string {
        return this._src;
    }
    set src(value: string) {
        this._src = value;
        this.load();
    }

    get volume(): number {
        return this._volume;
    }
    set volume(value: number) {
        const next = Math.max(0, Math.min(1, Number(value) || 0));
        if (next === this._volume) return;
        this._volume = next;
        this._applyVolume();
        this.dispatchEvent(new Event('volumechange'));
    }

    get muted(): boolean {
        return this._muted;
    }
    set muted(value: boolean) {
        if (!!value === this._muted) return;
        this._muted = !!value;
        this._applyVolume();
        this.dispatchEvent(new Event('volumechange'));
    }

    get loop(): boolean {
        return this._loop;
    }
    set loop(value: boolean) {
        this._loop = !!value;
        if (this._loop && !this.paused && this._metadataLoaded) this._ensureSegmentMode();
    }

    get ended(): boolean {
        return this._ended;
    }

    get currentTime(): number {
        if (!this._pipeline || this._loading) return 0;
        if (this._ended && Number.isFinite(this.duration)) return this.duration;
        const [ok, pos] = this._pipeline.query_position(Gst.Format.TIME);
        return ok ? Number(pos) / NS_PER_SECOND : 0;
    }
    set currentTime(seconds: number) {
        if (!this._pipeline || !this._metadataLoaded) return;
        this._ended = false;
        this._seeking = true;
        this._holdWhileBusy();
        this.dispatchEvent(new Event('seeking'));
        this._seek(Math.max(0, Number(seconds) || 0));
    }

    canPlayType(type: string): CanPlayTypeResult {
        // Strip codecs parameter: "audio/ogg; codecs=vorbis" → "audio/ogg"
        const mime = type.split(';')[0].trim().toLowerCase();
        return SUPPORTED_TYPES.has(mime) ? 'maybe' : '';
    }

    play(): Promise<void> {
        if (!this._src) return Promise.resolve();
        this._prepare();
        const pipeline = this._pipeline;
        if (!pipeline) return Promise.resolve();

        if (this._ended) {
            this._ended = false;
            this._seek(0);
        }
        const wasPaused = this.paused;
        this.paused = false;
        this._holdWhileBusy();
        if (this._metadataLoaded) this._ensureSegmentMode();
        if (!this._loading) pipeline.set_state(Gst.State.PLAYING);
        this._startTimeUpdate();
        if (wasPaused) this.dispatchEvent(new Event('play'));
        this.dispatchEvent(new Event('playing'));
        return Promise.resolve();
    }

    pause(): void {
        this._stopTimeUpdate();
        if (this._pipeline && !this._loading) this._pipeline.set_state(Gst.State.PAUSED);
        if (!this.paused) {
            this.paused = true;
            this._holdWhileBusy();
            this.dispatchEvent(new Event('pause'));
        }
    }

    load(): void {
        this._cleanup();
        this.paused = true;
        if (!this._src) return;
        this.dispatchEvent(new Event('loadstart'));
        this._prepare();
    }

    /** @internal the live `volume` property of the playbin, while it loads the one it will get; null before one exists */
    get _pipelineVolume(): number | null {
        if (this._loading) return this._pipelineVolumeWanted;
        return this._pipeline ? (this._pipeline as Gst1.Element & { volume: number }).volume : null;
    }

    /** @internal true while this element owns a pipeline */
    get _hasPipeline(): boolean {
        return this._pipeline !== null;
    }

    /** @internal the one MediaElementAudioSourceNode that routes this element into a graph */
    _attachSource(node: MediaElementAudioSourceNode): void {
        if (this._source) {
            throw new DOMException(
                'HTMLMediaElement already connected previously to a different MediaElementSourceNode',
                'InvalidStateError',
            );
        }
        this._source = node;
        this._applyVolume();
    }

    /** @internal push `volume · muted · graph gains` into the pipeline */
    _applyVolume(): void {
        if (!this._pipeline) return;
        const graph = this._source ? this._source._pathVolume() : 1;
        const value = this._muted ? 0 : this._volume * graph;
        this._pipelineVolumeWanted = Math.max(0, Math.min(10, value));
        if (!this._loading) this._pipeline.set_property('volume', this._pipelineVolumeWanted);
    }

    /** @internal stop and release the pipeline (AudioContext.close()) */
    _release(): void {
        this._cleanup();
        this.paused = true;
    }

    private _prepare(): void {
        if (this._pipeline || !this._src) return;

        // Same rule as AudioContext and AudioBufferSourceNode.start(): no audio
        // backend means no sound, not a thrown error. `play()` returns a promise
        // in the DOM, and a page that ignores it — most do — would otherwise take
        // an unhandled rejection for a missing optional subsystem.
        const reason = tryEnsureGstInit();
        if (reason !== null) {
            console.warn(`[webaudio] Audio: GStreamer is unavailable, staying silent — ${reason}`);
            return;
        }
        const pipeline = Gst.ElementFactory.make('playbin', null);
        if (!pipeline) return;
        chooseOutput(pipeline, someDeviceHangs());

        // Registered so a quit while playing still reaches NULL — an element
        // disposed in PLAYING is a GStreamer-CRITICAL per element.
        trackPipeline(pipeline);
        this._pipeline = pipeline;
        pipeline.set_property('uri', toUri(this._src));
        this._applyVolume();

        const self = new WeakRef(this);
        watchPipeline(pipeline, (msg) => {
            const element = self.deref();
            if (element?._pipeline === pipeline) element._onMessage(msg);
        });
        FORGOTTEN_ELEMENTS.register(this, pipeline, this);
        this._loading = true;
        this._holdWhileBusy();
        // PAUSED prerolls: metadata (duration, readyState) arrives with ASYNC_DONE.
        pipeline.set_state(Gst.State.PAUSED);
    }

    private _onMessage(msg: Gst1.Message): void {
        switch (msg.type) {
            case Gst.MessageType.ASYNC_DONE:
                this._onAsyncDone();
                break;
            case Gst.MessageType.DURATION_CHANGED:
                this._updateDuration();
                break;
            case Gst.MessageType.SEGMENT_DONE:
                this._onSegmentDone();
                break;
            case Gst.MessageType.EOS:
                this._finish();
                break;
            case Gst.MessageType.ERROR: {
                const [err, debug] = msg.parse_error();
                console.error(
                    `[webaudio] Audio playback error: ${err?.message ?? 'unknown'}${debug ? ` (${debug})` : ''}`,
                );
                this._stopTimeUpdate();
                this.paused = true;
                this._loading = false;
                this._seeking = false;
                this._holdWhileBusy();
                this.dispatchEvent(new Event('error'));
                break;
            }
        }
    }

    private _onAsyncDone(): void {
        if (!this._metadataLoaded) {
            this._metadataLoaded = true;
            this._loading = false;
            this._holdWhileBusy();
            this._applyVolume();
            this._updateDuration();
            this.readyState = 1;
            this.dispatchEvent(new Event('loadedmetadata'));
            this.readyState = 4;
            this.dispatchEvent(new Event('loadeddata'));
            this.dispatchEvent(new Event('canplay'));
            this.dispatchEvent(new Event('canplaythrough'));
            // A listener may have taken another file, which has a pipeline of its own.
            if (this.paused || this._loading) return;
            this._ensureSegmentMode();
            this._pipeline?.set_state(Gst.State.PLAYING);
        } else if (this._seeking) {
            this._seeking = false;
            this._holdWhileBusy();
            this.dispatchEvent(new Event('timeupdate'));
            this.dispatchEvent(new Event('seeked'));
        }
    }

    private _updateDuration(): void {
        if (!this._pipeline || this._loading) return;
        const [ok, dur] = this._pipeline.query_duration(Gst.Format.TIME);
        if (!ok || Number(dur) <= 0) return;
        const seconds = Number(dur) / NS_PER_SECOND;
        if (seconds === this.duration) return;
        this.duration = seconds;
        this.dispatchEvent(new Event('durationchange'));
    }

    // Loop: a SEGMENT seek makes the sinks post SEGMENT_DONE (to the bus, so on the main thread)
    // instead of EOS; answering it with a NON-flushing seek to 0 keeps the data flowing, so the
    // wrap has no stop/start gap. `about-to-finish` was rejected: playbin emits it on a streaming
    // thread, where a JS handler is not safe.
    private _ensureSegmentMode(): void {
        if (!this._loop || this._segmentMode || !this._pipeline) return;
        const [ok, pos] = this._pipeline.query_position(Gst.Format.TIME);
        this._seek(ok ? Number(pos) / NS_PER_SECOND : 0);
    }

    private _seek(seconds: number): void {
        if (!this._pipeline) return;
        this._segmentMode = this._loop;
        let flags = Gst.SeekFlags.FLUSH | Gst.SeekFlags.ACCURATE;
        if (this._segmentMode) flags |= Gst.SeekFlags.SEGMENT;
        this._pipeline.seek(
            1.0,
            Gst.Format.TIME,
            flags,
            Gst.SeekType.SET,
            Math.round(seconds * NS_PER_SECOND),
            Gst.SeekType.NONE,
            -1,
        );
    }

    private _onSegmentDone(): void {
        if (!this._pipeline) return;
        if (this._loop) {
            this._loops++;
            this._pipeline.seek(
                1.0,
                Gst.Format.TIME,
                Gst.SeekFlags.SEGMENT,
                Gst.SeekType.SET,
                0,
                Gst.SeekType.NONE,
                -1,
            );
        } else {
            this._segmentMode = false;
            this._finish();
        }
    }

    private _finish(): void {
        this._ended = true;
        this._stopTimeUpdate();
        this._pipeline?.set_state(Gst.State.PAUSED);
        this.dispatchEvent(new Event('timeupdate'));
        if (!this.paused) {
            this.paused = true;
            this._holdWhileBusy();
            this.dispatchEvent(new Event('pause'));
        }
        this.dispatchEvent(new Event('ended'));
    }

    private _holdWhileBusy(): void {
        if (!this.paused || this._loading || this._seeking) BUSY_ELEMENTS.add(this);
        else BUSY_ELEMENTS.delete(this);
    }

    private _startTimeUpdate(): void {
        if (this._timeUpdateId !== null) return;
        this._timeUpdateId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TIMEUPDATE_MS, () => {
            this.dispatchEvent(new Event('timeupdate'));
            return GLib.SOURCE_CONTINUE;
        });
    }

    private _stopTimeUpdate(): void {
        if (this._timeUpdateId === null) return;
        GLib.source_remove(this._timeUpdateId);
        this._timeUpdateId = null;
    }

    private _cleanup(): void {
        this._stopTimeUpdate();
        const pipeline = this._pipeline;
        this._pipeline = null;
        if (pipeline) {
            FORGOTTEN_ELEMENTS.unregister(this);
            stopPipeline(pipeline);
        }
        BUSY_ELEMENTS.delete(this);
        this._loading = false;
        this._metadataLoaded = false;
        this._seeking = false;
        this._segmentMode = false;
        this._ended = false;
        this.readyState = 0;
        this.duration = NaN;
    }
}
