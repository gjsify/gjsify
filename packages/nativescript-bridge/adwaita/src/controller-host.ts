// Where `Gtk.Widget.add_controller` finds the platform. The host itself (`platform-host.ts`) imports
// `@nativescript/core`, and `widget-layout.ts` may not: the pure suites load it. The host puts itself
// here when its module runs, which the Gtk namespace sees to — and a controller comes from there.

import { widgetControllerMembers, type PlatformHost } from '@gjsify/adwaita-core';

let members: ReturnType<typeof widgetControllerMembers> | null = null;

export function provideControllerHost(host: PlatformHost): void {
    members = widgetControllerMembers(host);
}

export function controllerMembers(): ReturnType<typeof widgetControllerMembers> {
    if (members === null)
        throw new Error('add_controller: the Gtk namespace of @gjsify/adwaita-nativescript is not loaded.');
    return members;
}
