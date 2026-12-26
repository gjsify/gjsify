// Pango markup on a TEMPLATE LABEL — a plain `Label` an Adw widget builds inside itself, where
// `Gtk.Label` (`gtk-label.ts`) would be a widget too many. Bold, colours and entities are drawn;
// a link is drawn as one and opens nothing, because the row itself is what a tap is for.

import { labelDisplayText, labelMarkupRender } from '@gjsify/adwaita-core';
import type { Label } from '@nativescript/core';

import { labelMarkupFormattedString, labelMarkupNeedsSpans } from './label-markup.js';

/** Show `text`, read as markup where `useMarkup` says so; a string Pango rejects shows as it is written. */
export function drawTemplateText(label: Label, text: string, useMarkup: boolean): void {
    // Most texts carry none, and a label that never had spans needs none cleared.
    const render = useMarkup && /[<&]/.test(text) ? labelMarkupRender(text, []) : null;
    if (label.formattedText !== null && label.formattedText !== undefined) label.formattedText = null;
    label.text = labelDisplayText(text, useMarkup, false);
    if (render === null || !labelMarkupNeedsSpans(render)) return;
    label.formattedText = labelMarkupFormattedString(render, false, label.style.fontSize, () => undefined);
}
