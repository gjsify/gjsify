// The GLib and Pango members a desktop application reads beside the timers and paths: one set of
// vectors for real GJS (the oracle), core and both ports.

import type { ConstructHarness } from './constructs.js';

interface VariantLike {
    get_string(): [string, number];
}

export interface GLibDesktopLike {
    readonly PRIORITY_DEFAULT: number;
    readonly SOURCE_REMOVE: boolean;
    timeout_add_seconds(priority: number, seconds: number, run: () => boolean): number;
    readonly Source: { remove(id: number): unknown };
    get_monotonic_time(): number;
    random_int(): number;
    base64_decode(text: string): Uint8Array;
    format_size(size: number): string;
    markup_escape_text(text: string, length: number): string;
    getenv(variable: string): string | null;
    readonly DateTime: {
        new_now_local(): { format(format: string): string | null; to_unix(): number };
        new_local(
            year: number,
            month: number,
            day: number,
            hour: number,
            minute: number,
            seconds: number,
        ): {
            format(format: string): string | null;
            get_year(): number;
            get_month(): number;
            get_day_of_month(): number;
            get_hour(): number;
            get_minute(): number;
            get_second(): number;
        } | null;
    };
    readonly VariantType: { new: (type: string) => { dup_string(): string } };
    readonly Variant: { new_string(value: string): VariantLike };
}

export interface PangoLike {
    readonly Weight: Readonly<Record<'THIN' | 'NORMAL' | 'BOLD' | 'ULTRAHEAVY', number>>;
    readonly EllipsizeMode: Readonly<Record<'NONE' | 'START' | 'MIDDLE' | 'END', number>>;
    readonly WrapMode: Readonly<Record<'WORD' | 'CHAR' | 'WORD_CHAR', number>>;
}

export interface GLibDesktopSubject {
    readonly name: string;
    readonly GLib: GLibDesktopLike;
    readonly Pango: PangoLike;
    /** Runs the source's main loop for `milliseconds`. */
    settle(milliseconds: number): Promise<void>;
}

export interface GLibDesktopVector {
    readonly rule: string;
    observe(subject: GLibDesktopSubject): unknown;
    readonly shows: unknown;
}

const BASE64_INPUTS = ['aGVsbG8=', 'aGVsbG8h', 'aGV sbG\n8=', 'aGVsbA==', 'aGVsbG8', 'a!G*V(s)bG8=', '', '////+w=='];

