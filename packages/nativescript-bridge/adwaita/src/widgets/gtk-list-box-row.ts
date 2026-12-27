// GtkListBoxRow — one row of a `Gtk.ListBox`, for NativeScript.
//
// A container for one `child` that emits `activated` when it is tapped while `activatable`. The
// list box listens to that event, so a row of this class and an `Adw.ActionRow` reach
// `row-activated` the same way.
//
// `instanceof Gtk.ListBoxRow` HOLDS FOR THE ADWAITA ROWS TOO, as in libadwaita, where
// `AdwPreferencesRow` derives from `GtkListBoxRow`. On this port they descend from their own grid
// class (`adw-action-row.ts`), so the relation is stated here instead of being inherited.
//
// `selectable` is held and read back; the list box decides selection by its `selection-mode`.
//
// Reference: refs/gtk/gtk/gtklistbox.c (GtkListBoxRow)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import type { EventData } from '@nativescript/core';

import { ACTIVATED, AdwActionRow } from './adw-action-row.js';
import { builderSlotsOf } from './builder-slots.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { AdwSingleChildBase } from './single-child-base.js';
import { xmlBoolean } from './xml-values.js';

export class GtkListBoxRow extends AdwSingleChildBase {
    static readonly GTypeName: string = 'GtkListBoxRow';

    /** `child: …` in a `.blp`; the one destination, so also the fallback. */
    static readonly builderSlots: readonly string[] = builderSlotsOf(['child'], 'child');

    static override readonly emittedSignals: readonly string[] = [...super.emittedSignals, ACTIVATED];

    private _activatable = true;
    private _selectable = true;

    constructor(props?: ConstructProps<GtkListBoxRow>) {
        super();
        this.addEventListener('tap', () => this.activate());
        applyConstructProps(this, props);
    }

    static override [Symbol.hasInstance](value: unknown): boolean {
        if (Function.prototype[Symbol.hasInstance].call(this, value)) return true;
        return this === GtkListBoxRow && value instanceof AdwActionRow;
    }

    /** `Gtk.ListBoxRow:activatable` — whether a tap activates the row. Defaults to `true`. */
    get activatable(): boolean {
        return this._activatable;
    }

    set activatable(value: boolean | string) {
        this._activatable = xmlBoolean(value, this._activatable);
    }

    /** `Gtk.ListBoxRow:selectable` — held; see the header. */
    get selectable(): boolean {
        return this._selectable;
    }

    set selectable(value: boolean | string) {
        this._selectable = xmlBoolean(value, this._selectable);
    }

    /** `gtk_list_box_row_activate`'s effect; nothing happens while the row is not activatable. */
    activate(): void {
        if (!this._activatable) return;
        this.notify({ eventName: ACTIVATED, object: this } as EventData);
    }

    /** `gtk_list_box_row_get_index`: the position in the list, `-1` outside one. */
    get_index(): number {
        const list = this.parent as { getChildIndex?(view: unknown): number } | null | undefined;
        return list?.getChildIndex?.(this) ?? -1;
    }
}
