// The fill of a trough and the columns that give it a share of the width.

import { ItemSpec, StackLayout, type View } from '@nativescript/core';

/** How finely a share is cut. */
const PARTS = 1000;

/**
 * A star column for `share` of the width. Android's native `ItemSpec` takes an `int`, so a fraction
 * would be cut to 0 there and the column would have no width.
 */
export function shareColumn(share: number): ItemSpec {
    return new ItemSpec(Math.round(share * PARTS), 'star');
}

/** The filled part. An empty layout: a bare `View` has no native view on Android, so nothing would be painted. */
export function troughFill(): View {
    const fill = new StackLayout();
    fill.className = 'adw-progress-bar-progress';
    return fill;
}
