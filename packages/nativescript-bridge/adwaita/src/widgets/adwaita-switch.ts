// NativeScript's `Switch`, drawn as `GtkSwitch` where the platform draws something else
// (`switch-view.ts`). A part of the rows that hold one, not a widget of its own.

import { Switch } from '@nativescript/core';

import { createSwitchView } from './switch-view.js';

class AdwaitaSwitch extends Switch {
    override createNativeView(): object {
        return createSwitchView(this) ?? super.createNativeView();
    }
}

export function createAdwaitaSwitch(): Switch {
    return new AdwaitaSwitch();
}
