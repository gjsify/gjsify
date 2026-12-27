// <adw-spin-row> — row with a title/subtitle and a numeric spin control (+/− buttons).
//
// The ADJUSTMENT state machine (the range, the clamp on every mutation and the change
// detection) is HEADLESS and lives in `@gjsify/adwaita-core` (ADR 0004) as
// {@link SpinState}; this element keeps only the DOM half — the −/input/+ control, the
// step-precision display (the `Adw.SpinRow:digits` concern, which belongs to the widget
// rather than to the adjustment) and the `notify::value` event.
//
// THE RANGE IS ONE ATTRIBUTE, `adjustment`, and it is JSON:
//
//     <adw-spin-row title="Zoom" adjustment='{"lower":1,"upper":20,"stepIncrement":1}'>
//
// `min` / `max` / `step` are gone. `Adw.SpinRow` has no such properties — it has an
// `adjustment`, and three renderers spelling that range three ways is what ADR 0047
// removes. The value is the portable `AdwAdjustment`, so a range authored here is the one
// the NativeScript row and the React Native widget take. The same markup door
// `<adw-combo-row model=…>` opens for its list, on the same reasoning.
//
// A `.blp` writes the range as an OBJECT, `adjustment: Adjustment { upper: 20; }`, and the
// shared-tree builder hands that over as a `<gtk-adjustment slot="adjustment" upper="20">`
// child. The slot consumes it: the child is data, read for the six `Gtk.Adjustment`
// properties under their GObject spelling, then dropped — GtkBuilder leaves no adjustment
// in the widget tree either. It REPLACES the range rather than merging into it, because
// `adjustment:` sets the property to a whole new object: an unwritten field takes the
// adjustment's own default, not what the row held (`ADJUSTMENT_AUTHORED_VECTORS`).
//
// ATTRIBUTES: `adjustment` (the range, JSON), `value`, `title`, `subtitle`, and
// `title-lines` / `subtitle-lines` — clamp either label to N lines, `0` = unlimited,
// the AdwActionRow pspec's sentinel (`@girs/adw-1`, min 0, default 0).
// `tooltip-text` (`Gtk.Widget:tooltip-text`) — the row's tooltip (`src/row-tooltip.ts`).

// Adapted from Adwaita Web UI Framework (https://github.com/mclellac/adwaita-web).
// Copyright (c) 2025 csm. MIT License.
// Modifications: Reimplemented as Web Component for @gjsify/adwaita-web;
//   title/subtitle text column added to match Adw.SpinRow; the adjustment state
//   machine composed from @gjsify/adwaita-core.

import { rowDerivesFrom } from '../list-row.js';
import { AdwActionRow } from './adw-action-row.js';
import type { DispatchedSignals } from '../signals.js';
import { SpinState, deriveRowLabels, normalizeAdjustment, parseAdjustment } from '@gjsify/adwaita-core';
import type { AdwAdjustment, AdwAdjustmentInput } from '@gjsify/adwaita-core';
import { attributeOf } from '@gjsify/adwaita-core/tags';

import { applyRowTooltip } from '../row-tooltip.js';
import { bindSlottedChildren } from '../slotted-children.js';
import { applyRowLineClamp, parseRowLinesAttribute } from '../row-line-clamp.js';
import { TooltipElement } from '../widget-element.js';
import { construct, type ConstructProperties } from '../code/construct.js';
import { renderRowText, rowUsesMarkup } from '../row-markup.js';

/** `Gtk.Adjustment`'s six properties, as `AdwAdjustmentInput` names them. */
const ADJUSTMENT_FIELDS = ['value', 'lower', 'upper', 'stepIncrement', 'pageIncrement', 'pageSize'] as const;

/**
 * The range a `<gtk-adjustment>` child authors: every field written as a number, under its
 * GObject attribute spelling (`step-increment`). An absent or non-numeric field is not
 * authored, so it cannot overwrite what the row already holds — the same contract
 * `parseAdjustment` gives the JSON attribute.
 */
function authoredAdjustment(node: Node): AdwAdjustmentInput {
    const input: Record<string, number> = {};
    if (!(node instanceof Element)) return input;
    for (const field of ADJUSTMENT_FIELDS) {
        const raw = node.getAttribute(attributeOf(field));
        const value = raw === null ? Number.NaN : Number.parseFloat(raw);
        if (Number.isFinite(value)) input[field] = value;
    }
    return input;
}

