// AudioParam — holds a value with scheduling support.
// Phase 1: direct .value + setTargetAtTime (used by Excalibur.js).
// Reference: https://developer.mozilla.org/en-US/docs/Web/API/AudioParam

import GLib from 'gi://GLib?version=2.0';

const RAMP_STEP_MS = 20;
const clockOrigin = GLib.get_monotonic_time();

/** Seconds since this module loaded; the time base of an AudioParam that has no AudioContext. */
const defaultClock = (): number => (GLib.get_monotonic_time() - clockOrigin) / 1_000_000;

export class AudioParam {
    readonly defaultValue: number;
    readonly minValue: number;
    readonly maxValue: number;

    /** @internal callback invoked when value changes */
    _onChange: ((value: number) => void) | null = null;

    /** @internal time source for ramp end times; AudioContext installs its own `currentTime` */
    _clock: () => number = defaultClock;

    private _value: number;
    private _rampTimerId: number | null = null;

    constructor(defaultValue = 0, minValue = -3.4028235e38, maxValue = 3.4028235e38) {
        this.defaultValue = defaultValue;
        this.minValue = minValue;
        this.maxValue = maxValue;
        this._value = defaultValue;
    }

    get value(): number {
        return this._value;
    }

    set value(v: number) {
        this._cancelRamp();
        this._value = Math.max(this.minValue, Math.min(this.maxValue, v));
        this._onChange?.(this._value);
    }

    setValueAtTime(value: number, _startTime: number): AudioParam {
        // Phase 1: apply immediately (ignore scheduling)
        this.value = value;
        return this;
    }

    linearRampToValueAtTime(value: number, endTime: number): AudioParam {
        const from = this._value;
        return this._ramp(value, endTime, (t) => from + (value - from) * t);
    }

    exponentialRampToValueAtTime(value: number, endTime: number): AudioParam {
        const from = this._value;
        // W3C: undefined for a zero or sign-crossing pair; hold the start value, then land on target.
        const isDefined = from !== 0 && value !== 0 && Math.sign(from) === Math.sign(value);
        return this._ramp(value, endTime, (t) => (isDefined ? from * Math.pow(value / from, t) : from));
    }

    /** Timed ramp on a GLib timeout: from the current value, ending exactly on `target` at `endTime`. */
    private _ramp(target: number, endTime: number, at: (progress: number) => number): AudioParam {
        this._cancelRamp();
        const clamped = Math.max(this.minValue, Math.min(this.maxValue, target));
        const startedAt = this._clock();
        const duration = endTime - startedAt;
        if (duration <= 0) {
            this.value = clamped;
            return this;
        }
        this._rampTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RAMP_STEP_MS, () => {
            const progress = (this._clock() - startedAt) / duration;
            if (progress >= 1) {
                this._value = clamped;
                this._onChange?.(this._value);
                this._rampTimerId = null;
                return GLib.SOURCE_REMOVE;
            }
            this._value = Math.max(this.minValue, Math.min(this.maxValue, at(progress)));
            this._onChange?.(this._value);
            return GLib.SOURCE_CONTINUE;
        });
        return this;
    }

    setTargetAtTime(target: number, _startTime: number, timeConstant: number): AudioParam {
        // Exponential approach used by Excalibur for smooth volume transitions.
        // After each timeConstant interval, value moves ~63.2% closer to target.
        this._cancelRamp();

        if (timeConstant <= 0) {
            this.value = target;
            return this;
        }

        const stepMs = Math.max(10, Math.round(timeConstant * 100)); // ~10 steps per timeConstant
        this._rampTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, stepMs, () => {
            const diff = target - this._value;
            if (Math.abs(diff) < 0.001) {
                this._value = target;
                this._onChange?.(this._value);
                this._rampTimerId = null;
                return GLib.SOURCE_REMOVE;
            }
            // Exponential approach: move 1 - e^(-dt/tc) closer per step
            const factor = 1 - Math.exp(-stepMs / (timeConstant * 1000));
            this._value += diff * factor;
            this._onChange?.(this._value);
            return GLib.SOURCE_CONTINUE;
        });

        return this;
    }

    setValueCurveAtTime(_values: Float32Array, _startTime: number, _duration: number): AudioParam {
        // Phase 1: no-op
        return this;
    }

    cancelScheduledValues(_startTime: number): AudioParam {
        this._cancelRamp();
        return this;
    }

    cancelAndHoldAtTime(_cancelTime: number): AudioParam {
        this._cancelRamp();
        return this;
    }

    private _cancelRamp(): void {
        if (this._rampTimerId !== null) {
            GLib.source_remove(this._rampTimerId);
            this._rampTimerId = null;
        }
    }
}
