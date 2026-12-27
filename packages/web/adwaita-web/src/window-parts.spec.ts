// The parts of an application's window beside each other, the way a desktop app puts them together:
// a sidebar that collapses, a dialog with its own header bar, groups, menus and grids filled from data.
// Each of these was found with a real application whose window was drawn in a browser.
//
// Reference: refs/libadwaita/src/adw-header-bar.c, adw-navigation-split-view.c, adw-dialog.c,
// adw-preferences-group.c; refs/gtk/gtk/gtkflowbox.c, gtkmenubutton.c, gtksizegroup.c, gtkwidget.c
// Copyright (c) GNOME contributors (GTK, libadwaita). LGPLv2.1+.
import { describe, expect, it } from '@gjsify/unit';

import { addSymbolicIcons, isIconAvailable } from './icon-theme.js';
import * as AdwElements from './namespace/adw.js';
import * as GtkElements from './namespace/gtk.js';
import './code/install.js';

const Adw = AdwElements as any;
const Gtk = GtkElements as any;

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

async function until(done: () => boolean): Promise<boolean> {
    for (let frame = 0; frame < 30 && !done(); frame++) await nextFrame();
    return done();
}

function hosted(el: HTMLElement, width = 600, height = 400): HTMLElement {
    const host = document.createElement('div');
    host.style.cssText = `width: ${width}px; height: ${height}px; display: flex; flex-direction: column`;
    host.append(el);
    document.body.append(host);
    return host;
}

const rect = (el: Element) => el.getBoundingClientRect();

/** A page as an application writes it: a header bar over its content. */
function page(title: string) {
    const view = new Adw.ToolbarView();
    view.add_top_bar(new Adw.HeaderBar());
    view.set_content(new Gtk.Label({ label: title }));
    return new Adw.NavigationPage({ title, tag: title.toLowerCase(), child: view });
}

const backButton = (el: Element) => el.querySelector<HTMLElement>('.adw-navigation-back-button');

