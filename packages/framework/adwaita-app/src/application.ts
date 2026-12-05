// @gjsify/adwaita-app — the configured Adw.Application base + runAdwaitaApp().
// Wires the boilerplate every native Adwaita app repeats: the runAsync
// lifecycle (NOT sync run() — a synchronous view load hangs its spinner under
// run(), because GJS does not flush the promise-job queue), a startup CSS
// bootstrap, the startup ICON bootstrap beside it, the opt-in @gjsify/devtools
// control plane, get-or-create window on activate, and the standard app.quit
// (<primary>q) + app.about actions.

import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio?version=2.0';
import GLib from 'gi://GLib?version=2.0';
import GObject from 'gi://GObject?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
// The bare `system` built-in, not `imports.system`/`ARGV` (ARGV IS
// `system.programArgs` on gjs) — resolves on gjs AND the `--app node` reverse
// bridge (AGENTS.md § The legacy imports.* object is NOT an API).
import system from 'system';
import { type InstallDevtoolsOptions, installDevtools } from '@gjsify/devtools';
import { type CreateAboutDialogOptions, applyAboutLinks, createAboutDialog } from './about-dialog.js';
import { addAppIconDir } from './app-icon.js';
import { installDockReopen } from './dock-reopen.js';
import { launchArgv } from './launch-argv.js';
import { type BundledIconThemeOptions, installBundledIconTheme } from './icon-theme.js';
import { markDevelopmentWindows, profileAppId } from './profile.js';
import type { AboutInfo } from './types.js';

/** Options for {@link AdwaitaApp} / {@link runAdwaitaApp}. */
export interface AdwaitaAppOptions {
    /** GApplication id, e.g. `org.example.App`. */
    applicationId: string;
    /** GApplication flags. Default `Gio.ApplicationFlags.DEFAULT_FLAGS`. */
    flags?: Gio.ApplicationFlags;
    /** Build the main window on first `activate`. Called once. */
    createWindow: (app: Adw.Application) => Gtk.Window;
    /** CSS string applied display-wide on `startup` (via `Gtk.CssProvider`). */
    css?: string;
    /**
     * The app's own Adwaita icon glyphs, registered on `startup` so `icon-name`
     * resolves without depending on the host having the Adwaita theme installed.
     *
     * ON BY DEFAULT, because the guarantee is the point: before this existed, a
     * gjsify app on a host with a different icon set drew a different glyph — or
     * the broken-image paintable — under every documented name, and nothing
     * noticed. The default is `'fallback'`: the host's theme still wins where it
     * HAS the name, and the bundle fills every hole.
     *
     * `false` (or `{ prefer: 'host' }`) is the documented way out for an app that
     * deliberately wants only the host theme; `{ prefer: 'bundled' }` makes the
     * shipped set authoritative. See {@link BundledIconThemeOptions}.
     */
    bundledIcons?: boolean | BundledIconThemeOptions;
    /**
     * The app's own icon theme root (`<app>/data/icons`, holding `hicolor/...`). Added to
     * the icon theme on `startup` when the theme cannot already find the app icon, which is
     * the case for an app run straight from its build tree.
     *
     * Omitted: `GJSIFY_ICON_DIR`, then an upward search from the bundle for `data/icons`.
     * A packaged install needs none of this, its launcher exports `XDG_DATA_DIRS`.
     */
    iconDir?: string;
    /** When set, wires an `app.about` action opening an `Adw.AboutDialog`. */
    about?: AboutInfo;
    /**
     * Build the `app.about` dialog from the application's AppStream metainfo instead of from
     * literal fields. Wins over {@link AdwaitaAppOptions.about} when both are given.
     *
     * Prefer it: the metainfo is already written, already translated and already installed, so
     * restating its name, developer, licence and urls in `about` is a second copy that drifts
     * — and the drift is invisible until somebody opens the dialog. See
     * {@link CreateAboutDialogOptions}; it works where `Adw.AboutDialog.new_from_appdata()`
     * does not exist.
     */
    aboutAppdata?: CreateAboutDialogOptions;
    /** Wire `app.quit` (`<primary>q`). Default `true`. */
    quitAction?: boolean;
    /**
     * Devtools control plane: `true` force-enables, an object passes
     * {@link InstallDevtoolsOptions} through, omitted leaves it gated on the
     * `GJSIFY_DEVTOOLS` env var (safe in production either way).
     */
    devtools?: boolean | InstallDevtoolsOptions;
    /**
     * The argv handed to GApplication. Default: the program name plus the process's own
     * arguments. An app started from a CLI subcommand (`tool gui`) passes `[programName]`:
     * GApplication takes every other non-option argument for a file to open and refuses it
     * unless the app has `HANDLES_OPEN`.
     */
    argv?: string[];
    /** Extra work on `startup`, after icons + CSS + devtools are wired. */
    onStartup?: (app: Adw.Application) => void;
}

