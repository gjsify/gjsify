// `gtk_accelerator_parse` / `gtk_accelerator_name` and the accelerator table of `Gtk.Application`,
// renderer-free — ADR 0098 § 1.
//
// A TRUE SUBSET of GDK's keysym table: letters, digits, the printable ASCII names, the function keys
// and the editing/navigation keys. A key name outside it is REFUSED (it throws), never ignored: GTK
// ignores an accelerator it cannot parse, and here "cannot parse" would also cover "valid but not in
// this table", which is a shortcut that silently dies.
//
// Reference: gtk/gtkaccelgroup.c (`gtk_accelerator_parse`, `gtk_accelerator_name`),
//            gtk/gtkapplication.c (`gtk_application_set_accels_for_action`)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { keyEventMatches, keyvalFromName, keyvalName, type KeyPress } from './gdk-keys.js';
import { UnsupportedGObjectError } from './gobject.js';

/** `Gdk.ModifierType`, the bits an accelerator uses. */
export const ModifierMask = Object.freeze({
    SHIFT: 1 << 0,
    CONTROL: 1 << 2,
    ALT: 1 << 3,
    SUPER: 1 << 26,
    HYPER: 1 << 27,
    META: 1 << 28,
});

const MODIFIER_NAMES: Readonly<Record<string, number>> = {
    primary: ModifierMask.CONTROL,
    control: ModifierMask.CONTROL,
    ctrl: ModifierMask.CONTROL,
    ctl: ModifierMask.CONTROL,
    shift: ModifierMask.SHIFT,
    shft: ModifierMask.SHIFT,
    alt: ModifierMask.ALT,
    mod1: ModifierMask.ALT,
    meta: ModifierMask.META,
    super: ModifierMask.SUPER,
    hyper: ModifierMask.HYPER,
};

/** `gtk_accelerator_name` writes modifiers in this order. */
const NAME_ORDER: readonly (readonly [number, string])[] = [
    [ModifierMask.SHIFT, '<Shift>'],
    [ModifierMask.CONTROL, '<Control>'],
    [ModifierMask.ALT, '<Alt>'],
    [ModifierMask.META, '<Meta>'],
    [ModifierMask.SUPER, '<Super>'],
    [ModifierMask.HYPER, '<Hyper>'],
];

/** A parsed accelerator: the keyval is lowercase, as `gtk_accelerator_parse` returns it. */
export interface Accelerator {
    readonly keyval: number;
    readonly modifiers: number;
}

/**
 * `gtk_accelerator_parse`. `null` where GTK's parse fails for a reason that does not need the keysym
 * table (an unterminated or unknown `<modifier>`, `<Release>`); a key name outside the subset throws.
 * `<Primary>` is Control.
 */
export function parseAcceleratorKeyval(accelerator: string): Accelerator | null {
    let modifiers = 0;
    let rest = accelerator.trim();
    while (rest.startsWith('<')) {
        const end = rest.indexOf('>');
        if (end === -1) return null;
        const mask = MODIFIER_NAMES[rest.slice(1, end).toLowerCase()];
        if (mask === undefined) return null;
        modifiers |= mask;
        rest = rest.slice(end + 1);
    }
    if (rest === '') return { keyval: 0, modifiers };
    const keyval = keyvalFromName(rest);
    if (keyval === null) {
        throw new UnsupportedGObjectError(
            `accelerator key '${rest}'`,
            `The key name '${rest}' is outside the keysym subset of the Gtk.Application accelerators (ADR 0098 § 1).`,
        );
    }
    return { keyval, modifiers };
}

/** `gtk_accelerator_name`: `<Shift><Control><Alt><Meta><Super><Hyper>` and the key name. */
export function acceleratorName({ keyval, modifiers }: Accelerator): string {
    let name = '';
    for (const [mask, text] of NAME_ORDER) if (modifiers & mask) name += text;
    return name + keyvalName(keyval);
}

/**
 * The canonical detailed name `g_action_print_detailed_name` gives: `app.foo::bar` is
 * `app.foo('bar')`, and a `(…)` target stays as written.
 */
export function canonicalDetailedName(detailed: string): string {
    const colons = detailed.indexOf('::');
    if (colons <= 0) return detailed;
    const target = detailed
        .slice(colons + 2)
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'");
    return `${detailed.slice(0, colons)}('${target}')`;
}

interface Entry {
    readonly names: string[];
    readonly parsed: Accelerator[];
}

/** The accelerators of one application, in insertion order of the actions. */
export class AcceleratorMap {
    readonly #entries = new Map<string, Entry>();

    /**
     * `gtk_application_set_accels_for_action`. An empty list removes the action. An accelerator that
     * does not parse logs a critical and changes nothing, as on GTK; a key name outside the subset throws.
     */
    setAccels(detailed: string, accelerators: readonly string[]): void {
        const key = canonicalDetailedName(detailed);
        const parsed: Accelerator[] = [];
        for (const text of accelerators) {
            const accelerator = parseAcceleratorKeyval(text);
            if (accelerator === null) {
                console.error(
                    `Gtk-CRITICAL **: Unable to parse accelerator '${text}': ignored request to install accelerators`,
                );
                return;
            }
            parsed.push(accelerator);
        }
        if (parsed.length === 0) this.#entries.delete(key);
        else this.#entries.set(key, { names: parsed.map(acceleratorName), parsed });
    }

    getAccels(detailed: string): string[] {
        return [...(this.#entries.get(canonicalDetailedName(detailed))?.names ?? [])];
    }

    listActions(): string[] {
        return [...this.#entries.keys()];
    }

    /** `gtk_application_get_actions_for_accel`: an empty array when no action has it, as GJS returns it. */
    actionsFor(accelerator: string): string[] {
        const wanted = parseAcceleratorKeyval(accelerator);
        if (wanted === null) {
            console.error(`Gtk-CRITICAL **: Unable to parse accelerator '${accelerator}'`);
            return [];
        }
        return this.#find((a) => a.keyval === wanted.keyval && a.modifiers === wanted.modifiers);
    }

    /** The detailed names whose accelerator is the key `event`. */
    matching(event: KeyPress): string[] {
        return this.#find((a) => keyEventMatches(event, a.keyval, a.modifiers));
    }

    #find(matches: (accelerator: Accelerator) => boolean): string[] {
        return [...this.#entries].filter(([, { parsed }]) => parsed.some(matches)).map(([detailed]) => detailed);
    }
}
