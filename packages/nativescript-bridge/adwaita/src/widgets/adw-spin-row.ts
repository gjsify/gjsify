// AdwSpinRow — a Libadwaita-style numeric spin row for NativeScript.
//
// Extends {@link AdwActionRow} and installs a REAL NativeScript stepper in the
// suffix slot: a `[−] value [+]` triplet (`Button` / `Label` / `Button` in a
// horizontal `StackLayout`). The row has the two properties `Adw.SpinRow` has:
// `value` and `adjustment`. Pressing a button steps by the adjustment's
// `stepIncrement`, clamps into its range and emits a `notify::value` event (GObject
// signal naming).
//
// `min` / `max` / `step` ARE GONE, and the range they spelled is one value now:
// `Adw.SpinRow` has no such properties — it has an `adjustment`, and so does this row
// (ADR 0047). The portable `AdwAdjustment` is `@gjsify/adwaita-core`'s, the same value
// the browser element and the React Native widget take, so one authored range moves
// between the surfaces unchanged.
//
// The adjustment STATE MACHINE (clamping on every mutation, `increment`/`decrement`
// stepping, the `changed`/`value-changed` signal split and the programmatic-vs-
// interactive notify split) is HEADLESS and lives in `@gjsify/adwaita-core` (ADR
// 0004) as {@link SpinState}; this class composes it and keeps only the NS render
// half: the value `Label` + the ± stepper `AdwImageButton`s + the `notify::value`
// GObject-style signal — all driven by the state object (a programmatic set
// refreshes the label silently, a stepper press re-emits `notify::value`).
//
// Visual spec ported from `@gjsify/adwaita-web`'s `_spin_row.scss`.
// Reference: refs/libadwaita/src/stylesheet/widgets/_spin-button.scss
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { StackLayout, TextField } from '@nativescript/core';
import type { EventData, View } from '@nativescript/core';
import { valueDecreaseSymbolic, valueIncreaseSymbolic } from '@gjsify/adwaita-icons/actions';
import { SpinState, parseAdjustment } from '@gjsify/adwaita-core';
import type { AdwAdjustment, AdwAdjustmentInput } from '@gjsify/adwaita-core';
import { AdwActionRow } from './adw-action-row.js';
import { AdwImageButton } from './adw-image-button.js';
import { formatSpinValue, parseSpinText } from './spin-text.js';
import { builderSlotsOf, resolveBuilderSlot } from './builder-slots.js';
import { xmlBoolean, xmlNumber } from './xml-values.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';

// Re-export the headless state machine so consumers can reach it from
// `@gjsify/adwaita-nativescript` unchanged.
export { SpinState } from '@gjsify/adwaita-core';
export type { AdwAdjustment, AdwAdjustmentInput, SpinStateChange, SpinStateListener } from '@gjsify/adwaita-core';

/** Event name emitted when {@link AdwSpinRow.value} changes. Mirrors GObject `notify::value`. */
export const NOTIFY_VALUE = 'notify::value';

/** Payload of the `notify::value` event. */
export interface NotifyValueEventData extends EventData {
    /** The new numeric value (already clamped into the adjustment's range). */
    value: number;
}

export class AdwSpinRow extends AdwActionRow {
    static readonly GTypeName: string = 'AdwSpinRow';

    static override readonly emittedSignals: readonly string[] = [...super.emittedSignals, NOTIFY_VALUE];

    /**
     * The action row's edges, plus `adjustment`: `adjustment: Adjustment { … }` in a `.blp`
     * places a `Gtk.Adjustment` at the property it sets.
     */
    static readonly builderSlots: readonly string[] = builderSlotsOf(
        [...AdwActionRow.builderSlots, 'adjustment'],
        'suffix',
    );

    /** The `−` decrement button (circular icon button, value-decrease symbolic). */
    protected readonly _minusButton: AdwImageButton;
    /** The `+` increment button (circular icon button, value-increase symbolic). */
    protected readonly _plusButton: AdwImageButton;
    /** The value before the stepper buttons, which can be typed over. */
    protected readonly _field: TextField;
    /** The headless adjustment: clamp, step and the two signals (ADR 0004, ADR 0047). */
    private readonly _state = new SpinState();
    private _digits = 0;
    private _numeric = false;
    /** What the field says and the state does not know yet. */
    private _typed: string | null = null;
    private _painting = false;

