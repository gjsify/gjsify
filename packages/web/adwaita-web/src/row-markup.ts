// The title and subtitle of a boxed-list row, drawn as GTK draws them: `Adw.PreferencesRow:use-markup`
// is TRUE unless written `false`, and both labels of a row are bound to it. Markup that does not
// parse stays the text it is, as on `<gtk-label>`.
//
// Reference: libadwaita src/adw-preferences-row.c (use-markup), adw-action-row.ui
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { labelMarkupRender, stripMnemonic } from '@gjsify/adwaita-core';

import { labelMarkupAnchors, renderLabelMarkup } from './label-markup.js';

/** `Adw.PreferencesRow:use-markup` of `row`. */
export const rowUsesMarkup = (row: Element): boolean => row.getAttribute('use-markup') !== 'false';

export function renderRowText(
    target: HTMLElement,
    text: string,
    useMarkup: boolean,
    useUnderline: boolean = false,
): void {
    // Text with neither a tag nor an entity has nothing to parse.
    const render = useMarkup && /[<&]/.test(text) ? labelMarkupRender(text) : null;
    if (render === null) {
        target.textContent = useUnderline ? stripMnemonic(text) : text;
        return;
    }
    renderLabelMarkup(target, render, useUnderline);
    // GTK hands a link to the desktop and leaves the window standing.
    for (const anchor of labelMarkupAnchors(target)) {
        anchor.target = '_blank';
        anchor.rel = 'noopener';
    }
}
