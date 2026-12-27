// iOS: NativeScript's grid stays, so a dialog with an expanding child takes all the height it is offered.
// A card as high as its content is written for Android only (`dialog-card-view.android.ts`).

import type { GridLayout } from '@nativescript/core';

export function createDialogCardView(_card: GridLayout): object | null {
    return null;
}
