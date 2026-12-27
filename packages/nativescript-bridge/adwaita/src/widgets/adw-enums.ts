// `Adw.ResponseAppearance` as a write means it here. The tables are `@gjsify/adwaita-core`'s; this
// file adds the one normaliser, which reads the constant the way GtkBuilder's integers are read.
//
// Reference: refs/libadwaita src/adw-message-dialog.h (AdwResponseAppearance)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { ADW_RESPONSE_APPEARANCES, type AdwResponseAppearance } from '@gjsify/adwaita-core';
import { transitionNick } from './transition-type.js';

export { ADW_JUSTIFY_MODES, ADW_RESPONSE_APPEARANCES, JustifyMode, ResponseAppearance } from '@gjsify/adwaita-core';

/** The nick a response appearance write means: a nick or the constant, or throw naming the members. */
export function responseAppearance(value: unknown): AdwResponseAppearance {
    return transitionNick(value, ADW_RESPONSE_APPEARANCES, 'Adw.ResponseAppearance');
}
