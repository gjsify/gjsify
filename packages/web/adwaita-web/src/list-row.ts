// The rows a `<gtk-list-box>` holds. In GTK every one of them IS a `GtkListBoxRow`:
//
//     GtkListBoxRow ─ AdwPreferencesRow ┬ AdwActionRow ─ AdwComboRow, AdwSpinRow, AdwSwitchRow
//                                       ├ AdwButtonRow
//                                       ├ AdwEntryRow ─ AdwPasswordEntryRow
//                                       └ AdwExpanderRow
//
// The elements are siblings below `HTMLElement` because each draws itself differently, so the box
// selected and activated `<gtk-list-box-row>` alone: a sidebar of `Adw.ActionRow`s, the most common
// one there is, could not be used, and `row instanceof Gtk.ListBoxRow` was false for each of them.
// This module is what says which class stands below which, and what the box does with a row of another
// element.
//
// Reference: refs/libadwaita/src/adw-preferences-row.c, adw-action-row.c (G_DEFINE_TYPE parents)
// Reference: refs/gtk/gtk/gtklistbox.c:3600-3624 (gtk_list_box_update_row)
// Copyright (c) GNOME contributors (GTK, libadwaita). LGPLv2.1+.

type RowClass = abstract new (...args: never[]) => HTMLElement;

/** The row classes by their GTK parent. */
const BELOW = new Map<unknown, RowClass[]>();

/** Says that `parent` is the class `klass` derives from in GTK, and lets `instanceof` answer it. */
export function rowDerivesFrom(klass: RowClass, parent: RowClass): void {
    const known = BELOW.get(parent);
    if (known) {
        known.push(klass);
        return;
    }
    BELOW.set(parent, [klass]);
    Object.defineProperty(parent, Symbol.hasInstance, {
        configurable: true,
        value(this: unknown, value: unknown) {
            if (Function.prototype[Symbol.hasInstance].call(this, value)) return true;
            // A subclass inherits this method and has no rows below it that it did not name.
            return (BELOW.get(this) ?? []).some((below) => value instanceof below);
        },
    });
}

/** What the box needs of a row. */
export interface ListRow extends HTMLElement {
    readonly activatable?: boolean;
    /** `<gtk-list-box-row>` and `<adw-action-row>` draw themselves again, so they keep the box's answer. */
    syncClasses?(canSelect: boolean): void;
    claim?(): void;
    release?(): void;
}

/** `gtk_list_box_row_get_selectable`, TRUE by default (gtklistbox.c:3962). */
export function rowSelectable(row: ListRow): boolean {
    return row.getAttribute('selectable') !== 'false';
}

/** `gtk_list_box_update_row`: the class a row has while the box can activate or select it. */
export function syncRowClasses(row: ListRow, canSelect: boolean): void {
    if (row.syncClasses) row.syncClasses(canSelect);
    else if (canSelect && rowSelectable(row)) row.classList.add('activatable');
}
