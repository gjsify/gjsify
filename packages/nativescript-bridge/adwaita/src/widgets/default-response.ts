// What Return does in an entry with `activates-default`: GTK activates the default widget of the
// window. Here only an alert dialog the port draws itself has one, its default response, so the
// entry asks the nearest ancestor that offers it.
//
// Reference: refs/gtk/gtk/gtktext.c (`gtk_text_real_activate`)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

/** The member an ancestor offers its default action under. */
export const ACTIVATE_DEFAULT = '_activateDefault';

/** Runs the default action of the nearest ancestor that has one; false when none has. */
export function activateDefaultOf(view: object): boolean {
    for (let at = (view as { parent?: object | null }).parent; at; at = (at as { parent?: object | null }).parent) {
        const action = (at as { [ACTIVATE_DEFAULT]?: () => void })[ACTIVATE_DEFAULT];
        if (typeof action !== 'function') continue;
        action.call(at);
        return true;
    }
    return false;
}
