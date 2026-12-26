// `.linked` — a box whose buttons and entries read as one control.
//
// Upstream says it with `:first-child` / `:last-child` (`_linked.scss`): every edge between two
// children loses its corners and the two borders overlap by a pixel. The NativeScript CSS subset
// has neither pseudo-class, so the box tells each child which of its sides touch a neighbour and
// the theme's `.linked > …:linked-left` rules do the rest. A pseudo-class and not a class: a
// widget rewrites its whole `className` whenever its own style classes change.
//
// Type-only imports from `@nativescript/core`, so a spec can exercise it off a device.
//
// Reference: refs/libadwaita/src/stylesheet/widgets/_linked.scss
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import type { View } from '@nativescript/core';

const SIDES = ['linked-left', 'linked-right', 'linked-top', 'linked-bottom'] as const;

/** Forget what a box said about `view`, for a child that leaves it. */
export function unlinkChild(view: View): void {
    for (const side of SIDES) view.deletePseudoClass(side);
}

/**
 * Tell each of `views` which sides it shares. A child that is not visible does not count, as
 * GTK's `:first-child` passes over it.
 */
export function linkChildren(views: readonly View[], orientation: 'horizontal' | 'vertical', linked: boolean): void {
    const shown = linked ? views.filter((view) => (view.visibility ?? 'visible') === 'visible') : [];
    const [before, after] =
        orientation === 'vertical'
            ? (['linked-top', 'linked-bottom'] as const)
            : (['linked-left', 'linked-right'] as const);
    for (const view of views) {
        const at = shown.indexOf(view);
        for (const side of SIDES) {
            const joined = (side === before && at > 0) || (side === after && at !== -1 && at < shown.length - 1);
            if (joined) view.addPseudoClass(side);
            else view.deletePseudoClass(side);
        }
    }
}
