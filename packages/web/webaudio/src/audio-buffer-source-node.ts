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
import { GstPlayer } from './gst-player.js';
import { GainNode } from './gain-node.js';
import { AudioDestinationNode } from './audio-destination-node.js';
import type { AudioBuffer } from './audio-buffer.js';

export class AudioBufferSourceNode extends AudioNode {
    buffer: AudioBuffer | null = null;
    loop = false;
    loopStart = 0;
    loopEnd = 0;
    readonly playbackRate: AudioParam;
    /** Cents; effective rate = playbackRate · 2^(detune/1200). Read when start() is called. */
    readonly detune: AudioParam;
    onended: (() => void) | null = null;

    /** @internal */
    _player: GstPlayer | null = null;
    private _gains: GainNode[] = [];
    private _started = false;

    constructor() {
        super(0, 1); // 0 inputs (source node), 1 output
        this.playbackRate = new AudioParam(1, 0.0625, 16);
        this.detune = new AudioParam(0, -153600, 153600);
    }

    start(when = 0, offset = 0, duration?: number): void {
        if (this._started) {
            throw new DOMException('AudioBufferSourceNode can only be started once', 'InvalidStateError');
        }
        this._started = true;

        if (!this.buffer) return;

        const volume = this._pathVolume();

        try {
            this._player = new GstPlayer({
                audioBuffer: this.buffer,
                volume,
                loop: this.loop,
                offset,
                duration,
                playbackRate: this._effectiveRate,
                onEnded: () => {
                    this._unregisterGains();
                    this._player = null;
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

        this._registerGains();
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

    /** Gains on the path to the destination (first path found; else the first-output chain). */
    private _pathGains(): GainNode[] {
        const visit = (node: AudioNode, seen: Set<AudioNode>): AudioNode[] | null => {
            if (node instanceof AudioDestinationNode) return [];
            if (seen.has(node)) return null;
            seen.add(node);
            for (const next of node._outputs) {
                const rest = visit(next, seen);
                if (rest) return [node, ...rest];
            }
            return null;
        };
        const seen = new Set<AudioNode>([this]);
        let path: AudioNode[] | null = null;
        for (const next of this._outputs) {
            const rest = visit(next, seen);
            if (rest) {
                path = rest;
                break;
            }
        }
        if (!path) {
            path = [];
            let node: AudioNode | undefined = this._outputs.values().next().value;
            while (node && !path.includes(node)) {
                path.push(node);
                node = node._outputs.values().next().value;
            }
        }
        return path.filter((n): n is GainNode => n instanceof GainNode);
    }

    private _pathVolume(): number {
        return this._pathGains().reduce((v, g) => v * g.gain.value, 1);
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
        this._gains = this._pathGains();
        for (const g of this._gains) g._listeners.add(this._updateVolume);
        this._updateVolume();
    }
}
