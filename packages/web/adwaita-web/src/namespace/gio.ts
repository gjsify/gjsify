// The GIO half of `@gjsify/adwaita-web`'s vocabulary — `Gio.MenuModel` and its subclasses.
// `export * as Gio from './namespace/gio.js'` in `src/index.ts` makes it the namespace,
// the same module shape `./adw.ts` and `./gtk.ts` take and for the same reason (one list
// carrying the value AND the type meaning — see the header of `./adw.ts`).
//
// RE-EXPORTED, NOT DEFINED. This package used to carry its own copy of the classes and
// said so; they hold no DOM, so they now live in `@gjsify/adwaita-core` beside the
// portable model they build. This barrel is the port's DOOR onto them, and
// `gio-menu.spec.ts` drives the whole suite through it.
//
// WHY THIS BARREL IS SHORT, AND WILL STAY SHORT. The other two hold ELEMENTS, and
// `check-vocabulary-alignment.mjs` derives their members from the elements this package
// defines. GIO defines none: what lands here is the handful of GObject types an Adwaita
// author CONSTRUCTS while building a tree — today the menu a `menuModel` property takes.
// `Gio.Settings` is here (ADR 0099, the `localStorage` door); the rest of the library is NOT
// this package's business; a namespace that grows past what the elements consume is a second,
// unheld vocabulary.
//
// THE ONE OTHER EXCEPTION IS ADR 0100: the `Gio.File` a `Gtk.FileDialog` hands back, with the
// `ListStore` its `filters` take, the streams `replace_async` opens, `FileCreateFlags`,
// `IOErrorEnum` and `_promisify`. The subset lives in `@gjsify/adwaita-core`
// (`file-chooser.ts`), which refuses everything past it by name; `../file-chooser-host.ts`
// is the browser's driver behind it.

import '../file-chooser-host.js';

import { createAppInfo } from '@gjsify/adwaita-core';

import { webPlatformHost } from '../platform-host.js';

// ADR 0128: `Gio.MenuModel` is an abstract CLASS, so the whole menu hierarchy is here and
// `menu instanceof Gio.MenuModel` answers the same on both runtimes. The two iterators come
// with it because `iterate_item_attributes` / `iterate_item_links` return them by name.
export {
    GioMenu as Menu,
    GioMenuItem as MenuItem,
    GioMenuModel as MenuModel,
    GioMenuAttributeIter as MenuAttributeIter,
    GioMenuLinkIter as MenuLinkIter,
    MENU_ATTRIBUTE_ACTION,
    MENU_ATTRIBUTE_ACTION_NAMESPACE,
    MENU_ATTRIBUTE_ICON,
    MENU_ATTRIBUTE_LABEL,
    MENU_ATTRIBUTE_TARGET,
    MENU_EXPORTER_MAX_SECTION_SIZE,
    MENU_LINK_SECTION,
    MENU_LINK_SUBMENU,
} from '@gjsify/adwaita-core';
// ADR 0122 § 2: the interface a `Gtk.StringList` implements and an `Implements: [Gio.ListModel]`
// names. It is a token, not a class — the whole of the subset's interface support.
export { ListModel } from '@gjsify/adwaita-core';
export {
    GioFile as File,
    GioListStore as ListStore,
    GioOutputStream as OutputStream,
    GioFileOutputStream as FileOutputStream,
    FileCreateFlags,
    IOErrorEnum,
    promisify as _promisify,
} from '@gjsify/adwaita-core';
// `Gio.Notification` over the browser's Notification API (ADR 0098 § 4): `../notification-host.ts`.
export { GioNotification as Notification, NotificationPriority } from '@gjsify/adwaita-core';
export { SimpleAction, SimpleActionGroup, ApplicationFlags } from '@gjsify/adwaita-core';
export {
    GioResource as Resource,
    ResourceError,
    ResourceLookupFlags,
    resources_enumerate_children,
    resources_get_info,
    resources_lookup_data,
    resources_register,
    resources_unregister,
} from '@gjsify/adwaita-core';
export { GioApplication as Application } from '../application.js';
export { Settings } from '@gjsify/app-settings/browser';

// `Gio.AppInfo.launch_default_for_uri` over the host `Gtk.show_uri` uses (ADR 0101): the core's
// `gio-app-info.ts`.
export const AppInfo = createAppInfo(webPlatformHost);
