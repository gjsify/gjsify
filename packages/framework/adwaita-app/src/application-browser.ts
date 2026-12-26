// `AdwaitaApp` on a web page, over the `Adw.Application` subset of ADR 0098. A page has no
// argv, no D-Bus, no icon theme to fill and no devtools socket, so `argv`, `bundledIcons`,
// `iconDir` and `devtools` have nothing to act on and are ignored.

import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio?version=2.0';
import GObject from 'gi://GObject?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

import { buildAboutDialog } from './about-info.js';
import type { AdwaitaAppOptions } from './application.js';

export class AdwaitaApp extends Adw.Application {
    private _window: Gtk.Window | null = null;

    static {
        GObject.registerClass({ GTypeName: 'GjsifyAdwaitaApp' }, AdwaitaApp);
    }

    constructor(options: AdwaitaAppOptions) {
        // Read from a metainfo file, which a page has no way to open: say so rather than
        // show a dialog with nothing in it.
        if (options.aboutAppdata) {
            throw new Error('@gjsify/adwaita-app: `aboutAppdata` does not run in a browser; pass `about`.');
        }
        super({
            application_id: options.applicationId,
            flags: options.flags ?? Gio.ApplicationFlags.DEFAULT_FLAGS,
        });
        if (options.quitAction !== false) {
            const quit = new Gio.SimpleAction({ name: 'quit' });
            quit.connect('activate', () => this.quit());
            this.add_action(quit);
            this.set_accels_for_action('app.quit', ['<primary>q']);
        }
        const info = options.about;
        if (info) {
            const about = new Gio.SimpleAction({ name: 'about' });
            about.connect('activate', () =>
                buildAboutDialog(info, options.applicationId).present(this.get_active_window()),
            );
            this.add_action(about);
        }
        this.connect('startup', () => {
            const display = Gdk.Display.get_default();
            if (options.css && display) {
                const provider = new Gtk.CssProvider();
                provider.load_from_string(options.css);
                Gtk.StyleContext.add_provider_for_display(display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
            }
            options.onStartup?.(this);
        });
        this.connect('activate', () => {
            this._window ??= options.createWindow(this);
            this._window.present();
        });
    }
}

/** A page is one process of one instance, so there is no single-instance handoff to report. */
export function runApplication(app: Gio.Application, argv: string[]): Promise<number> {
    return app.runAsync(argv);
}

export function runAdwaitaApp(options: AdwaitaAppOptions): Promise<number> {
    return runApplication(new AdwaitaApp(options), []);
}
