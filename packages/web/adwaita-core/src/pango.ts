// The `Pango` enums an application reads off `gi://Pango`: what `Gtk.Label:ellipsize` and
// `:wrap-mode` take, and the font weights. The numbers are the typelib's; the two nick lists are
// the ones the label reads.
//
// Reference: pango pango/pango-layout.h (PangoEllipsizeMode, PangoWrapMode), pango/pango-font.h (PangoWeight)
// Copyright (c) GNOME contributors (Pango). LGPLv2.1+.

import { tableOf } from './enum-table.js';
import { LABEL_ELLIPSIZE_MODES, LABEL_WRAP_MODES } from './label.js';

/** `Pango.EllipsizeMode`: `NONE` 0, `START` 1, `MIDDLE` 2, `END` 3. */
export const EllipsizeMode = tableOf(LABEL_ELLIPSIZE_MODES);

/** `Pango.WrapMode`: `WORD` 0, `CHAR` 1, `WORD_CHAR` 2. */
export const WrapMode = tableOf(LABEL_WRAP_MODES);

/** `Pango.Weight`: the CSS font weights. */
export const Weight = Object.freeze({
    THIN: 100,
    ULTRALIGHT: 200,
    LIGHT: 300,
    SEMILIGHT: 350,
    BOOK: 380,
    NORMAL: 400,
    MEDIUM: 500,
    SEMIBOLD: 600,
    BOLD: 700,
    ULTRABOLD: 800,
    HEAVY: 900,
    ULTRAHEAVY: 1000,
} as const);
