// What an `AdwHeaderBar` learns from the widgets around it: the title it shows, the page its
// back button returns to, and the sheet its close button closes.
//
// libadwaita reads all three in `root` and follows them by `notify::` until `unroot`
// (adw-header-bar.c:579, adw-back-button.c:422). The walk is one pass from the bar outward,
// and the RULES are `@gjsify/adwaita-core`'s; this module only says what is there.
//
// Reference: refs/libadwaita/src/adw-header-bar.c, refs/libadwaita/src/adw-back-button.c
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import {
    BACK_BUTTON_FALLBACK_TOOLTIP,
    headerBarBackTarget,
    headerBarShowsTitleButtons,
    resolveHeaderBarTitle,
    type HeaderBarNavigation,
    type HeaderBarSplitView,
} from '@gjsify/adwaita-core';
import type { View } from '@nativescript/core';

import { AdwBottomSheet } from './adw-bottom-sheet.js';
import { AdwDialog } from './adw-dialog.js';
import { AdwNavigationPage } from './adw-navigation-page.js';
import { AdwNavigationSplitView } from './adw-navigation-split-view.js';
import { AdwNavigationView } from './adw-navigation-view.js';
import { AdwOverlaySplitView } from './adw-overlay-split-view.js';
import { GtkWindow } from './gtk-window.js';

/** A container whose top page a back button can take away. */
type Navigation = AdwNavigationView | AdwNavigationSplitView;

/** What the bar draws of its surroundings. */
export interface HeaderBarChrome {
    readonly title: string;
    /** The back button, or `null` for none. */
    readonly back: { readonly tooltip: string; pop(): void } | null;
    /** What the close button does, or `null` for none: a window here has no buttons of its own. */
    readonly close: (() => void) | null;
}

interface Watched {
    connect(signal: string, callback: () => void): number;
    disconnect(id: number): void;
}

const isSheet = (view: View, below: View): view is AdwBottomSheet =>
    view instanceof AdwBottomSheet && view.sheet !== null && contains(view.sheet, below);

function contains(ancestor: View, view: View): boolean {
    for (let at: View | null | undefined = view; at; at = at.parent as View | null | undefined) {
        if (at === ancestor) return true;
    }
    return false;
}

/** The ancestors of one bar, held while it is loaded. */
export class HeaderBarAncestry {
    private readonly _navigations: Array<{ container: Navigation; page: AdwNavigationPage }> = [];
    private readonly _splitViews: Array<AdwNavigationSplitView | AdwOverlaySplitView> = [];
    private readonly _stop: Array<() => void> = [];
    private _titlePage: AdwNavigationPage | null = null;
    private _sheet: AdwBottomSheet | AdwDialog | null = null;
    private _dialog: AdwDialog | null = null;
    private _window: GtkWindow | null = null;

    constructor(
        private readonly _bar: View,
        private readonly _changed: () => void,
    ) {
        this._walk();
    }

    /** Stop following: `unroot`. */
    dispose(): void {
        for (const stop of this._stop.splice(0)) stop();
    }

    /** What the bar draws now. `showEnd` is its `show-end-title-buttons`. */
    chrome(showEnd: boolean): HeaderBarChrome {
        const target = headerBarBackTarget(this._navigations.map(describeNavigation));
        const sheet = this._sheet;
        const splitViews = this._splitViews.map((view) => describeSplitView(view, this._bar));
        return {
            title: this._title(),
            back:
                target === null
                    ? null
                    : {
                          tooltip: target.title === '' ? BACK_BUTTON_FALLBACK_TOOLTIP : target.title,
                          pop: () => void target.container.popFromShortcut(),
                      },
            close:
                sheet !== null && headerBarShowsTitleButtons('end', showEnd, splitViews)
                    ? () => {
                          if (sheet instanceof AdwDialog) sheet.close();
                          else sheet.requestClose('close-button');
                      }
                    : null,
        };
    }

    private _title(): string {
        return resolveHeaderBarTitle({
            // The handle is always drawn here; `show-drag-handle` is a gap of the port's sheet.
            bottomSheetShowsDragHandle: this._sheet instanceof AdwBottomSheet,
            navigationPageTitle: this._titlePage?.title,
            dialogTitle: this._dialog?.title,
            // `gtk_window_get_title` answers NULL for a window without one, and here that is `''`.
            windowTitle: this._window?.title || null,
        });
    }

    /**
     * From the bar outward. A page, a split view and a navigation view count up to the sheet or
     * dialog the bar is in (`same_sheet`); the dialog's and the window's titles are asked beyond it.
     */
    private _walk(): void {
        let page: AdwNavigationPage | null = null;
        for (let view = this._bar.parent as View | null; view; view = view.parent as View | null) {
            if (this._sheet === null) {
                if (view instanceof AdwNavigationPage) {
                    page = view;
                    this._titlePage ??= view;
                    this._follow(view, 'notify::title', 'notify::can-pop');
                } else if (view instanceof AdwNavigationView) {
                    if (page?.parent === view) this._navigations.push({ container: view, page });
                    this._follow(view, 'notify::visible-page', 'replaced');
                } else if (view instanceof AdwNavigationSplitView) {
                    if (page?.parent === view) this._navigations.push({ container: view, page });
                    this._followSplitView(view);
                } else if (view instanceof AdwOverlaySplitView) {
                    this._followSplitView(view);
                } else if (isSheet(view, this._bar)) {
                    this._sheet = view;
                }
            }
            if (view instanceof AdwDialog && this._dialog === null) {
                this._dialog = view;
                this._sheet ??= view;
                this._follow(view, 'notify::title');
            } else if (view instanceof GtkWindow) {
                this._window = view;
                this._follow(view, 'notify::title');
                return;
            }
        }
    }

    private _followSplitView(view: AdwNavigationSplitView | AdwOverlaySplitView): void {
        this._splitViews.push(view);
        this._follow(view, 'notify::collapsed', 'notify::sidebar-position', 'notify::show-sidebar');
    }

    private _follow(source: Watched, ...signals: string[]): void {
        for (const signal of signals) {
            const id = source.connect(signal, this._changed);
            this._stop.push(() => source.disconnect(id));
        }
    }
}

function describeNavigation({
    container,
    page,
}: {
    container: Navigation;
    page: AdwNavigationPage;
}): HeaderBarNavigation<Navigation> {
    const previous = container.get_previous_page(page);
    return {
        container,
        previousTitle: previous === null ? null : previous instanceof AdwNavigationPage ? previous.title : '',
        canPop: page.canPop,
    };
}

function describeSplitView(view: AdwNavigationSplitView | AdwOverlaySplitView, bar: View): HeaderBarSplitView {
    return {
        kind: view instanceof AdwNavigationSplitView ? 'navigation' : 'overlay',
        inSidebar: view.sidebar !== null && contains(view.sidebar, bar),
        collapsed: view.collapsed,
        sidebarPosition: view.sidebarPosition,
        showSidebar: view.showSidebar,
    };
}
