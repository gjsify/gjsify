// Widgets built in code, the way a desktop app makes rows out of data: constructor properties,
// GTK's verbs, one child per slot, window sizes and breakpoints. Runs in a real browser.
//
// Reference: gtk gtk/gtkwidget.c, gtkbox.c, gtkgrid.c, gtkmenubutton.c; libadwaita
// src/adw-action-row.c, adw-breakpoint.c, adw-alert-dialog.c
// Copyright (c) GNOME contributors (libadwaita, GTK). LGPLv2.1+.

import { describe, expect, it } from '@gjsify/unit';

import * as AdwElements from './namespace/adw.js';
import * as GObject from './namespace/gobject.js';
import * as GtkElements from './namespace/gtk.js';
import './code/install.js';
import { buildWithSiblings } from './shared-tree-builder.js';

// The members `code/install.ts` adds exist at run time; the element classes' types do not list them,
// and an application checks its code against `@girs`, not against these.
const Adw = AdwElements as any;
const Gtk = GtkElements as any;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

/** Resolves once `done` answers true; an observer may need a few frames. */
async function until(done: () => boolean): Promise<boolean> {
    for (let frame = 0; frame < 30 && !done(); frame++) await nextFrame();
    return done();
}

const rect = (el: Element) => el.getBoundingClientRect();

/** A window a desktop app would write by hand, filled from data. */
function buildWindow(names: readonly string[]) {
    const window = new Adw.ApplicationWindow({ title: 'Inbox', defaultWidth: 800, defaultHeight: 500 });
    const view = new Adw.ToolbarView();
    const header = new Adw.HeaderBar();
    header.set_title_widget(new Adw.WindowTitle({ title: 'Inbox', subtitle: `${names.length} entries` }));
    const add = new Gtk.Button({ iconName: 'list-add', tooltip_text: 'Add', css_classes: ['suggested-action'] });
    header.pack_start(add);
    view.add_top_bar(header);

    const page = new Adw.PreferencesPage();
    const group = new Adw.PreferencesGroup({ title: 'Entries', description: 'From data' });
    const rows = names.map((name) => {
        const row = new Adw.ActionRow({ title: name, subtitle: 'open', activatable: true, useMarkup: false });
        row.add_prefix(new Gtk.Image({ iconName: 'folder', pixelSize: 16 }));
        row.add_suffix(new Gtk.Label({ label: '3', cssClasses: ['dim-label'], valign: Gtk.Align.CENTER }));
        group.add(row);
        return row;
    });
    page.add(group);
    const clamp = new Adw.Clamp({ maximum_size: 500, child: page, marginTop: 12 });
    view.set_content(new Gtk.ScrolledWindow({ child: clamp, vexpand: true }));
    window.set_content(view);
    return { window, header, add, group, rows };
}