export const WindowPartsTest = async () => {
    await describe('adwaita-web: the way back', async () => {
        await it('is in the header bar of the content while a split view is collapsed', async () => {
            const [sidebar, content] = [page('Pages'), page('Invoices')];
            const view = new Adw.NavigationSplitView({ sidebar, content });
            const host = hosted(view);
            await nextFrame();
            expect(backButton(view)).toBe(null);
            view.collapsed = true;
            view.showContent = true;
            expect(await until(() => backButton(content) !== null)).toBe(true);
            expect(backButton(sidebar)).toBe(null);
            expect(backButton(content)!.getAttribute('tooltip')).toBe('Pages');
            backButton(content)!.click();
            expect(view.showContent).toBe(false);
            expect(await until(() => backButton(content) === null)).toBe(true);
            host.remove();
        });

        await it('is there for a page pushed before the view is in a document', async () => {
            const view = new Adw.NavigationView();
            const [below, above] = [page('Below'), page('Above')];
            view.push(below);
            view.push(above);
            const host = hosted(view);
            expect(await until(() => backButton(above) !== null)).toBe(true);
            expect(view.get_visible_page()).toBe(above);
            backButton(above)!.click();
            expect(view.get_visible_page()).toBe(below);
            host.remove();
        });
    });

    await describe('adwaita-web: a dialog that brings its header bar', async () => {
        function dialog(props: object = {}) {
            const view = new Adw.ToolbarView();
            const header = new Adw.HeaderBar(props);
            view.add_top_bar(header);
            view.set_content(new Gtk.Label({ label: 'Body' }));
            return { header, dialog: new Adw.Dialog({ title: 'Contact', content_height: 300, child: view }) };
        }
        const closeButton = (el: Element) => el.querySelector<HTMLElement>('.adw-header-bar-close');

        await it('shows the title of the dialog and one bar', async () => {
            const { header, dialog: el } = dialog();
            el.present(null);
            await nextFrame();
            expect(header.textContent).toContain('Contact');
            const bars = [...el.querySelectorAll('.adw-dialog-header, adw-header-bar')];
            expect(bars.filter((bar) => rect(bar).height > 0)).toHaveLength(1);
            el.close();
            el.remove();
        });

        await it('closes the dialog from its end side', async () => {
            const { header, dialog: el } = dialog();
            el.present(null);
            await nextFrame();
            const close = closeButton(header)!;
            expect(rect(close).left).toBeGreaterThan(rect(header).left + rect(header).width / 2);
            close.click();
            expect(el.open).toBe(false);
            el.remove();
        });

        await it('has no close button with show-end-title-buttons off, nor in a window', async () => {
            const { header, dialog: el } = dialog({ show_end_title_buttons: false });
            el.present(null);
            await nextFrame();
            expect(closeButton(header)).toBe(null);
            el.remove();
            const bar = new Adw.HeaderBar();
            const host = hosted(bar);
            expect(closeButton(bar)).toBe(null);
            host.remove();
        });

        await it('lies over the window its parent is in', () => {
            const window = new Adw.ApplicationWindow({ default_width: 500, default_height: 400 });
            const button = new Gtk.Button({ label: 'Open' });
            window.set_content(button);
            document.body.append(window);
            const { dialog: el } = dialog();
            el.present(button);
            expect(button.contains(el)).toBe(false);
            expect(window.contains(el)).toBe(true);
            window.remove();
        });
    });

    await describe('adwaita-web: containers and what is no row, cell or icon', async () => {
        await it('puts what is no row below the list of a preferences group', async () => {
            const group = new Adw.PreferencesGroup({ title: 'Group' });
            const row = new Adw.ActionRow({ title: 'Row' });
            const note = new Gtk.Label({ label: 'A note' });
            group.add(note);
            group.add(row);
            const host = hosted(group);
            await nextFrame();
            expect(row.closest('.adw-preferences-group-children')).toBe(null);
            expect(note.closest('.adw-preferences-group-children')).not.toBe(null);
            expect(rect(note).top >= rect(row).bottom).toBe(true);
            group.remove(note);
            expect(note.isConnected).toBe(false);
            host.remove();
        });

        await it('puts a widget of a flow box into a cell, and takes it out by itself', () => {
            const box = new Gtk.FlowBox();
            const host = hosted(box);
            const cards = ['a', 'b', 'c'].map((label) => new Gtk.Label({ label }));
            for (const card of cards) box.append(card);
            expect(box.children).toHaveLength(3);
            expect(box.get_child_at_index(1).contains(cards[1])).toBe(true);
            box.remove(cards[1]);
            expect([...box.children].map((cell) => cell.textContent)).toStrictEqual(['a', 'c']);
            box.remove_all();
            expect(box.children).toHaveLength(0);
            host.remove();
        });

        await it('stands as many cells on a line as fit, within the limits', async () => {
            const box = new Gtk.FlowBox({ min_children_per_line: 1, max_children_per_line: 3 });
            const host = hosted(box, 700);
            for (let index = 0; index < 6; index++) {
                const card = new Gtk.Box();
                card.style.width = '200px';
                card.style.height = '20px';
                box.append(card);
            }
            const onFirstLine = () =>
                [...box.children].filter((cell) => rect(cell).top === rect(box.children[0]).top).length;
            expect(await until(() => onFirstLine() === 3)).toBe(true);
            host.style.width = '450px';
            expect(await until(() => onFirstLine() === 2)).toBe(true);
            // Moved to another parent it still follows its width.
            const other = hosted(box, 210);
            expect(await until(() => onFirstLine() === 1)).toBe(true);
            other.remove();
            host.remove();
        });

        await it('shows the child or the label of a menu button in place of the icon', () => {
            const button = new Gtk.MenuButton({ label: 'Year' });
            const host = hosted(button);
            expect(button.textContent).toContain('Year');
            expect(button.querySelector('.adw-menu-button-icon')).toBe(null);
            expect(button.querySelector('.adw-menu-button-arrow')).not.toBe(null);
            const child = new Gtk.Label({ label: 'Own' });
            button.child = child;
            expect(button.contains(child)).toBe(true);
            expect(button.textContent).not.toContain('Year');
            host.remove();
        });

        await it('opens the popover it was given', () => {
            const popover = new Gtk.Popover();
            popover.append(new Gtk.Label({ label: 'Filters' }));
            const button = new Gtk.MenuButton();
            button.set_popover(popover);
            const host = hosted(button);
            expect(popover.open).toBe(false);
            button.querySelector('button').click();
            expect(popover.open).toBe(true);
            expect(button.active).toBe(true);
            popover.open = false;
            host.remove();
        });

        await it('draws the glyphs an application brings', () => {
            expect(isIconAvailable('window-parts-test-symbolic')).toBe(false);
            const svg =
                '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><path d="M0 0h16v16H0z"/></svg>';
            addSymbolicIcons({ 'window-parts-test-symbolic': svg });
            expect(isIconAvailable('window-parts-test-symbolic')).toBe(true);
            const image = new Gtk.Image({ icon_name: 'window-parts-test-symbolic' });
            const host = hosted(image);
            const masks = [image, ...image.querySelectorAll('*')].map((el) => getComputedStyle(el).maskImage);
            expect(masks.some((mask) => mask.startsWith('url('))).toBe(true);
            host.remove();
        });
    });

    await describe('adwaita-web: sizes and places', async () => {
        await it('does not let a size group grow by the margin of a member', async () => {
            const box = new Gtk.Box();
            const [plain, spaced] = [new Gtk.Label({ label: 'a' }), new Gtk.Label({ label: 'long text' })];
            spaced.marginStart = 10;
            box.append(plain);
            box.append(spaced);
            const host = hosted(box);
            const group = new Gtk.SizeGroup({ mode: Gtk.SizeGroupMode.HORIZONTAL });
            group.add_widget(plain);
            group.add_widget(spaced);
            // Sizes are whole pixels in the group, a text's own width is not.
            const apart = () => rect(plain).width - rect(spaced).width;
            expect(await until(() => Math.abs(apart() - 10) < 1)).toBe(true);
            const width = rect(plain).width;
            // Longer than the few layouts in which the two outgrew each other.
            for (let frame = 0; frame < 10; frame++) await nextFrame();
            expect(rect(plain).width).toBe(width);
            host.remove();
        });

        await it('writes an alignment given as a number by its name', () => {
            const label = new Gtk.Label({ label: 'x', halign: Gtk.Align.END, valign: Gtk.Align.CENTER });
            expect(label.getAttribute('halign')).toBe('end');
            expect(label.getAttribute('valign')).toBe('center');
            label.set_halign(Gtk.Align.BASELINE);
            expect(label.getAttribute('halign')).toBe('baseline-fill');
        });

        await it('aligns a child of a box and keeps its margin', async () => {
            const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
            const end = new Gtk.Label({ label: 'x', halign: Gtk.Align.END, margin_end: 12 });
            const fill = new Gtk.Label({ label: 'y' });
            box.append(end);
            box.append(fill);
            const host = hosted(box);
            await nextFrame();
            expect(Math.round(rect(host).right - rect(end).right)).toBe(12);
            expect(rect(fill).width).toBe(rect(host).width);
            host.remove();
        });

        await it('gives the child of a button and of a viewport the whole width', async () => {
            const card = new Gtk.Box();
            const button = new Gtk.Button({ child: card, css_classes: ['card'] });
            const content = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
            content.append(button);
            const scrolled = new Gtk.ScrolledWindow({ child: content, vexpand: true });
            const host = hosted(scrolled, 500);
            await nextFrame();
            expect(rect(content).width).toBe(500);
            expect(rect(button).width).toBe(500);
            expect(rect(card).width).toBeGreaterThan(400);
            host.remove();
        });

        await it('tells a widget which window it came into', async () => {
            const label = new Gtk.Label({ label: 'x' });
            const roots: unknown[] = [];
            const id = label.connect('notify::root', () => roots.push(label.get_root()));
            const window = new Adw.Window();
            window.set_content(label);
            document.body.append(window);
            expect(await until(() => roots.length === 1)).toBe(true);
            expect(roots[0]).toBe(window);
            label.remove();
            expect(await until(() => roots.length === 2)).toBe(true);
            expect(roots[1]).toBe(null);
            label.disconnect(id);
            window.remove();
        });
    });
};