/**
 * A ready-to-run `Adw.Application` configured from {@link AdwaitaAppOptions}.
 * Prefer {@link runAdwaitaApp} unless you need the instance.
 */
export class AdwaitaApp extends Adw.Application {
    private readonly _options: AdwaitaAppOptions;
    private _window: Gtk.Window | null = null;

    static {
        GObject.registerClass({ GTypeName: 'GjsifyAdwaitaApp' }, AdwaitaApp);
    }

    constructor(options: AdwaitaAppOptions) {
        // Under the development profile the app is its own `<id>.Devel`, so it runs beside the installed one.
        const applicationId = profileAppId(options.applicationId);
        super({
            application_id: applicationId,
            flags: options.flags ?? Gio.ApplicationFlags.DEFAULT_FLAGS,
        });
        this._options = { ...options, applicationId };
        this._initActions();
        this.connect('startup', () => this._onStartup());
        this.connect('activate', () => this._onActivate());
    }

    private _initActions(): void {
        if (this._options.quitAction !== false) {
            const quit = new Gio.SimpleAction({ name: 'quit' });
            quit.connect('activate', () => this.quit());
            this.add_action(quit);
            this.set_accels_for_action('app.quit', ['<primary>q']);
        }
        if (this._options.about || this._options.aboutAppdata) {
            const about = new Gio.SimpleAction({ name: 'about' });
            about.connect('activate', () => this._showAbout());
            this.add_action(about);
        }
    }

    private _onStartup(): void {
        // Icons BEFORE CSS and before any widget exists: `Gtk.IconTheme` caches a
        // lookup, so a resource path added after something has already asked for a
        // name leaves that widget on whatever answered first.
        this._installBundledIcons();
        this._installAppIcon();
        if (this._options.css) this._loadCss(this._options.css);
        this._installDevtools();
        markDevelopmentWindows(this);
        installDockReopen();
        this._options.onStartup?.(this);
    }

    private _installBundledIcons(): void {
        const icons = this._options.bundledIcons;
        if (icons === false) return;
        installBundledIconTheme(typeof icons === 'object' ? icons : {});
    }

    // An app run from its build tree has no launcher, so nothing exported `XDG_DATA_DIRS` and
    // GTK never sees `data/icons/hicolor/...`: the About dialog drew an empty square. A packaged
    // install already resolves the icon, and `addAppIconDir` leaves it alone.
    private _installAppIcon(): void {
        const display = Gdk.Display.get_default();
        if (!display) return;
        addAppIconDir(
            Gtk.IconTheme.get_for_display(display),
            this._options.about?.applicationIcon ?? this._options.applicationId,
            { iconDir: this._options.iconDir },
        );
    }

    private _loadCss(css: string): void {
        const display = Gdk.Display.get_default();
        if (!display) {
            console.error('@gjsify/adwaita-app: no default display; CSS not applied');
            return;
        }
        const provider = new Gtk.CssProvider();
        provider.load_from_string(css);
        Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
    }

    private _installDevtools(): void {
        const devtools = this._options.devtools;
        if (devtools === false) return;
        // Object → pass through; `true` → force-enable; omitted → env-gated no-op.
        const opts: InstallDevtoolsOptions =
            typeof devtools === 'object' ? devtools : { enabled: devtools || undefined };
        installDevtools(this, opts);
    }

    private _onActivate(): void {
        if (!this._window) this._window = this._options.createWindow(this);
        this._window.present();
    }

