// The members a desktop window written for GJS uses beside the widgets the gallery shows: rows with
// several widgets at an end, a dialog with a child of its own, typed numbers, controllers and pickers.
// The expected values were read from GJS (GTK 4.22, libadwaita 1.9) where GTK defines them.

import { describe, expect, it } from '@gjsify/unit';

import { escapeMarkup, GdkTexture } from '@gjsify/adwaita-core';

import * as Adw from './namespace/adw.js';
import * as Gdk from './namespace/gdk.js';
import * as GObject from './namespace/gobject.js';
import * as Gtk from './namespace/gtk.js';
import { Label, TextField, type View } from './testing/ns-core.mjs';
import { applyLineLimit, NO_LINE_LIMIT } from './widgets/line-limit.js';
import { formatSpinValue, parseSpinText } from './widgets/spin-text.js';

type Tree = { eachChildView(callback: (child: View) => boolean): void };
const fire = (view: object, eventName: string, data: object = {}): void =>
    (view as { notify(data: object): void }).notify({ eventName, object: view, ...data });

function find<T>(root: object, type: new (...args: never[]) => T): T[] {
    const found: T[] = [];
    (root as Tree).eachChildView((child) => {
        if (child instanceof type) found.push(child);
        found.push(...find(child, type));
        return true;
    });
    return found;
}

/** A one-pixel PNG: the texture reads its size from the header alone. */
const PNG = Uint8Array.from(
    atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='),
    (character) => character.charCodeAt(0),
);

async function rows(): Promise<void> {
    await describe('Adw.ActionRow with several widgets at an end', async () => {
        const order = (view: { parent?: unknown }): string[] => {
            const names: string[] = [];
            (view.parent as Tree).eachChildView((child) => {
                names.push((child as unknown as { text: string }).text);
                return true;
            });
            return names;
        };
        const label = (text: string): Label => Object.assign(new Label(), { text });

        await it('prepends prefixes and appends suffixes', () => {
            const row = new Adw.ActionRow();
            const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(label);
            row.add_prefix(a as never);
            row.add_prefix(b as never);
            row.add_suffix(c as never);
            row.add_suffix(d as never);
            expect(order(a)).toStrictEqual(['b', 'a']);
            expect(order(c)).toStrictEqual(['c', 'd']);
        });

        await it('takes one of them away and leaves the other', () => {
            const row = new Adw.ActionRow();
            const [a, b] = ['a', 'b'].map(label);
            row.add_suffix(a as never);
            row.add_suffix(b as never);
            row.remove(a as never);
            expect(order(b)).toStrictEqual(['b']);
            expect(row.suffix as unknown).toBe(b);
            expect(() => row.remove(a as never)).toThrow();
        });

        await it('limits its lines and counts as a list box row', () => {
            const row = new Adw.ActionRow({ titleLines: 1, subtitleLines: 2 });
            expect([row.titleLines, row.subtitleLines]).toStrictEqual([1, 2]);
            expect((row as unknown) instanceof Gtk.ListBoxRow).toBe(true);
            expect((new Gtk.Label() as unknown) instanceof Gtk.ListBoxRow).toBe(false);
        });

        await it('writes no line limit that was never set, and lifts one with a number Android can hold', () => {
            const label = new Label();
            applyLineLimit(label, 0);
            applyLineLimit(label, null);
            expect(label.maxLines).toBe(undefined);
            applyLineLimit(label, 3);
            expect(label.maxLines).toBe(3);
            applyLineLimit(label, -1);
            expect(label.maxLines).toBe(NO_LINE_LIMIT);
            expect(NO_LINE_LIMIT | 0).toBe(NO_LINE_LIMIT);
            expect(new Gtk.Label({ label: 'free' }).maxLines).toBe(undefined);
        });

        await it('a list box row answers its place and tells of an activation once', () => {
            const list = new Gtk.ListBox();
            const [first, second] = [new Gtk.ListBoxRow(), new Gtk.ListBoxRow({ child: new Gtk.Label() })];
            list.append(first);
            list.append(second);
            expect(second.get_index()).toBe(1);
            expect(new Gtk.ListBoxRow().get_index()).toBe(-1);
            const seen: unknown[] = [];
            list.connect('row-activated', (_list, row) => seen.push(row));
            fire(second, 'tap');
            expect(seen).toStrictEqual([second]);
            second.activatable = false;
            fire(second, 'tap');
            expect(seen.length).toBe(1);
        });

        await it('a combo row can show its choice as the subtitle, as text and not as markup', () => {
            const row = new Adw.ComboRow({ model: Gtk.StringList.new(['A & B', 'C']), useSubtitle: true });
            expect(row.subtitle).toBe(escapeMarkup('A & B'));
            row.selected = 1;
            expect(row.subtitle).toBe('C');
        });

        await it('an expander row takes an action under its older name', () => {
            const row = new Adw.ExpanderRow();
            const button = new Gtk.Button();
            row.add_action(button);
            expect(row.suffix).toBe(button);
        });
    });
}