export class AdwSpinRow extends TooltipElement {
    constructor(properties?: ConstructProperties) {
        super();
        construct(this, properties);
    }
    static readonly signals: DispatchedSignals = { 'notify::value': 'notify::value' };

    private _input!: HTMLInputElement;
    /** The label column — kept for `tooltip-text`, which the browser reads off a PART. */
    private _textEl!: HTMLDivElement;
    /** The −/input/+ box — the other half of the row's surface. */
    private _controlEl!: HTMLDivElement;
    private _titleEl!: HTMLSpanElement;
    private _subtitleEl!: HTMLSpanElement;
    /** The headless adjustment: the range, the clamp and the two signals (ADR 0004, ADR 0047). */
    private readonly _state = new SpinState();
    private _initialized = false;

    static get observedAttributes() {
        return [
            'use-markup',
            'title',
            'subtitle',
            'value',
            'adjustment',
            'digits',
            'tooltip-text',
            'title-lines',
            'subtitle-lines',
        ];
    }

    get value(): number {
        return this._state.value;
    }

    set value(v: number) {
        // Round to step precision BEFORE the core clamp so repeated stepping
        // cannot accumulate floating-point drift (0.1 + 0.2 → 0.30000000000000004).
        this._state.setValue(this._roundToStep(v));
        this._syncValue();
    }

    /**
     * The numeric range — `Adw.SpinRow:adjustment`, as the portable value.
     *
     * Reads back whole; writes MERGE, so `el.adjustment = { upper: 20 }` moves one bound
     * and leaves the value where it is. A string is read as the JSON the attribute carries,
     * so the property and the attribute mean the same thing.
     */
    get adjustment(): AdwAdjustment {
        return this._state.adjustment;
    }

    set adjustment(v: AdwAdjustmentInput | string) {
        this._state.configure(typeof v === 'string' ? parseAdjustment(v) : v);
    }

    connectedCallback() {
        if (this._initialized) return;
        this._initialized = true;

        // Seed the headless adjustment BEFORE subscribing, so building the initial
        // DOM below is not driven by a change notification. The range comes whole, so the
        // authored `value` attribute is applied against the range it was authored beside
        // rather than against whatever a partly-seeded state held.
        const range = normalizeAdjustment(parseAdjustment(this.getAttribute('adjustment')));
        this._state.configure(range);

        const text = document.createElement('div');
        text.className = 'adw-row-text';
        this._textEl = text;
        this._titleEl = document.createElement('span');
        this._titleEl.className = 'adw-row-title';
        this._subtitleEl = document.createElement('span');
        this._subtitleEl.className = 'adw-row-subtitle';
        text.append(this._titleEl, this._subtitleEl);

        const control = document.createElement('div');
        control.className = 'adw-spin-control';
        this._controlEl = control;

        const decBtn = document.createElement('button');
        decBtn.className = 'adw-spin-dec';
        decBtn.textContent = '−';
        decBtn.addEventListener('click', () => this._adjust(-this._state.adjustment.stepIncrement));

        const input = document.createElement('input');
        input.type = 'text';
        input.value = this._formatValue(this._state.value);
        input.addEventListener('change', () => {
            const parsed = parseFloat(input.value);
            if (!Number.isNaN(parsed)) {
                this.value = parsed;
                this._emitChange();
            } else {
                input.value = this._formatValue(this._state.value);
            }
        });

        const incBtn = document.createElement('button');
        incBtn.className = 'adw-spin-inc';
        incBtn.textContent = '+';
        incBtn.addEventListener('click', () => this._adjust(this._state.adjustment.stepIncrement));

        control.append(decBtn, input, incBtn);
        // The install reads an authored `<gtk-adjustment>` into the range; the authored
        // `value` is applied after it, against the range it was authored beside.
        bindSlottedChildren(this, [
            {
                name: 'adjustment',
                consume: (node) => this._state.configure(normalizeAdjustment(authoredAdjustment(node))),
            },
        ]).install(text, control);
        const authoredValue = this.getAttribute('value');
        this._state.setValue(
            this._roundToStep(authoredValue === null ? this._state.value : Number.parseFloat(authoredValue)),
        );
        input.value = this._formatValue(this._state.value);
        this._input = input;

        // Every core change (a set, or a re-clamp after a bound moved) refreshes
        // the display; `notify::value` is emitted at the interactive sites below.
        this._state.subscribe(() => this._syncValue());

        this._renderText();
    }

