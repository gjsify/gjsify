// The `Adw.SpinnerPaintable` core against the shared vectors; the widgets that show one are the ports'.

import { describe, expect, it } from '@gjsify/unit';

import { driveSpinnerPaintableVectors, SPINNER_PAINTABLE_VECTORS } from './conformance/spinner-paintable.js';
import { SpinnerPaintable } from './spinner-paintable.js';

export default async () => {
    await driveSpinnerPaintableVectors(
        { name: 'adwaita-core', isOracle: false, SpinnerPaintable: SpinnerPaintable as never, widget: () => ({}) },
        { describe, it, expect },
        SPINNER_PAINTABLE_VECTORS,
    );
};
