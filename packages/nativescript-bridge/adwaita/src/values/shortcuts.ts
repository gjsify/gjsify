// `Adw.ShortcutsSection` and `Adw.ShortcutsItem` — the contents of an `Adw.ShortcutsDialog`.
//
// NOT VIEWS, as in libadwaita, where neither is a widget: the dialog reads them when a section is
// added. Under `values/`, as `./sidebar.ts` explains.
//
// Reference: refs/libadwaita/src/adw-shortcuts-section.c, adw-shortcuts-item.c
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

/** `Adw.ShortcutsItem`: one shortcut and what it does. */
export class AdwShortcutsItem {
    static readonly GTypeName: string = 'AdwShortcutsItem';

    title: string;
    subtitle: string;
    accelerator: string;

    constructor(props: { title?: string; subtitle?: string; accelerator?: string } = {}) {
        this.title = props.title ?? '';
        this.subtitle = props.subtitle ?? '';
        this.accelerator = props.accelerator ?? '';
    }

    static new(title: string, accelerator: string): AdwShortcutsItem {
        return new AdwShortcutsItem({ title, accelerator });
    }
}

/** `Adw.ShortcutsSection`: a titled list of items. */
export class AdwShortcutsSection {
    static readonly GTypeName: string = 'AdwShortcutsSection';

    title: string | null;
    readonly items: AdwShortcutsItem[] = [];

    constructor(props: { title?: string | null } = {}) {
        this.title = props.title ?? null;
    }

    static new(title: string | null): AdwShortcutsSection {
        return new AdwShortcutsSection({ title });
    }

    /** `adw_shortcuts_section_add`. */
    add(item: AdwShortcutsItem): void {
        this.items.push(item);
    }
}
