// Which row of a card is its last — `row:last-child`, which NativeScript's CSS has no selector for.
//
// Only a row that paints itself needs to know: nothing clips it to the card's round corners.

import type { View } from '@nativescript/core';

/** The state of the last shown row; `:last-row` in the theme. */
export const LAST_ROW = 'last-row';

export function markLastRow(rows: readonly View[]): void {
    const last = rows.filter((row) => row.visibility !== 'collapse').at(-1);
    for (const row of rows) {
        if (row === last) row.addPseudoClass(LAST_ROW);
        else row.deletePseudoClass(LAST_ROW);
    }
}
