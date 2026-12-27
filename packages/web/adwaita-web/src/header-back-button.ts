// The back button a header bar grows on a page that lies on top of another one.
//
// `AdwHeaderBar` asks its navigation page whether there is something below it and shows an
// `AdwBackButton` when there is. The page can lie in an `AdwNavigationView` or, collapsed, in an
// `AdwNavigationSplitView`: libadwaita gives the split view a real navigation view then, so both
// containers owe the page the same button.
//
// Reference: refs/libadwaita/src/adw-back-button.c, refs/libadwaita/src/adw-header-bar.c
// Reference: refs/libadwaita/src/adw-navigation-split-view.c (update_collapsed)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.
// Modifications: Implemented for @gjsify/adwaita-web.

/** The back buttons of one container, at most one for each of its pages. */
export class HeaderBackButtons {
    private readonly _buttons = new WeakMap<Element, HTMLElement>();

    /** Show the button on `page`. The tooltip names the page it leads to, so it may change later. */
    show(page: Element, tooltip: string, onClick: () => void): void {
        const existing = this._buttons.get(page);
        if (existing) {
            existing.setAttribute('tooltip', tooltip);
            return;
        }
        const headerBar = page.querySelector('adw-header-bar') as { startSection?: HTMLElement | null } | null;
        const start = headerBar?.startSection ?? null;
        if (!start) return;

        const back = document.createElement('gtk-button');
        back.classList.add('adw-navigation-back-button');
        back.setAttribute('icon', 'go-previous');
        back.setAttribute('flat', '');
        back.setAttribute('tooltip', tooltip);
        back.addEventListener('click', onClick);
        start.insertBefore(back, start.firstChild);
        this._buttons.set(page, back);
    }

    /** Take the button off `page`, if it has one. */
    hide(page: Element): void {
        this._buttons.get(page)?.remove();
        this._buttons.delete(page);
    }
}