async function numbers(): Promise<void> {
    await describe('Adw.SpinRow typed text', async () => {
        const row = (): { row: Adw.SpinRow; field: TextField } => {
            const spin = new Adw.SpinRow({ digits: 2, adjustment: { lower: 0, upper: 100, value: 5 } });
            return { row: spin, field: find(spin, TextField)[0]! };
        };

        await it('shows the digits, and reads comma and point', () => {
            expect(formatSpinValue(5, 2).replace(',', '.')).toBe('5.00');
            expect(parseSpinText('12,5', 2)).toBe(12.5);
            expect(parseSpinText('12.5', 2)).toBe(12.5);
            expect(parseSpinText('1.239', 2)).toBe(1.24);
            expect(parseSpinText('-3', 0)).toBe(-3);
        });

        await it('reads empty, broken and ambiguous text as 0, as GTK does', () => {
            for (const text of ['', 'abc', '1.234,5', '1,2,3', '-', '.']) expect(parseSpinText(text, 2)).toBe(0);
        });

        await it('a read of `value` takes in what is typed, without a loss of focus', () => {
            const { row: spin, field } = row();
            const seen: number[] = [];
            spin.connect('notify::value', (self) => seen.push(self.value));
            field.text = '12,5';
            expect(spin.value).toBe(12.5);
            expect(spin.value).toBe(12.5);
            expect(seen).toStrictEqual([12.5]);
            // Still what the person typed: rewriting it under the cursor would disturb them.
            expect(field.text).toBe('12,5');
        });

        await it('clamps and formats when the typing ends', () => {
            const { row: spin, field } = row();
            field.text = '500';
            fire(field, 'blur');
            expect(spin.value).toBe(100);
            expect(field.text.replace(',', '.')).toBe('100.00');
        });

        await it('a written value replaces unfinished typing', () => {
            const { row: spin, field } = row();
            field.text = '7';
            spin.value = 9;
            expect(spin.value).toBe(9);
            expect(field.text.replace(',', '.')).toBe('9.00');
        });

        await it('offers a sign and a point only where the row takes them', () => {
            const plain = find(new Adw.SpinRow(), TextField)[0]!;
            expect(plain.keyboardType).toBe('integer');
            const negative = new Adw.SpinRow({ adjustment: { lower: -5, upper: 5 } });
            expect(find(negative, TextField)[0]!.keyboardType).toBe('number');
            expect(row().field.keyboardType).toBe('number');
        });
    });
}