    constructor(props?: ConstructProps<AdwSpinRow>) {
        super();

        this.className = 'adw-row adw-action-row adw-spin-row';

        const control = new StackLayout();
        control.orientation = 'horizontal';
        control.className = 'adw-spin-control';

        const field = new TextField();
        field.className = 'adw-spin-value';
        field.returnKeyType = 'done';
        // Android draws the underline of its field as a background, which no rule of the theme can take off.
        field.set('backgroundColor', 'transparent');

        // REAL Adwaita symbolic icons in circular flat buttons (value-decrease /
        // value-increase), matching Adw.SpinRow's stepper — not `−`/`+` glyphs.
        const minus = new AdwImageButton();
        minus.iconName = valueDecreaseSymbolic;
        minus.className = `${minus.className} adw-spin-button adw-spin-minus`.trim();

        const plus = new AdwImageButton();
        plus.iconName = valueIncreaseSymbolic;
        plus.className = `${plus.className} adw-spin-button adw-spin-plus`.trim();

        // Native order: the value sits BEFORE the stepper buttons (`16  −  +`).
        control.addChild(field);
        control.addChild(minus);
        control.addChild(plus);
        this.add_suffix(control);

        this._minusButton = minus;
        this._plusButton = plus;
        this._field = field;
        this._syncKeyboard();
        this._paint();

        // The core state drives the label on every change and the notify::value
        // on an interactive stepper press.
        this._state.subscribe((change) => {
            if (!this._painting) this._paint();
            if (change.interactive) {
                const data: NotifyValueEventData = {
                    eventName: NOTIFY_VALUE,
                    object: this,
                    value: change.value,
                };
                this.notify(data);
            }
        });

        minus.addEventListener('tap', () => {
            this._finishTyping();
            this._state.decrement();
        });
        plus.addEventListener('tap', () => {
            this._finishTyping();
            this._state.increment();
        });
        field.addEventListener('textChange', () => {
            if (!this._painting) this._typed = field.text;
        });
        field.addEventListener('blur', () => this._finishTyping());
        field.addEventListener('returnPress', () => this._finishTyping());

        applyConstructProps(this, props);
    }

    /**
     * XML inflation: a child at `adjustment` is the row's range, written through the same
     * setter as the property — a `Gtk.Adjustment` is already an `AdwAdjustmentInput`.
     * Everything else is a row edge, as on any action row.
     */
    _addChildFromBuilder(name: string, child: View): void {
        if (resolveBuilderSlot(name, ['adjustment'], 'edge') === 'adjustment') {
            this.adjustment = child as unknown as AdwAdjustmentInput;
            return;
        }
        super._addChildFromBuilder(name, child);
    }

    /**
     * `Adw.SpinRow:value`, always within the adjustment's range.
     *
     * A READ TAKES IN WHAT IS TYPED. In GTK a click on a button takes the focus from the field, and
     * that commits the text. A tap here leaves the focus where it is, so a "Save" button would read
     * the number from before the typing.
     */
    get value(): number {
        this._takeTyped();
        return this._state.value;
    }

    set value(v: number | string) {
        this._typed = null;
        this._state.setValue(xmlNumber(v, this._state.value));
        this._paint();
    }

    /** `Adw.SpinRow:digits` — how many decimal places the row shows and rounds typed text to. */
    get digits(): number {
        return this._digits;
    }

    set digits(v: number | string) {
        this._digits = Math.min(20, Math.max(0, Math.trunc(xmlNumber(v, this._digits))));
        this._syncKeyboard();
        this._paint();
    }

    /** `Adw.SpinRow:numeric` — held; the platform's number keyboard types nothing else anyway. */
    get numeric(): boolean {
        return this._numeric;
    }

    set numeric(v: boolean | string) {
        this._numeric = xmlBoolean(v, this._numeric);
    }

    /** `adw_spin_row_update`: read the text now, and show the value it became. */
    update(): void {
        this._finishTyping();
    }

    private _takeTyped(): void {
        const typed = this._typed;
        if (typed === null) return;
        this._typed = null;
        // The text stays as typed: rewriting it under the cursor would disturb the person.
        this._painting = true;
        const moved = this._state.setValue(parseSpinText(typed, this._digits));
        this._painting = false;
        if (!moved) return;
        this.notify({ eventName: NOTIFY_VALUE, object: this, value: this._state.value } as NotifyValueEventData);
    }

    private _finishTyping(): void {
        this._takeTyped();
        this._paint();
    }

    private _paint(): void {
        this._painting = true;
        this._field.text = formatSpinValue(this._state.value, this._digits);
        this._painting = false;
    }

    /** `number` types a sign and a decimal point, `integer` neither. */
    private _syncKeyboard(): void {
        const plain = this._digits === 0 && this._state.adjustment.lower >= 0;
        this._field.keyboardType = plain ? 'integer' : 'number';
    }

    /**
     * The numeric range this row steps through — `Adw.SpinRow:adjustment`.
     *
     * Reads back whole; writes MERGE, so `adjustment = { upper: 20 }` moves one bound and
     * leaves the rest, the value included (re-clamped if the move came under it). From XML
     * it is a JSON object — `adjustment='{"lower":1,"upper":20}'` — which is why the setter
     * takes a string: NativeScript's XML builder assigns attributes verbatim, so a
     * non-string property needs its own door (see `xml-values.ts`).
     */
    get adjustment(): AdwAdjustment {
        return this._state.adjustment;
    }

    set adjustment(v: AdwAdjustmentInput | string) {
        this._state.configure(typeof v === 'string' ? parseAdjustment(v) : v);
        this._syncKeyboard();
    }
}
