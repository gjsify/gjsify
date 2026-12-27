// iOS: NativeScript's grid stays, so a line of children wider than its box runs over the edge there.
// Cutting the labels is written for Android's measuring only (`box-view.android.ts`).

import type { GridLayout } from '@nativescript/core';

import type { LineOptions } from './box-view.js';

export function createBoxView(_grid: GridLayout, _options: LineOptions): object | null {
    return null;
}
