// iOS: NativeScript's view stays, so a page in a window that scrolls both ways is as wide as its longest
// line. Holding it to the window is written for Android's measuring only (`viewport-view.android.ts`).

import type { ContentView } from '@nativescript/core';

export function createViewportView(_viewport: ContentView): object | null {
    return null;
}
