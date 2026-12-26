// How narrow a view can get before it stops being readable — the minimum width
// `gtk_widget_measure` answers beside the natural one, which NativeScript has no word for.
//
// Only a label gives way: one that ellipsizes down to three characters, one that wraps down to its
// longest word. A container gives way as far as what is in it, and everything else keeps the width
// it wants. The pixels come from the platform through {@link WidthRuler}, so a spec can drive this.
//
// Reference: refs/gtk/gtk/gtklabel.c (gtk_label_measure), refs/gtk/gtk/gtkboxlayout.c
// Copyright (c) The GTK Team. LGPLv2.1+.

import type { View } from '@nativescript/core';

/** The widths a platform can tell, all in one unit. */
export interface WidthRuler {
    /** Whether the view has a width of its own, which nothing in it changes. */
    fixed(view: View): boolean;
    /** What the view takes with all the room it wants. */
    natural(view: View): number;
    /** The width of `text` in the font of the label `view`. */
    text(view: View, text: string): number;
    /** A length of the view tree (`spacing`) in the unit of the other two. */
    length(dips: number): number;
}

/** A `Gtk.Label`, or the platform's own `Label` a row is made of. */
interface LabelLike {
    readonly ellipsize?: string;
    readonly textWrap?: boolean;
    /** A template label has none and breaks inside a word, as `wrap-mode: word-char` in the C templates. */
    readonly wrapMode?: string;
    readonly text: string;
}

interface Container {
    getChildrenCount?(): number;
    getChildAt?(index: number): View;
}

/** `gtk_label_measure` keeps room for three characters of an ellipsized label. */
const ELLIPSIZED = '…mmm';
/** The least of a text that may break anywhere: its widest letter, taken as an m. */
const ONE_LETTER = 'm';

const isShown = (view: View) => view.visibility !== 'collapse';

/** The children of `view` that take part in the layout. */
export function shownChildren(view: View): View[] {
    const container = view as unknown as Container;
    const out: View[] = [];
    for (let i = 0; i < (container.getChildrenCount?.() ?? 0); i++) {
        const child = container.getChildAt!(i);
        if (isShown(child)) out.push(child);
    }
    return out;
}

const isLabel = (view: View) => 'textWrap' in view && typeof (view as unknown as LabelLike).text === 'string';
/** `Gtk.Box` and the platform's `StackLayout`; `Adw.WrapBox` has an orientation too and is asked first. */
const orientationOf = (view: View) => (view as unknown as { readonly orientation?: string }).orientation;
/** `Adw.WrapBox`: what does not fit goes to the next line. */
const wraps = (view: View) => 'lineSpacing' in view;

function labelGivesWay(label: LabelLike): boolean {
    return label.textWrap === true || (label.ellipsize ?? 'none') !== 'none';
}

function narrowestText({ text, ellipsize, wrapMode }: LabelLike, widthOf: (part: string) => number): number {
    if ((ellipsize ?? 'none') !== 'none') return widthOf(ELLIPSIZED);
    if (wrapMode === 'word') return Math.max(0, ...text.split(/\s+/).map(widthOf));
    return widthOf(ONE_LETTER);
}

/** Whether anything in `view` gives way. Asked before measuring, which most boxes then never need. */
export function canGiveWay(view: View, ruler: WidthRuler): boolean {
    if (ruler.fixed(view)) return false;
    if (isLabel(view)) return labelGivesWay(view as unknown as LabelLike);
    const children = shownChildren(view);
    if (wraps(view) && children.length > 1) return true;
    return (
        (orientationOf(view) !== undefined || children.length === 1) &&
        children.some((child) => canGiveWay(child, ruler))
    );
}

/** The narrowest `view` gets. */
export function minimumWidth(view: View, ruler: WidthRuler): number {
    const natural = ruler.natural(view);
    if (!canGiveWay(view, ruler)) return natural;
    if (isLabel(view)) {
        const label = view as unknown as LabelLike;
        const { text } = label;
        const longest = narrowestText(label, (part) => ruler.text(view, part));
        const around = Math.max(0, natural - ruler.text(view, text));
        return Math.min(natural, Math.ceil(longest + around));
    }
    // What the container adds around its children stays: padding, gaps, a request of its own.
    const children = shownChildren(view);
    if (wraps(view)) return Math.min(natural, Math.max(...children.map((child) => minimumWidth(child, ruler))));
    const stacked = children.length > 1 && orientationOf(view) === 'vertical';
    const total = (widths: number[]) => (stacked ? Math.max(...widths) : widths.reduce((a, b) => a + b, 0));
    const around = natural - total(children.map((child) => ruler.natural(child)));
    return Math.min(natural, Math.max(0, around) + total(children.map((child) => minimumWidth(child, ruler))));
}
