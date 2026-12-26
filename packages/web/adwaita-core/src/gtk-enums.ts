// The plain GTK enums an application reads off `Gtk` on a target that has no GI, as value tables:
// the nick lists the widgets of both renderers read, and the constants derived from them.
//
// The numbers are the typelib's: GIR declaration order, so a nick's position IS its constant.
// `Gtk.Align` alone has an alias and is derived from it. `scripts/check-nativescript-xml-doors.mjs`
// arm 8 holds every list against the typelib.
//
// Reference: refs/gtk gtk/gtkenums.h, gtk/gtkaboutdialog.h (GtkLicense), gtk/gtktextview.h
// (GtkTextWindowType), gtk/gtkaccessible.h (GtkAccessibleRole, GtkAccessibleProperty)
// Copyright (c) The GTK Team. LGPLv2.1+.

import { constantName, tableOf } from './enum-table.js';
import { LABEL_JUSTIFICATIONS } from './label.js';

export { GTK_LICENSE as License } from './about-dialog.js';

export const GTK_STACK_TRANSITIONS = [
    'none',
    'crossfade',
    'slide-right',
    'slide-left',
    'slide-up',
    'slide-down',
    'slide-left-right',
    'slide-up-down',
    'over-up',
    'over-down',
    'over-left',
    'over-right',
    'under-up',
    'under-down',
    'under-left',
    'under-right',
    'over-up-down',
    'over-down-up',
    'over-left-right',
    'over-right-left',
    'rotate-left',
    'rotate-right',
    'rotate-left-right',
] as const;

export const GTK_POLICY_TYPES = ['always', 'automatic', 'never', 'external'] as const;

export const GTK_SELECTION_MODES = ['none', 'single', 'browse', 'multiple'] as const;

/** `Gtk.InputPurpose`'s nicks, in enum order — position IS the constant (held by `check-nativescript-xml-doors`). */
export const GTK_INPUT_PURPOSES = [
    'free-form',
    'alpha',
    'digits',
    'number',
    'phone',
    'url',
    'email',
    'name',
    'password',
    'pin',
    'terminal',
] as const;

/** `Gtk.AccessibleProperty`, in the enum's order; a view has a place for the ones {@link describe} writes. */
export const GTK_ACCESSIBLE_PROPERTIES = [
    'autocomplete',
    'description',
    'has-popup',
    'key-shortcuts',
    'label',
    'level',
    'modal',
    'multi-line',
    'multi-selectable',
    'orientation',
    'placeholder',
    'read-only',
    'required',
    'role-description',
    'sort',
    'value-max',
    'value-min',
    'value-now',
    'value-text',
    'help-text',
] as const;

/** `Gtk.NaturalWrapMode`'s nicks, in the enum's order. */
export const LABEL_NATURAL_WRAP_MODES = ['inherit', 'none', 'word'] as const;

/**
 * Every `Gtk.Align` member, in GIR declaration order.
 *
 * Held against `GtkAlignNick` in `packages/framework/gtk-host/src/generated/props.ts` —
 * in-repo, GIR-derived, emitted by a generator that has never heard of this port — so this
 * array is a copy that cannot drift rather than a second source.
 */
export const GTK_ALIGN_NICKS = [
    'fill',
    'start',
    'end',
    'center',
    'baseline-fill',
    'baseline',
    'baseline-center',
] as const;

/**
 * The members that are a SECOND NAME for another member rather than a value of their own,
 * as alias to the member it stands for.
 *
 * The single authored GIR fact in this file. An alias takes its target's number and does
 * not consume one, which is what shifts every later member below its position.
 *
 * `baseline` is here because GTK 4.12 deprecated `GTK_ALIGN_BASELINE` in favour of
 * `GTK_ALIGN_BASELINE_FILL` and gave the new name the SAME value — "a different name for
 * `GTK_ALIGN_BASELINE`", as the GIR doc on `baseline-fill` puts it — rather than adding a
 * member. That is the whole of the off-by-one below it.
 */
export const GTK_ALIGN_ALIASES: Readonly<Record<string, string>> = {
    baseline: 'baseline-fill',
};

