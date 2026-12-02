import Adw from 'gi://Adw?version=1';
import GObject from 'gi://GObject?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

import { emitSignal } from './signals.js';
import { ColorCheck } from './color-check.js';
import { duplicateNameIds } from './source-names.js';

export interface SourceItem {
    id: string;
    name: string;
    /** Source colour as `#rgb` / `#rrggbb`. */
    colour: string;
    visible: boolean;
    /** Shown as the subtitle, on rows whose name another row shares. */
    account?: string;
}

export interface SourceSection {
    /** Any title the caller likes ("Calendars", "Task lists", "Boards" …). */
    title: string;
    sources: SourceItem[];
}

interface RowRef {
    check: ColorCheck;
}

/**
 * A flat list in titled sections. Tapping a row flips its visibility at once and emits
 * `source-toggled(id, visible)`; `setVisible` changes a row from outside without emitting.
 */
export class SourceList extends Gtk.Box {
    static {
        GObject.registerClass(
            {
                GTypeName: 'GjsifyAdwSourceList',
                Signals: {
                    'source-toggled': { param_types: [GObject.TYPE_STRING, GObject.TYPE_BOOLEAN] },
                },
            },
            SourceList,
        );
    }

    private readonly rows = new Map<string, RowRef>();
    private silent = false;

    constructor() {
        super({ orientation: Gtk.Orientation.VERTICAL, spacing: 18 });
    }

    setSections(sections: readonly SourceSection[]): void {
        let child = this.get_first_child();
        while (child) {
            const next = child.get_next_sibling();
            this.remove(child);
            child = next;
        }
        this.rows.clear();

        const needSuffix = duplicateNameIds(sections.flatMap((s) => s.sources));
        for (const section of sections) {
            const heading = new Gtk.Label({ label: section.title, xalign: 0 });
            heading.add_css_class('heading');
            heading.add_css_class('dim-label');
            heading.set_margin_start(12);
            const list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE });
            list.add_css_class('background');
            for (const source of section.sources) list.append(this.buildRow(source, needSuffix.has(source.id)));

            const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
            box.append(heading);
            box.append(list);
            this.append(box);
        }
    }

    setVisible(id: string, visible: boolean): void {
        const row = this.rows.get(id);
        if (!row || row.check.active === visible) return;
        this.silent = true;
        row.check.set_active(visible);
        this.silent = false;
    }

    private buildRow(source: SourceItem, suffix: boolean): Adw.ActionRow {
        const check = new ColorCheck(source.name, source.colour);
        // The row owns the tap, so the check is a mark here, not a second hit target.
        check.set_can_target(false);
        check.set_can_focus(false);
        check.set_active(source.visible);

        const row = new Adw.ActionRow({ title: source.name, activatable: true, useMarkup: false });
        row.add_prefix(check);
        // The account goes under the name, not beside it: a suffix label keeps its natural width,
        // so a long address squeezed the name in a narrow sidebar to one character per line.
        if (suffix && source.account) {
            row.set_subtitle(source.account);
            row.set_subtitle_lines(1);
        }
        row.connect('activated', () => check.set_active(!check.active));
        check.connect('toggled', () => {
            if (!this.silent) emitSignal(this, 'source-toggled', source.id, check.active);
        });
        this.rows.set(source.id, { check });
        return row;
    }
}
