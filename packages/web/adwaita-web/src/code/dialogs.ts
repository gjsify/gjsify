// `Adw.AlertDialog.choose` for dialogs built in code: present, and hand the response to the
// matching `choose_finish`.
//
// Reference: libadwaita src/adw-alert-dialog.c (adw_alert_dialog_choose)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { AsyncResult, defineVerb, runAsync, type AsyncReadyCallback, type GLibError } from '@gjsify/adwaita-core';

import { AdwAlertDialog } from '../elements/adw-alert-dialog.js';

export function installDialogs(): void {
    defineVerb(
        AdwAlertDialog.prototype,
        'choose',
        function (this: AdwAlertDialog, parent: unknown, cancellable: unknown, callback: AsyncReadyCallback) {
            const answer = () =>
                new Promise<string>((resolve) => {
                    const id = this.connect('response', (_dialog, response: string) => {
                        this.disconnect(id);
                        resolve(response);
                    });
                    this.present(parent);
                });
            runAsync(this, 'choose', cancellable, callback, answer, (error) => error as GLibError);
        },
    );
    defineVerb(AdwAlertDialog.prototype, 'choose_finish', function (this: AdwAlertDialog, result: unknown) {
        return AsyncResult.take(result, this, 'choose') as string;
    });
}
