// AudioBufferSourceNode — single-use audio playback node backed by GStreamer.
//
// W3C spec: each source node can only be started once. Excalibur creates a new
// AudioBufferSourceNode for every play via _createNewBufferSource().
//
// Audio graph: AudioBufferSourceNode → GainNode… → AudioDestinationNode (every gain on the path multiplies)
//
// Reference: https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode

import { AudioNode } from './audio-node.js';
import { AudioParam } from './audio-param.js';
import type { LoopSettings } from './buffer-cursor.js';
import { GstPlayer } from './gst-player.js';
import type { GainNode } from './gain-node.js';
import { pathGains } from './audio-path.js';
import type { AudioBuffer } from './audio-buffer.js';

export class AudioBufferSourceNode extends AudioNode {
    buffer: AudioBuffer | null = null;
    readonly playbackRate: AudioParam;
    /** Cents; effective rate = playbackRate · 2^(detune/1200). */
    readonly detune: AudioParam;
    onended: (() => void) | null = null;

    /** @internal */
    _player: GstPlayer | null = null;
    /** @internal the sources of its context that sound; null for one without a context */
    _sounding: Set<AudioBufferSourceNode> | null = null;
    private _gains: GainNode[] = [];
    private _started = false;
    private readonly _loop: LoopSettings = { loop: false, loopStart: 0, loopEnd: 0 };

    constructor() {
        super(0, 1); // 0 inputs (source node), 1 output
        this.playbackRate = new AudioParam(1, 0.0625, 16);
        this.detune = new AudioParam(0, -153600, 153600);
        this.playbackRate._onChange = this.detune._onChange = () => this._refreshPlayer();
    }

    get loop(): boolean {
        return this._loop.loop;
    }
    set loop(value: boolean) {
        this._setLoop({ loop: !!value });
    }

    /** Seconds. The two count only when `0 <= loopStart < loopEnd`, else the whole buffer loops. */
    get loopStart(): number {
        return this._loop.loopStart;
    }
    set loopStart(value: number) {
        this._setLoop({ loopStart: value });
    }

    get loopEnd(): number {
        return this._loop.loopEnd;
    }
    set loopEnd(value: number) {
        this._setLoop({ loopEnd: value });
    }

    private _setLoop(change: Partial<LoopSettings>): void {
        Object.assign(this._loop, change);
        this._refreshPlayer();
    }

    private _refreshPlayer(): void {
        this._player?.refresh(this._effectiveRate);
    }

    /**
     * @param when on the clock of the context; the past means now
     * @param duration seconds of the buffer, not of the clock: at double rate it takes half as long
     */
    start(when = 0, offset = 0, duration?: number): void {
        if (this._started) {
            throw new DOMException('AudioBufferSourceNode can only be started once', 'InvalidStateError');
        }
        if (when < 0 || offset < 0 || (duration !== undefined && duration < 0)) {
            throw new RangeError('AudioBufferSourceNode.start: when, offset and duration must not be negative');
        }
        this._started = true;

        if (!this.buffer) return;

        const volume = this._pathVolume();

        try {
            this._player = new GstPlayer({
                audioBuffer: this.buffer,
                volume,
                loop: this._loop,
                delay: Math.max(0, when - this.playbackRate._clock()),
                offset,
                duration,
                playbackRate: this._effectiveRate,
                onEnded: () => {
                    this._letGo();
                    this.onended?.();
                },
            });
        } catch (err) {
            // The GStreamer playback pipeline could not be built on this runtime.
            // On the `--app node` reverse bridge over `@gjsify/node-gi` the Gst
            // element construction can hit a marshalling gap ("Unsupported
            // interface IN argument") — a documented node-gi follow-up. A single
            // failed audio node must NEVER crash the whole app (Excalibur's
            // audio-context unlock plays a 1-sample buffer at boot, so an
            // uncaught throw here kills the game before it renders). Degrade to
            // silent: no player, fire `onended` on the microtask queue so any
            // awaiter still settles.
            console.warn(
                '[webaudio] AudioBufferSourceNode.start: GStreamer playback unavailable, continuing silent:',
                err,
            );
            this._player = null;
            queueMicrotask(() => this.onended?.());
            return;
        }

        // A buffer without a single frame has ended already.
        if (this._player.ended) return;
        this._sounding?.add(this);
        this._registerGains();
    }

    /** @internal stop at once and without `ended` (AudioContext.close()) */
    _release(): void {
        this._player?.discard();
        this._letGo();
    }

    private _letGo(): void {
        this._unregisterGains();
        this._sounding?.delete(this);
        this._player = null;
    }

    /** @internal playbackRate with detune folded in (W3C: rate · 2^(cents/1200)) */
    get _effectiveRate(): number {
        return this.playbackRate.value * Math.pow(2, this.detune.value / 1200);
    }

    /** @internal a node on the path to the destination was (dis)connected */
    override _graphChanged(seen?: Set<AudioNode>): void {
        super._graphChanged(seen);
        if (this._player) this._registerGains();
    }

    stop(_when = 0): void {
        if (this._player) {
            this._player.stop();
        }
    }

    private _pathVolume(): number {
        return pathGains(this).gains.reduce((v, g) => v * g.gain.value, 1);
    }

    private _updateVolume = (): void => {
        this._player?.setVolume(this._pathVolume());
    };

    private _unregisterGains(): void {
        for (const g of this._gains) g._listeners.delete(this._updateVolume);
        this._gains = [];
    }

    private _registerGains(): void {
        this._unregisterGains();
        this._gains = pathGains(this).gains;
        for (const g of this._gains) g._listeners.add(this._updateVolume);
        this._updateVolume();
    }
}