async function dialogs(): Promise<void> {
    await describe('Adw.AlertDialog with a child of its own', async () => {
        const dialog = (): Adw.AlertDialog => {
            const alert = new Adw.AlertDialog({ heading: 'Rename', body: 'New name', extraChild: new Gtk.Entry() });
            alert.add_response('cancel', 'Cancel');
            alert.add_response('ok', 'Rename');
            alert.closeResponse = 'cancel';
            return alert;
        };
        const window = (): Adw.Window => new Adw.Window({ content: new Gtk.Box() });
        const choose = (alert: Adw.AlertDialog, parent: Adw.Window): Promise<string> =>
            new Promise((resolve) => {
                alert.choose(parent, null, (source, result) =>
                    resolve((source as Adw.AlertDialog).choose_finish(result)),
                );
            });

        await it('answers the response of the button, and lets the child go for the next time', async () => {
            const alert = dialog();
            const parent = window();
            const answer = choose(alert, parent);
            await Promise.resolve();
            const buttons = find(parent, Gtk.Button).filter((button) => button.label !== null);
            expect(buttons.map((button) => button.label)).toStrictEqual(['Cancel', 'Rename']);
            fire(buttons[1]!, 'tap');
            expect(await answer).toBe('ok');
            expect((alert.extraChild as unknown as { parent?: unknown }).parent ?? null).toBe(null);
        });

        await it('close () answers the close response', async () => {
            const alert = dialog();
            const answer = choose(alert, window());
            await Promise.resolve();
            expect(alert.close()).toBe(true);
            expect(await answer).toBe('cancel');
            expect(alert.close()).toBe(false);
        });
    });

    await describe('Adw.ShortcutsDialog', async () => {
        await it('takes sections of items', () => {
            const section = new Adw.ShortcutsSection({ title: 'General' });
            section.add(new Adw.ShortcutsItem({ title: 'Quit', accelerator: '<Control>q' }));
            const shown = new Adw.ShortcutsDialog();
            shown.add(section);
            const texts = find(shown, Label).map((label) => label.text);
            expect(texts.includes('General')).toBe(true);
            expect(texts.includes('Quit')).toBe(true);
        });
    });
}

async function widgets(): Promise<void> {
    await describe('the widgets a desktop window adds', async () => {
        await it('a picture shows a texture in the fit it is given', () => {
            const texture = Gdk.Texture.new_from_bytes(PNG);
            const picture = Gtk.Picture.new_for_paintable(texture);
            expect([texture.get_width(), texture.get_height()]).toStrictEqual([1, 1]);
            expect((picture as unknown as { imageSource?: object }).imageSource === undefined).toBe(false);
            picture.contentFit = Gtk.ContentFit.COVER;
            expect(picture.contentFit).toBe('cover');
            expect((picture as unknown as { stretch: string }).stretch).toBe('aspectFill');
            picture.paintable = null;
            expect((picture as unknown as { imageSource?: object }).imageSource === undefined).toBe(true);
            expect(texture instanceof GdkTexture).toBe(true);
        });

        await it('takes the constants of the enumerations GJS code writes', () => {
            const wrap = new Adw.WrapBox({ justify: Adw.JustifyMode.SPREAD as never });
            expect(wrap.justify).toBe('spread');
            const label = new Gtk.Label({ wrapMode: 2 as never, yalign: 0 });
            expect([label.wrapMode, label.yalign]).toStrictEqual(['word-char', 0]);
            const scrolled = new Gtk.ScrolledWindow({ hscrollbarPolicy: Gtk.PolicyType.NEVER as never });
            expect(scrolled.hscrollbarPolicy).toBe('never');
        });

        await it('a level bar keeps its value in its range', () => {
            const bar = new Gtk.LevelBar({ minValue: 0, maxValue: 10, value: 4 });
            expect(bar.value).toBe(4);
            const trough = (bar as unknown as { _trough: { getColumns(): { value: number }[] } })._trough;
            expect(trough.getColumns().map((column) => column.value)).toStrictEqual([400, 600]);
            bar.value = 20;
            expect(bar.value).toBe(10);
        });

        await it('a drop-down is made of strings', () => {
            const drop = Gtk.DropDown.new_from_strings(['One', 'Two']);
            expect(drop.get_model()?.get_n_items()).toBe(2);
        });

        await it('a wrap box prepends, an action bar lets go', () => {
            const box = new Adw.WrapBox();
            const [first, second] = [new Gtk.Label(), new Gtk.Label()];
            box.append(second);
            box.prepend(first);
            expect(box.get_first_child()).toBe(first);
            const bar = new Gtk.ActionBar();
            bar.pack_start(first === undefined ? second : new Gtk.Label());
            const button = new Gtk.Button();
            bar.pack_end(button);
            bar.remove(button);
            expect(find(bar, Gtk.Button).length).toBe(0);
            expect(() => bar.remove(button)).toThrow();
        });

        await it('a menu button asks for its popover before it opens', () => {
            const button = new Gtk.MenuButton();
            let asked = 0;
            button.set_create_popup_func(() => asked++);
            fire(button, 'tap');
            expect(asked).toBe(1);
            expect(button.active).toBe(false);
        });

        await it('inserts into an entry row at a character, not at a UTF-16 unit', () => {
            const row = new Adw.EntryRow({ text: '😀bc' });
            expect(row.insert_text('X', -1, 1)).toBe(2);
            expect(row.text).toBe('😀Xbc');
        });

        await it('the field inside an entry is a Gtk.Text, the entry itself is not', () => {
            const entry = new Gtk.Entry();
            expect((find(entry, TextField)[0] as unknown) instanceof Gtk.Text).toBe(true);
            expect((entry as unknown) instanceof Gtk.Text).toBe(false);
            expect(new Gtk.Text({ text: 'a' }).text).toBe('a');
        });

        await it('every widget has a type token, one per class', () => {
            expect(Gtk.Label.$gtype.name).toBe('GtkLabel');
            expect(Gtk.Label.$gtype).toBe(Gtk.Label.$gtype);
            expect(Gtk.Label.$gtype === (Gtk.Button.$gtype as unknown)).toBe(false);
        });
    });
}

