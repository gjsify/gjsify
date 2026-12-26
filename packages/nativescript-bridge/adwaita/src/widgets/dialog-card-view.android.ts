// The card of an `Adw.Dialog` on Android, as high as its content and no higher than the window leaves.
//
// `org.nativescript.widgets.GridLayout` takes the whole height it is offered when a row in it is a
// share, and the content of a dialog between its header and its bottom bar is one. So a dialog of
// two rows covered the window. Measured without a limit first, the same tree answers the height it
// wants; only when that is more than there is, the limit counts and the content scrolls.
//
// Reference: refs/libadwaita/src/adw-dialog.c, adw-bottom-sheet.c (the sheet's natural height)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { type GridLayout, Utils } from '@nativescript/core';

interface NativeCard {
    readonly super: { onMeasure(widthSpec: number, heightSpec: number): void };
    getMeasuredHeight(): number;
}

interface CardClass {
    new (context: unknown): NativeCard;
    extend(overrides: object): CardClass;
}

declare const org: { nativescript: { widgets: { GridLayout: CardClass } } };

let cardClass: CardClass | undefined;

/** Made on first use: `extend` needs the runtime, which merely importing this module has not. */
function dialogCardClass(): CardClass {
    cardClass ??= org.nativescript.widgets.GridLayout.extend({
        onMeasure(this: NativeCard, widthSpec: number, heightSpec: number): void {
            const { AT_MOST, EXACTLY, UNSPECIFIED, getMeasureSpecMode, getMeasureSpecSize, makeMeasureSpec } =
                Utils.layout;
            if (getMeasureSpecMode(heightSpec) !== AT_MOST) {
                this.super.onMeasure(widthSpec, heightSpec);
                return;
            }
            const room = getMeasureSpecSize(heightSpec);
            this.super.onMeasure(widthSpec, makeMeasureSpec(0, UNSPECIFIED));
            const height = Math.min(this.getMeasuredHeight(), room);
            this.super.onMeasure(widthSpec, makeMeasureSpec(height, EXACTLY));
        },
    });
    return cardClass;
}

export function createDialogCardView(card: GridLayout): object | null {
    return new (dialogCardClass())(card._context);
}
