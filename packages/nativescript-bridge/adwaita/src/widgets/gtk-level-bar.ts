// GtkLevelBar — how far a value is between two bounds, for NativeScript.
//
// CONTINUOUS only, drawn like `Gtk.ProgressBar`: a trough with a fill whose two star columns share
// the width. The discrete mode and the `low` / `high` / `full` offsets, which only change
// colours, are not here.
//
// Reference: refs/gtk/gtk/gtklevelbar.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { GridLayout, ItemSpec, View } from '@nativescript/core';

import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { AdwStyledLayoutBase } from './styled-layout-base.js';
import { xmlNumber } from './xml-values.js';

export class GtkLevelBar extends AdwStyledLayoutBase {
    static readonly GTypeName: string = 'GtkLevelBar';

    private readonly _trough = new GridLayout();
    private _value = 0;
    private _minValue = 0;
    private _maxValue = 1;

    constructor(props?: ConstructProps<GtkLevelBar>) {
        super();
        this.addColumn(new ItemSpec(1, 'star'));
        this.addRow(new ItemSpec(1, 'auto'));
        this._trough.className = 'adw-progress-bar-trough';
        const fill = new View();
        fill.className = 'adw-progress-bar-progress';
        this._trough.addChild(fill);
        this.addChild(this._trough);
        // `gtk_widget_class_set_accessible_role (…, GTK_ACCESSIBLE_ROLE_METER)`; the closest one here.
        this.accessibilityRole = 'progressbar';
        this._draw();
        applyConstructProps(this, props);
    }

    /** `Gtk.LevelBar:value` — kept between the two bounds. */
    get value(): number {
        return this._value;
    }

    set value(value: number | string) {
        this._value = Math.min(this._maxValue, Math.max(this._minValue, xmlNumber(value, this._value)));
        this._draw();
    }

    /** `Gtk.LevelBar:min-value`. */
    get minValue(): number {
        return this._minValue;
    }

    set minValue(value: number | string) {
        this._minValue = xmlNumber(value, this._minValue);
        this.value = this._value;
    }

    /** `Gtk.LevelBar:max-value`. */
    get maxValue(): number {
        return this._maxValue;
    }

    set maxValue(value: number | string) {
        this._maxValue = xmlNumber(value, this._maxValue);
        this.value = this._value;
    }

    private _draw(): void {
        const range = this._maxValue - this._minValue;
        const share = range > 0 ? (this._value - this._minValue) / range : 0;
        this._trough.removeColumns();
        this._trough.addColumn(new ItemSpec(share, 'star'));
        this._trough.addColumn(new ItemSpec(1 - share, 'star'));
        this.accessibilityValue = `${Math.round(share * 100)} %`;
    }
}
