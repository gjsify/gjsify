// How narrow a view can get before it stops being readable — the minimum width
// `gtk_widget_measure` answers beside the natural one, which NativeScript has no word for.
//
// A label gives way: one that ellipsizes down to three characters, one that wraps down to its
// longest word. So does what scrolls sideways, down to nothing (`gtk_scrolled_window_measure`). A
// container gives way as far as what is in it, a grid column by column, and everything else keeps the
// width it wants. The pixels come from the platform through {@link WidthRuler}, so a spec can drive this.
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
    /** What the view puts around its content: margins, border and padding. */
    around(view: View): number;
    /** A length of the view tree (`spacing`) in the unit of the others. */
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
/**
 * How many children a line of `view` holds at the least, where what does not fit goes to the next
 * line: one in an `Adw.WrapBox`, `min-children-per-line` in a `Gtk.FlowBox`. `0` for any other view.
 */
function leastPerLine(view: View): number {
    if ('lineSpacing' in view) return 1;
    if (!('maxChildrenPerLine' in view)) return 0;
    return Math.max(1, (view as unknown as { readonly minChildrenPerLine?: number }).minChildrenPerLine ?? 0);
}
const wraps = (view: View) => leastPerLine(view) > 0;

/** The platform's grid, which a list and the line of a row are made of. */
const isGrid = (view: View) => orientationOf(view) === undefined && 'getColumns' in view;

/**
 * The children of a grid by column, or `null` where one lies over several: no single column
 * answers for its width.
 */
function columnsOf(view: View): View[][] | null {
    const columns = new Map<number, View[]>();
    for (const child of shownChildren(view)) {
        const { col = 0, colSpan = 1 } = child as unknown as { readonly col?: number; readonly colSpan?: number };
        if (colSpan > 1) return null;
        columns.set(col, [...(columns.get(col) ?? []), child]);
    }
    return [...columns.values()];
}

function labelGivesWay(label: LabelLike): boolean {
    return label.textWrap === true || (label.ellipsize ?? 'none') !== 'none';
}

function narrowestText({ text, ellipsize, wrapMode }: LabelLike, widthOf: (part: string) => number): number {
    if ((ellipsize ?? 'none') !== 'none') return widthOf(ELLIPSIZED);
    if (wrapMode === 'word') return Math.max(0, ...text.split(/\s+/).map(widthOf));
    return widthOf(ONE_LETTER);
}

/** A platform scroll view: what is in it may be wider than it, if that is the way it scrolls. */
const isScroller = (view: View) => 'scrollableWidth' in view;
const scrollsSideways = (view: View) => isScroller(view) && orientationOf(view) === 'horizontal';

/** Whether anything in `view` gives way. Asked before measuring, which most boxes then never need. */
export function canGiveWay(view: View, ruler: WidthRuler): boolean {
    if (ruler.fixed(view)) return false;
    if (scrollsSideways(view)) return true;
    if (isLabel(view)) return labelGivesWay(view as unknown as LabelLike);
    const children = shownChildren(view);
    if (wraps(view) && children.length > leastPerLine(view)) return true;
    const readable = orientationOf(view) !== undefined || children.length === 1 || (isGrid(view) && columnsOf(view));
    return !!readable && children.some((child) => canGiveWay(child, ruler));
}

/** The narrowest `view` gets. */
export function minimumWidth(view: View, ruler: WidthRuler): number {
    const natural = ruler.natural(view);
    if (!canGiveWay(view, ruler)) return natural;
    if (scrollsSideways(view)) return 0;
    if (isLabel(view)) {
        const label = view as unknown as LabelLike;
        const { text } = label;
        const longest = narrowestText(label, (part) => ruler.text(view, part));
        const around = Math.max(0, natural - ruler.text(view, text));
        return Math.min(natural, Math.ceil(longest + around));
    }
    // What the container adds around its children stays: padding, gaps, a request of its own.
    const children = shownChildren(view);
    if (wraps(view)) {
        const widest = Math.max(...children.map((child) => minimumWidth(child, ruler)));
        return Math.min(natural, widest * leastPerLine(view));
    }
    const total = (widthOf: (child: View) => number): number => {
        const columns = isGrid(view) ? columnsOf(view)! : orientationOf(view) === 'vertical' ? [children] : null;
        const widths = columns?.map((column) => Math.max(...column.map(widthOf))) ?? children.map(widthOf);
        return widths.reduce((a, b) => a + b, 0);
    };
    const around = natural - total((child) => ruler.natural(child));
    return Math.min(natural, Math.max(0, around) + total((child) => minimumWidth(child, ruler)));
}

/** An entry or an `Image`: neither text nor picture sets a least width in GTK. */
const showsAnyPart = (view: View) => 'hint' in view || 'loadMode' in view;
/** A `Gtk.TextView` that breaks its lines; one that does not is as wide as its longest. */
const breaksLines = (view: View) => ((view as unknown as LabelLike).wrapMode ?? 'none') !== 'none';

/** The children of a container, or the one `content` of a view that is no layout. */
function childrenOf(view: View): View[] {
    if ('getChildrenCount' in view) return shownChildren(view);
    const { content } = view as unknown as { readonly content?: View | null };
    return content && isShown(content) ? [content] : [];
}

/**
 * The width `view` needs at the very least, for deciding whether a page scrolls sideways.
 *
 * {@link minimumWidth} answers the natural width for a container it cannot read, which is right for
 * sharing out a line and would make a page of rows as wide as its longest subtitle. This answers the
 * widest thing in such a container instead: never more than GTK asks for.
 */
export function leastWidth(view: View, ruler: WidthRuler): number {
    if (ruler.fixed(view)) return ruler.natural(view);
    if (scrollsSideways(view)) return 0;
    if (showsAnyPart(view)) return 0;
    if (isLabel(view)) return minimumWidth(view, ruler);
    if (breaksLines(view)) return 0;
    if ('wrapMode' in view) return ruler.natural(view);
    const children = childrenOf(view);
    if (children.length === 0) return ruler.natural(view);
    const widths = children.map((child) => leastWidth(child, ruler));
    const inLine = orientationOf(view) === 'horizontal' && !wraps(view);
    if (!inLine) return ruler.around(view) + Math.max(...widths);
    const gaps = ruler.length((view as unknown as { readonly spacing?: number }).spacing ?? 0) * (widths.length - 1);
    return ruler.around(view) + gaps + widths.reduce((sum, width) => sum + width, 0);
}
