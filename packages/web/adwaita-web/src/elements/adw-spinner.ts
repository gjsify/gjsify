// <adw-spinner> — A continuously-spinning loading indicator.
// Attributes: size (px; the BOX, floored at the measured minimum 16).
//
// THE BOX AND THE RING ARE DIFFERENT THINGS. `adw_spinner_measure` reports MIN_SIZE as
// both minimum and natural and has no upper bound, while `adw_spinner_snapshot` hands
// the widget's real size to the paintable, which caps only `radius` and still centres on
// the box. So `size="200"` occupies 200px of layout and draws a 64px ring in the middle.
//
// The ring and its animation are `../spinner-ring.ts`, which an `Adw.SpinnerPaintable` shares.
//
// Reference: refs/libadwaita/src/adw-spinner.c (MIN_SIZE, adw_spinner_measure, the a11y role)
// Reference: refs/libadwaita/src/adw-spinner-paintable.c (the animation + geometry)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.
// Modifications: Implemented as a Web Component for @gjsify/adwaita-web.

import { resolveSpinnerSize } from '@gjsify/adwaita-core';
import { SpinnerRing } from '../spinner-ring.js';
import { WidgetElement } from '../widget-element.js';
import { construct, type ConstructProperties } from '../code/construct.js';

export class AdwSpinner extends WidgetElement {
    constructor(properties?: ConstructProperties) {
        super();
        construct(this, properties);
    }
    static get observedAttributes() {
        return ['size'];
    }

    private _ring: SpinnerRing | null = null;

    connectedCallback() {
        this._build();
        // `widget_map_cb` plays the animation on MAP, not on construction: an off-screen
        // spinner burns nothing.
        this._ring?.start();
    }

    disconnectedCallback() {
        this._ring?.stop();
    }

    attributeChangedCallback() {
        this._sync();
    }

    /**
     * Draw the frame for `now`, in `requestAnimationFrame` timebase. Public because a test needs to
     * place the spinner at a known moment without waiting for real frames.
     */
    drawAt(now: number): void {
        this._ring?.drawAt(now);
    }

    private _build(): void {
        if (this._ring) return;
        this._ring = new SpinnerRing();
        this.replaceChildren(this._ring.svg);

        // C's `gtk_widget_class_set_accessible_role (…, PROGRESS_BAR)` plus
        // `GTK_ACCESSIBLE_STATE_BUSY, TRUE`; without both, screen readers announce nothing.
        this.setAttribute('role', 'progressbar');
        this.setAttribute('aria-busy', 'true');

        this._sync();
    }

    /** Re-derive the box and the ring from the `size` attribute. */
    private _sync(): void {
        if (!this._ring) return;
        const size = resolveSpinnerSize(this.getAttribute('size'));
        // THE BOX: whatever was asked for, floored at the measured minimum. THE RING is capped at
        // 64 and centred by the host's flex box.
        this.style.width = `${size}px`;
        this.style.height = `${size}px`;
        this._ring.resize(size, size);
    }
}

customElements.define('adw-spinner', AdwSpinner);
