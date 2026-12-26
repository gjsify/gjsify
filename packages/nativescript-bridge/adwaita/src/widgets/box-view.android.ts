// A `Gtk.Box` — or the line of a row: prefixes, title, suffixes — on Android that gives way like GTK's.
//
// `org.nativescript.widgets.GridLayout` measures an `auto` column without a limit, so a box with less
// room than its children want let them run over its edge: a header button lost its arrow, a caption
// its last words. GTK cuts the labels that allow it (`gtk_distribute_natural_allocation`), and so
// does this subclass — ONLY then: a box that fits, a vertical one and one with nothing to cut go
// through the grid untouched, but for a row it would leave at the top (`centreRow`).
//
// The parts it cuts are measured and placed here rather than by rewriting the grid's tracks: a track
// written during a measure pass asks for the next one, and the same box is measured without a limit
// and with one in every pass, so the two answers would chase each other.
//
// Reference: refs/gtk/gtk/gtkboxlayout.c (gtk_box_layout_allocate)
// Copyright (c) The GTK Team. LGPLv2.1+.

import { GridLayout, Utils, type View } from '@nativescript/core';
import { boxShrinkAllocation } from '@gjsify/adwaita-core';

import { canGiveWay, minimumWidth, shownChildren } from './box-minimum.js';
import type { LineOptions } from './box-view.js';
import { endMeasurePass, marginsOf, nativeOf, type NativeView, requested, ruler } from './native-measure.js';

interface NativeGrid extends NativeView {
    readonly super: {
        onMeasure(widthSpec: number, heightSpec: number): void;
        onLayout(changed: boolean, left: number, top: number, right: number, bottom: number): void;
    };
    setMeasuredDimension(width: number, height: number): void;
    getPaddingLeft(): number;
    getPaddingRight(): number;
    getPaddingTop(): number;
    getPaddingBottom(): number;
    getSuggestedMinimumHeight(): number;
    getLayoutDirection(): number;
}

interface GridClass {
    new (context: unknown): NativeGrid;
    extend(overrides: object): GridClass;
}

declare const org: { nativescript: { widgets: { GridLayout: GridClass } } };

/** `View.LAYOUT_DIRECTION_RTL`. */
const RTL = 1;

/** One child, where its column starts and how wide that is; margins included. */
interface Part {
    readonly child: View;
    readonly start: number;
    readonly width: number;
}

type Allocation = readonly Part[];

function allocate(grid: GridLayout, gap: number, width: number): Allocation | null {
    const children = shownChildren(grid).filter((child) => child.nativeViewProtected);
    if (!children.some((child) => canGiveWay(child, ruler)) || children.some((child) => GridLayout.getRow(child) > 0))
        return null;
    // Children of one column lie on top of each other, and it is as wide as the widest of them.
    const columns = [...new Set(children.map((child) => GridLayout.getColumn(child)))].sort((a, b) => a - b);
    const sizes = columns.map((column) => {
        const own = children.filter((child) => GridLayout.getColumn(child) === column);
        return {
            minimum: Math.max(...own.map((child) => minimumWidth(child, ruler))),
            natural: Math.max(...own.map((child) => ruler.natural(child))),
        };
    });
    const space = ruler.length(gap);
    const widths = boxShrinkAllocation(width - space * (columns.length - 1), sizes);
    if (widths === null) return null;
    const starts = widths.map((_, index) => widths.slice(0, index).reduce((sum, each) => sum + each + space, 0));
    return children.map((child) => {
        const at = columns.indexOf(GridLayout.getColumn(child));
        return { child, start: starts[at], width: widths[at] };
    });
}

/** Measure what was allocated, and answer the height the tallest child wants, margins included. */
function measureChildren(parts: Allocation, height: number, mode: number): number {
    const { AT_MOST, EXACTLY, UNSPECIFIED, makeMeasureSpec } = Utils.layout;
    let tallest = 0;
    for (const { child, width } of parts) {
        const native = nativeOf(child)!;
        const margin = marginsOf(child);
        const wide = Math.max(0, width - margin.left - margin.right);
        const high = Math.max(0, height - margin.top - margin.bottom);
        const ownWidth = requested(child, 'width');
        const ownHeight = requested(child, 'height');
        const fills = ownWidth !== null || (child.horizontalAlignment ?? 'stretch') === 'stretch';
        const freeHeight = mode === UNSPECIFIED ? makeMeasureSpec(0, UNSPECIFIED) : makeMeasureSpec(high, AT_MOST);
        native.measure(
            makeMeasureSpec(Math.min(wide, ownWidth ?? wide), fills ? EXACTLY : AT_MOST),
            ownHeight === null ? freeHeight : makeMeasureSpec(ownHeight, EXACTLY),
        );
        tallest = Math.max(tallest, native.getMeasuredHeight() + margin.top + margin.bottom);
    }
    return tallest;
}

