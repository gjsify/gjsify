// The vectors of `conformance/glib-desktop.ts` against core; real GLib is their oracle in the
// `.gjs.spec.ts`.

import { describe, expect, it } from '@gjsify/unit';

import { GLIB_DESKTOP_VECTORS, driveGLibDesktopVectors, type GLibDesktopLike } from './conformance/glib-desktop.js';
import { base64Decode } from './glib-base64.js';
import { randomInt } from './glib-random.js';
import { formatSize, markupEscapeText } from './glib-text.js';
import { GLibDateTime, getMonotonicTime } from './glib-time.js';
import { createGLibTimers } from './glib-timers.js';
import { Variant, VariantType } from './glib-variant.js';
import * as Pango from './pango.js';

export default async () => {
    const GLib = {
        ...createGLibTimers(),
        get_monotonic_time: getMonotonicTime,
        random_int: randomInt,
        base64_decode: base64Decode,
        format_size: formatSize,
        markup_escape_text: markupEscapeText,
        getenv: () => null,
        DateTime: GLibDateTime,
        Variant,
        VariantType,
    } as unknown as GLibDesktopLike;
    await driveGLibDesktopVectors(
        { name: 'adwaita-core', GLib, Pango, settle: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) },
        { describe, it, expect },
        GLIB_DESKTOP_VECTORS,
    );

    await describe('adwaita-core: format_size in the C locale', async () => {
        await it('writes the units as GLib does', () => {
            expect([1, 2, 1000, 1_500_000].map(formatSize)).toStrictEqual([
                '1 byte',
                '2 bytes',
                '1.0\u00a0kB',
                '1.5\u00a0MB',
            ]);
        });
    });

    await describe('adwaita-core: what the GLib subset refuses', async () => {
        await it('DateTime.format names a conversion it does not know', () => {
            expect(() => GLibDateTime.new_now_local().format('%x')).toThrow('%x');
        });
        await it('VariantType refuses a type outside the subset', () => {
            expect(() => VariantType.new('a{sv}')).toThrow('a{sv}');
        });
    });
};
