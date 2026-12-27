// The widgets at one end of a row, behind `add_prefix` / `add_suffix`.
//
// libadwaita keeps a box per end (`priv->prefixes`, `priv->suffixes`). A row usually has one widget
// there, so the box is only made for the second: a single one sits in the grid cell itself, and
// a list of a hundred rows does not lay out two hundred empty boxes.
//
// Reference: refs/libadwaita/src/adw-action-row.c (adw_action_row_add_prefix, adw_action_row_add_suffix)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { GridLayout, StackLayout, type View } from '@nativescript/core';

import { dropPlaceClass } from './style-classes.js';

export class RowEdge {
    /** In the order they were added. */
    private readonly _views: View[] = [];
    private _box: StackLayout | null = null;

    /** `first`: the cell comes before the row's own children, as the prefixes do in the widget tree. */
    constructor(
        private readonly _grid: GridLayout,
        private readonly _column: number,
        private readonly _first: boolean,
    ) {}

    /** The widget added last and still here. */
    get newest(): View | null {
        return this._views.at(-1) ?? null;
    }

    has(view: View): boolean {
        return this._views.includes(view);
    }

    /** Put `view` in front of or behind the widgets already at this end. */
    add(view: View, where: 'start' | 'end'): void {
        const [alone] = this._views;
        this._views.push(view);
        if (alone === undefined && this._box === null) {
            this._place(view);
            return;
        }
        if (this._box === null) {
            this._box = new StackLayout();
            this._box.orientation = 'horizontal';
            this._box.verticalAlignment = 'middle';
            // Children that wrap leave room over, and a suffix keeps to the edge of the row.
            this._box.horizontalAlignment = this._first ? 'left' : 'right';
            this._grid.removeChild(alone);
            this._box.addChild(alone);
            this._place(this._box);
        }
        if (where === 'start') this._box.insertChild(view, 0);
        else this._box.addChild(view);
    }

    remove(view: View): void {
        const at = this._views.indexOf(view);
        if (at === -1) return;
        this._views.splice(at, 1);
        (this._box ?? this._grid).removeChild(view);
        dropPlaceClass(view, this._first ? 'adw-row-prefix' : 'adw-row-suffix');
    }

    private _place(view: View): void {
        GridLayout.setColumn(view, this._column);
        if (this._first) this._grid.insertChild(view, 0);
        else this._grid.addChild(view);
    }
}
