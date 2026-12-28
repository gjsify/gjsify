// The keysyms (`Gdk.KEY_*`), what a DOM key event is in them, and `gdk_key_event_matches`: the one
// place an accelerator, a `Gtk.KeyvalTrigger` and an `EventControllerKey` get their key from.
//
// A TRUE SUBSET of GDK's table: letters, digits, the printable ASCII names, the function keys and
// the editing and navigation keys.
//
// NOT HERE: a key of another keyboard layout (`GDK_KEY_MATCH_PARTIAL`, Ctrl+С of a Russian layout
// for `<Control>c`). GDK asks the keymap which keys carry the keyval; a page has no keymap to ask.
//
// Reference: gtk gdk/gdkevents.c (gdk_key_event_matches), gdk/gdkkeysyms.h, gdk/gdkkeyuni.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { ModifierType } from './gdk-input.js';

/** What a key event carries into the controllers. `key` is a DOM `KeyboardEvent.key`. */
export interface HostKeyEvent {
    readonly key: string;
    readonly keycode: number;
    /** `Gdk.ModifierType` bits. */
    readonly state: number;
    readonly pressed: boolean;
    /** The key is on the numeric keypad (`KeyboardEvent.location` 3), whose keys have keysyms of their own. */
    readonly numpad?: boolean;
}

/** What the matching reads of a key event. */
export type KeyPress = Omit<HostKeyEvent, 'keycode'>;

/** Keysym names and values, without the letters and digits: those are their own code point. */
export const KEYSYM_NAMES = Object.freeze({
    space: 0x20,
    exclam: 0x21,
    quotedbl: 0x22,
    numbersign: 0x23,
    dollar: 0x24,
    percent: 0x25,
    ampersand: 0x26,
    apostrophe: 0x27,
    parenleft: 0x28,
    parenright: 0x29,
    asterisk: 0x2a,
    plus: 0x2b,
    comma: 0x2c,
    minus: 0x2d,
    period: 0x2e,
    slash: 0x2f,
    colon: 0x3a,
    semicolon: 0x3b,
    less: 0x3c,
    equal: 0x3d,
    greater: 0x3e,
    question: 0x3f,
    at: 0x40,
    bracketleft: 0x5b,
    backslash: 0x5c,
    bracketright: 0x5d,
    asciicircum: 0x5e,
    underscore: 0x5f,
    grave: 0x60,
    braceleft: 0x7b,
    bar: 0x7c,
    braceright: 0x7d,
    asciitilde: 0x7e,
    BackSpace: 0xff08,
    Tab: 0xff09,
    Return: 0xff0d,
    Escape: 0xff1b,
    Home: 0xff50,
    Left: 0xff51,
    Up: 0xff52,
    Right: 0xff53,
    Down: 0xff54,
    Page_Up: 0xff55,
    Page_Down: 0xff56,
    End: 0xff57,
    Insert: 0xff63,
    KP_Enter: 0xff8d,
    KP_Multiply: 0xffaa,
    KP_Add: 0xffab,
    KP_Subtract: 0xffad,
    KP_Divide: 0xffaf,
    KP_0: 0xffb0,
    KP_1: 0xffb1,
    KP_2: 0xffb2,
    KP_3: 0xffb3,
    KP_4: 0xffb4,
    KP_5: 0xffb5,
    KP_6: 0xffb6,
    KP_7: 0xffb7,
    KP_8: 0xffb8,
    KP_9: 0xffb9,
    ISO_Left_Tab: 0xfe20,
    Delete: 0xffff,
    F1: 0xffbe,
    F2: 0xffbf,
    F3: 0xffc0,
    F4: 0xffc1,
    F5: 0xffc2,
    F6: 0xffc3,
    F7: 0xffc4,
    F8: 0xffc5,
    F9: 0xffc6,
    F10: 0xffc7,
    F11: 0xffc8,
    F12: 0xffc9,
});

