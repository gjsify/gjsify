// `Adw.SpinnerPaintable`, renderer-free: the property and the signals. What it draws is
// `spinner.ts` (the arc and the geometry), and a port draws it wherever it takes a paintable.
//
// A TRUE SUBSET of `Gdk.Paintable`: `snapshot` needs a `Gtk.Snapshot` and is absent.
//
// Reference: libadwaita src/adw-spinner-paintable.c
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import type { PaintableLike } from './gdk-texture.js';
import { GIR_TYPE, GObjectObject, ParamFlags, ParamSpec, registerBaseClass, TYPE_OBJECT } from './gobject.js';

const WIDGETS = new WeakMap<object, object | null>();

/**
 * A spinner for whatever shows a paintable: `Adw.StatusPage`, `Gtk.Image`, `Gtk.Picture`. It turns
 * while `widget` is mapped and stands still without one. It has no size of its own.
 */
export class SpinnerPaintable extends GObjectObject implements PaintableLike {
    static [GIR_TYPE] = 'Adw.SpinnerPaintable';

    constructor(props?: { widget?: object | null }) {
        super(props);
    }

    /** `adw_spinner_paintable_new`. */
    static new(widget: object | null): SpinnerPaintable {
        return new SpinnerPaintable({ widget });
    }

    /** The widget whose frame clock turns the spinner: normally the one that shows it. */
    get widget(): object | null {
        return WIDGETS.get(this) ?? null;
    }

    set widget(value: object | null) {
        const widget = value ?? null;
        if (widget !== null && typeof widget !== 'object') {
            throw new TypeError(`Wrong type ${typeof value}; object GtkWidget expected`);
        }
        if (widget === this.widget) return;
        WIDGETS.set(this, widget);
        this.emit('invalidate-contents');
        this.notify('widget');
    }

    get_widget(): object | null {
        return this.widget;
    }

    set_widget(widget: object | null): void {
        this.widget = widget;
    }

    get_intrinsic_width(): number {
        return 0;
    }

    get_intrinsic_height(): number {
        return 0;
    }

    get_intrinsic_aspect_ratio(): number {
        return 1;
    }

    /** `Gdk.PaintableFlags.SIZE`: its size never changes, its contents do. */
    get_flags(): number {
        return 1;
    }
}

registerBaseClass(
    SpinnerPaintable as never,
    'AdwSpinnerPaintable',
    { 'invalidate-contents': [], 'invalidate-size': [] },
    [ParamSpec.object('widget', '', '', ParamFlags.READWRITE, TYPE_OBJECT)],
);
