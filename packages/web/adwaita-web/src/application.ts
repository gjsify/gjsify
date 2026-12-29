// `Gio.Application`, `Gtk.Application` and `Adw.Application` on the browser (ADR 0098 §§ 1, 3).
//
// The behaviour is the core's (`@gjsify/adwaita-core`); this file is the HOST: when the platform is
// ready (`DOMContentLoaded`), how a window leaves it, and the walk that resolves `app.` / `win.`
// from an element. A web page has no process, so `quit()` removes the windows the application
// added and the tab stays.

import {
    GioApplicationBase,
    withGtkApplication,
    activateWidgetAction as activateIn,
    activateMenuItem,
    defineWindowApplicationMembers,
    dispatchAccelerator,
    menuActionsFor,
    type AdwMenuItem,
    type AdwMenuActions,
    type AdwMenuTree,
    type ApplicationHost,
} from '@gjsify/adwaita-core';
import { IconTheme } from './namespace/gtk-platform.js';
import { webNotifications } from './notification-host.js';
import { routeAccelerators } from './key-routing.js';
import { parentOfElement } from './widget-root.js';

export const webHost: ApplicationHost = {
    name: 'adwaita-web',
    requiresWindow: false,
    start(body) {
        return new Promise<void>((resolve) => {
            const go = (): void => {
                body();
                resolve();
            };
            if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go, { once: true });
            else go();
        });
    },
    detach(window) {
        (window as Element).remove();
    },
    exit() {},
    iconTheme: () => IconTheme.get_for_display(null),
    notifications: webNotifications,
    guardUnload(active) {
        if (active) window.addEventListener('beforeunload', confirmUnload);
        else window.removeEventListener('beforeunload', confirmUnload);
    },
};

/** The only hook a page has on Ctrl+Q, closing the tab and reload; the browser words the prompt. */
function confirmUnload(event: BeforeUnloadEvent): void {
    event.preventDefault();
    event.returnValue = '';
}

/** What a `Gtk.Actionable` does on activation: the action `prefix.name` found from `widget`. */
export function activateWidgetAction(widget: Element, fullName: string, parameter: unknown = null): boolean {
    return activateIn(widget, fullName, parentOfElement, parameter);
}

/** What the items of `tree` read from the actions registered above `el` (ADR 0097 § 3). */
export function menuActionsOfElement(el: Element, tree: AdwMenuTree): AdwMenuActions {
    return menuActionsFor(tree, el, parentOfElement);
}

/** What choosing `item` in a menu owned by `el` does: the action it names fires. */
export function activateElementMenuItem(el: Element, item: AdwMenuItem): boolean {
    return activateMenuItem(item, el, parentOfElement);
}

export class GioApplication extends GioApplicationBase {
    static override host = webHost;
}

export class GtkApplication extends withGtkApplication(GioApplication) {
    // Here and not only in the setter below: `add_window(window)` is the other way in.
    override add_window(window: object): void {
        super.add_window(window);
        routeAccelerators(window as HTMLElement, (event) => dispatchAccelerator(window, event, parentOfElement));
    }

    override remove_window(window: object): void {
        super.remove_window(window);
        routeAccelerators(window as HTMLElement, null);
    }
}

export class AdwApplication extends GtkApplication {}

/**
 * `Gtk.Window:application`, `get_application()` and `set_application()` on a window element class.
 * Setting the property is `add_window`, as on GTK; setting it to `null` is `remove_window`.
 */
export function defineWindowApplication(proto: object): void {
    defineWindowApplicationMembers(proto);
}
