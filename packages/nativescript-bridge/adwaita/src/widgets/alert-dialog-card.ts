// The alert dialog the port draws itself, for the one thing the platform's cannot hold: an
// `extra-child`. Heading, body, the child and a button per response, in an `Adw.Dialog`.
//
// Reference: refs/libadwaita/src/adw-alert-dialog.ui
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import type { View } from '@nativescript/core';

import type { AdwAlertDialog } from './adw-alert-dialog.js';
import { ADW_DIALOG_CLOSED, AdwDialog } from './adw-dialog.js';
import { GtkBox } from './gtk-box.js';
import { ACTIVATE_DEFAULT } from './default-response.js';
import { GtkButton } from './gtk-button.js';
import { GtkLabel } from './gtk-label.js';

const APPEARANCE_CLASSES: Readonly<Record<string, string>> = {
    suggested: 'suggested-action',
    destructive: 'destructive-action',
};

function text(label: string, styleClass: string): GtkLabel {
    const view = new GtkLabel({ label, wrap: true });
    view.add_css_class(styleClass);
    return view;
}

export class AlertDialogCard {
    private readonly _dialog = new AdwDialog();
    private readonly _content = new GtkBox();
    private readonly _buttons = new Map<string, GtkButton>();
    private _resolve: ((response: string) => void) | null = null;

    constructor(
        private readonly _alert: AdwAlertDialog,
        private readonly _extraChild: View,
    ) {
        const content = this._content;
        content.orientation = 'vertical';
        content.spacing = 12;
        content.marginTop = content.marginBottom = 24;
        content.marginStart = content.marginEnd = 24;
        if (_alert.heading !== '') content.append(text(_alert.heading, 'title-2'));
        if (_alert.body !== '') content.append(text(_alert.body, 'body'));
        content.append(_extraChild);
        for (const { id, label, appearance, enabled } of _alert.responses) {
            const button = new GtkButton({ label });
            const styleClass = APPEARANCE_CLASSES[appearance];
            if (styleClass !== undefined) button.add_css_class(styleClass);
            button.sensitive = enabled;
            button.connect('clicked', () => this.respond(id));
            content.append(button);
            this._buttons.set(id, button);
        }
        Object.assign(content, { [ACTIVATE_DEFAULT]: () => this._respondDefault() });
        this._dialog.child = content;
        this._dialog.addEventListener(ADW_DIALOG_CLOSED, () => this._settle(this._alert.closeResponse));
    }

    /** Show the card in the window of `parent`; answers the id of the response. */
    ask(parent: View | null): Promise<string> {
        return new Promise((resolve) => {
            this._resolve = resolve;
            this._dialog.present(parent);
        });
    }

    /** `adw_alert_dialog_set_response_enabled` while the card is on screen. */
    setEnabled(response: string, enabled: boolean): void {
        const button = this._buttons.get(response);
        if (button !== undefined) button.sensitive = enabled;
    }

    /** Return in an entry with `activates-default`; a disabled response is not given. */
    private _respondDefault(): void {
        const id = this._alert.defaultResponse;
        if (id !== null && this._buttons.get(id)?.sensitive === true) this.respond(id);
    }

    /** Close the card with `response` as the answer. */
    respond(response: string): void {
        this._settle(response);
        this._dialog.force_close();
    }

    private _settle(response: string): void {
        const resolve = this._resolve;
        this._resolve = null;
        if (resolve === null) return;
        // The caller owns the extra child and may present the same dialog again.
        this._content.remove(this._extraChild);
        resolve(response);
    }
}
