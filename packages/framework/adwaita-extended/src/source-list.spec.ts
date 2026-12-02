// @gjsify/adwaita-extended — the source list keeps the name readable in a narrow sidebar.
//
// GJS + a GTK runtime, no display.

import { describe, expect, it } from '@gjsify/unit';

import Adw from 'gi://Adw?version=1';
import Gtk from 'gi://Gtk?version=4.0';

import { SourceList } from './source-list.js';

Gtk.init_check();
Adw.init();

const rows = (list: SourceList): Adw.ActionRow[] => {
    const out: Adw.ActionRow[] = [];
    const walk = (w: Gtk.Widget): void => {
        if (w instanceof Adw.ActionRow) out.push(w);
        for (let c = w.get_first_child(); c; c = c.get_next_sibling()) walk(c);
    };
    walk(list);
    return out;
};

export default async (): Promise<void> => {
    await describe('source list rows', async () => {
        await it('puts the account of a duplicate name under it, on one line, not beside it', async () => {
            const list = new SourceList();
            list.setSections([
                {
                    title: 'Calendars',
                    sources: [
                        { id: 'a', name: 'Work', colour: '#3584e4', visible: true, account: 'someone@example.org' },
                        { id: 'b', name: 'Work', colour: '#e01b24', visible: true, account: 'other@example.org' },
                        { id: 'c', name: 'Home', colour: '#33d17a', visible: false, account: 'someone@example.org' },
                    ],
                },
            ]);
            const [a, b, c] = rows(list);
            expect(a.get_subtitle()).toBe('someone@example.org');
            expect(a.get_subtitle_lines()).toBe(1);
            expect(b.get_subtitle()).toBe('other@example.org');
            expect(c.get_subtitle() ?? '').toBe('');
        });
    });
};
