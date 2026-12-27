// THE ORACLE: the PRIEL_DOOR_VECTORS run against the real libpriel (`@gjsify/priel-native`) in a
// presented window. A vector that fails here is a wrong vector; fix the vector. Run it under
// `scripts/headless-run`. `.gjs.spec.ts` is skipped by `audit-runtimes.mjs`.

import { describe, expect, it, on } from '@gjsify/unit';

import {
    drivePrielDoorVectors,
    PRIEL_DOOR_VECTORS,
    type PrielContextBinLike,
    type PrielRefreshViewLike,
    type PrielSubject,
} from './conformance/priel.js';

type Obj = Record<string, (...args: unknown[]) => unknown>;
type Ctor<T = object> = new (params?: Record<string, unknown>) => T;
interface GtkModule {
    init_check(): boolean;
    Window: Ctor;
    Label: Ctor;
    ListBox: Ctor;
    ListBoxRow: Ctor;
    Box: Ctor;
    ScrolledWindow: Ctor;
    Orientation: { VERTICAL: number };
}
interface PrielModule {
    ContextBin: Ctor<PrielContextBinLike>;
    RefreshView: Ctor<PrielRefreshViewLike>;
}
interface GioModule {
    Menu: Ctor<{ append(label: string, action: string): void }>;
}
interface GLibModule {
    MainContext: { default(): { iteration(mayBlock: boolean): boolean } };
    get_monotonic_time(): number;
    timeout_add(priority: number, ms: number, callback: () => boolean): number;
    PRIORITY_DEFAULT: number;
}

/** Past the gap's spring (≈426ms) and a popover's map. */
const SETTLE_MS = 700;

export default async () => {
    await on('Gjs', async () => {
        const Gtk = (await import('gi://Gtk?version=4.0' as string)).default as GtkModule;
        const Gio = (await import('gi://Gio?version=2.0' as string)).default as GioModule;
        const GLib = (await import('gi://GLib?version=2.0' as string)).default as GLibModule;
        // `&optional`: libpriel is prebuilt for Linux only, and every other host loads this suite too.
        const Priel = (await import('gi://Priel?version=0&optional' as string)).default as PrielModule | undefined;
        if (Priel === undefined || !Gtk.init_check()) return;

        const c = (o: unknown, m: string, ...a: unknown[]) => (o as Obj)[m]!(...a);
        const windows: object[] = [];
        const show = (widget: object) => {
            const window = new Gtk.Window({ default_width: 320, default_height: 300 });
            c(window, 'set_child', widget);
            c(window, 'present');
            windows.push(window);
        };
        const subject: PrielSubject = {
            name: 'GJS (real libpriel)',
            isOracle: true,
            makeBareContextBin: () => new Priel.ContextBin(),
            makeBareRefreshView: () => new Priel.RefreshView(),
            makeContextBin(inRow) {
                const bin = new Priel.ContextBin();
                bin.child = new Gtk.Label({ label: 'Message' });
                if (!inRow) {
                    show(bin);
                    return { bin, host: null };
                }
                const list = new Gtk.ListBox();
                const row = new Gtk.ListBoxRow({ child: bin });
                c(list, 'append', row);
                show(list);
                return { bin, host: row };
            },
            makeMenu(labels) {
                const menu = new Gio.Menu();
                for (const label of labels) menu.append(label, 'row.act');
                return menu;
            },
            hasCssClass: (widget, name) => c(widget, 'has_css_class', name) as boolean,
            makeRefreshView() {
                const view = new Priel.RefreshView();
                const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL });
                for (let i = 0; i < 40; i++) c(box, 'append', new Gtk.Label({ label: `Row ${i}` }));
                const child = new Gtk.ScrolledWindow({ child: box });
                view.child = child;
                show(view as object);
                return { view, child };
            },
            childInset(view, child) {
                const [, bounds] = c(child, 'compute_bounds', view) as [boolean, { get_y(): number }];
                return {
                    top: Math.round(bounds.get_y()),
                    shorterBy: (c(view, 'get_height') as number) - (c(child, 'get_height') as number),
                };
            },
            scrollDown(child) {
                c(c(child, 'get_vadjustment'), 'set_value', 100);
            },
            async settle() {
                const context = GLib.MainContext.default();
                const until = GLib.get_monotonic_time() + SETTLE_MS * 1000;
                // A tick source keeps a blocking iteration from waiting past the deadline.
                const tick = () => GLib.get_monotonic_time() < until;
                GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, tick);
                while (tick()) context.iteration(true);
                while (context.iteration(false));
            },
            dispose() {
                for (const window of windows.splice(0)) c(window, 'destroy');
            },
        };
        await drivePrielDoorVectors(subject, { describe, it, expect }, PRIEL_DOOR_VECTORS);
    });
};
