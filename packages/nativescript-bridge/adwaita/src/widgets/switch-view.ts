// The platform view behind the switch of a row. This is the base: `null` keeps the platform's own
// look, which on iOS is a pill with a round knob already (`switch-view.ios.ts`).
//
// `switch-view.android.ts` beside this file draws Adwaita's.

import type { Switch } from '@nativescript/core';

/** A view for `sw`, or `null` for the platform's own. */
export function createSwitchView(_sw: Switch): object | null {
    return null;
}
