// The platform view behind a `Gtk.Box` and a row — the base, for a platform that brings nothing of its own:
// `null` keeps NativeScript's grid, whose `auto` tracks never give way. The Android variant beside
// this file cuts the labels when a line of children gets less than it wants, and keeps a single row in
// the middle of a grid that is higher.

import type { GridLayout } from '@nativescript/core';

/** What the platform view asks the widget. */
export interface LineOptions {
    /** The gap between two columns, in DIPs; `null` while the children are no line that gives way. */
    gap(): number | null;
}

/** A view for `grid`, or `null` for the platform's own. */
export function createBoxView(_grid: GridLayout, _options: LineOptions): object | null {
    return null;
}
