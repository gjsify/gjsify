// What `Adw.HeaderBar` takes from the widgets around it: title, back button, close button.
// The rules are pinned in `@gjsify/adwaita-core`; here it is that the bar finds its page, dialog,
// sheet and window, follows them, and that the buttons and the system's back do the same thing.
// The expected behaviour was read from libadwaita 1.9's adw-header-bar.c and adw-back-button.c.

import { describe, expect, it } from '@gjsify/unit';

import * as Adw from './namespace/adw.js';
import * as Gtk from './namespace/gtk.js';
import type { View } from './testing/ns-core.mjs';

const load = (view: object): void => (view as View).onLoaded();
const unload = (view: object): void => (view as View).onUnloaded();
const tap = (view: object): void => (view as { notify(data: object): void }).notify({ eventName: 'tap', object: view });

type Bar = InstanceType<typeof Adw.HeaderBar>;

/** The buttons the bar shows at an end, by the class libadwaita gives them. */
function button(bar: Bar, name: 'back' | 'close'): InstanceType<typeof Gtk.Button> | null {
    let found: InstanceType<typeof Gtk.Button> | null = null;
    for (const box of [bar.startBox, bar.endBox]) {
        box.eachChildView((child) => {
            if ((child as unknown) instanceof Gtk.Button) {
                const candidate = child as unknown as InstanceType<typeof Gtk.Button>;
                if (candidate.has_css_class(name) && candidate.visibility === 'visible') found = candidate;
            }
            return true;
        });
    }
    return found;
}

function page(title: string, props: { tag?: string; canPop?: boolean } = {}) {
    const bar = new Adw.HeaderBar();
    const toolbar = new Adw.ToolbarView();
    toolbar.add_top_bar(bar as never);
    return { bar, page: new Adw.NavigationPage({ title, child: toolbar as never, ...props }) };
}

async function navigationView(): Promise<void> {
    await describe('Adw.HeaderBar in an Adw.NavigationView', async () => {
        await it('shows the title of its page and follows it', () => {
            const view = new Adw.NavigationView();
            const root = page('List');
            view.add(root.page as never);
            load(view);
            expect(root.bar.title).toBe('List');
            root.page.title = 'Entries';
            expect(root.bar.title).toBe('Entries');
            unload(view);
            root.page.title = 'Gone';
            expect(root.bar.title).toBe('Entries');
        });

        await it('has a back button on a pushed page only, and it pops', () => {
            const view = new Adw.NavigationView();
            const root = page('List', { tag: 'list' });
            const detail = page('Detail');
            view.add(root.page as never);
            load(view);
            expect(button(root.bar, 'back')).toBeNull();
            view.push(detail.page as never);
            const back = button(detail.bar, 'back');
            expect(back?.tooltipText).toBe('List');
            expect(back?.accessibilityLabel).toBe('Back');
            tap(back as object);
            expect(view.visiblePageTag).toBe('list');
            expect(button(root.bar, 'back')).toBeNull();
        });

        await it('stands before what the app packs at the start', () => {
            const view = new Adw.NavigationView();
            const detail = page('Detail');
            const own = new Gtk.Button({ label: 'own' });
            detail.bar.pack_start(own as never);
            view.add(page('').page as never);
            view.push(detail.page as never);
            load(view);
            expect(detail.bar.startBox.getChildAt(0) as unknown).toBe(button(detail.bar, 'back'));
            expect(detail.bar.startBox.getChildAt(1) as unknown).toBe(own);
            expect(button(detail.bar, 'back')?.tooltipText).toBe('Back');
        });

        await it('honours can-pop, also when it changes, and show-back-button', () => {
            const view = new Adw.NavigationView();
            const detail = page('Detail', { canPop: false });
            view.add(page('List').page as never);
            view.push(detail.page as never);
            load(view);
            expect(button(detail.bar, 'back')).toBeNull();
            expect(view.popFromShortcut()).toBe('stop');
            expect(view.depth).toBe(2);
            detail.page.canPop = true;
            expect(button(detail.bar, 'back') === null).toBe(false);
            detail.bar.showBackButton = false;
            expect(button(detail.bar, 'back')).toBeNull();
        });

        await it('leads out of an inner view from its first page', () => {
            const outer = new Adw.NavigationView();
            const inner = new Adw.NavigationView();
            const first = page('First');
            inner.add(first.page as never);
            outer.add(page('Home', { tag: 'home' }).page as never);
            outer.push(new Adw.NavigationPage({ title: 'Assistant', child: inner as never }) as never);
            load(outer);
            const back = button(first.bar, 'back');
            expect(back?.tooltipText).toBe('Home');
            tap(back as object);
            expect(outer.visiblePageTag).toBe('home');
        });

        await it('reads tag, title and can-pop off a pushed page', () => {
            const view = new Adw.NavigationView();
            view.add(page('List').page as never);
            const detail = page('Detail', { tag: 'detail' }).page;
            view.push(detail as never);
            expect(view.find_page('detail') as unknown).toBe(detail);
            detail.tag = 'other';
            expect(view.visiblePageTag).toBe('other');
        });
    });
}

