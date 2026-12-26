// What `--app browser` resolves `@gjsify/adwaita-app` to (ADR 0009, amended): the part of the shell
// that is only Adw/Gtk, built with `--app browser --gi-renderer`. Everything else in the root
// entry is GNOME's (argv, gettext catalogues, paths, subprocesses, devtools), and importing one
// of those names here fails the build by name.

export { AdwaitaApp, runAdwaitaApp, runApplication } from './application-browser.js';
export type { AdwaitaAppOptions } from './application.js';

export { confirmDialog, errorDialog } from './dialogs.js';
export type { ConfirmOptions } from './dialogs.js';

export { registerToastOverlay, showToast } from './toast.js';

export { LoadToken, loadIntoStack } from './view-loader.js';
export type { LoadIntoStackOptions } from './view-loader.js';

export { findNavItem, resolveInitialNavIndex } from './nav-model.js';
export type { AboutInfo, AboutLink, ConfirmResponse, NavItem } from './types.js';
