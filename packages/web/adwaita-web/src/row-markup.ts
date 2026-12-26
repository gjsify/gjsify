// The title and subtitle of a boxed-list row, drawn as GTK draws them: `Adw.PreferencesRow:use-markup`
// is TRUE unless written `false`, and both labels of a row are bound to it. Markup that does not
// parse stays the text it is, as on `<gtk-label>`.
//
// Reference: libadwaita src/adw-preferences-row.c (use-markup), adw-action-row.ui
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { labelMarkupRender, stripMnemonic } from '@gjsify/adwaita-core';

import { LABEL_LINK_ATTRIBUTE, renderLabelMarkup, uriRunsScript } from './label-markup.js';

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
    if (render.links.length === 0 || wired.has(target)) return;
    wired.add(target);
    target.addEventListener('click', (event) => followLink(target, event));
}

const wired = new WeakSet<HTMLElement>();

/**
 * A click on a link of a row title, answered as `<gtk-label>` answers it: a cancelable
 * `activate-link`, then a window of its own. The row under the link is not activated.
 */
function followLink(target: HTMLElement, event: Event): void {
    const anchor = (event.target as Element).closest(`a[${LABEL_LINK_ATTRIBUTE}]`);
    if (anchor === null) return;
    event.preventDefault();
    event.stopPropagation();
    const uri = anchor.getAttribute('href');
    if (uri === null || uriRunsScript(uri)) return;
    const activate = new CustomEvent('activate-link', { bubbles: true, cancelable: true, detail: { uri } });
    if (target.dispatchEvent(activate)) window.open(uri, '_blank', 'noopener');
}
