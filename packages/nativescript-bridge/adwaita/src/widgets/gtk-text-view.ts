// GtkTextView — a multi-line text editor, for NativeScript.
//
// A box around a NativeScript `TextView`, for the reason `Gtk.Entry` is a box around a
// `TextField`: Android's Material `EditText` draws an underline Adwaita has nowhere, and
// stripping it takes inline values the box's CSS fill could then not override.
//
// THE BUFFER IS NOT MODELLED. `Gtk.TextView` edits a `Gtk.TextBuffer` (marks, tags, iters);
// the platform has a string. So the text is the widget's own `text` property — port-owned,
// recorded in the vocabulary ledger — and `buffer` is a small subset over it (text, cursor,
// insert_at_cursor, set_text); tags, `accepts-tab` and the indent are not here. `wrap-mode` is held and read back, but the platform's text view
// always wraps at the edge, so `none` has no effect. `monospace` switches the font family.
//
// Reference: refs/gtk gtk/gtktextview.c (GtkTextView)
// Reference: refs/libadwaita/src/stylesheet/widgets/_views.scss (textview)
// Copyright (c) The GTK Team and GNOME contributors. LGPLv2.1+.

import { GtkTextBuffer, type TextSurface } from '@gjsify/adwaita-core';
import { GridLayout, ItemSpec, TextView, type EventData } from '@nativescript/core';
import { GTK_WRAP_MODES } from './gtk-enums.js';
import { classNameOf } from './style-classes.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { withSignals } from './signals.js';
import { gtkBuilderInteger, xmlBoolean, xmlNumber } from './xml-values.js';

/** Event name emitted when {@link GtkTextView.text} changes. Mirrors `notify::text`. */
export const NOTIFY_TEXT_VIEW_TEXT = 'notify::text';

export { GTK_WRAP_MODES };
export type GtkWrapModeNick = (typeof GTK_WRAP_MODES)[number];

export class GtkTextView extends withSignals(GridLayout) {
    static readonly GTypeName: string = 'GtkTextView';

    protected readonly _field: TextView;
    private _text = '';
    private _monospace = false;
    private _wrapMode: GtkWrapModeNick = 'none';

    constructor(props?: ConstructProps<GtkTextView>) {
        super();
        this.className = 'adw-text-view';
        this.addColumn(new ItemSpec(1, 'star'));
        this.addRow(new ItemSpec(1, 'star'));

        const field = new TextView();
        field.className = 'adw-text-view-input';
        field.set('backgroundColor', 'transparent');
        field.set('borderWidth', 0);
        this.addChild(field);
        this._field = field;

        field.addEventListener('textChange', () => this._applyText(this._field.text ?? ''));
        applyConstructProps(this, props);
    }

    private _applyText(next: string): void {
        if (this._field.text !== next) this._field.text = next;
        if (next === this._text) return;
        this._text = next;
        const data: EventData = { eventName: NOTIFY_TEXT_VIEW_TEXT, object: this };
        this.notify(data);
        if (this._buffer !== undefined) GtkTextBuffer.changed(this._buffer);
    }

    /** The whole text — the port's stand-in for the `Gtk.TextBuffer`. */
    get text(): string {
        return this._text;
    }

    set text(value: string) {
        this._applyText(value ?? '');
    }

    /** `Gtk.TextView:editable`. */
    get editable(): boolean {
        return this._field.editable;
    }

    set editable(raw: boolean | string) {
        this._field.editable = !!xmlBoolean(raw, this.editable);
    }

    /** `Gtk.TextView:monospace`. */
    get monospace(): boolean {
        return this._monospace;
    }

    set monospace(raw: boolean | string) {
        this._monospace = !!xmlBoolean(raw, this._monospace);
        this.className = classNameOf(this, 'adw-text-view', this._monospace ? ['monospace'] : []);
    }

    /** `Gtk.TextView:wrap-mode` — held and read back; the platform always wraps. */
    get wrapMode(): GtkWrapModeNick {
        return this._wrapMode;
    }

    set wrapMode(value: GtkWrapModeNick) {
        // GTK's enum parser takes `word_char` and `word-char` alike; Blueprint writes the former.
        const index =
            gtkBuilderInteger(value) ?? GTK_WRAP_MODES.indexOf(String(value).replace(/_/g, '-') as GtkWrapModeNick);
        const next = GTK_WRAP_MODES[index];
        if (next === undefined) {
            throw new TypeError(
                `Gtk.TextView.wrapMode: ${JSON.stringify(value)} is not a Gtk.WrapMode; expected ${GTK_WRAP_MODES.join(', ')}.`,
            );
        }
        this._wrapMode = next;
    }

    /** `Gtk.TextView:top-margin` — the gap above the text, as padding on the inner field. */
    get topMargin(): number {
        return this._margin('paddingTop');
    }

    set topMargin(value: number | string) {
        this._field.paddingTop = xmlNumber(value, this._margin('paddingTop'));
    }

    /** `Gtk.TextView:bottom-margin`. */
    get bottomMargin(): number {
        return this._margin('paddingBottom');
    }

    set bottomMargin(value: number | string) {
        this._field.paddingBottom = xmlNumber(value, this._margin('paddingBottom'));
    }

    /** `Gtk.TextView:left-margin`. */
    get leftMargin(): number {
        return this._margin('paddingLeft');
    }

    set leftMargin(value: number | string) {
        this._field.paddingLeft = xmlNumber(value, this._margin('paddingLeft'));
    }

    /** `Gtk.TextView:right-margin`. */
    get rightMargin(): number {
        return this._margin('paddingRight');
    }

    set rightMargin(value: number | string) {
        this._field.paddingRight = xmlNumber(value, this._margin('paddingRight'));
    }

    private _margin(side: 'paddingTop' | 'paddingBottom' | 'paddingLeft' | 'paddingRight'): number {
        const raw = this._field[side] as unknown;
        const n = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? 0));
        return Number.isFinite(n) ? n : 0;
    }

    /**
     * `Gtk.TextView:buffer`. The text stays the widget's own, so a buffer this view holds reads and
     * writes it here. The cursor is the insert mark's offset; programmatic inserts advance it.
     */
    get buffer(): GtkTextBuffer {
        if (this._buffer === undefined) {
            this._buffer = new GtkTextBuffer();
            GtkTextBuffer.bind(this._buffer, this._surface());
        }
        return this._buffer;
    }

    set buffer(buffer: GtkTextBuffer) {
        if (buffer === this._buffer) return;
        const text = buffer.text;
        if (this._buffer !== undefined) GtkTextBuffer.bind(this._buffer, null);
        this._buffer = buffer;
        GtkTextBuffer.bind(buffer, this._surface());
        this._applyText(text);
        this._cursor = text.length;
    }

    /** `gtk_text_view_set_buffer`. */
    set_buffer(buffer: GtkTextBuffer): void {
        this.buffer = buffer;
    }

    /** `gtk_text_view_get_buffer`. */
    get_buffer(): GtkTextBuffer {
        return this.buffer;
    }

    private _buffer?: GtkTextBuffer;
    private _cursor = 0;

    private _surface(): TextSurface {
        return {
            text: () => this._text,
            write: (text) => this._applyText(text),
            cursor: () => this._cursor,
            place: (cursor) => {
                this._cursor = cursor;
            },
        };
    }

    /** The inner `TextView` — for focus, selection and host-specific keyboard options. */
    get field(): TextView {
        return this._field;
    }
}
