// iOS: NativeScript's flexbox stays, with half a gap at both edges and a lone child that fills its line.
// GTK's lines are written for Android's measuring only (`flex-view.android.ts`).

import type { FlexboxLayout } from '@nativescript/core';

import type { FlexRules } from './flex-view.js';

export function createFlexView(_box: FlexboxLayout, _rules: FlexRules): object | null {
    return null;
}
