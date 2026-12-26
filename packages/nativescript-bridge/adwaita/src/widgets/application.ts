// `Gio.Application`, `Gtk.Application` and `Adw.Application` on NativeScript (ADR 0098 §§ 1, 3).
//
// The behaviour is the core's (`@gjsify/adwaita-core`); this file is the HOST: how the platform is
// started, which view is the root, and how the application ends. `runAsync` calls
// `Application.run({ create })`, and `create` emits `startup` and `activate` and returns the window
// `activate` added, so a handler that adds none rejects `runAsync` naming this.
//
// A NativeScript app has one root view: `quit()` does not take the window off the screen, it
// finishes the Activity (Android). iOS has no API to end its own process, so there it only resolves.
// Android's own lifecycle (`resume`, `suspend`) stays a `@nativescript/core` event (ADR 0098 § 3).

import { Application, GridLayout, type Observable, type View } from '@nativescript/core';
import {
    GioApplicationBase,
    withGtkApplication,
    defineWindowApplicationMembers,
    dispatchAccelerator,
    type ApplicationHost,
} from '@gjsify/adwaita-core';
import { IconTheme } from '../namespace/gtk-platform.js';
import { nativePlatformHost } from '../platform-host.js';
import { AdwStyleManager } from './style-manager-host.js';

export const nativeScriptHost: ApplicationHost = {
    name: 'adwaita-nativescript',
    requiresWindow: true,
    // `vfunc_startup` adds `<resource-base-path>/icons/` to it (ADR 0116 § 4).
    iconTheme: () => IconTheme.get_for_display(null),
    start(body) {
        return new Promise<void>((resolve) => {
            Application.run({
                create() {
                    const window = body() as View | null;
                    resolve();
                    // A failed `activate` has no window; the platform still needs a root until `runAsync`
                    // rejects and `exit` ends the Activity.
                    return window ?? new GridLayout();
                },
            });
        });
    },
    detach() {},
    exit() {
        Application.android?.foregroundActivity?.finish?.();
    },
};

export class GioApplication extends GioApplicationBase {
    static override host = nativeScriptHost;
}

export class GtkApplication extends withGtkApplication(GioApplication) {
    static readonly GTypeName: string = 'GtkApplication';
}

export class AdwApplication extends GtkApplication {
    static readonly GTypeName: string = 'AdwApplication';

    /** `adw_init` makes the style manager, so an app that never names it still follows the system's scheme. */
    override vfunc_startup(): void {
        super.vfunc_startup();
        AdwStyleManager.get_default();
    }
}

export const NOTIFY_APPLICATION = 'notify::application';

type WindowApplication = { add_window(window: object): void; remove_window(window: object): void };

const ACCEL_LISTENERS = new WeakMap<object, () => void>();
const parentOf = (node: object): object | null | undefined => (node as { parent?: object | null }).parent;

/**
 * Hardware keys of a window of an application run its accelerators. `listenPlatformKeys` delivers
 * them on Android; on iOS it is a stub, so no accelerator fires there.
 */
function followAccelerators(window: object, application: WindowApplication | null): void {
    ACCEL_LISTENERS.get(window)?.();
    ACCEL_LISTENERS.delete(window);
    if (application === null) return;
    ACCEL_LISTENERS.set(
        window,
        nativePlatformHost.listenKeys(window, (event) => dispatchAccelerator(window, event, parentOf)),
    );
}

/**
 * `Gtk.Window:application`, `get_application()` and `set_application()` on a window class.
 * Setting the property is `add_window`, as on GTK; setting it to `null` is `remove_window`.
 */
export function defineWindowApplication(proto: object): void {
    defineWindowApplicationMembers(proto, (window, application) => {
        followAccelerators(window, application);
        (window as Observable).notify({
            eventName: NOTIFY_APPLICATION,
            object: window as Observable,
            value: application,
        });
    });
}
