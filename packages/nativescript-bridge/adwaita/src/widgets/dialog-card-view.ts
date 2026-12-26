// The platform view behind the card of an `Adw.Dialog` — the base, for a platform that brings nothing
// of its own: NativeScript's grid takes all the height it is offered once anything in it expands.
//
// `dialog-card-view.android.ts` beside this file makes the card as high as its content.

import type { GridLayout } from '@nativescript/core';

/** A view for `card`, or `null` for the platform's own. */
export function createDialogCardView(_card: GridLayout): object | null {
    return null;
}
