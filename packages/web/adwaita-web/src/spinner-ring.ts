// The ring of `adw_spinner_paintable_snapshot`, drawn as an SVG: what `<adw-spinner>` shows and what a
// widget shows for an `Adw.SpinnerPaintable`.
//
// THE ARC IS NOT A ROTATING QUARTER-CIRCLE. It extends, overlaps, contracts and idles on an
// ease-in-out-sine while the figure turns; the arithmetic is `@gjsify/adwaita-core`'s `spinnerArc`,
// shared with the vectors that judge it. That needs a per-frame value, so the arc is advanced from one
// module-level ticker. CSS keyframes cannot express it: a `border-top-color` chase is a fixed 90 degrees.
//
// IT KEEPS SPINNING UNDER REDUCED MOTION, deliberately: a frozen busy indicator reads as a hang, which is
// why `adw_spinner_paintable_set_widget` calls
// `adw_animation_set_follow_enable_animations_setting (…, FALSE)`. Do not reintroduce a
// `@media (prefers-reduced-motion: reduce) { animation: none }` rule for it.
//
// Reference: libadwaita src/adw-spinner-paintable.c
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import {
    ADW_SPINNER_STILL_PROGRESS,
    ADW_SPINNER_TRACK_OPACITY,
    spinnerArc,
    spinnerGeometry,
    spinnerProgressAt,
} from '@gjsify/adwaita-core';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Every turning ring, driven by ONE `requestAnimationFrame` loop.
 *
 * The C animates per widget off the frame clock, which costs nothing extra because the clock is already
 * ticking. A browser has no such clock, so the equivalent is one shared rAF: N spinners must not mean N
 * loops, and the loop must not exist while none turns.
 */
const turning = new Set<SpinnerRing>();
let frameHandle = 0;

function tick(now: number): void {
    for (const ring of turning) ring.drawAt(now);
    frameHandle = turning.size > 0 ? requestAnimationFrame(tick) : 0;
}

function circle(): SVGCircleElement {
    const el = document.createElementNS(SVG_NS, 'circle');
    el.setAttribute('stroke', 'currentColor');
    return el;
}

export class SpinnerRing {
    readonly svg: SVGSVGElement = document.createElementNS(SVG_NS, 'svg');
    readonly #track = circle();
    readonly #arc = circle();
    /** Ring radius in px: the dash lengths are arc-length, i.e. radians × r. */
    #radius = 0;
    /** The timestamp the ring started turning at, so its progress starts at 0. */
    #origin: number | null = null;
    /** The progress the last frame used, so a resize can repaint it: at rest, what the C draws without an animation. */
    #progress = ADW_SPINNER_STILL_PROGRESS;

    constructor() {
        this.svg.setAttribute('fill', 'none');
        // The ring is decorative; a role belongs to the widget that shows it.
        this.svg.setAttribute('aria-hidden', 'true');
        // C's `CIRCLE_OPACITY` of the WIDGET's colour, not a hardcoded grey, so the track follows the
        // text colour everywhere.
        this.#track.setAttribute('stroke-opacity', String(ADW_SPINNER_TRACK_OPACITY));
        // C's `GSK_LINE_CAP_ROUND`; square-cut ends are visible from 48px up.
        this.#arc.setAttribute('stroke-linecap', 'round');
        this.svg.append(this.#track, this.#arc);
    }

    /** Sizes the ring for a box of `width` × `height`; it is capped at 64 and the box centres it. */
    resize(width: number, height: number, weight?: number): void {
        const { diameter, lineWidth } = spinnerGeometry(width, height, weight);
        this.svg.setAttribute('width', String(diameter));
        this.svg.setAttribute('height', String(diameter));
        this.svg.setAttribute('viewBox', `0 0 ${diameter} ${diameter}`);
        // The stroke is centred on the path, so the circle sits half a stroke in.
        this.#radius = Math.max(0, (diameter - lineWidth) / 2);
        for (const el of [this.#track, this.#arc]) {
            el.setAttribute('cx', String(diameter / 2));
            el.setAttribute('cy', String(diameter / 2));
            el.setAttribute('r', String(this.#radius));
            el.setAttribute('stroke-width', String(lineWidth));
        }
        this.#paint(this.#progress);
    }

    /** `adw_animation_play` on map: the ring turns, from the start. */
    start(): void {
        this.#origin = null;
        turning.add(this);
        if (frameHandle === 0) frameHandle = requestAnimationFrame(tick);
    }

    stop(): void {
        turning.delete(this);
    }

    /** Back to the pose a paintable without an animation draws. */
    rest(): void {
        this.stop();
        this.#paint(ADW_SPINNER_STILL_PROGRESS);
    }

    /** Draws the frame for `now`, in the `requestAnimationFrame` timebase. */
    drawAt(now: number): void {
        this.#origin ??= now;
        this.#paint(spinnerProgressAt(now - this.#origin));
    }

    #paint(progress: number): void {
        this.#progress = progress;
        if (this.#radius <= 0) return;
        const { end, length } = spinnerArc(progress);
        const drawn = length * this.#radius;
        const circumference = 2 * Math.PI * this.#radius;
        this.#arc.setAttribute('stroke-dasharray', `${drawn} ${Math.max(circumference - drawn, 0)}`);
        // An SVG circle's path starts at 3 o'clock and runs clockwise, the same origin and direction as
        // the C's angles, so a radian is a path distance and the dash only has to be shifted to `end`.
        this.#arc.setAttribute('stroke-dashoffset', String(-end * this.#radius));
    }
}
