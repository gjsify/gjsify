// GtkViewport — the box a `Gtk.ScrolledWindow` puts around a child that cannot scroll itself.
//
// Applications never write one; they meet it as `scrolled.get_child ()`, to call `scroll_to`.
//
// Reference: refs/gtk/gtk/gtkviewport.c (GtkViewport)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { ContentView, type View } from '@nativescript/core';

import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { GtkTextView } from './gtk-text-view.js';
import { withSignals } from './signals.js';
import { createViewportView } from './viewport-view.js';

/** The part of the scrolled window a viewport moves. */
export interface ViewportScroller {
    /** Scrolls so that `descendant` is in view. */
    _reveal(descendant: View): void;
}

export class GtkViewport extends withSignals(ContentView) {
    static readonly GTypeName: string = 'GtkViewport';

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
