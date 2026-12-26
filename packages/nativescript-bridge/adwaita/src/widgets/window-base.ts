// The shared half of `Adw.Window` and `Adw.ApplicationWindow` for NativeScript — the ROOT a
// shared tree builds into.
//
// WHAT A WINDOW IS ON THIS PLATFORM (`window-state.ts` has the long form): a full-size
// `GridLayout` with ONE star cell. The `content` fills it, and a dialog presented over a
// widget inside it goes into the same cell ABOVE the content (`_hostDialog`), which is how
// this platform stacks views — the same arrangement `Gtk.Overlay` uses, and the reason the
// content is inserted at index 0 by `AdwSingleChildBase`. Toasts need nothing here: an
// `Adw.ToastOverlay` is a widget of its own and a window's content is where it goes, as in
// libadwaita.
//
// `content` IS `child`. `Adw.Window` has a `GtkWindow:child` that libadwaita disables in
// favour of `content`; here both names reach the one cell, because the base's child door is
// the only one there is and a second slot would be a second cell nothing could address.
//
// Named `Adw…` like `AdwSingleChildBase`, its base, so the gates that read widget classes by
// prefix see it; abstract, and constructed only through `AdwWindow` /
// `AdwApplicationWindow`, which take their own construct bag.
//
// Reference: refs/libadwaita/src/adw-window.c (AdwWindow)
// Reference: refs/libadwaita/src/adw-application-window.c (AdwApplicationWindow)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { type AdwBreakpoint, adwaitaColorScheme, onAdwaitaColorSchemeChanged } from '@gjsify/adwaita-core';
import { Application, GridLayout, type View } from '@nativescript/core';

import { builderSlotsOf } from './builder-slots.js';
import { type SchemeClassView, syncColorSchemeClasses } from './color-scheme-classes.js';
import { GtkWindow } from './gtk-window.js';
import type { DialogHost } from './window-state.js';

/**
 * The class a window wears — the one the theme already gives a `Page`
 * (`.adw-window`, Adwaita's `.background`: window fill and text colour), so a window built
 * into a bare layout looks like the page it would have been.
 */
export const ADW_WINDOW_CLASS = 'adw-window';

let schemeSyncWired = false;

/**
 * A window is the root a tree builds into, so the first one makes the whole application tree
 * follow the color scheme (see `color-scheme-classes.ts`); one subscription serves them all.
 */
function wireColorSchemeSync(): void {
    if (schemeSyncWired) return;
    schemeSyncWired = true;
    onAdwaitaColorSchemeChanged(() => {
        const root = Application.getRootView?.() as unknown as SchemeClassView | undefined;
        if (root !== undefined) syncColorSchemeClasses(root, adwaitaColorScheme());
    });
}

export abstract class AdwWindowBase extends GtkWindow implements DialogHost {
    /** `content` is the one destination, so it is also the fallback. */
    static readonly builderSlots: readonly string[] = builderSlotsOf(['content'], 'content');

    private _currentBreakpoint: AdwBreakpoint | null = null;
    private readonly _dialogs: View[] = [];

    constructor() {
        super();
        wireColorSchemeSync();
        this._restyle();
    }

    protected override get _ownClass(): string {
        return ADW_WINDOW_CLASS;
    }

    // --- content ---

    /** `Adw.Window:content` / `Adw.ApplicationWindow:content`. */
    get content(): View | null {
        return this.child;
    }

    set content(view: View | null) {
        this.child = view;
    }

    /** `adw_window_set_content`. */
    set_content(view: View | null): void {
        this.child = view;
    }

    /** `adw_window_get_content`. */
    get_content(): View | null {
        return this.child;
    }

    // --- breakpoints ---

    /**
     * `Adw.Window:current-breakpoint` — the applied breakpoint, `null` for none; read-only. The
     * tree builder wires the `breakpoints` of the template and reports here (`_applyBreakpoint`).
     */
    get currentBreakpoint(): AdwBreakpoint | null {
        return this._currentBreakpoint;
    }

    /** `adw_window_get_current_breakpoint`. */
    get_current_breakpoint(): AdwBreakpoint | null {
        return this._currentBreakpoint;
    }

    /** Called by the tree builder after every evaluation. Emits only on a change. */
    _applyBreakpoint(next: AdwBreakpoint | null): void {
        if (next === this._currentBreakpoint) return;
        this._currentBreakpoint = next;
        this.notify({ eventName: 'notify::current-breakpoint', object: this, value: next });
    }

    // --- dialogs ---

    /** The dialogs presented over this window and not yet closed, bottom to top. */
    get dialogs(): readonly View[] {
        return [...this._dialogs];
    }

    /** `DialogHost` — `AdwDialog.present (parent)` calls this on the window it finds. */
    _hostDialog(dialog: unknown): void {
        const view = dialog as View;
        if (this._dialogs.includes(view)) return;
        GridLayout.setColumn(view, 0);
        GridLayout.setRow(view, 0);
        this.addChild(view);
        this._dialogs.push(view);
    }

    /** Back closes the topmost open dialog; a dialog that cannot close (`can-close`) still takes the press. */
    protected override _consumeBack(): boolean {
        for (let at = this._dialogs.length - 1; at >= 0; at--) {
            const dialog = this._dialogs[at] as View & { open?: boolean; close?(): void };
            if (dialog.open === true && typeof dialog.close === 'function') {
                dialog.close();
                return true;
            }
        }
        return false;
    }

    /** `DialogHost` — the dialog closed. A view this window did not host is left alone. */
    _unhostDialog(dialog: unknown): void {
        const view = dialog as View;
        const at = this._dialogs.indexOf(view);
        if (at === -1) return;
        this._dialogs.splice(at, 1);
        this.removeChild(view);
    }
}
