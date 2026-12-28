// THE ORACLE: the SHORTCUT_VECTORS run against real `gi://Gtk`. A vector that fails here is a wrong
// vector; fix the vector. `.gjs.spec.ts` is skipped by `audit-runtimes.mjs`.

import { describe, expect, it, on } from '@gjsify/unit';

import { driveShortcutVectors, SHORTCUT_VECTORS, type ShortcutSubject } from './conformance/gtk-shortcuts.js';

type RealGtk = ShortcutSubject['Gtk'] & {
    init_check(): boolean;
    Button: new () => ReturnType<ShortcutSubject['button']>;
    Label: new () => object;
};

export default async () => {
    await on('Gjs', async () => {
        const Gtk = (await import('gi://Gtk?version=4.0' as string)).default as RealGtk;
        const Gio = (await import('gi://Gio?version=2.0' as string)).default as ShortcutSubject['Gio'];
        const GLib = (await import('gi://GLib?version=2.0' as string)).default as ShortcutSubject['GLib'];
        // Widgets need a display, which a CI container does not always have.
        if (!Gtk.init_check()) return;
        await driveShortcutVectors(
            {
                name: 'GJS (real GTK)',
                isOracle: true,
                Gtk,
                Gio,
                GLib,
                button: () => new Gtk.Button(),
                label: () => new Gtk.Label(),
            },
            { describe, it, expect },
            SHORTCUT_VECTORS,
        );
    });
};
