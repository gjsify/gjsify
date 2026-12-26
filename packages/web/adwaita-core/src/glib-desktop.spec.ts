// The vectors of `conformance/glib-desktop.ts` against core; real GLib is their oracle in the
// `.gjs.spec.ts`.

import { describe, expect, it, on } from '@gjsify/unit';

import { GLIB_DESKTOP_VECTORS, driveGLibDesktopVectors, type GLibDesktopLike } from './conformance/glib-desktop.js';
import { SimpleAction } from './gio-actions.js';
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

    await describe('adwaita-core: GLib arguments and intervals at their edges', async () => {
        await it('format_size takes what a guint64 takes', () => {
            expect([undefined, NaN, 1.5].map((size) => formatSize(size as number))).toStrictEqual([
                '0 bytes',
                '0 bytes',
                '1 byte',
            ]);
            expect(() => formatSize(-1)).toThrow('out of range');
        });
        await it('markup_escape_text refuses what is no string', () => {
            expect(() => markupEscapeText(null as unknown as string, -1)).toThrow('has to be a string');
        });
        await it('an interval past 31 bits of milliseconds does not fire early', () => {
            const armed: number[] = [];
            let fired = 0;
            let next: () => void = () => {};
            const timers = createGLibTimers({
                setTimeout: (run, ms) => {
                    armed.push(ms);
                    next = run;
                    return armed.length;
                },
                clearTimeout: () => {},
            });
            timers.timeout_add_seconds(0, 2_147_484, () => {
                fired += 1;
                return false;
            });
            next();
            expect([armed, fired]).toStrictEqual([[2_147_483_647, 353], 0]);
            next();
            expect(fired).toBe(1);
        });
        await it('an action fires only for a parameter of its type', () => {
            const seen: unknown[] = [];
            const typed = new SimpleAction({ name: 'typed', parameterType: VariantType.new('s') });
            const plain = new SimpleAction({ name: 'plain' });
            typed.connect('activate', (_action, value) => seen.push((value as Variant).get_string()[0]));
            plain.connect('activate', () => seen.push('plain'));
            const error = console.error;
            console.error = () => {};
            try {
                typed.activate(null);
                typed.activate(new Variant('i', 1));
                plain.activate(new Variant('s', 'x'));
            } finally {
                console.error = error;
            }
            typed.activate(Variant.new_string('ok'));
            plain.activate(null);
            expect(seen).toStrictEqual(['ok', 'plain']);
        });
    });

    await on('Node.js', async () => {
        await describe('adwaita-core: DateTime.new_local where the zone changes', async () => {
            // The values are GLib's for the same calls under TZ=Europe/Berlin.
            await it('takes standard time for a repeated hour and the end of a skipped one', () => {
                const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process!.env;
                const before = env.TZ;
                env.TZ = 'Europe/Berlin';
                try {
                    expect(GLibDateTime.new_local(2025, 10, 26, 2, 30, 0)!.to_unix()).toBe(1_761_442_200);
                    expect(GLibDateTime.new_local(2025, 3, 30, 2, 30, 0)!.format('%H:%M:%S')).toBe('03:00:00');
                } finally {
                    if (before === undefined) delete env.TZ;
                    else env.TZ = before;
                }
            });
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
