// The colour a `Gtk.Image`'s style classes give its symbolic icon — the pure half of
// `GtkImage.styleClasses`.
//
// WHY A COLOUR FUNCTION AND NOT A STYLESHEET RULE. libadwaita colours a symbolic icon through
// the CSS `color` of its `image` node; here the icon is a `Bitmap` already rasterised in its
// fill colour, and NativeScript drops a CSS value for any property the widget set as a LOCAL
// one (the reason `status/nativescript-theme-classes.json` reviews `adw-icon` as inert for
// `color`). So a colour utility class can only reach an icon by being RESOLVED into the colour
// the bitmap is drawn in, and resolved again whenever the scheme or the accent moves — which is
// what `GtkImage` does with the answer below.
//
// THE CLASS ITSELF STAYS ON `className` regardless, so the rules that CAN reach an icon
// (`opacity` from `.dim-label` and `.dimmed`, margin, background) apply through the stylesheet
// like on every other widget; only colour needs this.
//
// INHERITED, AS `color` IS. `row.warning` colours the icon in front of its title, so the classes of
// the widgets around the icon count too, the nearest one first.
//
// STANDALONE, NOT FILL: `.accent` is `--accent-color`, the derived text-on-surface colour
// (`min(l, 0.5)` on a light page, `max(l, 0.85)` on a dark one), not `--accent-bg-color` — see
// `accent-theme.ts` for the roles.
//
// Free of `@nativescript/core` value imports so a spec can exercise the shipping function.
//
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import type { AdwAccentColorName, AdwColorScheme } from '@gjsify/adwaita-core';
import { adwaitaNsAccentColor } from './accent-theme.js';
import { adwaitaNsStatusColor, isAdwStatusClass } from './status-colors.js';

/** The style class that paints an icon in the standalone accent colour. */
export const IMAGE_ACCENT_CLASS = 'accent';

/**
 * The fill the style classes ask for, or `null` when none of them names a colour (the icon then
 * follows the colour scheme's default fill).
 */
export function imageClassColor(
    classes: readonly string[],
    accent: AdwAccentColorName,
    scheme: AdwColorScheme,
): string | null {
    const status = classes.find(isAdwStatusClass);
    if (status !== undefined) return adwaitaNsStatusColor(status, scheme === 'dark');
    if (!classes.includes(IMAGE_ACCENT_CLASS)) return null;
    return adwaitaNsAccentColor(accent, scheme === 'dark' ? 'standalone-dark' : 'shade');
}

/** `row.button.suggested-action` is `--accent-fg-color`, `.destructive-action` the destructive text. */
function buttonRowColor(classes: readonly string[], scheme: AdwColorScheme): string | null {
    if (!classes.includes('adw-button-row')) return null;
    if (classes.includes('suggested-action')) return '#ffffff';
    return classes.includes('destructive-action') ? adwaitaNsStatusColor('error', scheme === 'dark') : null;
}

/** What {@link inheritedImageColor} reads of a view. */
interface StyledView {
    readonly className?: string;
    readonly parent?: unknown;
}

/** The fill the nearest widget around the icon names, or `null` when none of them does. */
export function inheritedImageColor(
    parent: unknown,
    accent: AdwAccentColorName,
    scheme: AdwColorScheme,
): string | null {
    for (let view = parent as StyledView | null | undefined; view; view = view.parent as StyledView | undefined) {
        const classes = (view.className ?? '').split(/\s+/);
        const color = buttonRowColor(classes, scheme) ?? imageClassColor(classes, accent, scheme);
        if (color !== null) return color;
    }
    return null;
}
