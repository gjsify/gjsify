// `GLib.base64_decode`. It reads what GLib reads: characters outside the alphabet are skipped, a
// trailing group of fewer than four is dropped, and `=` shortens the group it stands in.
//
// Reference: GLib glib/gbase64.c (g_base64_decode_step)
// Copyright (c) GNOME contributors (GLib). LGPLv2.1+.

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function base64Decode(text: string): Uint8Array {
    if (typeof text !== 'string') throw new TypeError('GLib.base64_decode: text has to be a string');
    const out = new Uint8Array(Math.floor(text.length / 4) * 3 + 3);
    let length = 0;
    let group = 0;
    let count = 0;
    let previous = '';
    for (const char of text) {
        const rank = char === '=' ? 0 : ALPHABET.indexOf(char);
        if (rank < 0) continue;
        group = ((group << 6) | rank) & 0xffffff;
        if (++count === 4) {
            out[length++] = group >>> 16;
            if (previous !== '=') out[length++] = group >>> 8;
            if (char !== '=') out[length++] = group;
            count = 0;
        }
        previous = char;
    }
    return out.slice(0, length);
}
