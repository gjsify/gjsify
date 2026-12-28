// `Gtk.SizeGroup`, renderer-free: an object that gives every member the largest size any of them was
// laid out at. The port says what a widget measures and how its minimum is set.
//
// The sizes come from the platform's layout pass, so the members agree one pass after the first
// one, and a member that shrinks later does not make the others shrink with it.
//
// Reference: gtk gtk/gtksizegroup.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { nickOf } from './enum-table.js';
import { GTK_SIZE_GROUP_MODES } from './gtk-enums.js';

export type SizeGroupModeNick = (typeof GTK_SIZE_GROUP_MODES)[number];

export interface SizeGroupHost<Widget> {
    /** The widget's laid-out size, or `null` while it has none. */
    size(widget: Widget): { width: number; height: number } | null;
    /** Calls `changed` after each layout that sizes `widget`; answers how to stop. */
    listen(widget: Widget, changed: () => void): () => void;
    setMinimum(widget: Widget, axis: 'width' | 'height', length: number): void;
}

/** `Gtk.SizeGroup` over one port's {@link SizeGroupHost}; a port subclasses it with its host. */
export class SizeGroup<Widget extends object> {
    static readonly GTypeName: string = 'GtkSizeGroup';

    #mode: SizeGroupModeNick = 'horizontal';
    readonly #host: SizeGroupHost<Widget>;
    readonly #members = new Map<Widget, () => void>();
    #largest = { width: 0, height: 0 };

    constructor(host: SizeGroupHost<Widget>, props: { mode?: SizeGroupModeNick | number }) {
        this.#host = host;
        if (props.mode !== undefined) this.mode = props.mode;
    }

    /** `Gtk.SizeGroup:mode` — which sizes the members share; reads as the nick. */
    get mode(): SizeGroupModeNick {
        return this.#mode;
    }

    set mode(value: SizeGroupModeNick | number) {
        const nick = nickOf(value, GTK_SIZE_GROUP_MODES);
        if (nick === undefined) {
            throw new TypeError(`Gtk.SizeGroupMode has no '${value}'; it has ${GTK_SIZE_GROUP_MODES.join(', ')}.`);
        }
        this.#mode = nick;
        this.#share();
    }

    get_mode(): SizeGroupModeNick {
        return this.#mode;
    }

    set_mode(mode: SizeGroupModeNick | number): void {
        this.mode = mode;
    }

    /** `gtk_size_group_add_widget`. */
    add_widget(widget: Widget): void {
        if (this.#members.has(widget)) return;
        const measure = (): void => this.#measure(widget);
        const stop = this.#host.listen(widget, measure);
        this.#members.set(widget, stop);
        measure();
        // A member smaller than the others changes nothing for them, but it takes their size.
        this.#share();
    }

    /** `gtk_size_group_remove_widget`; the widget keeps the minimum it was last given. */
    remove_widget(widget: Widget): void {
        this.#members.get(widget)?.();
        this.#members.delete(widget);
    }

    /** `gtk_size_group_get_widgets`. */
    get_widgets(): Widget[] {
        return [...this.#members.keys()];
    }

    #measure(widget: Widget): void {
        const size = this.#host.size(widget);
        if (!size || (size.width <= this.#largest.width && size.height <= this.#largest.height)) return;
        this.#largest = {
            width: Math.max(this.#largest.width, size.width),
            height: Math.max(this.#largest.height, size.height),
        };
        this.#share();
    }

    #share(): void {
        const { width, height } = this.#largest;
        for (const widget of this.#members.keys()) {
            if (width > 0 && (this.#mode === 'horizontal' || this.#mode === 'both')) {
                this.#host.setMinimum(widget, 'width', width);
            }
            if (height > 0 && (this.#mode === 'vertical' || this.#mode === 'both')) {
                this.#host.setMinimum(widget, 'height', height);
            }
        }
    }
}