/**
 * Every `Gtk.Align` member, nick to constant.
 *
 * Six distinct values across seven nicks: `baseline` and `baseline-fill` are the same
 * member under two names.
 */
export const GTK_ALIGN: Readonly<Record<string, number>> = (() => {
    const values: Record<string, number> = {};
    let next = 0;
    for (const nick of GTK_ALIGN_NICKS) {
        const target = GTK_ALIGN_ALIASES[nick];
        if (target !== undefined && target in values) {
            values[nick] = values[target];
            continue;
        }
        values[nick] = next;
        next += 1;
    }
    return values;
})();

/** `Gtk.Orientation`'s nicks, in the enum's order (HORIZONTAL=0, VERTICAL=1). */
export const GTK_ORIENTATIONS = ['horizontal', 'vertical'] as const;

/** `Gtk.WrapMode`'s nicks, in the enum's order (NONE=0 … WORD_CHAR=3). */
export const GTK_WRAP_MODES = ['none', 'char', 'word', 'word-char'] as const;

/** `Gtk.PolicyType`: `ALWAYS` 0, `AUTOMATIC` 1, `NEVER` 2, `EXTERNAL` 3. */
export const PolicyType = tableOf(GTK_POLICY_TYPES);

/** `Gtk.ArrowType`: `UP` 0, `DOWN` 1, `LEFT` 2, `RIGHT` 3, `NONE` 4 — `Adw.SplitButton:direction`. */
export const ArrowType = Object.freeze({
    UP: 0,
    DOWN: 1,
    LEFT: 2,
    RIGHT: 3,
    NONE: 4,
} as const);

/** `Gtk.TextDirection`: `NONE` 0, `LTR` 1, `RTL` 2. */
export const TextDirection = Object.freeze({
    NONE: 0,
    LTR: 1,
    RTL: 2,
} as const);

/** `Gtk.TextWindowType`: `WIDGET` 1, `TEXT` 2, `LEFT` 3, `RIGHT` 4, `TOP` 5, `BOTTOM` 6. */
export const TextWindowType = Object.freeze({
    WIDGET: 1,
    TEXT: 2,
    LEFT: 3,
    RIGHT: 4,
    TOP: 5,
    BOTTOM: 6,
} as const);

/** `Gtk.TextExtendSelection`: `WORD` 0 (a double click), `LINE` 1 (a triple click). */
export const TextExtendSelection = Object.freeze({ WORD: 0, LINE: 1 } as const);

// A loop: a consumer compiles this source with a `lib` older than es2019's `fromEntries`.
function alignTable(): Record<string, number> {
    const table: Record<string, number> = {};
    for (const nick of GTK_ALIGN_NICKS) table[constantName(nick)] = GTK_ALIGN[nick]!;
    return table;
}

/**
 * `Gtk.Align`: `FILL` 0, `START` 1, `END` 2, `CENTER` 3, `BASELINE_FILL` 4, `BASELINE` 4 (the
 * deprecated alias), `BASELINE_CENTER` 5 — the numbers `gtk-align.ts` derives from its one alias.
 */
export const Align = Object.freeze(alignTable()) as {
    readonly FILL: number;
    readonly START: number;
    readonly END: number;
    readonly CENTER: number;
    readonly BASELINE_FILL: number;
    readonly BASELINE: number;
    readonly BASELINE_CENTER: number;
};

/** `Gtk.Orientation`: `HORIZONTAL` 0, `VERTICAL` 1. */
export const Orientation = tableOf(GTK_ORIENTATIONS);

/** `Gtk.Justification`: `LEFT` 0, `RIGHT` 1, `CENTER` 2, `FILL` 3. */
export const Justification = tableOf(LABEL_JUSTIFICATIONS);

/** `Gtk.SelectionMode`: `NONE` 0, `SINGLE` 1, `BROWSE` 2, `MULTIPLE` 3. */
export const SelectionMode = tableOf(GTK_SELECTION_MODES);

/** `Gtk.WrapMode`: `NONE` 0, `CHAR` 1, `WORD` 2, `WORD_CHAR` 3 — `Gtk.TextView:wrap-mode`. */
export const WrapMode = tableOf(GTK_WRAP_MODES);

