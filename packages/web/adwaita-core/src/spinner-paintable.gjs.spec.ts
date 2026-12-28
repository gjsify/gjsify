// THE ORACLE: the SPINNER_PAINTABLE_VECTORS run against real `gi://Adw`. A vector that fails here is a
// wrong vector; fix the vector. `.gjs.spec.ts` is skipped by `audit-runtimes.mjs`.

import { describe, expect, it, on } from '@gjsify/unit';

import {
    driveSpinnerPaintableVectors,
    SPINNER_PAINTABLE_VECTORS,
    type PaintableHostLike,
    type SpinnerPaintableSubject,
} from './conformance/spinner-paintable.js';

interface RealGtk {
    init_check(): boolean;
    Label: new () => object;
    Image: new () => PaintableHostLike;
}
interface RealAdw {
    SpinnerPaintable: SpinnerPaintableSubject['SpinnerPaintable'];
    StatusPage: new () => PaintableHostLike;
}

export default async () => {
    await on('Gjs', async () => {
        const Gtk = (await import('gi://Gtk?version=4.0' as string)).default as RealGtk;
        // Widgets need a display, which a CI container does not always have.
        if (!Gtk.init_check()) return;
        const Adw = (await import('gi://Adw?version=1' as string)).default as RealAdw;
        await driveSpinnerPaintableVectors(
            {
                name: 'GJS (real libadwaita)',
                isOracle: true,
                SpinnerPaintable: Adw.SpinnerPaintable,
                widget: () => new Gtk.Label(),
                hosts: { statusPage: () => new Adw.StatusPage(), image: () => new Gtk.Image() },
            },
            { describe, it, expect },
            SPINNER_PAINTABLE_VECTORS,
        );
    });
};
