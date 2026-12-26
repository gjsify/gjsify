// GtkText — the bare text field without a frame, for NativeScript.
//
// IT IS THIS PORT'S ENTRY WITHOUT THE FRAME. In GTK the entry holds a `GtkText`; here the entry holds
// the platform's `TextField`, so every text field answers `instanceof Gtk.Text` as well:
// `window.get_focus() instanceof Gtk.Text` asks whether somebody is typing.
//
// Reference: refs/gtk/gtk/gtktext.c (GtkText)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { TextField } from '@nativescript/core';

import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { GtkEntry } from './gtk-entry.js';

export class GtkText extends GtkEntry {
    static readonly GTypeName: string = 'GtkText';

    constructor(props?: ConstructProps<GtkText>) {
        super();
        // The frame is the entry's own class.
        this.className = '';
        applyConstructProps(this, props);
    }

    static override [Symbol.hasInstance](value: unknown): boolean {
        if (Function.prototype[Symbol.hasInstance].call(this, value)) return true;
        return this === GtkText && value instanceof TextField;
    }
}
