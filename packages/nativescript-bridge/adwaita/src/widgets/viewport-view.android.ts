// The viewport of a `Gtk.ScrolledWindow` on Android: its page is as wide as the window, or as wide as
// the least it needs.
//
// A window that may scroll both ways holds a horizontal scroll view, and that one measures its content
// without a limit: a page with one long wrapping label became as wide as the text on a single line. GTK
// gives the page `MAX (minimum, viewport)` (`gtk_viewport_size_allocate`). This view knows the width of
// the window before the scroll view inside it is measured, so it writes that width on the content, which
// the platform's scroll view then measures at exactly this.
//
// Reference: refs/gtk/gtk/gtkviewport.c
// Copyright (c) The GTK Team. LGPLv2.1+.

import { ScrollView, Utils, type ContentView, type View } from '@nativescript/core';

import { leastWidth } from './box-minimum.js';
import { endMeasurePass, nativeOf, type NativeView, restoreParams, ruler, writeParam } from './native-measure.js';

interface NativeContent extends NativeView {
    readonly super: {
        onMeasure(widthSpec: number, heightSpec: number): void;
        onLayout(changed: boolean, left: number, top: number, right: number, bottom: number): void;
    };
}

interface ContentClass {
    new (context: unknown): NativeContent;
    extend(overrides: object): ContentClass;
}

declare const org: { nativescript: { widgets: { ContentLayout: ContentClass } } };

const VIEWPORTS = new WeakMap<object, ContentView>();

/** The box inside the sideways scroll view; `null` for a window that scrolls one way only. */
function sidewaysBox(viewport: ContentView): ContentView | null {
    const scroller = viewport.content;
    return scroller instanceof ScrollView ? (scroller.content as ContentView | null) : null;
}

/** `room` for a page that can be that narrow. A page that fits is not looked through. */
const pageWidth = (page: View, room: number): number =>
    ruler.natural(page) <= room ? room : Math.max(room, Math.ceil(leastWidth(page, ruler)));

function holdToWindow(viewport: ContentView, widthSpec: number): void {
    const box = sidewaysBox(viewport);
    if (!box) return;
    const page = box.content;
    const { EXACTLY, UNSPECIFIED, getMeasureSpecMode, getMeasureSpecSize } = Utils.layout;
    const mode = getMeasureSpecMode(widthSpec);
    const room = getMeasureSpecSize(widthSpec);
    // A window that may be narrower than its room keeps the page's own width while that fits.
    const free = !page || !nativeOf(page) || mode === UNSPECIFIED;
    if (free || (mode !== EXACTLY && ruler.natural(page) <= room)) {
        restoreParams(box);
        return;
    }
    writeParam(box, 'width', pageWidth(page, room));
}

let gtkViewport: ContentClass | undefined;

/** Made on first use: `extend` needs the runtime, which merely importing this module has not. */
function gtkViewportClass(): ContentClass {
    gtkViewport ??= org.nativescript.widgets.ContentLayout.extend({
        onMeasure(this: NativeContent, widthSpec: number, heightSpec: number): void {
            const viewport = VIEWPORTS.get(this);
            if (viewport) holdToWindow(viewport, widthSpec);
            this.super.onMeasure(widthSpec, heightSpec);
        },
        onLayout(
            this: NativeContent,
            changed: boolean,
            left: number,
            top: number,
            right: number,
            bottom: number,
        ): void {
            endMeasurePass();
            this.super.onLayout(changed, left, top, right, bottom);
        },
    });
    return gtkViewport;
}

export function createViewportView(viewport: ContentView): object | null {
    const view = new (gtkViewportClass())(viewport._context);
    VIEWPORTS.set(view, viewport);
    return view;
}