async function splitView(): Promise<void> {
    await describe('Adw.HeaderBar in an Adw.NavigationSplitView', async () => {
        const build = (collapsed: boolean, props: { sidebarPosition?: 'start' | 'end' } = {}) => {
            const sidebar = page('Books');
            const content = page('Overview');
            const split = new Adw.NavigationSplitView({
                sidebar: sidebar.page as never,
                content: content.page as never,
                collapsed,
                ...props,
            });
            load(split);
            return { split, sidebar, content };
        };

        await it('goes back to the sidebar while the panes are stacked', () => {
            const { split, sidebar, content } = build(true);
            split.showContent = true;
            const back = button(content.bar, 'back');
            expect(back?.tooltipText).toBe('Books');
            expect(button(sidebar.bar, 'back')).toBeNull();
            tap(back as object);
            expect(split.showContent).toBe(false);
        });

        await it('follows the split view as it collapses and parts', () => {
            const { split, content } = build(false);
            split.showContent = true;
            expect(button(content.bar, 'back')).toBeNull();
            split.collapsed = true;
            expect(button(content.bar, 'back') === null).toBe(false);
            split.collapsed = false;
            expect(button(content.bar, 'back')).toBeNull();
        });

        await it('goes back from the sidebar to the content where the sidebar is at the end', () => {
            const { split, sidebar, content } = build(true, { sidebarPosition: 'end' });
            split.showContent = false;
            expect(button(content.bar, 'back')).toBeNull();
            expect(button(sidebar.bar, 'back')?.tooltipText).toBe('Overview');
            expect(split.popFromShortcut()).toBe('stop');
            expect(split.showContent).toBe(true);
            expect(split.popFromShortcut()).toBe('propagate');
        });

        await it('hands the press outward side by side, and keeps it on a page that stays', () => {
            const { split, content } = build(false);
            split.showContent = true;
            expect(split.popFromShortcut()).toBe('propagate');
            split.collapsed = true;
            content.page.canPop = false;
            expect(split.popFromShortcut()).toBe('stop');
            expect(split.showContent).toBe(true);
        });
    });
}

async function dialogs(): Promise<void> {
    await describe('Adw.HeaderBar in a dialog, a sheet and a window', async () => {
        const inDialog = () => {
            const bar = new Adw.HeaderBar();
            const toolbar = new Adw.ToolbarView();
            toolbar.add_top_bar(bar as never);
            const dialog = new Adw.Dialog({ title: 'Details', child: toolbar as never });
            const window = new Adw.ApplicationWindow();
            window.title = 'App';
            window.content = new Adw.Bin() as never;
            load(window);
            dialog.present(window.content as never);
            load(dialog);
            return { bar, dialog, window };
        };

        await it('shows the title of the dialog and closes it', () => {
            const { bar, dialog } = inDialog();
            expect(bar.title).toBe('Details');
            dialog.title = 'More';
            expect(bar.title).toBe('More');
            const close = button(bar, 'close');
            expect(close?.accessibilityLabel).toBe('Close');
            tap(close as object);
            expect(dialog.open).toBe(false);
        });

        await it('asks before it closes, as can-close wants', () => {
            const { bar, dialog } = inDialog();
            let asked = 0;
            dialog.canClose = false;
            dialog.connect('close-attempt', () => asked++);
            tap(button(bar, 'close') as object);
            expect([asked, dialog.open]).toStrictEqual([1, true]);
        });

        await it('honours show-end-title-buttons and show-title', () => {
            const { bar } = inDialog();
            bar.showEndTitleButtons = false;
            expect(button(bar, 'close')).toBeNull();
            bar.showTitle = false;
            expect(bar.titleWidget.visibility).toBe('collapse');
        });

        await it('has the title of a page in the dialog, and both buttons on a pushed one', () => {
            const { dialog } = inDialog();
            const view = new Adw.NavigationView();
            const second = page('Second');
            view.add(page('First').page as never);
            view.push(second.page as never);
            dialog.child = view as never;
            unload(dialog);
            load(dialog);
            expect(second.bar.title).toBe('Second');
            expect(button(second.bar, 'back')?.tooltipText).toBe('First');
            expect(button(second.bar, 'close') === null).toBe(false);
        });

        await it('shows the title of the window and no buttons outside a dialog', () => {
            const bar = new Adw.HeaderBar();
            const window = new Adw.ApplicationWindow();
            window.title = 'App';
            window.content = bar as never;
            load(window);
            expect(bar.title).toBe('App');
            window.title = 'Other';
            expect(bar.title).toBe('Other');
            expect(button(bar, 'close')).toBeNull();
        });

        await it('is blank under a drag handle and closes the sheet it is in, not the one it lies under', () => {
            const window = new Adw.ApplicationWindow();
            window.title = 'App';
            const above = new Adw.HeaderBar();
            const below = new Adw.HeaderBar();
            const sheet = new Adw.BottomSheet();
            sheet.set_sheet(above as never);
            sheet.set_content(below as never);
            sheet.open = true;
            window.content = sheet as never;
            load(window);
            expect([above.title, below.title]).toStrictEqual(['', 'App']);
            expect(button(below, 'close')).toBeNull();
            tap(button(above, 'close') as object);
            expect(sheet.open).toBe(false);
        });
    });
}

async function ownTitle(): Promise<void> {
    await describe('Adw.HeaderBar with a title of its own', async () => {
        await it('keeps what the app wrote, and a title widget', () => {
            const view = new Adw.NavigationView();
            const own = page('Page');
            own.bar.title = 'Mine';
            view.add(own.page as never);
            load(view);
            expect(own.bar.title).toBe('Mine');
            const widget = new Adw.WindowTitle({ title: 'Widget', subtitle: 'sub' });
            own.bar.set_title_widget(widget as never);
            own.page.title = 'Changed';
            expect(own.bar.title).toBe('Widget');
            own.bar.title = '';
            own.bar.set_title_widget(null);
            expect(own.bar.title).toBe('Mine');
        });
    });
}

export async function HeaderBarChromeNsTest(): Promise<void> {
    await navigationView();
    await splitView();
    await dialogs();
    await ownTitle();
}