/** `Gtk.ContentFit`'s nicks, in the enum's order — `Gtk.Picture:content-fit`. */
export const GTK_CONTENT_FITS = ['fill', 'contain', 'cover', 'scale-down'] as const;

/** `Gtk.SizeGroupMode`'s nicks, in the enum's order — `Gtk.SizeGroup:mode`. */
export const GTK_SIZE_GROUP_MODES = ['none', 'horizontal', 'vertical', 'both'] as const;

/** `Gtk.PropagationPhase`'s nicks, in the enum's order. */
export const GTK_PROPAGATION_PHASES = ['none', 'capture', 'bubble', 'target'] as const;

/** `Gtk.ContentFit`: `FILL` 0, `CONTAIN` 1, `COVER` 2, `SCALE_DOWN` 3. */
export const ContentFit = tableOf(GTK_CONTENT_FITS);

/** `Gtk.SizeGroupMode`: `NONE` 0, `HORIZONTAL` 1, `VERTICAL` 2, `BOTH` 3. */
export const SizeGroupMode = tableOf(GTK_SIZE_GROUP_MODES);

/** `Gtk.PropagationPhase`: `NONE` 0, `CAPTURE` 1, `BUBBLE` 2, `TARGET` 3. */
export const PropagationPhase = tableOf(GTK_PROPAGATION_PHASES);

/** `Gtk.NaturalWrapMode`: `INHERIT` 0, `NONE` 1, `WORD` 2 — `Gtk.Label:natural-wrap-mode`. */
export const NaturalWrapMode = tableOf(LABEL_NATURAL_WRAP_MODES);

/** `Gtk.InputPurpose` — `Gtk.Entry:input-purpose`. */
export const InputPurpose = tableOf(GTK_INPUT_PURPOSES);

/** `Gtk.StackTransitionType` — `Gtk.Stack:transition-type`. */
export const StackTransitionType = tableOf(GTK_STACK_TRANSITIONS);

/** `Gtk.AccessibleProperty`, for `update_property`. */
export const AccessibleProperty = tableOf(GTK_ACCESSIBLE_PROPERTIES);

/** `Gtk.DirectionType`'s nicks, in the enum's order — what `child_focus` and `move-focus` take. */
export const GTK_DIRECTION_TYPES = ['tab-forward', 'tab-backward', 'up', 'down', 'left', 'right'] as const;

/** `Gtk.DirectionType`: `TAB_FORWARD` 0 … `RIGHT` 5. */
export const DirectionType = tableOf(GTK_DIRECTION_TYPES);

/** `Gtk.AccessibleRole`'s nicks, in the enum's order. */
export const GTK_ACCESSIBLE_ROLES = [
    'alert',
    'alert-dialog',
    'banner',
    'button',
    'caption',
    'cell',
    'checkbox',
    'column-header',
    'combo-box',
    'command',
    'composite',
    'dialog',
    'document',
    'feed',
    'form',
    'generic',
    'grid',
    'grid-cell',
    'group',
    'heading',
    'img',
    'input',
    'label',
    'landmark',
    'legend',
    'link',
    'list',
    'list-box',
    'list-item',
    'log',
    'main',
    'marquee',
    'math',
    'meter',
    'menu',
    'menu-bar',
    'menu-item',
    'menu-item-checkbox',
    'menu-item-radio',
    'navigation',
    'none',
    'note',
    'option',
    'presentation',
    'progress-bar',
    'radio',
    'radio-group',
    'range',
    'region',
    'row',
    'row-group',
    'row-header',
    'scrollbar',
    'search',
    'search-box',
    'section',
    'section-head',
    'select',
    'separator',
    'slider',
    'spin-button',
    'status',
    'structure',
    'switch',
    'tab',
    'table',
    'tab-list',
    'tab-panel',
    'text-box',
    'time',
    'timer',
    'toolbar',
    'tooltip',
    'tree',
    'tree-grid',
    'tree-item',
    'widget',
    'window',
    'toggle-button',
    'application',
    'paragraph',
    'block-quote',
    'article',
    'comment',
    'terminal',
] as const;

/** `Gtk.AccessibleRole`: `ALERT` 0 … `TERMINAL` 84. */
export const AccessibleRole = tableOf(GTK_ACCESSIBLE_ROLES);