    private _showAbout(): void {
        const appdata = this._options.aboutAppdata;
        if (appdata) {
            createAboutDialog(appdata).present(this.get_active_window());
            return;
        }
        const info = this._options.about;
        if (!info) return;
        const dialog = new Adw.AboutDialog({
            application_name: info.applicationName,
            application_icon: info.applicationIcon ?? this._options.applicationId,
        });
        if (info.version) dialog.version = info.version;
        if (info.developerName) dialog.developer_name = info.developerName;
        if (info.website) dialog.website = info.website;
        if (info.issueUrl) dialog.issue_url = info.issueUrl;
        if (info.license) dialog.license = info.license;
        if (info.comments) dialog.comments = info.comments;
        if (info.copyright) dialog.copyright = info.copyright;
        if (info.developers?.length) dialog.set_developers(info.developers);
        applyAboutLinks(dialog, info.links);
        dialog.present(this.get_active_window());
    }
}

/**
 * Construct and run an {@link AdwaitaApp}, resolving with its exit code when the
 * last window closes. The whole per-project launcher collapses to:
 *
 * ```ts
 * import { runAdwaitaApp } from '@gjsify/adwaita-app';
 * await runAdwaitaApp({
 *     applicationId: 'org.example.App',
 *     createWindow: (app) => new MyWindow(app),
 * });
 * ```
 */
export async function runAdwaitaApp(options: AdwaitaAppOptions): Promise<number> {
    return runApplication(
        new AdwaitaApp(options),
        launchArgv(options.argv, system.programInvocationName, system.programArgs),
    );
}

/**
 * `runAsync` arms GJS's main-loop hook, which fires once the script's main loop has ENDED.
 * Inside a loop that is already running (a CLI that iterates its own `GLib.MainLoop` and
 * starts the GUI from a subcommand) the hook never fires: `register()` has emitted `startup`,
 * nothing emits `activate`, no window appears. There the loop is already driving us, so run
 * the application from an idle source — a clean dispatch, nested `run()` iterates the same
 * context, and promise jobs, timers and I/O keep flowing (measured).
 */
function runInRunningLoop(app: Gio.Application, argv: string[]): Promise<number> {
    return new Promise((resolve, reject) => {
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            try {
                resolve(app.run(argv));
            } catch (error) {
                reject(error);
            }
            return GLib.SOURCE_REMOVE;
        });
    });
}

/**
 * Run a `Gio.Application` on the `runAsync` lifecycle and SAY SO when the launch
 * was a single-instance handoff.
 *
 * GApplication is single-instance by default: launching a second time claims no
 * bus name, sends `activate` to the process that already owns it, and returns 0.
 * That is correct, and it is indistinguishable from a crash — the second launch
 * prints nothing, opens no window and exits successfully. A cross-platform run
 * of the homepage's showcases read exactly that as "exits 0 after ~2 s, no
 * window, no output, no error — worse than a crash, because nothing tells the
 * user anything went wrong", on a box where a storybook from another session was
 * still running. So the silence cost a real diagnosis, and this is the line that
 * removes it.
 *
 * `register()` BEFORE `run()`, because the answer is only available while the
 * application is registered: `run()` unregisters on the way out, and
 * `get_is_remote()` afterwards is a `g_application_get_is_remote: assertion
 * 'application->priv->is_registered' failed` returning false — measured. `run()`
 * registers by itself when nobody did, so doing it here changes nothing else.
 */
export async function runApplication(app: Gio.Application, argv: string[]): Promise<number> {
    let remote = false;
    try {
        app.register(null);
        remote = app.get_is_remote();
    } catch {
        // `g_application_register` is `throws="1"`: an unreachable session bus
        // lands here. `run()` meets the same wall and reports it in its own
        // terms, so the only thing lost is the notice below.
        remote = false;
    }
    const code = await (GLib.MainContext.default().is_owner() ? runInRunningLoop(app, argv) : app.runAsync(argv));
    if (remote) {
        console.error(
            `${app.applicationId ?? 'This application'} is already running — ` +
                'brought the existing instance to the front instead of opening a second window.',
        );
    }
    return code;
}

GObject.type_ensure(AdwaitaApp.$gtype);
