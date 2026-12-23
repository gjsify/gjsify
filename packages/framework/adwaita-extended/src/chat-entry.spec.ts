// @gjsify/adwaita-extended — the entry's height follows its text when the width changes.
//
// GJS + a GTK runtime + a display: only a shown window allocates the way the stale height needs.
// Measuring an entry that is in no window passes with and without the fix.

import { describe, expect, it } from '@gjsify/unit';

import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

import { ChatEntry } from './chat-entry.js';

const hasDisplay = Gtk.init_check();

const TEXT = 'A text that takes a few lines in a wide field and more of them in a narrow one. '.repeat(3);

/** Whether `reached` comes true within four seconds; a loaded machine takes a few frames longer. */
async function until(reached: () => boolean): Promise<boolean> {
    for (let i = 0; i < 80; i++) {
        if (reached()) return true;
        await new Promise<void>((resolve) => {
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => {
                resolve();
                return GLib.SOURCE_REMOVE;
            });
        });
    }
    return reached();
}

export default async (): Promise<void> => {
    await describe('chat entry height', async () => {
        await it.failing(
            'grows when a narrower field wraps the text into more lines, and shrinks back',
            async () => {
                if (!hasDisplay) throw new Error('no display');
                const entry = new ChatEntry();
                entry.setMaxLines(30);
                entry.set_valign(Gtk.Align.END);
                entry.setText(TEXT);
                const window = new Gtk.Window({ defaultWidth: 500, defaultHeight: 600, child: entry });
                window.present();
                const isWide = () => entry.textView.get_width() > 400;
                const lines = entry.textView.get_vadjustment()!;
                const showsAll = () => lines.get_page_size() >= lines.get_upper();
                const first = await until(() => isWide() && showsAll() && entry.get_height() > 50);
                const wide = entry.get_height();
                entry.set_margin_end(250);
                const grown = await until(() => !isWide() && showsAll() && entry.get_height() > wide);
                entry.set_margin_end(0);
                const shrunk = await until(() => isWide() && entry.get_height() === wide);
                window.destroy();
                expect({ first, grown, shrunk }).toStrictEqual({ first: true, grown: true, shrunk: true });
            },
            'no display, so nothing is allocated',
            { when: !hasDisplay },
        );
    });
};
