// AdwShortcutsDialog — the list of an application's keyboard shortcuts, for NativeScript.
//
// A section is a preferences group and an item a row with its keycaps at the end, in a dialog
// that scrolls. libadwaita's search is not here.
//
// Reference: refs/libadwaita/src/adw-shortcuts-dialog.c
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import type { AdwShortcutsSection } from '../values/shortcuts.js';
import { AdwActionRow } from './adw-action-row.js';
import { AdwDialog } from './adw-dialog.js';
import { AdwHeaderBar } from './adw-header-bar.js';
import { AdwPreferencesGroup } from './adw-preferences-group.js';
import { AdwPreferencesPage } from './adw-preferences-page.js';
import { AdwShortcutLabel } from './adw-shortcut-label.js';
import { AdwToolbarView } from './adw-toolbar-view.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';

export class AdwShortcutsDialog extends AdwDialog {
    static readonly GTypeName: string = 'AdwShortcutsDialog';

    private readonly _page = new AdwPreferencesPage();

    constructor(props?: ConstructProps<AdwShortcutsDialog>) {
        super();
        const view = new AdwToolbarView();
        view.add_top_bar(new AdwHeaderBar());
        view.set_content(this._page);
        this.child = view;
        this.contentWidth = 500;
        this.contentHeight = 600;
        applyConstructProps(this, props);
    }

    /** `adw_shortcuts_dialog_add`. */
    add(section: AdwShortcutsSection): void {
        const group = new AdwPreferencesGroup({ title: section.title ?? '' });
        for (const item of section.items) {
            const row = new AdwActionRow({ title: item.title, subtitle: item.subtitle });
            row.add_suffix(new AdwShortcutLabel({ accelerator: item.accelerator }));
            group.add(row);
        }
        this._page.add(group);
    }
}
