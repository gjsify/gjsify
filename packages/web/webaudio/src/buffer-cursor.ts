// Where an AudioBufferSourceNode is in its buffer, and what it plays next: the loop, the offset and
// the duration of the W3C playback algorithm, in whole frames.
//
// Reference: https://www.w3.org/TR/webaudio/#playback-AudioBufferSourceNode

import type { AudioBuffer } from './audio-buffer.js';

export interface LoopSettings {
    loop: boolean;
    /** Seconds; the pair counts only when `0 <= loopStart < loopEnd`, else the whole buffer loops. */
    loopStart: number;
    loopEnd: number;
}

export interface CursorPosition {
    /** The next frame of the buffer. */
    readonly frame: number;
    /** How many frames are still to be played, rounds included; `Infinity` without a duration. */
    readonly left: number;
}

/** Neighbouring frames of the buffer. */
export interface Run {
    readonly from: number;
    readonly count: number;
}

export class BufferCursor {
    position: CursorPosition;

    constructor(
        private readonly _buffer: AudioBuffer,
        private readonly _settings: LoopSettings,
        offset: number,
        duration: number | undefined,
    ) {
        const { length, sampleRate } = _buffer;
        this.position = {
            frame: Math.min(Math.round(offset * sampleRate), length),
            left: duration === undefined ? Infinity : Math.round(duration * sampleRate),
        };
    }

    /** The next `count` frames, in the runs they lie in; fewer at the end, none after it. */
    next(count: number): Run[] {
        const { start, end } = this._range();
        const runs: Run[] = [];
        let { frame, left } = this.position;
        for (let missing = count; missing > 0 && left > 0;) {
            // Also behind the end, after a start there or a change of the loop. Browsers go to its
            // start then, where the algorithm of the specification would keep the distance.
            if (this._settings.loop && frame >= end) frame = start;
            const run = { from: frame, count: Math.min(missing, left, end - frame) };
            if (run.count <= 0) break;
            runs.push(run);
            missing -= run.count;
            frame += run.count;
            left -= run.count;
        }
        this.position = { frame, left };
        return runs;
    }

    /** The frames from which and up to which it plays: of the loop, else of the whole buffer. */
    private _range(): { start: number; end: number } {
        const { length, sampleRate } = this._buffer;
        const { loop, loopStart, loopEnd } = this._settings;
        const start = Math.round(loopStart * sampleRate);
        const end = Math.min(Math.round(loopEnd * sampleRate), length);
        const isPart = loop && loopStart >= 0 && loopEnd > 0 && start < end;
        return isPart ? { start, end } : { start: 0, end: length };
    }
}
