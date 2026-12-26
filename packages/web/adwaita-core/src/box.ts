// `Gtk.Box` — the two property readings every renderer of it needs, headless.
//
// NO STATE MACHINE, by ADR 0004's rule for trivial behaviour: a box stacks its children
// along one axis with a gap between them, and each renderer already has a layout that
// does the stacking (a flex row on the web, a `StackLayout` on NativeScript). What the
// renderers must NOT each decide for themselves is how an authored value becomes the
// property GTK would hold — that is where two ports drift, and it lives here once.
//
// Reference: refs/gtk/gtk/gtkbox.c (the `spacing` pspec: an int, minimum 0, default 0)
// Reference: refs/gtk/gtk/gtkorientable.c (`orientation`, default horizontal)
// Reference: refs/gtk/gtk/gtksizerequest.c (gtk_distribute_natural_allocation)
// Copyright (c) The GTK Team. LGPLv2.1+.

/** `Gtk.Box:spacing`'s default — `0` in the pspec. */
export const DEFAULT_BOX_SPACING = 0;

/** `Gtk.Orientation`'s two nicks — the value `orientation` takes on every surface. */
export type BoxOrientation = 'horizontal' | 'vertical';

/**
 * A spacing value as the box will hold it: a finite, non-negative number.
 *
 * The pspec's minimum is 0, and a negative write lands there — measured on `Gtk.Box`
 * under gjs 1.88.1 / gtk 4.22.4 (`conformance/box.ts` records the rows).
 * A box that pulled its children together would look like a theme bug, not a refusal.
 */
export function normalizeBoxSpacing(value: unknown): number {
    const spacing = typeof value === 'number' ? value : Number.parseFloat(String(value));
    return Number.isFinite(spacing) && spacing > 0 ? spacing : DEFAULT_BOX_SPACING;
}

/**
 * `GtkOrientable:orientation` from its nick. Anything but `vertical` is the pspec
 * default, `horizontal` — the same answer an unknown enum nick gets from GtkBuilder,
 * which rejects it and leaves the property untouched.
 */
export function normalizeBoxOrientation(value: unknown): BoxOrientation {
    return value === 'vertical' ? 'vertical' : 'horizontal';
}

/** What a child of a box asks for along the box's axis. */
export interface RequestedSize {
    readonly minimum: number;
    readonly natural: number;
}

/**
 * `gtk_distribute_natural_allocation`: the size each child gets when `extra` is left after every
 * minimum. The children nearest to their natural size reach it first, and the rest share what
 * remains, so a small child is not cut to make room for a large one.
 */
export function distributeNaturalAllocation(extra: number, sizes: readonly RequestedSize[]): number[] {
    const out = sizes.map((size) => size.minimum);
    const gapOf = (index: number) => Math.max(0, sizes[index].natural - sizes[index].minimum);
    // Largest gap first, walked from the end: C's `compare_gap`, with the later child first on a tie.
    const spreading = sizes.map((_, index) => index).sort((a, b) => gapOf(b) - gapOf(a) || b - a);
    let left = Math.max(0, extra);
    for (let i = spreading.length - 1; left > 0 && i >= 0; i--) {
        const glue = Math.floor((left + i) / (i + 1));
        const given = Math.min(glue, gapOf(spreading[i]));
        out[spreading[i]] += given;
        left -= given;
    }
    return out;
}

/**
 * The sizes of a box's children where `available` is less than they want, gaps already taken off;
 * `null` when everything fits and each child has its natural size. Below the sum of the minimums
 * every child gets its minimum and the box overflows.
 */
export function boxShrinkAllocation(available: number, sizes: readonly RequestedSize[]): number[] | null {
    const sum = (key: keyof RequestedSize) => sizes.reduce((total, size) => total + size[key], 0);
    if (sum('natural') <= available) return null;
    return distributeNaturalAllocation(available - sum('minimum'), sizes);
}
