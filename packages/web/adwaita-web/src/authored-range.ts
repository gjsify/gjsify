// The numeric range an element was AUTHORED with, read and written before the element is built.
//
// `<adw-spin-row>`, `<gtk-spin-button>` and `<gtk-scale>` build themselves when they reach the
// document, and only then hand their range to the headless `SpinState`. Until that moment the
// state holds the default range, 0 to 100 — so `row.value = 400` on a row whose template says
// `upper: 1000` was clamped to 100, silently, and `row.adjustment = …` was overwritten by the
// build. A GTK widget has its adjustment from construction on, and filling a page before it is
// shown is the ordinary order there.
//
// So before the build the markup is the one place the range and the value live: a write goes
// into the attributes UNCLAMPED, a read is computed from them, and the build finds everything
// where it looks for it anyway. The clamp then happens once, against the real range.

import { SpinState, normalizeAdjustment, parseAdjustment } from '@gjsify/adwaita-core';
import type { AdwAdjustment, AdwAdjustmentInput } from '@gjsify/adwaita-core';
import { attributeOf } from '@gjsify/adwaita-core/tags';

/** `Gtk.Adjustment`'s six properties, as `AdwAdjustmentInput` names them. */
const ADJUSTMENT_FIELDS = ['value', 'lower', 'upper', 'stepIncrement', 'pageIncrement', 'pageSize'] as const;

/** The fields `read` answers with a finite number; the others are not authored. */
function finiteFields(read: (field: (typeof ADJUSTMENT_FIELDS)[number]) => unknown): AdwAdjustmentInput {
    const input: Record<string, number> = {};
    for (const field of ADJUSTMENT_FIELDS) {
        const value = read(field);
        if (typeof value === 'number' && Number.isFinite(value)) input[field] = value;
    }
    return input;
}

/**
 * The range a `<gtk-adjustment>` child authors: every field written as a number, under its
 * GObject attribute spelling (`step-increment`). An absent or non-numeric field is not
 * authored, so it cannot overwrite what the element already holds — the same contract
 * `parseAdjustment` gives the JSON attribute.
 */
export function adjustmentOfNode(node: Node): AdwAdjustmentInput {
    if (!(node instanceof Element)) return {};
    return finiteFields((field) => Number.parseFloat(node.getAttribute(attributeOf(field)) ?? ''));
}

/** The `<gtk-adjustment slot="adjustment">` a template left in `host`, until the build reads it. */
function adjustmentChild(host: Element): Element | null {
    return [...host.children].find((child) => child.getAttribute('slot') === 'adjustment') ?? null;
}

/** What the markup says about the range: the child when there is one, else the JSON attribute. */
function writtenRange(host: Element): AdwAdjustmentInput {
    const child = adjustmentChild(host);
    if (child !== null) return adjustmentOfNode(child);
    return parseAdjustment(host.getAttribute('adjustment')) ?? {};
}

/** The authored range with the authored `value` folded in, clamped to it. */
export function authoredRange(host: Element): AdwAdjustment {
    const state = new SpinState();
    state.configure(normalizeAdjustment(writtenRange(host)));
    const value = Number.parseFloat(host.getAttribute('value') ?? '');
    if (Number.isFinite(value)) state.setValue(value);
    return state.adjustment;
}

/** `value = …` before the build: kept as written, because the range it belongs to may still come. */
export function authorValue(host: Element, value: number): void {
    if (Number.isFinite(value)) host.setAttribute('value', String(value));
}

/** `adjustment = …` before the build. Merges, as the property does on a built element. */
export function authorAdjustment(host: Element, input: AdwAdjustmentInput | string): void {
    const source = typeof input === 'string' ? parseAdjustment(input) : input;
    const written = finiteFields((field) => source?.[field]);
    const range = { ...writtenRange(host), ...written };
    adjustmentChild(host)?.remove();
    host.setAttribute('adjustment', JSON.stringify(range));
    // The `value` attribute is read last, so an older one would win over this newer placement.
    if (written.value !== undefined) authorValue(host, written.value);
}
