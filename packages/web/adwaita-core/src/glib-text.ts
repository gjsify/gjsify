// `GLib.format_size` and `GLib.markup_escape_text`, as GLib answers them in the C locale: the units
// are not translated and the decimal separator is a point.
//
// Reference: GLib glib/gutils.c (g_format_size_full), glib/gmarkup.c (append_escaped_text)
// Copyright (c) GNOME contributors (GLib). LGPLv2.1+.

import { utf8Size } from './utf8.js';

const SI_UNITS = ['kB', 'MB', 'GB', 'TB', 'PB', 'EB'];

/** C's `%.1f`: an exact tie goes to the even digit, where `toFixed` rounds it up. */
function oneDecimal(value: number): string {
    const tenths = value * 10;
    const below = Math.floor(tenths);
    const tie = tenths - below === 0.5 && Number.isInteger(value * 4);
    return tie ? ((below + (below % 2)) / 10).toFixed(1) : value.toFixed(1);
}

/** `g_format_size`: `"1 byte"`, `"999 bytes"`, then SI units behind a no-break space. */
export function formatSize(bytes: number): string {
    // GJS's `guint64`: nothing and NaN are zero, a fraction is cut off, a negative is out of range.
    const size = Math.trunc(Number(bytes)) || 0;
    if (size < 0) throw new RangeError(`GLib.format_size: ${bytes} is out of range for uint64`);
    if (size < 1000) return `${size} ${size === 1 ? 'byte' : 'bytes'}`;
    let unit = 0;
    let value = size / 1000;
    while (size >= 1000 ** (unit + 2) && unit < SI_UNITS.length - 1) {
        unit += 1;
        value = size / 1000 ** (unit + 1);
    }
    return `${oneDecimal(value)}\u00a0${SI_UNITS[unit]}`;
}

const ENTITIES: Readonly<Record<string, string>> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&apos;',
    '"': '&quot;',
};

/** The control characters XML takes only as a reference; tab, LF, CR and U+0085 pass as they are. */
const isReferenced = (code: number): boolean =>
    (code >= 0x1 && code <= 0x8) ||
    code === 0xb ||
    code === 0xc ||
    (code >= 0xe && code <= 0x1f) ||
    (code >= 0x7f && code <= 0x84) ||
    (code >= 0x86 && code <= 0x9f);

/**
 * `g_markup_escape_text`: `length` counts UTF-8 bytes and `-1` takes the whole string, which ends
 * at its first NUL. A character `length` cuts in two is left out.
 */
export function markupEscapeText(text: string, length: number): string {
    if (typeof text !== 'string') throw new TypeError('GLib.markup_escape_text: text has to be a string');
    const limit = length < 0 ? Infinity : length;
    let out = '';
    let read = 0;
    for (const char of text) {
        read += utf8Size(char);
        if (char === '\u0000' || read > limit) break;
        const code = char.codePointAt(0) as number;
        out += ENTITIES[char] ?? (isReferenced(code) ? `&#x${code.toString(16)};` : char);
    }
    return out;
}
