// GainNode — controls audio volume via an AudioParam.
// Reference: https://developer.mozilla.org/en-US/docs/Web/API/GainNode

import { AudioNode } from './audio-node.js';
import { AudioParam } from './audio-param.js';

export class GainNode extends AudioNode {
    readonly gain: AudioParam;

    /** @internal callbacks of the playing sources whose path runs through this gain */
    _listeners: Set<() => void> = new Set();

    constructor() {
        super(1, 1);
        this.gain = new AudioParam(1, 0, 10);
        this.gain._onChange = () => {
            for (const listener of this._listeners) listener();
        };
    }
}
