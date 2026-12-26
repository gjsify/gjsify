// GtkSpinner — the spinner GTK had before `Adw.Spinner`, for NativeScript: the same drawing, but
// it stands still until `spinning` is set.
//
// Reference: refs/gtk/gtk/gtkspinner.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { AdwSpinner } from './adw-spinner.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';

export class GtkSpinner extends AdwSpinner {
    static readonly GTypeName: string = 'GtkSpinner';

    constructor(props?: ConstructProps<GtkSpinner>) {
        super();
        this.spinning = false;
        applyConstructProps(this, props);
    }

    /** `gtk_spinner_start`. */
    start(): void {
        this.spinning = true;
    }

    /** `gtk_spinner_stop`. */
    stop(): void {
        this.spinning = false;
    }
}
