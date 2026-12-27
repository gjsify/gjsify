// AudioContext — top-level Web Audio API entry point backed by GStreamer.
//
// Phase 1: covers Excalibur.js needs (decodeAudioData, createBufferSource,
// createGain, currentTime, resume/suspend/close).
//
// Reference: https://developer.mozilla.org/en-US/docs/Web/API/AudioContext

import GLib from 'gi://GLib?version=2.0';
import { tryEnsureGstInit } from './gst-init.js';
import { AudioBuffer } from './audio-buffer.js';
import { AudioNode } from './audio-node.js';
import { AudioDestinationNode } from './audio-destination-node.js';
import { AudioBufferSourceNode } from './audio-buffer-source-node.js';
import { GainNode } from './gain-node.js';
import { MediaElementAudioSourceNode } from './media-element-audio-source-node.js';
import type { HTMLAudioElement } from './html-audio-element.js';
import { decodeAudioDataSync } from './gst-decoder.js';
import { stopEndedPipelines } from './gst-teardown.js';

export class AudioContext {
    state: AudioContextState = 'suspended';
    readonly sampleRate = 44100;
    readonly destination: AudioDestinationNode;
    readonly listener = {};

    private _startTime: number;
    private _mediaSources = new Set<MediaElementAudioSourceNode>();
    private _sounding = new Set<AudioBufferSourceNode>();

    /**
     * CONSTRUCTING A CONTEXT IS NOT PLAYING AUDIO, so a missing audio backend
     * may not be fatal here. `ensureGstInit()` threw, and it killed whole
     * applications: on the batteries-included GTK runtime bundles (win32-x64,
     * darwin) GStreamer is not shipped, and Excalibur's boot-time audio unlock
     * constructs a context before the first frame — so `gjsify showcase
     * excalibur-jelly-jumper --runtime node` on Windows died with "Failed to
     * require Gst 1.0: Typelib file for namespace 'Gst' not found" and the game
     * never rendered.
     *
     * In a browser `new AudioContext()` always succeeds; a page that cannot play
     * sound still runs. This matches that. The rule was already written down one
     * level below — `AudioBufferSourceNode.start()` degrades to silent rather
     * than throw, "a single failed audio node must NEVER crash the whole app" —
     * it just had not been applied to the constructor.
     *
     * Warned ONCE per context and not per sound: a game loading forty samples
     * would otherwise bury its own output. Everything downstream already copes —
     * `start()` degrades to silent and `decodeAudioData` rejects with an
     * `EncodingError`, which is what the spec says a failed decode does.
     */
    constructor() {
        const reason = tryEnsureGstInit();
        if (reason !== null) {
            console.warn(
                `[webaudio] AudioContext: GStreamer is unavailable, continuing SILENT — ${reason}\n` +
                    '  Audio needs GStreamer 1.0 with gst-plugins-base. The @gjsify/gtk-runtime-* ' +
                    'bundles do not ship it, so install it system-wide (Fedora: gstreamer1 ' +
                    'gstreamer1-plugins-base; Windows: an MSYS2/gvsbuild GStreamer on PATH).',
            );
        }
        this._startTime = GLib.get_monotonic_time();
        this.destination = new AudioDestinationNode();
    }

    /** Monotonically increasing time in seconds since context creation. */
    get currentTime(): number {
        return (GLib.get_monotonic_time() - this._startTime) / 1_000_000;
    }

    createGain(): GainNode {
        const gain = new GainNode();
        gain.gain._clock = () => this.currentTime;
        return gain;
    }

    createBufferSource(): AudioBufferSourceNode {
        const source = new AudioBufferSourceNode();
        source._sounding = this._sounding;
        source.playbackRate._clock = () => this.currentTime;
        source.detune._clock = () => this.currentTime;
        return source;
    }

    /**
     * Route an element's own playbin into the graph. Its volume becomes
     * `element.volume · every GainNode on the path to the destination`.
     */
    createMediaElementSource(mediaElement: HTMLAudioElement): MediaElementAudioSourceNode {
        const node = new MediaElementAudioSourceNode(mediaElement);
        this._mediaSources.add(node);
        return node;
    }

    createBuffer(numberOfChannels: number, length: number, sampleRate: number): AudioBuffer {
        return new AudioBuffer({ numberOfChannels, length, sampleRate });
    }

    /**
     * Decode encoded audio data (MP3, WAV, OGG, etc.) into an AudioBuffer.
     * Uses GStreamer's decodebin for format-agnostic decoding.
     */
    decodeAudioData(
        arrayBuffer: ArrayBuffer,
        successCallback?: (buffer: AudioBuffer) => void,
        errorCallback?: (error: DOMException) => void,
    ): Promise<AudioBuffer> {
        try {
            const buffer = decodeAudioDataSync(arrayBuffer);
            successCallback?.(buffer);
            return Promise.resolve(buffer);
        } catch (err) {
            const domErr =
                err instanceof DOMException ? err : new DOMException('Unable to decode audio data', 'EncodingError');
            errorCallback?.(domErr);
            return Promise.reject(domErr);
        }
    }

    async resume(): Promise<void> {
        this.state = 'running';
    }

    async suspend(): Promise<void> {
        this.state = 'suspended';
    }

    async close(): Promise<void> {
        this.state = 'closed';
        for (const node of this._mediaSources) {
            node._unregisterGains();
            node.mediaElement._release();
        }
        this._mediaSources.clear();
        // W3C: close() releases the audio resources of THIS context. Other contexts, and audio
        // elements that are in no graph, play on.
        // oxlint-disable-next-line unicorn/no-useless-spread -- the copy is the point: each one takes itself out of the set
        for (const source of [...this._sounding]) source._release();
        // Whosever they were: they are over, and an app that quits now never gets to its next idle.
        stopEndedPipelines();
    }

    // Stub methods for APIs not yet backed by GStreamer (Phase 3).
    // Returns an `AnalyserNode`-shaped stub — the W3C `AnalyserNode` extends `AudioNode` with
    // `fftSize` / `frequencyBinCount` / `getByteFrequencyData()` / `getFloatFrequencyData()`.
    createAnalyser(): AnalyserNodeStub {
        return {
            connect: () => {},
            disconnect: () => {},
            fftSize: 2048,
            frequencyBinCount: 1024,
            getByteFrequencyData: () => {},
            getFloatFrequencyData: () => {},
        };
    }

    createDynamicsCompressor(): AudioNode {
        return new AudioNode();
    }
    createBiquadFilter(): AudioNode {
        return new AudioNode();
    }
    createConvolver(): AudioNode {
        return new AudioNode();
    }
    createPanner(): AudioNode {
        return new AudioNode();
    }
    createStereoPanner(): AudioNode {
        return new AudioNode();
    }

    addEventListener(_type: string, _listener: ((event: Event) => void) | null): void {}
    removeEventListener(_type: string, _listener: ((event: Event) => void) | null): void {}
}

/** Minimal AnalyserNode stub returned by `createAnalyser()` until GStreamer backing lands. */
interface AnalyserNodeStub {
    connect(): void;
    disconnect(): void;
    fftSize: number;
    frequencyBinCount: number;
    getByteFrequencyData(): void;
    getFloatFrequencyData(): void;
}