const LETTERS = Array.from({ length: 26 }, (_, index) => String.fromCharCode(0x61 + index));
const DIGITS = Array.from({ length: 10 }, (_, index) => String(index));

type Letter =
    | 'a'
    | 'b'
    | 'c'
    | 'd'
    | 'e'
    | 'f'
    | 'g'
    | 'h'
    | 'i'
    | 'j'
    | 'k'
    | 'l'
    | 'm'
    | 'n'
    | 'o'
    | 'p'
    | 'q'
    | 'r'
    | 's'
    | 't'
    | 'u'
    | 'v'
    | 'w'
    | 'x'
    | 'y'
    | 'z';
type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9';

/** `Object.fromEntries`, which the oldest `lib` this source is checked against does not have. */
function fromPairs(pairs: readonly (readonly [string, number])[]): Record<string, number> {
    const table: Record<string, number> = {};
    for (const [name, value] of pairs) table[name] = value;
    return table;
}

/** `Gdk.KEY_*`: every keysym of the subset, a letter in both cases, by the name GDK gives it. */
export const GDK_KEYS = Object.freeze(
    fromPairs([
        ...Object.entries(KEYSYM_NAMES).map(([name, keyval]) => [`KEY_${name}`, keyval] as const),
        ...[...LETTERS, ...LETTERS.map((letter) => letter.toUpperCase()), ...DIGITS].map(
            (char) => [`KEY_${char}`, char.charCodeAt(0)] as const,
        ),
        // XF86Back: the hardware / mouse back key, and what Android's back button is delivered as.
        ['KEY_Back', 0x1008ff26],
    ]),
) as Readonly<Record<`KEY_${keyof typeof KEYSYM_NAMES | Letter | Uppercase<Letter> | Digit}` | 'KEY_Back', number>>;

const NAME_OF = new Map<number, string>(Object.entries(KEYSYM_NAMES).map(([name, keyval]) => [keyval, name]));

/** `gdk_keyval_from_name`, over the subset; `null` for a name outside it. The keyval is lowercase. */
export function keyvalFromName(name: string): number | null {
    if (/^[A-Za-z0-9]$/.test(name)) return name.toLowerCase().charCodeAt(0);
    return (KEYSYM_NAMES as Readonly<Record<string, number>>)[name] ?? null;
}

/** `gdk_keyval_name` of a lowercase keyval; an empty string for one outside the subset. */
export function keyvalName(keyval: number): string {
    if ((keyval >= 0x30 && keyval <= 0x39) || (keyval >= 0x61 && keyval <= 0x7a)) return String.fromCharCode(keyval);
    return NAME_OF.get(keyval) ?? '';
}

/** DOM `key` values that are not the keysym's own name. */
const NAMED_KEYS: Readonly<Record<string, number>> = {
    ' ': GDK_KEYS.KEY_space,
    Enter: GDK_KEYS.KEY_Return,
    Backspace: GDK_KEYS.KEY_BackSpace,
    PageUp: GDK_KEYS.KEY_Page_Up,
    PageDown: GDK_KEYS.KEY_Page_Down,
    ArrowLeft: GDK_KEYS.KEY_Left,
    ArrowUp: GDK_KEYS.KEY_Up,
    ArrowRight: GDK_KEYS.KEY_Right,
    ArrowDown: GDK_KEYS.KEY_Down,
    BrowserBack: GDK_KEYS.KEY_Back,
};

/** The keypad's own keysyms. Without Num Lock its digits are DOM navigation keys, and stay those. */
const NUMPAD_KEYS: Readonly<Record<string, number>> = {
    Enter: GDK_KEYS.KEY_KP_Enter,
    '*': GDK_KEYS.KEY_KP_Multiply,
    '+': GDK_KEYS.KEY_KP_Add,
    '-': GDK_KEYS.KEY_KP_Subtract,
    '/': GDK_KEYS.KEY_KP_Divide,
    ...fromPairs(DIGITS.map((digit) => [digit, (GDK_KEYS as Record<string, number>)[`KEY_KP_${digit}`]!] as const)),
};