export const GLIB_DESKTOP_VECTORS: readonly GLibDesktopVector[] = [
    {
        rule: 'Source.remove takes a pending timeout off the loop',
        async observe({ GLib, settle }) {
            let runs = 0;
            const id = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                runs += 1;
                return GLib.SOURCE_REMOVE;
            });
            GLib.Source.remove(id);
            await settle(1300);
            return runs;
        },
        shows: 0,
    },
    {
        rule: 'timeout_add_seconds runs after its interval, in seconds',
        async observe({ GLib, settle }) {
            let runs = 0;
            GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
                runs += 1;
                return GLib.SOURCE_REMOVE;
            });
            await settle(100);
            const early = runs;
            await settle(2100);
            return [early, runs];
        },
        shows: [0, 1],
    },
    {
        rule: 'get_monotonic_time counts microseconds and does not go back',
        async observe({ GLib, settle }) {
            const before = GLib.get_monotonic_time();
            await settle(50);
            const passed = GLib.get_monotonic_time() - before;
            return [Number.isInteger(before), passed >= 30_000, passed < 5_000_000];
        },
        shows: [true, true, true],
    },
    {
        rule: 'random_int answers an unsigned 32-bit integer',
        observe: ({ GLib }) =>
            Array.from({ length: 50 }, () => GLib.random_int()).every(
                (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff,
            ),
        shows: true,
    },
    {
        rule: 'base64_decode reads as GLib does: junk is skipped, a short last group is dropped',
        observe: ({ GLib }) => BASE64_INPUTS.map((text) => Array.from(GLib.base64_decode(text))),
        shows: [
            [104, 101, 108, 108, 111],
            [104, 101, 108, 108, 111, 33],
            [104, 101, 108, 108, 111],
            [104, 101, 108, 108],
            [104, 101, 108],
            [104, 101, 108, 108, 111],
            [],
            [255, 255, 255, 251],
        ],
    },
    {
        // The oracle runs in whatever locale the machine has, so the unit words and the separator
        // are read out of the answer: what is held is the number, the step and the rounding.
        rule: 'format_size counts in SI steps with one decimal, ties to even',
        observe: ({ GLib }) =>
            [1, 999, 1000, 1050, 1250, 1750, 999_950, 1_234_567, 2_500_000_000].map(
                (size) => GLib.format_size(size).replace(',', '.').split(/\s/)[0],
            ),
        shows: ['1', '999', '1.0', '1.1', '1.2', '1.8', '1000.0', '1.2', '2.5'],
    },
    {
        rule: 'markup_escape_text escapes markup and control characters, up to length bytes',
        observe: ({ GLib }) => [
            GLib.markup_escape_text('a<b>&\'"', -1),
            GLib.markup_escape_text('\t\n\r\u0001\u007f\u0085\u009f', -1),
            GLib.markup_escape_text('ä€😀', -1),
            GLib.markup_escape_text('<<<<', 2),
            GLib.markup_escape_text('ä<', 2),
            GLib.markup_escape_text('a\u0000b', -1),
        ],
        shows: ['a&lt;b&gt;&amp;&apos;&quot;', '\t\n\r&#x1;&#x7f;\u0085&#x9f;', 'ä€😀', '&lt;&lt;', 'ä', 'a'],
    },
    {
        rule: 'getenv answers null for a variable nobody set',
        observe: ({ GLib }) => GLib.getenv('GJSIFY_UNSET_VARIABLE'),
        shows: null,
    },
    {
        rule: 'Pango.Weight holds the CSS weights',
        observe: ({ Pango }) => [Pango.Weight.THIN, Pango.Weight.NORMAL, Pango.Weight.BOLD, Pango.Weight.ULTRAHEAVY],
        shows: [100, 400, 700, 1000],
    },
    {
        rule: 'DateTime.new_local holds its fields and formats them zero-padded',
        observe: ({ GLib }) => {
            const time = GLib.DateTime.new_local(2025, 3, 4, 5, 6, 7.5)!;
            return [
                time.format('%Y-%m-%d %H-%M-%S'),
                time.format('%y|%F|%T|%R|%%'),
                [time.get_year(), time.get_month(), time.get_day_of_month()],
                [time.get_hour(), time.get_minute(), time.get_second()],
            ];
        },
        shows: ['2025-03-04 05-06-07', '25|2025-03-04|05:06:07|05:06|%', [2025, 3, 4], [5, 6, 7]],
    },
    {
        rule: 'DateTime.new_local answers null for a day the month has not',
        observe: ({ GLib }) => GLib.DateTime.new_local(2025, 2, 30, 0, 0, 0) === null,
        shows: true,
    },
    {
        rule: 'DateTime.new_now_local is the present',
        observe: ({ GLib }) => Math.abs(GLib.DateTime.new_now_local().to_unix() - Date.now() / 1000) < 5,
        shows: true,
    },
    {
        rule: 'VariantType holds its type string',
        observe: ({ GLib }) => ['s', 'as', 'b'].map((type) => GLib.VariantType.new(type).dup_string()),
        shows: ['s', 'as', 'b'],
    },
    {
        rule: 'Variant.new_string and get_string answer the string and its UTF-8 length',
        observe: ({ GLib }) => [GLib.Variant.new_string('ab').get_string(), GLib.Variant.new_string('ä€').get_string()],
        shows: [
            ['ab', 2],
            ['ä€', 5],
        ],
    },
    {
        rule: 'the Pango enums are the typelib numbers',
        observe: ({ Pango }) => [
            [Pango.EllipsizeMode.NONE, Pango.EllipsizeMode.START, Pango.EllipsizeMode.MIDDLE, Pango.EllipsizeMode.END],
            [Pango.WrapMode.WORD, Pango.WrapMode.CHAR, Pango.WrapMode.WORD_CHAR],
        ],
        shows: [
            [0, 1, 2, 3],
            [0, 1, 2],
        ],
    },
];

export async function driveGLibDesktopVectors(
    subject: GLibDesktopSubject,
    harness: ConstructHarness,
    vectors: readonly GLibDesktopVector[],
): Promise<void> {
    const { describe, it, expect } = harness;
    await describe(`${subject.name}: GLib and Pango members of a desktop application`, async () => {
        for (const vector of vectors) {
            await it(vector.rule, async () => {
                expect(JSON.stringify(await vector.observe(subject))).toBe(JSON.stringify(vector.shows));
            });
        }
    });
}
