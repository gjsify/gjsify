// MediaElementAudioSourceNode — routes an HTMLAudioElement into the graph.
//
// The player is the element's own playbin, so nothing is copied through an appsink/appsrc bridge:
// streaming stays streaming. What the node adds is the gain model AudioBufferSourceNode already
// has — the element's pipeline volume is `element.volume · every GainNode on the path to the
// destination`, recomputed on every gain change, ramp step, connect and disconnect. A node with no
// path to the destination is silent (W3C: the element's output goes only through the graph).
//
// Reference: https://developer.mozilla.org/en-US/docs/Web/API/MediaElementAudioSourceNode

import { AudioNode } from './audio-node.js';
import { pathGains } from './audio-path.js';
import type { GainNode } from './gain-node.js';
import type { HTMLAudioElement } from './html-audio-element.js';

export class MediaElementAudioSourceNode extends AudioNode {
    readonly mediaElement: HTMLAudioElement;
    private _gains: GainNode[] = [];

    constructor(mediaElement: HTMLAudioElement) {
        super(0, 1); // 0 inputs (source node), 1 output
        this.mediaElement = mediaElement;
        mediaElement._attachSource(this);
        this._registerGains();
    }

    /** @internal product of the gains on the path; 0 while nothing leads to the destination */
    _pathVolume(): number {
        const { gains, reachesDestination } = pathGains(this);
        return reachesDestination ? gains.reduce((v, g) => v * g.gain.value, 1) : 0;
    }

    /** @internal a node on the path to the destination was (dis)connected */
    override _graphChanged(seen?: Set<AudioNode>): void {
        super._graphChanged(seen);
        // The constructor's field initialisers have not run when AudioNode's constructor calls this.
        if (this.mediaElement) this._registerGains();
    }

    /** @internal drop every gain listener (AudioContext.close()) */
    _unregisterGains(): void {
        for (const g of this._gains) g._listeners.delete(this._updateVolume);
        this._gains = [];
    }

    private _updateVolume = (): void => {
        this.mediaElement._applyVolume();
    };

    private _registerGains(): void {
        this._unregisterGains();
        this._gains = pathGains(this).gains;
        for (const g of this._gains) g._listeners.add(this._updateVolume);
        this._updateVolume();
    }
}
