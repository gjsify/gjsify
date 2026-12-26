// The cursor of a native text field, which NativeScript's `TextField` has no property for. Android's
// `EditText` says it in UTF-16 units; where the platform says nothing (iOS, the unit tests, a field
// not yet on screen) the reader gets `null` and a write does nothing.

import type { View } from '@nativescript/core';

interface NativeCursor {
    getSelectionStart?(): number;
    setSelection?(index: number): void;
}

/** Where the cursor stands, or `null` when the platform does not say. */
export function selectionStartOf(field: View): number | null {
    const at = (field.nativeViewProtected as NativeCursor | null | undefined)?.getSelectionStart?.();
    return typeof at === 'number' && at >= 0 ? at : null;
}

/** Puts the cursor at `index`. */
export function moveCursorTo(field: View, index: number): void {
    (field.nativeViewProtected as NativeCursor | null | undefined)?.setSelection?.(index);
}
