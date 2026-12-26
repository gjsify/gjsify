// `Gtk.Editable` on the widgets that are one text field: the caret and insertion calls.
//
// Reference: gtk gtk/gtkeditable.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { defineVerb } from '@gjsify/adwaita-core';

import * as Adw from '../namespace/adw.js';
import * as Gtk from '../namespace/gtk.js';

type Editable = HTMLElement & { text: string };

const field = (widget: HTMLElement): HTMLInputElement | null => widget.querySelector('input');

/** A position past the text, or negative, is its end. */
const clamp = (position: number, text: string): number =>
    position < 0 || position > text.length ? text.length : position;

const METHODS = {
    get_position(this: Editable): number {
        return field(this)?.selectionStart ?? this.text.length;
    },
    set_position(this: Editable, position: number): void {
        const at = clamp(position, this.text);
        field(this)?.setSelectionRange(at, at);
    },
    /** Inserts the first `length` characters of `added` (all for -1) and returns the position after them. */
    insert_text(this: Editable, added: string, length: number, position: number): number {
        const piece = length < 0 ? added : added.slice(0, length);
        const at = clamp(position, this.text);
        this.text = this.text.slice(0, at) + piece + this.text.slice(at);
        return at + piece.length;
    },
    select_region(this: Editable, start: number, end: number): void {
        field(this)?.setSelectionRange(clamp(start, this.text), clamp(end, this.text));
    },
};

export function installEditable(): void {
    for (const klass of [Adw.EntryRow, Gtk.Entry]) {
        for (const [name, method] of Object.entries(METHODS)) {
            defineVerb(klass.prototype, name, method as (this: never, ...args: never[]) => unknown);
        }
    }
}