export const CodeWidgetsTest = async () => {
    await describe('adwaita-web: a window built in code', async () => {
        await it('renders its bars, rows and row widgets where they belong', async () => {
            const { window, header, add, rows } = buildWindow(['Alpha', 'Beta']);
            window.present();
            await nextFrame();
            expect(rect(window).width > 0).toBe(true);
            expect(rect(header).height > 0).toBe(true);
            expect(rect(rows[0]!).top >= rect(header).bottom).toBe(true);
            expect(rect(rows[1]!).top >= rect(rows[0]!).bottom).toBe(true);
            expect(rows[0]!.textContent).toContain('Alpha');
            const suffix = rows[0]!.querySelector('gtk-label')!;
            const prefix = rows[0]!.querySelector('gtk-image')!;
            expect(rect(prefix).right <= rect(suffix).left).toBe(true);
            expect(rect(add).width > 0).toBe(true);
            // `maximum_size`, so the clamp really clamps the page.
            expect(Math.round(rect(rows[0]!).width) <= 500).toBe(true);
            expect(header.textContent).toContain('2 entries');
            window.close();
        });

        await it('writes and reads through the set_ and get_ verbs', () => {
            const row = new Adw.ActionRow({ title: 'Old' });
            document.body.append(row);
            row.set_title('New');
            expect(row.get_title()).toBe('New');
            expect(row.textContent).toContain('New');
            row.set_activatable(false);
            expect(row.get_activatable()).toBe(false);
            row.add_css_class('error');
            expect(row.has_css_class('error')).toBe(true);
            row.remove_css_class('error');
            expect(row.has_css_class('error')).toBe(false);
            row.remove();
        });

        await it('finds an ancestor by its GType, itself and base classes included', () => {
            class Entry extends (Gtk.Button as any) {}
            GObject.registerClass({ GTypeName: 'AncestorEntry' } as never, Entry as never);
            const box = new Gtk.Box();
            const entry = new Entry() as any;
            box.append(entry);
            const outer = new Gtk.ScrolledWindow({ child: box });
            document.body.append(outer);
            expect(entry.get_ancestor(Gtk.ScrolledWindow.$gtype)).toBe(outer);
            expect(entry.get_ancestor(Gtk.Button.$gtype)).toBe(entry);
            expect(entry.get_ancestor((Entry as any).$gtype)).toBe(entry);
            expect(entry.get_ancestor(Gtk.Box)).toBe(box);
            expect(entry.get_ancestor(Gtk.Popover.$gtype)).toBe(null);
            outer.remove();
        });

        await it('holds one child per slot and replaces it', async () => {
            const bin = new Adw.StatusPage();
            const first = new Gtk.Label({ label: 'first' });
            const second = new Gtk.Label({ label: 'second' });
            document.body.append(bin);
            bin.set_child(first);
            await nextFrame();
            bin.set_child(second);
            await nextFrame();
            expect(bin.get_child()).toBe(second);
            expect(first.parentElement).toBe(null);
            expect(rect(second).height > 0).toBe(true);
            bin.set_child(null);
            expect(bin.get_child()).toBe(null);
            expect(second.parentElement).toBe(null);
            bin.remove();
        });

        await it('takes every child property before and after the widget is connected', async () => {
            const slots: Array<[any, string]> = [
                [Adw.AlertDialog, 'extraChild'],
                [Adw.Bin, 'child'],
                [Adw.BreakpointBin, 'child'],
                [Adw.Clamp, 'child'],
                [Adw.Dialog, 'child'],
                [Adw.HeaderBar, 'titleWidget'],
                [Adw.NavigationPage, 'child'],
                [Adw.NavigationSplitView, 'content'],
                [Adw.NavigationSplitView, 'sidebar'],
                [Adw.OverlaySplitView, 'content'],
                [Adw.OverlaySplitView, 'sidebar'],
                [Adw.PreferencesGroup, 'headerSuffix'],
                [Adw.StatusPage, 'child'],
                [Adw.ToastOverlay, 'child'],
                [Adw.ToolbarView, 'content'],
                [Gtk.Button, 'child'],
                [Gtk.Frame, 'child'],
                [Gtk.ListBoxRow, 'child'],
                [Gtk.Overlay, 'child'],
                [Gtk.Popover, 'child'],
                [Gtk.Revealer, 'child'],
                [Gtk.ScrolledWindow, 'child'],
                [Gtk.Window, 'child'],
            ];
            const lost: string[] = [];
            for (const [Widget, name] of slots) {
                for (const connectedFirst of [false, true]) {
                    const widget = new Widget();
                    const first = new Gtk.Label({ label: 'first' });
                    const second = new Gtk.Label({ label: 'second' });
                    if (connectedFirst) document.body.append(widget);
                    widget[name] = first;
                    widget[name] = second;
                    if (!connectedFirst) document.body.append(widget);
                    await nextFrame();
                    const kept = widget[name] === second && widget.contains(second) && !widget.contains(first);
                    if (!kept) lost.push(`${widget.localName}.${name}${connectedFirst ? ' connected' : ''}`);
                    HTMLElement.prototype.remove.call(widget);
                }
            }
            expect(lost.join(', ')).toBe('');
        });

        await it('lays out a box and a grid', async () => {
            const box = new Gtk.Box({ orientation: Gtk.Orientation.HORIZONTAL, spacing: 6, widthRequest: 300 });
            const a = new Gtk.Label({ label: 'a' });
            const b = new Gtk.Label({ label: 'b' });
            box.append(a);
            box.append(b);
            const grid = new Gtk.Grid({ columnSpacing: 4 });
            const left = new Gtk.Label({ label: 'left' });
            const right = new Gtk.Label({ label: 'right' });
            grid.attach(right, 1, 0, 1, 1);
            grid.attach(left, 0, 0, 1, 1);
            document.body.append(box, grid);
            await nextFrame();
            expect(rect(b).left >= rect(a).right).toBe(true);
            expect(rect(right).left >= rect(left).right).toBe(true);
            box.remove(a);
            expect(a.parentElement).toBe(null);
            box.remove();
            grid.remove();
        });

        await it('gives a subclass the properties it hands to super()', () => {
            class Entries extends Adw.PreferencesGroup {
                constructor() {
                    super({ title: 'Mine' });
                }
            }
            GObject.registerClass({ GTypeName: 'CodeWidgetsEntries' }, Entries);
            expect(new Entries().get_title()).toBe('Mine');
        });

        await it('refuses a property no member answers, by name', () => {
            expect(() => new Gtk.Box({ baselineChild: 1 })).toThrow('No property baselineChild');
        });
    });

    await describe('adwaita-web: `use-markup` on rows', async () => {
        const title = (row: Element) => row.querySelector('.adw-row-title')!;
        const subtitle = (row: Element) => row.querySelector('.adw-row-subtitle')!;

        await it('draws markup in title and subtitle unless it is turned off, as GTK does', () => {
            for (const Row of [Adw.ActionRow, Adw.SwitchRow, Adw.ExpanderRow, Adw.SpinRow, Adw.ComboRow]) {
                const row = new Row({ title: '<b>Net</b> &amp; tax', subtitle: '<i>due</i>' });
                document.body.append(row);
                expect(row.get_use_markup()).toBe(true);
                expect(title(row).textContent).toBe('Net & tax');
                expect(title(row).querySelector('b')!.textContent).toBe('Net');
                expect(subtitle(row).querySelector('i')!.textContent).toBe('due');
                row.set_use_markup(false);
                expect(title(row).textContent).toBe('<b>Net</b> &amp; tax');
                expect(subtitle(row).textContent).toBe('<i>due</i>');
                row.useMarkup = true;
                expect(title(row).textContent).toBe('Net & tax');
                row.remove();
            }
        });

        await it('keeps the text of a title that is no markup, and takes `false` at construction', () => {
            const plain = new Adw.ActionRow({ title: 'A & B < C' });
            const literal = new Adw.ActionRow({ title: '<b>x</b>', useMarkup: false });
            const button = new Adw.ButtonRow({ title: '<b>Go</b>' });
            document.body.append(plain, literal, button);
            expect(title(plain).textContent).toBe('A & B < C');
            expect(title(literal).textContent).toBe('<b>x</b>');
            expect(button.querySelector('.adw-button-row-title')!.textContent).toBe('Go');
            plain.remove();
            literal.remove();
            button.remove();
        });

        await it('follows a link through activate-link, and makes none of a script URL', () => {
            const row = new Adw.ActionRow({
                title: '<a href="javascript:alert(1)">run</a> <a href="https://example.org/">read</a>',
                activatable: true,
            });
            const seen: string[] = [];
            row.addEventListener('activate-link', (event) => {
                event.preventDefault();
                seen.push((event as CustomEvent<{ uri: string }>).detail.uri);
            });
            row.connect('activated', () => seen.push('activated'));
            document.body.append(row);
            const [script, link] = title(row).querySelectorAll('a');
            expect(script!.hasAttribute('href')).toBe(false);
            script!.click();
            link!.click();
            expect(seen.join(' ')).toBe('https://example.org/');
            row.remove();
        });

        await it('gives no href to any spelling a browser reads as a script URL', () => {
            // As written in markup: the markup parser resolves the entities first.
            const spellings = [
                'JaVaScRiPt:alert(1)',
                ' &#9;javascript:alert(1)',
                'java&#10;script:alert(1)',
                'java&#13;script:alert(1)',
                '&#1;javascript:alert(1)',
                '&#106;avascript:alert(1)',
                'javascript&#58;alert(1)',
                'data:text/html,x',
                'VBScript:x',
            ];
            const markup = spellings.map((href) => `<a href="${href}">x</a>`).join(' ');
            const row = new Adw.ActionRow({ title: markup });
            const label = new Gtk.Label({ label: markup, useMarkup: true });
            const opened: string[] = [];
            (label as unknown as { launch: (uri: string) => void }).launch = (uri) => opened.push(uri);
            document.body.append(row, label);
            for (const anchors of [title(row).querySelectorAll('a'), label.querySelectorAll('a')]) {
                expect(anchors.length).toBe(spellings.length);
                for (const anchor of anchors) {
                    expect(anchor.getAttribute('href')).toBe(null);
                    anchor.click();
                }
            }
            expect(opened.length).toBe(0);
            row.remove();
            label.remove();
        });
    });

    await describe('adwaita-web: the controls a desktop app drives from code', async () => {
        await it('shows the selected item of a combo row as its subtitle', async () => {
            const row = new Adw.ComboRow({ title: 'Year', model: Gtk.StringList.new(['2025', '2026']) });
            row.useSubtitle = true;
            document.body.append(row);
            row.set_selected(1);
            await nextFrame();
            expect(row.querySelector('.adw-row-subtitle')!.textContent).toBe('2026');
            const button = new Gtk.Button({ label: 'Reload' });
            row.add_suffix(button);
            await nextFrame();
            button.scrollIntoView();
            const at = rect(button);
            expect(button.contains(document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2))).toBe(
                true,
            );
            row.remove();
        });

        await it('types into an entry row at a position and keeps the digits of a spin row', () => {
            const entry = new Adw.EntryRow({ title: 'Amount' });
            document.body.append(entry);
            entry.set_text('15');
            expect(entry.insert_text(',', -1, 1)).toBe(2);
            expect(entry.get_text()).toBe('1,5');
            entry.set_position(-1);
            expect(entry.get_position()).toBe(3);
            const spin = new Adw.SpinRow({
                title: 'Rate',
                adjustment: new Gtk.Adjustment({ lower: 0, upper: 100, stepIncrement: 1 }),
                digits: 2,
            });
            document.body.append(spin);
            spin.set_value(19);
            expect(spin.querySelector('input')!.value).toBe('19.00');
            entry.remove();
            spin.remove();
        });

        await it('opens the application popover of a menu button', async () => {
            const button = new Gtk.MenuButton({ iconName: 'open-menu' });
            const popover = new Gtk.Popover({ child: new Gtk.Label({ label: 'inside' }) });
            let created = 0;
            button.set_create_popup_func(() => created++);
            button.set_popover(popover);
            document.body.append(button);
            button.set_active(true);
            await nextFrame();
            expect(created).toBe(1);
            expect(popover.open).toBe(true);
            expect(popover.textContent).toContain('inside');
            button.set_active(false);
            expect(popover.open).toBe(false);
            button.remove();
        });

        await it('answers `choose` with the response the user picked', async () => {
            const dialog = new Adw.AlertDialog({ heading: 'Delete?' });
            dialog.add_response('cancel', 'Cancel');
            dialog.add_response('delete', 'Delete');
            const response = new Promise<string>((resolve) => {
                dialog.choose(null, null, (_source: unknown, result: unknown) => resolve(dialog.choose_finish(result)));
            });
            expect(await until(() => dialog.querySelectorAll('button').length === 2)).toBe(true);
            const buttons = [...dialog.querySelectorAll('button')] as HTMLButtonElement[];
            buttons.find((button) => button.textContent === 'Delete')!.click();
            expect(await response).toBe('delete');
        });
    });

    await describe('adwaita-web: signals and controllers a template names', async () => {
        await it('hands `row-selected` and `row-activated` the row', async () => {
            const list = new Gtk.ListBox();
            const row = new Gtk.ListBoxRow({ child: new Gtk.Label({ label: 'one' }) });
            list.append(row);
            document.body.append(list);
            const seen: unknown[] = [];
            list.connect('row-selected', (_list: unknown, selected: unknown) => seen.push(selected));
            list.connect('row-activated', (_list: unknown, activated: unknown) => seen.push(activated));
            await nextFrame();
            // A real press carries its count, which activation reads.
            row.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
            expect(seen.length).toBe(2);
            expect(seen.every((value) => value === row)).toBe(true);
            list.remove();
        });

        await it('announces a split view collapsing', () => {
            const view = new Adw.OverlaySplitView();
            document.body.append(view);
            const seen: boolean[] = [];
            view.connect('notify::collapsed', () => seen.push(view.collapsed));
            view.set_collapsed(true);
            view.set_collapsed(true);
            view.set_collapsed(false);
            expect(seen.join(' ')).toBe('true false');
            view.remove();
        });

        await it('keeps the widgets of a size group a tree declares at one width', async () => {
            const { root } = buildWithSiblings({
                tag: 'GtkBox',
                props: { orientation: 'vertical', halign: 'start' },
                children: [
                    { tag: 'GtkButton', id: 'short', props: { label: 'a', halign: 'start' } },
                    { tag: 'GtkButton', id: 'long', props: { label: 'a much longer label', halign: 'start' } },
                ],
                siblings: [{ tag: 'GtkSizeGroup', extensions: { widgets: ['short', 'long'] } }],
            });
            document.body.append(root);
            const width = (id: string) => rect(root.querySelector(`#${id}`)!).width;
            // The group shares whole layout pixels.
            expect(await until(() => Math.abs(width('short') - width('long')) < 1)).toBe(true);
            expect(width('short') > 0).toBe(true);
            root.remove();
        });

        await it('runs a key controller a tree declares', () => {
            const seen: number[] = [];
            const { root } = buildWithSiblings(
                {
                    tag: 'GtkBox',
                    children: [{ tag: 'GtkEventControllerKey', signals: [{ name: 'key-pressed', handler: 'key' }] }],
                },
                { scope: { key: (_controller: unknown, keyval: number) => seen.push(keyval) } },
            );
            document.body.append(root);
            root.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
            expect(seen.join()).toBe('97');
            root.remove();
        });
    });

    await describe('adwaita-web: Gtk.Accessible on a widget built in code', async () => {
        const members = (widget: object) =>
            widget as {
                accessibleRole: number;
                update_property(p: number[], v: unknown[]): void;
                reset_property(p: number): void;
            };

        await it('writes the properties as ARIA, and a button hands its name to its control', () => {
            const { LABEL, DESCRIPTION, LEVEL, ORIENTATION, VALUE_TEXT } = Gtk.AccessibleProperty;
            const label = new Gtk.Label();
            members(label).update_property([LEVEL, ORIENTATION, VALUE_TEXT], [2, Gtk.Orientation.VERTICAL, 'two']);
            const read = (name: string) => label.getAttribute(name);
            expect([read('aria-level'), read('aria-orientation'), read('aria-valuetext')]).toStrictEqual([
                '2',
                'vertical',
                'two',
            ]);
            members(label).reset_property(LEVEL);
            expect(read('aria-level')).toBeNull();
            const button = new Gtk.Button();
            document.body.append(button);
            members(button).update_property([LABEL, DESCRIPTION], ['Close', 'Closes the page']);
            expect(button.querySelector('button')!.getAttribute('aria-label')).toBe('Close');
            expect(() => members(label).update_property([99], ['x'])).toThrow();
            button.remove();
        });

        await it('keeps the role the application gave over the one of the class', async () => {
            expect(members(new Gtk.Label()).accessibleRole).toBe(Gtk.AccessibleRole.LABEL);
            const { BUTTON, HEADING, LIST_ITEM, WINDOW } = Gtk.AccessibleRole;
            const row = new Adw.ActionRow({ accessibleRole: BUTTON });
            const box = new Gtk.Frame({ accessibleRole: LIST_ITEM });
            document.body.append(row, box);
            await nextFrame();
            expect([row.getAttribute('role'), box.getAttribute('role')]).toStrictEqual(['button', 'listitem']);
            members(box).accessibleRole = HEADING;
            expect([members(box).accessibleRole, box.getAttribute('role')]).toStrictEqual([HEADING, 'heading']);
            // ARIA has no window role.
            members(box).accessibleRole = WINDOW;
            expect(box.hasAttribute('role')).toBe(false);
            row.remove();
            box.remove();
        });
    });

    await describe('adwaita-web: Adw.Breakpoint on a widget built in code', async () => {
        await it('writes the setters while the condition holds, and undoes them after', async () => {
            const bin = new Adw.BreakpointBin();
            const label = new Gtk.Label({ label: 'wide' });
            bin.set_child(label);
            bin.style.width = '800px';
            bin.style.height = '100px';
            const seen: string[] = [];
            const narrow = Adw.Breakpoint.new(Adw.BreakpointCondition.parse('max-width: 400px')!);
            narrow.add_setter(label, 'label', 'narrow');
            narrow.connect('apply', () => seen.push('apply'));
            narrow.connect('unapply', () => seen.push('unapply'));
            bin.add_breakpoint(narrow);
            document.body.append(bin);
            await nextFrame();
            expect(label.get_label()).toBe('wide');
            bin.style.width = '300px';
            expect(await until(() => label.get_label() === 'narrow')).toBe(true);
            bin.style.width = '800px';
            expect(await until(() => label.get_label() === 'wide')).toBe(true);
            expect(seen.join(' ')).toBe('apply unapply');
            bin.remove();
        });
    });
};
