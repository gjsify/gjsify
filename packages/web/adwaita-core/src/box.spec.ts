// How an authored value becomes `Gtk.Box`'s property — the half both box renderers share,
// held to `conformance/box.ts`. The element half is adwaita-web's `gtk-box.spec.ts`.

import { describe, expect, it } from '@gjsify/unit';

import {
    boxShrinkAllocation,
    DEFAULT_BOX_SPACING,
    distributeNaturalAllocation,
    normalizeBoxOrientation,
    normalizeBoxSpacing,
} from './box.js';
import { BOX_ORIENTATION_VECTORS, BOX_SPACING_VECTORS } from './conformance/box.js';

export default async () => {
    await describe('normalizeBoxSpacing', async () => {
        await it('defaults to 0, as `Gtk.Box:spacing` does', () => {
            expect(DEFAULT_BOX_SPACING).toBe(0);
        });

        for (const vector of BOX_SPACING_VECTORS) {
            await it(vector.rule, () => {
                expect(normalizeBoxSpacing(vector.value)).toBe(vector.spacing);
            });
        }
    });

    await describe('normalizeBoxOrientation', async () => {
        for (const vector of BOX_ORIENTATION_VECTORS) {
            await it(vector.rule, () => {
                expect(normalizeBoxOrientation(vector.value)).toBe(vector.orientation);
            });
        }
    });

    await describe('distributeNaturalAllocation (gtk_distribute_natural_allocation)', async () => {
        const sizes = (...pairs: [number, number][]) => pairs.map(([minimum, natural]) => ({ minimum, natural }));

        await it('brings the smallest gap to its natural size first and shares the rest', () => {
            expect(distributeNaturalAllocation(90, sizes([0, 10], [0, 50], [0, 100]))).toStrictEqual([10, 40, 40]);
        });
        await it('gives the odd pixel to the child that comes first', () => {
            expect(distributeNaturalAllocation(5, sizes([0, 10], [0, 10]))).toStrictEqual([3, 2]);
        });
        await it('never goes past a natural size', () => {
            expect(distributeNaturalAllocation(500, sizes([5, 10], [20, 20]))).toStrictEqual([10, 20]);
        });
    });

    await describe('boxShrinkAllocation', async () => {
        const label = { minimum: 40, natural: 190 };
        const icon = { minimum: 16, natural: 16 };

        await it('is null while everything fits', () => {
            expect(boxShrinkAllocation(206, [label, icon])).toBe(null);
        });
        await it('cuts the child that gives way and leaves the other one whole', () => {
            expect(boxShrinkAllocation(150, [label, icon])).toStrictEqual([134, 16]);
        });
        await it('keeps the minimums where not even those fit', () => {
            expect(boxShrinkAllocation(30, [label, icon])).toStrictEqual([40, 16]);
        });
    });
};
