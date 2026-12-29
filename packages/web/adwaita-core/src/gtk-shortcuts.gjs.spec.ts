// THE ORACLE: the SHORTCUT_VECTORS run against real `gi://Gtk`. A vector that fails here is a wrong
// vector; fix the vector. `.gjs.spec.ts` is skipped by `audit-runtimes.mjs`.

import { describe, expect, it, on } from '@gjsify/unit';

import {
    driveShortcutVectors,
    SHORTCUT_VECTORS,
    type ShortcutSubject,
    type ShortcutVector,
} from './conformance/gtk-shortcuts.js';

type RealGtk = ShortcutSubject['Gtk'] & {
    init_check(): boolean;
    get_major_version(): number;
    get_minor_version(): number;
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
        const subject: ShortcutSubject = {
            name: 'GJS (real GTK)',
            isOracle: true,
            Gtk,
            Gio,
            GLib,
            button: () => new Gtk.Button(),
            label: () => new Gtk.Label(),
        };
        const answers = ({ since }: ShortcutVector) =>
            since === undefined ||
            Gtk.get_major_version() > since[0] ||
            (Gtk.get_major_version() === since[0] && Gtk.get_minor_version() >= since[1]);
        await driveShortcutVectors(
            subject,
            { describe, it, expect },
            SHORTCUT_VECTORS.filter((vector) => answers(vector)),
        );
        // `failing`, not left out: a vector whose `since` is too late passes here and turns red.
        await describe('GJS (real GTK): Gtk.Shortcut, newer than this GTK', async () => {
            for (const vector of SHORTCUT_VECTORS.filter((entry) => !answers(entry))) {
                await it.failing(
                    `${vector.row}: ${vector.rule}`,
                    async () => {
                        expect(JSON.stringify(vector.observe(subject))).toBe(JSON.stringify(vector.shows));
                    },
                    `GTK ${vector.since!.join('.')} brought this`,
                );
            }
        });
    });
};
