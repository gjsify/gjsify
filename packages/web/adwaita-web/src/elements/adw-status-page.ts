// <adw-status-page> — A centered empty/placeholder state: a large symbolic
// icon, a title, a description and an optional action (slotted child).
// Attributes: icon (symbolic name, with or without -symbolic) or icon-name, the GObject
// spelling a projected `.blp` writes; title, description, and the boolean compact.
// Reference: refs/adwaita-web/adwaita-web/scss/_status_page.scss
// Reference: refs/libadwaita/src/stylesheet/widgets/_misc.scss (AdwStatusPage)
// Reference: refs/libadwaita/doc/style-classes.md (Compact Status Page)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.
// Modifications: Implemented as a Web Component for @gjsify/adwaita-web; the
// icon node is <gtk-image>.

import { stringIsNotEmpty } from '@gjsify/adwaita-core';

import { bindEmptySections } from '../empty-sections.js';
import { renderRowText } from '../row-markup.js';
import { bindSlottedChildren } from '../slotted-children.js';
import { type GtkImage, createGtkImage } from './gtk-image.js';
import { WidgetElement } from '../widget-element.js';
import { construct, type ConstructProperties } from '../code/construct.js';

export class AdwStatusPage extends WidgetElement {
    constructor(properties?: ConstructProperties) {
        super();
        construct(this, properties);
    }
    private _iconEl!: GtkImage;
    private _titleEl!: HTMLSpanElement;
    private _descEl!: HTMLSpanElement;
    private _childEl!: HTMLDivElement;
    private _initialized = false;

    static get observedAttributes() {
        return ['icon', 'icon-name', 'title', 'description', 'compact'];
    }

    connectedCallback() {
        if (this._initialized) return;
        this._initialized = true;

        this._iconEl = createGtkImage(null, 'adw-status-page-icon');

        this._titleEl = document.createElement('span');
        this._titleEl.className = 'adw-status-page-title';

        this._descEl = document.createElement('span');
        this._descEl.className = 'adw-status-page-description';

        this._childEl = document.createElement('div');
        this._childEl.className = 'adw-status-page-child';

        // `Adw.StatusPage:child` is a property, so the action a status page offers can be
        // set at any point — a button appended after connect has to land in the child box,
        // not beside it. `src/slotted-children.ts` has the incident. NAMED beside the
        // default for the same reason `adw-toolbar-view.ts` names `content` beside ITS
        // default: an authored `child: …` carries `slot: 'child'`
        // (`shared-tree-builder.ts`'s `refuseUnknownSlots`), a name the bare default claim
        // does not answer to, so the placement was refused sight unseen until this line.
        bindSlottedChildren(this, [{ name: 'child', into: this._childEl }, { into: this._childEl }]).install(
            this._iconEl,
            this._titleEl,
            this._descEl,
            this._childEl,
        );
        // `_render` only ever runs from `attributeChangedCallback`, which an action
        // appended into the child slot after connect does not trigger.
        bindEmptySections(this._childEl);
        this._render();
    }

    attributeChangedCallback() {
        if (this._initialized) this._render();
    }

    private _render() {
        // `.compact` (style-classes.md "Compact Status Page") is keyed off the HOST by
        // `_status_page.scss`, so this door writes the class itself. ADDED, never toggled:
        // `shared-tree-builder.ts` puts a `.blp`'s `styles ["compact"]` on this same class,
        // and a `toggle` would strip it on the first attribute change — `title`, on any page
        // that sets one. Additive, the way `gtk_button_add_css_class` is.
        if (this.hasAttribute('compact')) this.classList.add('compact');

        const icon = this.getAttribute('icon') ?? this.getAttribute('icon-name');
        // The element swaps the mask class and keeps the size class.
        this._iconEl.iconName = icon;
        // `has_image`: `paintable || (icon_name && icon_name[0])` — a name that was GIVEN
        // shows the image whether or not the theme can resolve it, and GTK draws
        // `image-missing` in it. Reading `resolvedIconName` instead hid the slot for every
        // name that is not one CSS token, a branch the C does not have.
        // Reference: refs/libadwaita/src/adw-status-page.c:88 (has_image), bound from
        //   `<binding name="visible">` in adw-status-page.ui:27-31.
        this._iconEl.hidden = !stringIsNotEmpty(icon);

        // `string_is_not_empty` from the core, not a local `.length === 0`: the same
        // closure the NativeScript port binds its labels to, and the reason a title of
        // `'   '` stays VISIBLE — it reads the first byte, it never trims.
        const title = this.getAttribute('title') ?? '';
        this._titleEl.textContent = title;
        this._titleEl.hidden = !stringIsNotEmpty(title);

        const description = this.getAttribute('description') ?? '';
        // The description is markup and the title is not (adw-status-page.ui).
        renderRowText(this._descEl, description, true);
        this._descEl.hidden = !stringIsNotEmpty(description);
    }
}

customElements.define('adw-status-page', AdwStatusPage);
