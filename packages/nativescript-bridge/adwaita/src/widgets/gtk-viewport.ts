// GtkViewport — the box a `Gtk.ScrolledWindow` puts around a child that cannot scroll itself.
//
// Applications mostly meet it as `scrolled.get_child ()`, to call `scroll_to`. One written into a
// `.blp` (`child: Viewport { vscroll-policy: natural; … }`) holds its child like a bin. The scroll
// policies are held and read back: a page on a phone always gets its natural height.
//
// Reference: refs/gtk/gtk/gtkviewport.c (GtkViewport)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { ContentView, type View } from '@nativescript/core';

import { builderSlotsOf } from './builder-slots.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { GtkTextView } from './gtk-text-view.js';
import { withSignals } from './signals.js';
import { createViewportView } from './viewport-view.js';

/** `Gtk.ScrollablePolicy`. */
export type GtkScrollablePolicyNick = 'minimum' | 'natural';

/** The part of the scrolled window a viewport moves. */
export interface ViewportScroller {
    /** Scrolls so that `descendant` is in view. */
    _reveal(descendant: View): void;
}

export class GtkViewport extends withSignals(ContentView) {
    static readonly GTypeName: string = 'GtkViewport';

    static readonly builderSlots: readonly string[] = builderSlotsOf(['child'], 'child');

    /** `Gtk.Scrollable:vscroll-policy`. */
    vscrollPolicy: GtkScrollablePolicyNick = 'minimum';
    /** `Gtk.Scrollable:hscroll-policy`. */
    hscrollPolicy: GtkScrollablePolicyNick = 'minimum';

    private _scroller: ViewportScroller | null = null;
    private _child: View | null = null;

    constructor(props?: ConstructProps<GtkViewport>) {
        super();
        applyConstructProps(this, props);
    }

    /** The platform's view, or one that holds the page to the width of the window (`viewport-view.ts`). */
    createNativeView(): object {
        return createViewportView(this) ?? super.createNativeView();
    }

    /** `gtk_viewport_scroll_to`. The scroll info (which axes) is not read: both follow. */
    scroll_to(descendant: View, _scroll: unknown = null): void {
        this._scroller?._reveal(descendant);
    }

    /** `Gtk.Viewport:child` — the widget the window was given. */
    get child(): View | null {
        return this._child;
    }

    set child(view: View | null) {
        this._child = view ?? null;
        this.content = this._child as View;
    }

    set_child(view: View | null): void {
        this.child = view;
    }

    _addChildFromBuilder(_name: string, view: View): void {
        this.child = view;
    }

    get_child(): View | null {
        return this._child;
    }

    /** A child that scrolls itself gets no viewport in GTK, so the tree members look through this one. */
    get _isPlumbing(): boolean {
        return this._child instanceof GtkTextView;
    }

    /** @internal `null` once the window let the child go. */
    _holds(child: View | null): void {
        this._child = child;
    }

    /** @internal */
    _attachTo(scroller: ViewportScroller): void {
        this._scroller = scroller;
    }
}
