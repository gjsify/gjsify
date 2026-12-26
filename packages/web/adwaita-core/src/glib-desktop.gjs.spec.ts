// THE ORACLE: the vectors of `conformance/glib-desktop.ts` against real `gi://GLib` and `gi://Pango`.

import { describe, expect, it, on } from '@gjsify/unit';

import {
    GLIB_DESKTOP_VECTORS,
    driveGLibDesktopVectors,
    type GLibDesktopLike,
    type PangoLike,
} from './conformance/glib-desktop.js';

export default async () => {
    await on('Gjs', async () => {
        const GLib = (await import('gi://GLib?version=2.0' as string)).default;
        const Pango = (await import('gi://Pango?version=1.0' as string)).default as PangoLike;
        await driveGLibDesktopVectors(
            {
                name: 'GJS (real GLib)',
                GLib: GLib as unknown as GLibDesktopLike,
                Pango,
                // `setTimeout` on GJS spins the default main context, which is the sources' own.
                settle: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
            },
            { describe, it, expect },
            GLIB_DESKTOP_VECTORS,
        );
    });
};
