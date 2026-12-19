// Coverage for the spec's filter matching.
//
// The rule is short; the details are where a caller gets burned. A filter
// with no field set matches EVERY device, and an empty filter list matches
// NOTHING.

import { describe, expect, it } from '@gjsify/unit';

import { matchesAnyFilter, matchesFilter } from './filter.js';

const device = { vendorId: 0x046d, productId: 0xc52b, classCode: 0x00 };

export default async () => {
    await describe('filter matching', async () => {
        await it('matches on the vendor id', async () => {
            expect(matchesFilter(device, { vendorId: 0x046d })).toBe(true);
            expect(matchesFilter(device, { vendorId: 0x1234 })).toBe(false);
        });

        await it('matches on the product id', async () => {
            expect(matchesFilter(device, { productId: 0xc52b })).toBe(true);
            expect(matchesFilter(device, { productId: 0x0000 })).toBe(false);
        });

        await it('matches on the class code', async () => {
            expect(matchesFilter(device, { classCode: 0x00 })).toBe(true);
            expect(matchesFilter(device, { classCode: 0xff })).toBe(false);
        });

        await it('combines the fields with AND', async () => {
            expect(matchesFilter(device, { vendorId: 0x046d, productId: 0xc52b })).toBe(true);
            // Both must hold; one match is not enough.
            expect(matchesFilter(device, { vendorId: 0x046d, productId: 0x0000 })).toBe(false);
        });

        await it('matches every device when the filter sets nothing', async () => {
            // The spec's rule, and the reason requestDevice([{}]) asks for "any
            // device" rather than for nothing.
            expect(matchesFilter(device, {})).toBe(true);
        });
    });

    await describe('filter lists', async () => {
        await it('matches when ONE of the filters matches', async () => {
            expect(matchesAnyFilter(device, [{ vendorId: 0x1234 }, { productId: 0xc52b }])).toBe(true);
        });

        await it('does not match when none of the filters matches', async () => {
            expect(matchesAnyFilter(device, [{ vendorId: 0x1234 }, { productId: 0x0000 }])).toBe(false);
        });

        await it('matches nothing when the list is empty', async () => {
            // requestDevice([]) asks for a device the caller has not described,
            // and there is none to pick.
            expect(matchesAnyFilter(device, [])).toBe(false);
        });

        await it('matches everything when one filter sets nothing', async () => {
            expect(matchesAnyFilter(device, [{}])).toBe(true);
        });
    });
};