/**
 * A DOM `key` as the keysym GTK would deliver: a Latin-1 character is its own code point, lowercased.
 * 0 for a key the subset has no keysym for (`Shift`, `AudioVolumeUp`, a dead key).
 */
export function keyvalOfKey(key: string): number {
    const named = NAMED_KEYS[key] ?? (key.length > 1 ? keyvalFromName(key) : null);
    if (named !== null) return named;
    const [first, second] = Array.from(key);
    if (first === undefined || second !== undefined) return 0;
    const code = first.toLowerCase().codePointAt(0) ?? 0;
    return code >= 0x20 && code <= 0xff ? code : 0x1000000 + code;
}

/** {@link keyvalOfKey} of an event, with the keypad's keys told apart. */
export function keyvalOfKeyEvent({ key, numpad }: Pick<HostKeyEvent, 'key' | 'numpad'>): number {
    return (numpad ? NUMPAD_KEYS[key] : undefined) ?? keyvalOfKey(key);
}

/** `gdk_keyval_to_unicode`: the code point of a character keysym, `null` for F5 or Return. */
function codePointOf(keyval: number): number | null {
    if (keyval >= 0x20 && keyval <= 0xff) return keyval;
    return keyval >= 0x1000000 && keyval <= 0x110ffff ? keyval - 0x1000000 : null;
}

function changeCase(keyval: number, change: (char: string) => string): number {
    const code = codePointOf(keyval);
    if (code === null) return keyval;
    const changed = Array.from(change(String.fromCodePoint(code)));
    // `ß` has no single uppercase character, and GDK leaves it alone too.
    if (changed.length !== 1) return keyval;
    const next = changed[0]!.codePointAt(0)!;
    return next <= 0xff ? next : 0x1000000 + next;
}

/** `gdk_keyval_to_lower`. */
export function keyvalToLower(keyval: number): number {
    return changeCase(keyval, (char) => char.toLowerCase());
}

/** `gdk_keyval_to_upper`. */
export function keyvalToUpper(keyval: number): number {
    return changeCase(keyval, (char) => char.toUpperCase());
}

/** The modifiers an accelerator is told apart by (`gtk_accelerator_get_default_mod_mask`). */
export const DEFAULT_MOD_MASK =
    ModifierType.SHIFT_MASK |
    ModifierType.CONTROL_MASK |
    ModifierType.ALT_MASK |
    ModifierType.SUPER_MASK |
    ModifierType.HYPER_MASK |
    ModifierType.META_MASK;

/**
 * The modifiers that went into the character: a Shift that made `+`, `A` or `ISO_Left_Tab` is
 * consumed, one held with F5 or Return is not. A Shift that is not held is never consumed.
 */
export function consumedModifiers(event: KeyPress): number {
    if (!(event.state & ModifierType.SHIFT_MASK)) return 0;
    const keyval = keyvalOfKeyEvent(event);
    const character = codePointOf(keyval) !== null && keyval !== GDK_KEYS.KEY_space;
    return character || keyval === GDK_KEYS.KEY_Tab ? ModifierType.SHIFT_MASK : 0;
}

/** `gdk_key_event_matches`: whether `event` is `keyval` with exactly `modifiers`. */
export function keyEventMatches(event: KeyPress, keyval: number, modifiers: number): boolean {
    const compared = DEFAULT_MOD_MASK & ~consumedModifiers(event);
    if ((modifiers & compared) !== (event.state & compared)) return false;
    return shifted(keyval, modifiers) === shifted(keyvalOfKeyEvent(event), event.state);
}

/** The keyval the Shift of `modifiers` turns `keyval` into. */
function shifted(keyval: number, modifiers: number): number {
    if (!(modifiers & ModifierType.SHIFT_MASK)) return keyval;
    return keyval === GDK_KEYS.KEY_Tab ? GDK_KEYS.KEY_ISO_Left_Tab : keyvalToUpper(keyval);
}