/** A child that fills is measured again at the height it fills, or its content stays at the top. */
function fillHeights(parts: Allocation, height: number): void {
    const { EXACTLY, makeMeasureSpec } = Utils.layout;
    for (const { child } of parts) {
        if ((child.verticalAlignment ?? 'stretch') !== 'stretch') continue;
        const native = nativeOf(child)!;
        if (requested(child, 'height') !== null) continue;
        const { top, bottom } = marginsOf(child);
        const high = Math.max(0, height - top - bottom);
        if (native.getMeasuredHeight() === high) continue;
        native.measure(makeMeasureSpec(native.getMeasuredWidth(), EXACTLY), makeMeasureSpec(high, EXACTLY));
    }
}

const within = (align: string | undefined, room: number, size: number, start: string, end: string): number => {
    if (align === start) return 0;
    // A child that fills but has a size of its own stands in the middle, as in the grid.
    return align === end ? room - size : Math.round((room - size) / 2);
};

function place(grid: NativeGrid, parts: Allocation, width: number, height: number): void {
    const rtl = grid.getLayoutDirection() === RTL;
    const top = grid.getPaddingTop();
    const inner = height - top - grid.getPaddingBottom();
    for (const { child, start, width: room } of parts) {
        const native = nativeOf(child)!;
        const margin = marginsOf(child);
        const [wide, high] = [native.getMeasuredWidth(), native.getMeasuredHeight()];
        const roomX = room - margin.left - margin.right;
        const roomY = inner - margin.top - margin.bottom;
        const x =
            grid.getPaddingLeft() +
            start +
            margin.left +
            within(child.horizontalAlignment, roomX, wide, 'left', 'right');
        const y = top + margin.top + within(child.verticalAlignment, roomY, high, 'top', 'bottom');
        const left = rtl ? width - x - wide : x;
        native.layout(left, y, left + wide, y + high);
    }
}

/**
 * A grid that is higher than its one `auto` row — through `min-height`, or stretched by a neighbour —
 * leaves the row at its top. Move the children to where they stand in the whole height.
 */
function centreRow(grid: GridLayout, view: NativeGrid, height: number): void {
    const rows = grid.getRows();
    if (rows.length > 1 || rows[0]?.gridUnitType === 'star') return;
    const inner = height - view.getPaddingTop() - view.getPaddingBottom();
    for (const child of shownChildren(grid)) {
        const native = nativeOf(child);
        const align = child.verticalAlignment ?? 'stretch';
        if (!native || align === 'stretch' || align === 'top') continue;
        const { top, bottom } = marginsOf(child);
        const room = inner - top - bottom;
        const y = view.getPaddingTop() + top + within(align, room, native.getMeasuredHeight(), 'top', 'bottom');
        if (y > native.getTop()) native.offsetTopAndBottom(y - native.getTop());
    }
}

/** Which widget a platform view belongs to, and what its last measure pass cut. */
const LINES = new WeakMap<
    object,
    { readonly grid: GridLayout; readonly options: LineOptions; cut: Allocation | null }
>();

let shrinkingGrid: GridClass | undefined;

/** Made on first use: `extend` needs the runtime, which merely importing this module has not. */
function shrinkingGridClass(): GridClass {
    shrinkingGrid ??= org.nativescript.widgets.GridLayout.extend({
        onMeasure(this: NativeGrid, widthSpec: number, heightSpec: number): void {
            const state = LINES.get(this);
            const { EXACTLY, UNSPECIFIED, getMeasureSpecMode, getMeasureSpecSize } = Utils.layout;
            const widthMode = getMeasureSpecMode(widthSpec);
            const gap = state?.options.gap() ?? null;
            if (state) state.cut = null;
            if (!state || gap === null || widthMode === UNSPECIFIED) {
                this.super.onMeasure(widthSpec, heightSpec);
                return;
            }
            const width = getMeasureSpecSize(widthSpec);
            const cut = allocate(state.grid, gap, width - this.getPaddingLeft() - this.getPaddingRight());
            if (cut === null) {
                this.super.onMeasure(widthSpec, heightSpec);
                return;
            }
            const around = this.getPaddingTop() + this.getPaddingBottom();
            const mode = getMeasureSpecMode(heightSpec);
            const room = getMeasureSpecSize(heightSpec);
            const wanted = Math.max(
                measureChildren(cut, room - around, mode) + around,
                this.getSuggestedMinimumHeight(),
            );
            const height = mode === EXACTLY ? room : mode === UNSPECIFIED ? wanted : Math.min(wanted, room);
            fillHeights(cut, height - around);
            state.cut = cut;
            this.setMeasuredDimension(width, height);
        },
        onLayout(this: NativeGrid, changed: boolean, left: number, top: number, right: number, bottom: number): void {
            endMeasurePass();
            const state = LINES.get(this);
            if (state?.cut) {
                place(this, state.cut, right - left, bottom - top);
                return;
            }
            this.super.onLayout(changed, left, top, right, bottom);
            if (state) centreRow(state.grid, this, bottom - top);
        },
    });
    return shrinkingGrid;
}

export function createBoxView(grid: GridLayout, options: LineOptions): object | null {
    const view = new (shrinkingGridClass())(grid._context);
    LINES.set(view, { grid, options, cut: null });
    return view;
}