async function members(): Promise<void> {
    await describe('members every widget has', async () => {
        await it('binds a property to another widget', () => {
            const [source, target] = [new Gtk.Button(), new Gtk.Button()];
            source.sensitive = false;
            const binding = source.bind_property('sensitive', target, 'sensitive', GObject.BindingFlags.SYNC_CREATE);
            expect(target.sensitive).toBe(false);
            source.sensitive = true;
            expect(target.sensitive).toBe(true);
            binding.unbind();
            source.sensitive = false;
            expect(target.sensitive).toBe(true);
        });

        await it('can-target: false lets a tap through the widget and its children', () => {
            const cover = new Gtk.Revealer();
            expect(cover.canTarget).toBe(true);
            cover.canTarget = false;
            expect([cover.isUserInteractionEnabled, cover.isPassThroughParentEnabled]).toStrictEqual([false, true]);
            cover.set_can_target(true);
            expect([cover.get_can_target(), cover.isPassThroughParentEnabled]).toStrictEqual([true, false]);
        });

        await it('a focus controller follows the text field inside', () => {
            const row = new Adw.EntryRow();
            const focus = new Gtk.EventControllerFocus();
            const seen: string[] = [];
            focus.connect('enter', () => seen.push('enter'));
            focus.connect('leave', () => seen.push('leave'));
            row.add_controller(focus);
            const [field] = find(row, TextField);
            fire(field!, 'focus');
            fire(field!, 'blur');
            row.remove_controller(focus);
            fire(field!, 'focus');
            expect(seen).toStrictEqual(['enter', 'leave']);
        });

        await it('a drag tells its start and then the way from there', () => {
            const area = new Gtk.DrawingArea();
            const drag = new Gtk.GestureDrag();
            const seen: unknown[] = [];
            drag.connect('drag-begin', (_drag, x: number, y: number) => seen.push(['begin', x, y]));
            drag.connect('drag-update', (_drag, x: number, y: number) => seen.push(['update', x, y]));
            drag.connect('drag-end', (_drag, x: number, y: number) => seen.push(['end', x, y]));
            area.add_controller(drag);
            const touch = (action: string, x: number, y: number): void =>
                fire(area, 'touch', { action, getX: () => x, getY: () => y });
            touch('down', 10, 20);
            touch('move', 13, 24);
            touch('up', 15, 20);
            expect(seen).toStrictEqual([
                ['begin', 10, 20],
                ['update', 3, 4],
                ['end', 5, 0],
            ]);
        });
    });
}

export const DesktopWindowMembersNsTest = async (): Promise<void> => {
    await rows();
    await numbers();
    await dialogs();
    await widgets();
    await members();
};
