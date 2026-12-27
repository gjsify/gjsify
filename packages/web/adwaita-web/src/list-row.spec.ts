// The rows of a `<gtk-list-box>` that are not `<gtk-list-box-row>` elements: in GTK every Adwaita row
// IS a GtkListBoxRow, so a box selects and activates it, and `instanceof` answers it.
//
// Reference: refs/gtk/gtk/gtklistbox.c, refs/libadwaita/src/adw-preferences-row.c
// Copyright (c) GNOME contributors (GTK, libadwaita). LGPLv2.1+.
import { describe, expect, it } from '@gjsify/unit';

import * as AdwElements from './namespace/adw.js';
import * as GtkElements from './namespace/gtk.js';
import './code/install.js';

const Adw = AdwElements as any;
const Gtk = GtkElements as any;

const click = (el: Element) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));

/** A box of the rows an application's sidebar is made of. */
function sidebar(mode = 'single') {
    const box = new Gtk.ListBox();
    box.setAttribute('selection-mode', mode);
    const rows = ['Home', 'Invoices', 'Accounts'].map((title) => new Adw.ActionRow({ title }));
    for (const row of rows) box.append(row);
    document.body.append(box);
    return { box, rows };
}

export const ListRowTest = async () => {
    await describe('adwaita-web: Adwaita rows in a <gtk-list-box>', async () => {
        await it('says of every row that it is a Gtk.ListBoxRow', () => {
            const names = ['ActionRow', 'ComboRow', 'SpinRow', 'SwitchRow', 'ButtonRow', 'EntryRow', 'ExpanderRow'];
            for (const name of [...names, 'PasswordEntryRow']) {
                expect(new Adw[name]() instanceof Gtk.ListBoxRow).toBe(true);
                expect(new Adw[name]() instanceof Adw.PreferencesRow).toBe(true);
            }
        });

        await it('keeps the classes apart that GTK keeps apart', () => {
            expect(new Adw.SwitchRow() instanceof Adw.ActionRow).toBe(true);
            expect(new Adw.ActionRow() instanceof Adw.SwitchRow).toBe(false);
            expect(new Adw.EntryRow() instanceof Adw.ActionRow).toBe(false);
            expect(new Gtk.ListBoxRow() instanceof Adw.PreferencesRow).toBe(false);
            expect(new Gtk.Box() instanceof Gtk.ListBoxRow).toBe(false);
            expect((null as unknown) instanceof Gtk.ListBoxRow).toBe(false);
        });

        await it('does not count the rows of a base for a subclass', () => {
            class OwnRow extends Adw.PreferencesRow {}
            expect(new Adw.ActionRow() instanceof OwnRow).toBe(false);
        });

        await it('collects them, and selects one by a click', () => {
            const { box, rows } = sidebar();
            expect(box.rows).toHaveLength(3);
            const seen: unknown[] = [];
            box.connect('row-selected', (_box: unknown, row: unknown) => seen.push(row));
            click(rows[1]);
            expect(box.get_selected_row()).toBe(rows[1]);
            expect(seen[0]).toBe(rows[1]);
            expect(rows.map((row) => row.classList.contains('selected'))).toStrictEqual([false, true, false]);
            expect(rows[1].getAttribute('aria-selected')).toBe('true');
            box.remove();
        });

        await it('activates one, and tells the box', () => {
            const { box, rows } = sidebar('none');
            rows[2].activatable = true;
            const seen: unknown[] = [];
            box.connect('row-activated', (_box: unknown, row: unknown) => seen.push(row));
            click(rows[2]);
            expect(seen).toHaveLength(1);
            expect(seen[0]).toBe(rows[2]);
            box.remove();
        });

        await it('gives a row that only the box can select the look of one that reacts', () => {
            const { box, rows } = sidebar();
            expect(rows.every((row) => row.classList.contains('activatable'))).toBe(true);
            rows[0].setAttribute('selectable', 'false');
            click(rows[0]);
            expect(box.get_selected_row()).toBe(null);
            box.remove();
        });

        await it('selects a row in the turn it was added in', () => {
            const { box } = sidebar();
            const late = new Adw.ActionRow({ title: 'Late' });
            box.append(late);
            box.select_row(late);
            expect(box.get_selected_row()).toBe(late);
            box.remove_all();
            expect(box.children).toHaveLength(0);
            box.remove();
        });
    });
};
