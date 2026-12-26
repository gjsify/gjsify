// `Gtk.TextBuffer`, renderer-free and as far as text goes: the string, the insertion cursor, the
// iters that name positions in it and `changed`. No marks, tags or selection.
//
// A buffer holds its own string until a view takes it (`Gtk.TextView:buffer`); from then on the
// view's widget is where the text is, and the buffer reads and writes it there.
//
// Offsets are UTF-16 units, as the platform's text controls count; GTK counts characters.
//
// Reference: gtk gtk/gtktextbuffer.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

/** Where a bound buffer's text lives: the port's text control. */
export interface TextSurface {
    text(): string;
    /** Replaces the text; the port reports the change back through {@link GtkTextBuffer.changed}. */
    write(text: string): void;
    cursor(): number;
    place(cursor: number): void;
}

/** A position in a buffer. */
export class TextIter {
    constructor(private readonly _offset: number) {}

    get_offset(): number {
        return this._offset;
    }
}

export class GtkTextBuffer {
    static readonly GTypeName: string = 'GtkTextBuffer';
    static readonly emittedSignals: readonly string[] = ['changed'];

    #own = '';
    #cursor = 0;
    #surface: TextSurface | null = null;
    #handlers = new Map<number, (buffer: GtkTextBuffer) => void>();
    #next = 1;

    constructor(props: { text?: string } = {}) {
        if (props.text !== undefined) this.#own = this.#cursorAfter(props.text);
    }

    static new(_table: unknown = null): GtkTextBuffer {
        return new GtkTextBuffer();
    }

    get text(): string {
        return this.#surface ? this.#surface.text() : this.#own;
    }

    set text(value: string) {
        this.set_text(value, -1);
    }

    get cursor_position(): number {
        return Math.min(this.#surface ? this.#surface.cursor() : this.#cursor, this.text.length);
    }

    get cursorPosition(): number {
        return this.cursor_position;
    }

    get_start_iter(): TextIter {
        return new TextIter(0);
    }

    get_end_iter(): TextIter {
        return new TextIter(this.text.length);
    }

    get_iter_at_offset(offset: number): TextIter {
        const { length } = this.text;
        return new TextIter(offset < 0 || offset > length ? length : offset);
    }

    /** `gtk_text_buffer_get_text`; without iters the whole text. */
    get_text(start?: TextIter, end?: TextIter, _includeHidden = false): string {
        const from = start?.get_offset() ?? 0;
        const to = end?.get_offset() ?? this.text.length;
        return this.text.slice(Math.min(from, to), Math.max(from, to));
    }

    /** `gtk_text_buffer_set_text`; `len` -1 is the whole string. */
    set_text(text: string, len = -1): void {
        const next = clip(text, len);
        this.#write(next, next.length);
    }

    /** `gtk_text_buffer_insert_at_cursor`. */
    insert_at_cursor(text: string, len = -1): void {
        const piece = clip(text, len);
        const at = this.cursor_position;
        this.#write(this.text.slice(0, at) + piece + this.text.slice(at), at + piece.length);
    }

    connect(signal: 'changed', handler: (buffer: GtkTextBuffer) => void): number {
        if (signal !== 'changed') throw new Error(`No signal '${signal}' on object 'GtkTextBuffer'`);
        const id = this.#next++;
        this.#handlers.set(id, handler);
        return id;
    }

    disconnect(id: number): void {
        if (!this.#handlers.delete(id)) throw new Error(`No handler with id ${id} is connected to GtkTextBuffer`);
    }

    /** @internal The view reports that the text it holds for `buffer` changed. */
    static changed(buffer: GtkTextBuffer): void {
        for (const handler of Array.from(buffer.#handlers.values())) handler(buffer);
    }

    /** @internal A view takes `buffer` (`null` releases it, keeping the text). */
    static bind(buffer: GtkTextBuffer, surface: TextSurface | null): void {
        const text = buffer.text;
        buffer.#surface = null;
        buffer.#own = text;
        if (surface === null) return;
        buffer.#surface = surface;
    }

    #cursorAfter(text: string): string {
        this.#cursor = text.length;
        return text;
    }

    #write(text: string, cursor: number): void {
        if (this.#surface) {
            this.#surface.write(text);
            this.#surface.place(cursor);
            return;
        }
        const changed = text !== this.#own;
        this.#own = text;
        this.#cursor = cursor;
        if (changed) GtkTextBuffer.changed(this);
    }
}

function clip(text: string, len: number): string {
    return len < 0 ? (text ?? '') : (text ?? '').slice(0, len);
}
