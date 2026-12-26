// How an Android view group of this port asks its children for their sizes.
//
// Imported by `.android.ts` files only: the interfaces name the few members of `android.view` they use.

import { Utils, type View } from '@nativescript/core';

import type { WidthRuler } from './box-minimum.js';

/** The fields of a child's layout parameters a container of this port rewrites; all in pixels. */
export interface NativeParams {
    /** Negative for "as wide as it wants" and "as wide as the parent". */
    width: number;
    height: number;
    leftMargin: number;
    rightMargin: number;
    topMargin: number;
    bottomMargin: number;
    flexGrow: number;
    /** A flexbox keeps the minimums of its children here, where a view measured directly does not see them. */
    minWidth: number;
    minHeight: number;
    wrapBefore: boolean;
}

export interface NativeView {
    measure(widthSpec: number, heightSpec: number): void;
    layout(left: number, top: number, right: number, bottom: number): void;
    getMeasuredWidth(): number;
    getMeasuredHeight(): number;
    getPaddingLeft(): number;
    getPaddingRight(): number;
    getTop(): number;
    offsetTopAndBottom(offset: number): void;
    getLayoutParams(): Partial<NativeParams> | null;
    getPaint?(): { measureText(text: string): number };
}

/** The platform view of `view`; `null` deep inside a child whose tree is still being filled. */
export const nativeOf = (view: View) => view.nativeViewProtected as NativeView | null;

type Field = keyof NativeParams;

/** What a container wrote over a child's own layout parameters, and what stood there before. */
const WRITTEN = new WeakMap<View, Map<Field, { own: unknown; written: unknown }>>();

function ownParam<F extends Field>(view: View, field: F): NativeParams[F] | undefined {
    const held = nativeOf(view)?.getLayoutParams()?.[field] as NativeParams[F] | undefined;
    const entry = WRITTEN.get(view)?.get(field);
    // Another value than the written one was set since, by the app or the theme: it is the view's own.
    return entry && entry.written === held ? (entry.own as NativeParams[F]) : held;
}

/** Overwrite a layout parameter of a child for the measure pass that is running. */
export function writeParam<F extends Field>(view: View, field: F, value: NativeParams[F]): void {
    const params = nativeOf(view)?.getLayoutParams();
    if (!params) return;
    const entries = WRITTEN.get(view) ?? new Map<Field, { own: unknown; written: unknown }>();
    entries.set(field, { own: ownParam(view, field), written: value });
    WRITTEN.set(view, entries);
    (params as Record<Field, unknown>)[field] = value;
}

/** Take back everything {@link writeParam} wrote on `view`. */
export function restoreParams(view: View): void {
    const params = nativeOf(view)?.getLayoutParams() as Record<Field, unknown> | null | undefined;
    if (!params) return;
    for (const field of WRITTEN.get(view)?.keys() ?? []) params[field] = ownParam(view, field);
    WRITTEN.delete(view);
}

/** The least height the view itself asks of the flexbox it is in. */
export const requestedMinHeight = (view: View): number => ownParam(view, 'minHeight') ?? 0;

/** The width or height the view itself asks for, which a view measured directly ignores. */
export function requested(view: View, side: 'width' | 'height'): number | null {
    const size = ownParam(view, side) ?? -1;
    return size >= 0 ? size : null;
}

export function marginsOf(view: View): { left: number; right: number; top: number; bottom: number } {
    const params = nativeOf(view)?.getLayoutParams();
    return {
        left: params?.leftMargin ?? 0,
        right: params?.rightMargin ?? 0,
        top: params?.topMargin ?? 0,
        bottom: params?.bottomMargin ?? 0,
    };
}

/**
 * Natural widths of the measure pass that is running, without margins. Every nested box asks for the
 * widths of everything in it, and Android measures anew each time while a layout is due, so without
 * this the work grows with a power of the depth.
 *
 * A width holds until something is laid out ({@link endMeasurePass}); the timer is for a pass that
 * ends without that.
 */
const NATURAL = new Map<View, number>();

/** Forget what was measured: from here on a handler may change what is in a view. */
export function endMeasurePass(): void {
    NATURAL.clear();
}

function naturalWidth(view: View, native: NativeView): number {
    const known = NATURAL.get(view);
    if (known !== undefined) return known;
    const free = Utils.layout.makeMeasureSpec(0, Utils.layout.UNSPECIFIED);
    native.measure(free, free);
    const width = Math.max(native.getMeasuredWidth(), native.getLayoutParams()?.minWidth ?? 0);
    if (NATURAL.size === 0) setTimeout(endMeasurePass, 0);
    NATURAL.set(view, width);
    return width;
}

/** The ruler of `box-minimum.ts`, in pixels and with the margins. */
export const ruler: WidthRuler = {
    fixed: (view) => requested(view, 'width') !== null,
    natural(view) {
        const native = nativeOf(view);
        if (!native) return 0;
        const { left, right } = marginsOf(view);
        return (requested(view, 'width') ?? naturalWidth(view, native)) + left + right;
    },
    around(view) {
        const { left, right } = marginsOf(view);
        const native = nativeOf(view);
        return left + right + (native ? native.getPaddingLeft() + native.getPaddingRight() : 0);
    },
    text: (view, text) => nativeOf(view)?.getPaint?.().measureText(text) ?? 0,
    length: (dips) => Math.round(Utils.layout.toDevicePixels(dips)),
};
