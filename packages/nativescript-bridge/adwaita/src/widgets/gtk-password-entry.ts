// GtkPasswordEntry — an entry whose text is hidden, for NativeScript.
//
// The same field as `Gtk.Entry` with the platform's `secure` input: the text is masked, kept out
// of the keyboard's suggestions, and never offered for autocorrection. `show-peek-icon` puts the
// eye at the end that shows the text while it is on.
//
// Reference: refs/gtk/gtk/gtkpasswordentry.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { GridLayout, ItemSpec } from '@nativescript/core';

import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { GtkEntry } from './gtk-entry.js';
import { GtkImage } from './gtk-image.js';
import { xmlBoolean } from './xml-values.js';

export class GtkPasswordEntry extends GtkEntry {
    static readonly GTypeName: string = 'GtkPasswordEntry';

    private _showPeekIcon = false;
    private _peek: GtkImage | null = null;

    constructor(props?: ConstructProps<GtkPasswordEntry>) {
        super();
        this._field.secure = true;
        this._field.autocorrect = false;
        applyConstructProps(this, props);
    }

    /** `Gtk.PasswordEntry:show-peek-icon` — an eye that shows the text. Defaults to `false`. */
    get showPeekIcon(): boolean {
        return this._showPeekIcon;
    }

    set showPeekIcon(value: boolean | string) {
        this._showPeekIcon = xmlBoolean(value, this._showPeekIcon);
        if (this._showPeekIcon && this._peek === null) this._addPeek();
        if (this._peek !== null) this._peek.visibility = this._showPeekIcon ? 'visible' : 'collapse';
        if (!this._showPeekIcon) this._reveal(false);
    }

    private _addPeek(): void {
        const peek = new GtkImage({ iconName: 'view-reveal-symbolic' });
        peek.verticalAlignment = 'middle';
        peek.accessibilityRole = 'button';
        peek.addEventListener('tap', () => this._reveal(this._field.secure));
        this.addColumn(new ItemSpec(1, 'auto'));
        GridLayout.setColumn(peek, 1);
        this.addChild(peek);
        this._peek = peek;
    }

    private _reveal(shown: boolean): void {
        this._field.secure = !shown;
        if (this._peek !== null) this._peek.iconName = shown ? 'view-conceal-symbolic' : 'view-reveal-symbolic';
    }
}
