// The platform view behind `Gtk.FlowBox` and `Adw.WrapBox` — the base, for a platform whose own
// flexbox stands.
//
// `flex-view.android.ts` beside this file gives every child the width GTK's layout would.

import type { FlexboxLayout } from '@nativescript/core';

/** A child as it was measured, in pixels and without the gaps. */
export interface FlexItem {
    readonly minimum: number;
    readonly natural: number;
    readonly expand: boolean;
}

/** What the platform view asks the widget. */
export interface FlexRules {
    /**
     * The gaps in DIPs, as the widget put half of them on each side of every child; `null` leaves the
     * children to flexbox.
     */
    gaps(): { readonly column: number; readonly row: number } | null;
    /** The lines for one width, each as the widths of its children; lengths in pixels. */
    lines(items: readonly FlexItem[], room: number, columnGap: number): number[][];
    /** Every line as high as the highest child of all. */
    sameHeight(): boolean;
}

/** A view for `box`, or `null` for the platform's own. */
export function createFlexView(_box: FlexboxLayout, _rules: FlexRules): object | null {
    return null;
}
