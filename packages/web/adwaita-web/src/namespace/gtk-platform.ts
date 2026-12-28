// The web door's `Gtk.StyleContext`, `Gtk.Settings`, `Gtk.IconTheme`, `Gtk.show_uri` and
// `Gtk.EventControllerKey`: the behaviour is `@gjsify/adwaita-core`'s `gtk-platform.ts`, the browser
// is `../platform-host.ts`.

import {
    createGtkPlatform,
    createLaunchers,
    registerShortcutHost,
    widgetControllerMembers,
} from '@gjsify/adwaita-core';

import { webPlatformHost } from '../platform-host.js';
import { webShortcutHost } from '../widget-activation.js';
import { WidgetElement } from '../widget-element.js';

declare module '../widget-element.js' {
    interface WidgetElement extends ReturnType<typeof widgetControllerMembers> {}
}

// Here and not in `widget-element.ts`, for the reason `./graphene.ts` gives.
Object.assign(WidgetElement.prototype, widgetControllerMembers(webPlatformHost));

registerShortcutHost(webShortcutHost);

const platform = createGtkPlatform(webPlatformHost);

export const CssProvider = platform.CssProvider;
export const StyleContext = platform.StyleContext;
export const Settings = platform.Settings;
export const IconTheme = platform.IconTheme;
export const show_uri = platform.show_uri;

const launchers = createLaunchers(webPlatformHost);

export const UriLauncher = launchers.UriLauncher;
export type UriLauncher = InstanceType<typeof launchers.UriLauncher>;
export const FileLauncher = launchers.FileLauncher;
export type FileLauncher = InstanceType<typeof launchers.FileLauncher>;
