// Which rows of a card are its first and its last — `row:first-child` and `row:last-child`, which
// NativeScript's CSS has no selector for.
//
// A row draws the line above itself, which the first one must not: nothing clips it to the card's
// round corners. A hidden row is neither, so whoever holds the rows asks again when one is shown or
// hidden (`notify::visible`).

import type { View } from '@nativescript/core';

import { dropPlaceClass, wearPlaceClass } from './style-classes.js';

/** The class the first shown row wears so its top separator stays inside the rounded card. */
const FLUSH_TOP_CLASS = 'adw-row-flush-top';

/** The state of the last shown row; `:last-row` in the theme. */
export const LAST_ROW = 'last-row';

/** Takes the mark of the first row off a row that leaves its card. */
export function dropRowEdge(row: View): void {
    // Written only when it is there: a row without a class (`undefined`, not `''`) stays without one.
    if ((row.className ?? '').split(' ').includes(FLUSH_TOP_CLASS)) dropPlaceClass(row, FLUSH_TOP_CLASS);
}

export function markRowEdges(rows: readonly View[]): void {
    const shown = rows.filter((row) => row.visibility !== 'collapse');
    for (const row of rows) {
        if (row === shown[0]) wearPlaceClass(row, FLUSH_TOP_CLASS);
        else dropRowEdge(row);
        if (row === shown.at(-1)) row.addPseudoClass(LAST_ROW);
        else row.deletePseudoClass(LAST_ROW);
    }
}
