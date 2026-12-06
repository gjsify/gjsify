// The build profile an app was made for — `default` or `development` — and what derives from it,
// the way GNOME's Meson `-Dprofile=development` makes `org.gnome.Epiphany.Devel`.
//
// The CLI sets the defines (`gjsify build --profile development`, `gjsify ship --profile
// development`); an app keeps only its normal id. Pure and free of platform imports, so Node
// tests it. Import it from `@gjsify/adwaita-app/profile`, which pulls in no `gi://` (the barrel
// does), so app-core and platform-free store packages share it instead of mirroring it. The one
// GTK step (the `devel` class) takes the application as a parameter.

declare const __GJSIFY_PROFILE__: string | undefined;
declare const __GJSIFY_APP_VERSION__: string | undefined;

export type Profile = 'default' | 'development';

const DEVEL_ID_SUFFIX = '.Devel';
const DEVEL_NAME_SUFFIX = ' (Dev)';

/** The profile this build was made for. A plain `tsc` or test run has no define: `default`. */
export const profile: Profile =
    typeof __GJSIFY_PROFILE__ !== 'undefined' && __GJSIFY_PROFILE__ === 'development' ? 'development' : 'default';

/** Whether this is the development build. */
export const isDevelopment: boolean = profile === 'development';

/** The version the CLI derived: the package version, with git describe under the development profile. */
export const appVersion: string | undefined =
    typeof __GJSIFY_APP_VERSION__ === 'undefined' ? undefined : __GJSIFY_APP_VERSION__;

/** `id` as this profile spells it: `<id>.Devel` for development, `id` itself otherwise. Idempotent. */
export function profileAppId(id: string, forProfile: Profile = profile): string {
    return forProfile === 'development' && !id.endsWith(DEVEL_ID_SUFFIX) ? `${id}${DEVEL_ID_SUFFIX}` : id;
}

/** `name` as this profile spells it: `<name> (Dev)` for development, `name` itself otherwise. Idempotent. */
export function profileAppName(name: string, forProfile: Profile = profile): string {
    return forProfile === 'development' && !name.endsWith(DEVEL_NAME_SUFFIX) ? `${name}${DEVEL_NAME_SUFFIX}` : name;
}

/**
 * The directory name an app id owns under XDG config, data and cache:
 * `eu.jumplink.Lotsman` → `lotsman`, `eu.jumplink.Lotsman.Devel` → `lotsman-devel`. A dev build
 * never reads or writes the real data, as Flatpak would separate them.
 */
export function appDirName(id: string): string {
    const parts = id.split('.').filter((part) => part !== '');
    const devel = parts[parts.length - 1] === 'Devel' && parts.length > 1;
    const base = (devel ? parts[parts.length - 2] : parts[parts.length - 1]) ?? id;
    return `${base.toLowerCase()}${devel ? '-devel' : ''}`;
}

/** The three XDG roots {@link appDirs} joins the name onto. */
export interface XdgRoots {
    config: string;
    data: string;
    cache: string;
}

/** `<root>/<appDirName(id)>` for config, data and cache, from the host's XDG roots. */
export function appDirs(id: string, roots: XdgRoots): XdgRoots {
    const name = appDirName(id);
    return { config: `${roots.config}/${name}`, data: `${roots.data}/${name}`, cache: `${roots.cache}/${name}` };
}

/** What {@link markDevelopmentWindows} needs of a `Gtk.Application`. */
export interface WindowHost {
    get_windows(): { add_css_class(name: string): void }[];
    connect(
        signal: 'window-added',
        handler: (app: unknown, window: { add_css_class(name: string): void }) => void,
    ): number;
}

/**
 * Add the `devel` class to every toplevel, present and future, when the profile is development,
 * so libadwaita draws the striped header bar. A no-op otherwise.
 */
export function markDevelopmentWindows(app: WindowHost, forProfile: Profile = profile): void {
    if (forProfile !== 'development') return;
    for (const window of app.get_windows()) window.add_css_class('devel');
    app.connect('window-added', (_app, window) => window.add_css_class('devel'));
}
