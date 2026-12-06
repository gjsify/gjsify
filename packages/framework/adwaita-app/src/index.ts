// @gjsify/adwaita-app — native Adwaita application shell for GJS/GTK apps.
// Composition-first: opt-in wiring for the boilerplate (lifecycle, devtools,
// CSS, nav split view, async view mounting, dialogs/toast/file) — it never
// hides Adw/GTK. Pure named exports; no /register, no globalThis writes.

export { AdwaitaApp, runAdwaitaApp, runApplication } from './application.js';
export type { AdwaitaAppOptions } from './application.js';

// The app's own Adwaita glyphs, so `icon-name` does not depend on the host theme.
// `AdwaitaApp` installs these on `startup` already; these are for an app that builds
// its `Adw.Application` some other way, and for a test that wants the effect on a
// theme object of its own.
export {
    BUNDLED_ICON_COUNT,
    BUNDLED_ICON_RESOURCE_PATH,
    BUNDLED_ICON_THEME_NAME,
    addBundledIconsToTheme,
    installBundledIconTheme,
    registerBundledIconResource,
} from './icon-theme.js';
export type { BundledIconPreference, BundledIconThemeOptions } from './icon-theme.js';

// The build profile (`gjsify build --profile development`): `<id>.Devel`, its own XDG directory
// names, the `devel` class on every toplevel. `AdwaitaApp` applies the id and the class itself.
export {
    appDirName,
    appDirs,
    appVersion,
    isDevelopment,
    markDevelopmentWindows,
    profile,
    profileAppId,
    profileAppName,
} from './profile.js';
export type { Profile, WindowHost, XdgRoots } from './profile.js';

export { createNavShell } from './nav-shell.js';
export type { NavShell, NavShellHeaderFunc, NavShellOptions } from './nav-shell.js';

export { createSwitcherShell } from './switcher-shell.js';
export type { SwitcherPage, SwitcherShell, SwitcherShellOptions } from './switcher-shell.js';

export { LoadToken, loadIntoStack } from './view-loader.js';
export type { LoadIntoStackOptions } from './view-loader.js';

export { LoadingStack } from './loading-stack.js';

// The About dialog an application's own AppStream metainfo describes — on every platform,
// including the one whose libadwaita has no `*_from_appdata` entry point at all
// (gjsify/gjsify#1662). `parseAppdata` is the GI-free half and is useful on its own.
export {
    applyAppdataFields,
    buildAboutDialogFromAppdata,
    createAboutDialog,
    hasAppdataConstructor,
    licenseTypeFor,
} from './about-dialog.js';
export type { AppdataSource, CreateAboutDialogOptions } from './about-dialog.js';

export { appdataLocale, parseAppdata } from './appdata.js';
export type { AppdataFields, ParseAppdataOptions } from './appdata.js';

export { confirmDialog, errorDialog } from './dialogs.js';
export type { ConfirmOptions } from './dialogs.js';

export { registerToastOverlay, showToast } from './toast.js';

export { pickFile, saveFile } from './file-dialog.js';
export type { FileFilterSpec, PickFileOptions } from './file-dialog.js';

export { initLocale } from './locale.js';
export type { InitLocaleOptions, Translator } from './locale.js';

export { ICON_DIR_SEARCH_DEPTH, bundleDirFromUrl, resolveIconDir } from './app-icon-dir.js';
export type { ResolveIconDirOptions } from './app-icon-dir.js';
export { SYSTEM_LOCALE_DIR, resolveLocaleDir, systemLocaleDir } from './locale-dir.js';
export type { ResolveLocaleDirOptions } from './locale-dir.js';
export { LOCALE_ENV_VARS, localeEnvToSet, posixLocale } from './locale-env.js';
export type { LocaleEnvOptions } from './locale-env.js';

// The macOS system accent, for what has no libadwaita to read it (web views, a headless
// companion). Also the GTK-free `@gjsify/adwaita-app/system-accent` subpath.
export {
    APPLE_ACCENT_COLOR_ARGV,
    MACOS_ACCENT_POLL_SECONDS,
    onMacosAccentColorChanged,
    readMacosAccentColor,
} from './system-accent.js';
export type { OnMacosAccentColorChangedOptions, ReadMacosAccentColorOptions } from './system-accent.js';

export { readAppDevHooks } from './dev-hooks.js';
export type { AppDevHooks, ReadAppDevHooksOptions } from './dev-hooks.js';

export { findNavItem, resolveInitialNavIndex } from './nav-model.js';
export type { AboutInfo, AboutLink, ConfirmResponse, NavItem } from './types.js';
