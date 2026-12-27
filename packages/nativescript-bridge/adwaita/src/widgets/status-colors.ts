// The colours of `.success`, `.warning` and `.error` — text and icons in the standalone colour of a
// status, the same derivation `.accent` gets (`accent-theme.ts`).
//
// libadwaita states only the fills and derives the rest
// (`oklab(from var(--success-bg-color) var(--standalone-color-oklab))`, _misc.scss), so the theme's
// literals are the products. `status-colors.spec.ts` recomputes them from the fills, which is what
// keeps a hand-typed one out.
//
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { adwaitaStandaloneColor } from '@gjsify/adwaita-core';
import { ADWAITA_TOKENS } from '@gjsify/adwaita-core/tokens';

/** The three status style classes, in the order libadwaita's stylesheet lists them. */
export const ADWAITA_NS_STATUS_CLASSES = ['error', 'warning', 'success'] as const;

export type AdwStatusClass = (typeof ADWAITA_NS_STATUS_CLASSES)[number];

export function isAdwStatusClass(name: string): name is AdwStatusClass {
    return (ADWAITA_NS_STATUS_CLASSES as readonly string[]).includes(name);
}

/** The standalone colour of `status`, as text on a page of the given scheme. */
export function adwaitaNsStatusColor(status: AdwStatusClass, dark: boolean): string {
    const fill = ADWAITA_TOKENS[`--${status}-bg-color`];
    return adwaitaStandaloneColor((dark ? fill.dark : undefined) ?? fill.light, dark);
}