    attributeChangedCallback(name: string, _old: string | null, val: string | null) {
        if (!this._initialized) return;
        if (
            name === 'title' ||
            name === 'use-markup' ||
            name === 'subtitle' ||
            name === 'tooltip-text' ||
            // The two `*-lines` attributes are LABEL geometry, not the adjustment: without
            // this branch they fell through to the `setValue` below, so `title-lines="1"`
            // set the numeric value to 1 and clamped nothing.
            name === 'title-lines' ||
            name === 'subtitle-lines'
        ) {
            this._renderText();
            return;
        }
        if (name === 'adjustment') {
            this._state.configure(parseAdjustment(val));
            return;
        }
        if (name === 'digits') {
            this._state.setValue(this._roundToStep(this._state.value));
            this._syncValue();
            return;
        }
        // `value`, the only other observed attribute reaching here.
        this._state.setValue(this._roundToStep(Number.parseFloat(val || '0')));
    }

    private _renderText() {
        // The `string_is_not_empty` label rule, from core — it hides the TITLE too.
        const labels = deriveRowLabels({
            title: this.getAttribute('title'),
            subtitle: this.getAttribute('subtitle'),
        });
        renderRowText(this._titleEl, labels.title, rowUsesMarkup(this));
        this._titleEl.hidden = !labels.titleVisible;
        renderRowText(this._subtitleEl, labels.subtitle, rowUsesMarkup(this));
        this._subtitleEl.hidden = !labels.subtitleVisible;
        applyRowTooltip(this, [this._textEl, this._controlEl]);
        this._applyLineClamping();
    }

    /** Apply CSS line-clamping based on title-lines/subtitle-lines attributes. */
    private _applyLineClamping(): void {
        applyRowLineClamp({
            titleEl: this._titleEl,
            subtitleEl: this._subtitleEl,
            textContainerEl: this._titleEl.parentElement!,
            getTitleLines: () => parseRowLinesAttribute(this.getAttribute('title-lines')),
            getSubtitleLines: () => parseRowLinesAttribute(this.getAttribute('subtitle-lines')),
        });
    }

    /** A stepper press — the interactive path, so it emits `notify::value`. */
    private _adjust(delta: number) {
        this.value = this._state.value + delta;
        this._emitChange();
    }

    private _emitChange() {
        this.dispatchEvent(
            new CustomEvent('notify::value', {
                bubbles: true,
                detail: { value: this._state.value },
            }),
        );
    }

    /** Mirror the core value into the input display + the reflected attribute. */
    private _syncValue() {
        if (this._input) this._input.value = this._formatValue(this._state.value);
        this.setAttribute('value', String(this._state.value));
    }

    /** `Adw.SpinRow:digits`; unset, the step decides how many decimals show. */
    get digits(): number {
        return this._digits ?? this._countDecimals(this._state.adjustment.stepIncrement);
    }

    set digits(value: number) {
        this.setAttribute('digits', String(value));
    }

    private get _digits(): number | null {
        const declared = Number.parseInt(this.getAttribute('digits') ?? '', 10);
        return declared >= 0 ? declared : null;
    }

    private _roundToStep(n: number): number {
        if (!Number.isFinite(n)) return n;
        const decimals = this.digits;
        return decimals > 0 ? parseFloat(n.toFixed(decimals)) : n;
    }

    private _countDecimals(n: number): number {
        const s = String(n);
        const dot = s.indexOf('.');
        return dot === -1 ? 0 : s.length - dot - 1;
    }

    private _formatValue(v: number): string {
        const decimals = this.digits;
        return decimals > 0 ? v.toFixed(decimals) : String(v);
    }
}

rowDerivesFrom(AdwSpinRow, AdwActionRow);
customElements.define('adw-spin-row', AdwSpinRow);
