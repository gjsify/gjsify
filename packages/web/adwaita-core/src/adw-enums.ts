// The plain libadwaita enums an application reads off `Adw` on a target that has no GI.
// `scripts/check-nativescript-xml-doors.mjs` arm 8 holds the lists against the typelib.
//
// Reference: refs/libadwaita src/adw-message-dialog.h (AdwResponseAppearance), src/adw-wrap-layout.h
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { tableOf } from './enum-table.js';

/** `Adw.ResponseAppearance`'s nicks, in the enum's order (DEFAULT=0, SUGGESTED=1, DESTRUCTIVE=2). */
export const ADW_RESPONSE_APPEARANCES = ['default', 'suggested', 'destructive'] as const;

/** `Adw.ResponseAppearance`: `DEFAULT` 0, `SUGGESTED` 1, `DESTRUCTIVE` 2. */
export const ResponseAppearance = tableOf(ADW_RESPONSE_APPEARANCES);

/** `Adw.JustifyMode`'s nicks, in the enum's order — `Adw.WrapBox:justify`. */
export const ADW_JUSTIFY_MODES = ['none', 'fill', 'spread'] as const;

/** `Adw.JustifyMode`: `NONE` 0, `FILL` 1, `SPREAD` 2. */
export const JustifyMode = tableOf(ADW_JUSTIFY_MODES);
