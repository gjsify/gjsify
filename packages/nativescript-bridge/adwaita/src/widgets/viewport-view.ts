// The platform view behind the viewport of a `Gtk.ScrolledWindow` — the base, for a platform that brings
// nothing of its own: `null` keeps NativeScript's, whose sideways scroll view measures a page without a
// limit. `viewport-view.android.ts` beside this file gives the page the width GTK gives it.

import type { ContentView } from '@nativescript/core';

/** A view for `viewport`, or `null` for the platform's own. */
export function createViewportView(_viewport: ContentView): object | null {
    return null;
}
