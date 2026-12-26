// `Gtk.FlowBox` and `Adw.WrapBox` on Android: the lines of GTK, placed by the platform's flexbox.
//
// Flexbox shares what a line has left by one rule for the whole container, and has no gap here, so a
// lone card filled its line, a button grew beside an entry that expands, and half a gap stood at both
// edges. This subclass measures the children first, asks the widget for its lines, writes widths,
// gaps and breaks into the children's layout parameters, and leaves the placing to
// `org.nativescript.widgets.FlexboxLayout`.
//
// Reference: refs/gtk/gtk/gtkflowbox.c, refs/libadwaita/src/adw-wrap-layout.c
// Copyright (c) The GTK Team, GNOME contributors (libadwaita). LGPLv2.1+.

import { Utils, type FlexboxLayout, type View } from '@nativescript/core';

import { minimumWidth, shownChildren } from './box-minimum.js';
import type { FlexItem, FlexRules } from './flex-view.js';
import {
    endMeasurePass,
    marginsOf,
    nativeOf,
    requested,
    requestedMinHeight,
    restoreParams,
    ruler,
    writeParam,
} from './native-measure.js';
import { computesExpand } from './widget-layout.js';

interface NativeFlexbox {
    readonly super: {
        onMeasure(widthSpec: number, heightSpec: number): void;
        onLayout(changed: boolean, left: number, top: number, right: number, bottom: number): void;
    };
    getPaddingLeft(): number;
    getPaddingRight(): number;
}

interface FlexboxClass {
    new (context: unknown): NativeFlexbox;
    extend(overrides: object): FlexboxClass;
}

declare const org: { nativescript: { widgets: { FlexboxLayout: FlexboxClass } } };

const LEFT = { param: 'leftMargin', side: 'left' } as const;
const RIGHT = { param: 'rightMargin', side: 'right' } as const;
const TOP = { param: 'topMargin', side: 'top' } as const;
const BOTTOM = { param: 'bottomMargin', side: 'bottom' } as const;

const BOXES = new WeakMap<object, { readonly box: FlexboxLayout; readonly rules: FlexRules }>();

/** One measure pass: the children, and the gaps in pixels. */
interface Pass {
    readonly box: FlexboxLayout;
    readonly children: readonly View[];
    readonly columnGap: number;
    readonly rowGap: number;
}

/** Take the halves of the gaps off the margins again; what is left is the child's own. */
function dropHalfGaps({ children, columnGap, rowGap }: Pass): void {
    for (const child of children) {
        restoreParams(child);
        const { left, right, top, bottom } = marginsOf(child);
        writeParam(child, 'leftMargin', Math.max(0, left - Math.ceil(columnGap / 2)));
        writeParam(child, 'rightMargin', Math.max(0, right - Math.ceil(columnGap / 2)));
        writeParam(child, 'topMargin', Math.max(0, top - Math.ceil(rowGap / 2)));
        writeParam(child, 'bottomMargin', Math.max(0, bottom - Math.ceil(rowGap / 2)));
    }
}

const measureItems = (children: readonly View[]): FlexItem[] =>
    children.map((child) => ({
        minimum: minimumWidth(child, ruler),
        natural: ruler.natural(child),
        expand: computesExpand(child, 'horizontal'),
    }));

/** The height of the highest child at the width it was given. */
function highestOf(children: readonly View[], widths: readonly number[]): number {
    const { EXACTLY, UNSPECIFIED, makeMeasureSpec } = Utils.layout;
    const heights = children.map((child, index) => {
        const native = nativeOf(child)!;
        native.measure(makeMeasureSpec(widths[index], EXACTLY), makeMeasureSpec(0, UNSPECIFIED));
        return requested(child, 'height') ?? Math.max(native.getMeasuredHeight(), requestedMinHeight(child));
    });
    return Math.max(0, ...heights);
}

function applyLines({ box, children, columnGap, rowGap }: Pass, lines: readonly number[][], sameHeight: boolean): void {
    const before = box.flexDirection === 'row-reverse' ? RIGHT : LEFT;
    const above = box.flexWrap === 'wrap-reverse' ? BOTTOM : TOP;
    const own = children.map(marginsOf);
    const inner = lines.flat().map((width, at) => Math.max(0, width - own[at].left - own[at].right));
    const height = sameHeight ? highestOf(children, inner) : null;
    let at = 0;
    for (const [lineIndex, line] of lines.entries()) {
        for (const index of line.keys()) {
            const child = children[at];
            writeParam(child, 'width', inner[at]);
            writeParam(child, 'flexGrow', 0);
            writeParam(child, 'wrapBefore', index === 0 && lineIndex > 0);
            if (index > 0) writeParam(child, before.param, own[at][before.side] + columnGap);
            if (lineIndex > 0) writeParam(child, above.param, own[at][above.side] + rowGap);
            if (height !== null) writeParam(child, 'minHeight', height);
            at++;
        }
    }
}

/** Decide the lines for `room` and write them; answers the width the box takes. */
function layOut(pass: Pass, rules: FlexRules, room: number, fills: boolean): number {
    dropHalfGaps(pass);
    const items = measureItems(pass.children);
    // A box that may be narrower ends after its only line, and then nothing is left to share.
    const oneLine = items.reduce((sum, item) => sum + item.natural, pass.columnGap * (items.length - 1));
    const width = fills ? room : Math.min(room, oneLine);
    applyLines(pass, rules.lines(items, width, pass.columnGap), rules.sameHeight());
    return width;
}

let gtkFlexbox: FlexboxClass | undefined;

/** Made on first use: `extend` needs the runtime, which merely importing this module has not. */
function gtkFlexboxClass(): FlexboxClass {
    gtkFlexbox ??= org.nativescript.widgets.FlexboxLayout.extend({
        onMeasure(this: NativeFlexbox, widthSpec: number, heightSpec: number): void {
            const { EXACTLY, UNSPECIFIED, getMeasureSpecMode, getMeasureSpecSize, makeMeasureSpec } = Utils.layout;
            const state = BOXES.get(this);
            const gaps = state?.rules.gaps() ?? null;
            const children = state ? shownChildren(state.box).filter((child) => nativeOf(child)) : [];
            if (!state || gaps === null || children.length === 0) {
                for (const child of children) restoreParams(child);
                this.super.onMeasure(widthSpec, heightSpec);
                return;
            }
            const mode = getMeasureSpecMode(widthSpec);
            const around = this.getPaddingLeft() + this.getPaddingRight();
            const room = mode === UNSPECIFIED ? Number.MAX_SAFE_INTEGER : getMeasureSpecSize(widthSpec) - around;
            const [columnGap, rowGap] = [ruler.length(gaps.column), ruler.length(gaps.row)];
            const width = layOut({ box: state.box, children, columnGap, rowGap }, state.rules, room, mode === EXACTLY);
            this.super.onMeasure(makeMeasureSpec(width + around, EXACTLY), heightSpec);
        },
        onLayout(
            this: NativeFlexbox,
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
    return gtkFlexbox;
}

export function createFlexView(box: FlexboxLayout, rules: FlexRules): object | null {
    const view = new (gtkFlexboxClass())(box._context);
    BOXES.set(view, { box, rules });
    return view;
}
