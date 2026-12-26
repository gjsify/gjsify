// GtkSizeGroup — widgets that ask for the same width or height, for NativeScript.
//
// No widget: an object that gives every member the largest size any of them was laid out at. The
// sizes come from the layout pass (`layoutChanged`), so the members agree one pass after the
// first one, and a member that shrinks later does not make the others shrink with it.
//
// Reference: refs/gtk/gtk/gtksizegroup.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import type { View } from '@nativescript/core';

import { GTK_SIZE_GROUP_MODES } from '../widgets/gtk-enums.js';
import { transitionNick } from '../widgets/transition-type.js';

type Mode = (typeof GTK_SIZE_GROUP_MODES)[number];

export class GtkSizeGroup {
    static readonly GTypeName: string = 'GtkSizeGroup';

    private _mode: Mode = 'horizontal';
    private readonly _members = new Map<View, () => void>();
    private _largest = { width: 0, height: 0 };

    constructor(props: { mode?: Mode | number } = {}) {
        if (props.mode !== undefined) this.mode = props.mode;
    }

    static new(mode: Mode | number): GtkSizeGroup {
        return new GtkSizeGroup({ mode });
    }

    /** `Gtk.SizeGroup:mode` — which sizes the members share. */
    get mode(): Mode {
        return this._mode;
    }

    set mode(value: Mode | number) {
        this._mode = transitionNick(value, GTK_SIZE_GROUP_MODES, 'Gtk.SizeGroupMode');
        this._share();
    }

    get_mode(): Mode {
        return this._mode;
    }

    set_mode(mode: Mode | number): void {
        this.mode = mode;
    }

    /** `gtk_size_group_add_widget`. */
    add_widget(widget: View): void {
        if (this._members.has(widget)) return;
        const measure = (): void => this._measure(widget);
        this._members.set(widget, measure);
        widget.addEventListener('layoutChanged', measure);
        measure();
    }

    /** `gtk_size_group_remove_widget`; the widget keeps the minimum it was last given. */
    remove_widget(widget: View): void {
        const measure = this._members.get(widget);
        if (measure === undefined) return;
        widget.removeEventListener('layoutChanged', measure);
        this._members.delete(widget);
    }

    /** `gtk_size_group_get_widgets`. */
    get_widgets(): View[] {
        return [...this._members.keys()];
    }

    private _measure(widget: View): void {
        const size = widget.getActualSize?.();
        if (!size || (size.width <= this._largest.width && size.height <= this._largest.height)) return;
        this._largest = {
            width: Math.max(this._largest.width, size.width),
            height: Math.max(this._largest.height, size.height),
        };
        this._share();
    }

    private _share(): void {
        const { width, height } = this._largest;
        for (const widget of this._members.keys()) {
            if (width > 0 && (this._mode === 'horizontal' || this._mode === 'both')) widget.minWidth = width;
            if (height > 0 && (this._mode === 'vertical' || this._mode === 'both')) widget.minHeight = height;
        }
    }
}
