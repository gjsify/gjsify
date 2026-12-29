// GtkActionBar — GTK's bottom bar for NativeScript: widgets packed from the start, from
// the end, and one in the centre.
//
// Renders a REAL NativeScript `GridLayout` of three columns — a horizontal start box, the
// centre widget, a horizontal end box — over the headerbar-toned surface libadwaita gives
// `actionbar > revealer > box`. NAMED FOR THE LIBRARY THAT OWNS THE GTYPE (ADR 0034
// clause 1): libadwaita only styles it.
//
// THE PLACEMENT IS GtkBuildable's (gtkactionbar.c:220): `[start]` packs from the start,
// `[end]` from the end, `[center]` is the centre widget, and a child with no type packs
// from the start. There is NO `center-widget` slot: GTK has `set_center_widget` but no
// property of that name, so `Gtk.Builder` refuses a `.blp` writing `center-widget:`
// ("Invalid property: GtkActionBar.center-widget", measured on GTK 4.22). Packing from
// the end PREPENDS (`gtk_box_insert_child_after (end_box, child, NULL)`), so the first
// widget packed sits nearest the edge — the rule `AdwHeaderBar.pack_end` already follows.
//
// Reference: refs/gtk/gtk/gtkactionbar.c
// Reference: refs/libadwaita/src/stylesheet/widgets/_toolbars.scss (GtkActionBar)
// Copyright (c) The GTK Team. LGPLv2.1+.

import type { View } from '@nativescript/core';
import { GridLayout, ItemSpec } from '@nativescript/core';

import { createBoxView } from './box-view.js';
import { builderSlotsOf, resolveBuilderSlot } from './builder-slots.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { GtkBox } from './gtk-box.js';
import { withSignals } from './signals.js';
import { CHILDREN_EXPAND_CHANGED, computesExpand } from './widget-layout.js';
import { xmlBoolean } from './xml-values.js';

/** The child types GtkBuildable honours (gtkactionbar.c:227-234). */
const ACTION_BAR_SLOTS = ['start', 'center', 'end'] as const;

/** `actionbar > revealer > box > box.start { border-spacing: 6px }` (_toolbars.scss). */
const SPACING = 6;

export class GtkActionBar extends withSignals(GridLayout) {
    static readonly GTypeName: string = 'GtkActionBar';

    /** The names this widget's `_addChildFromBuilder` honours — see `./builder-slots.ts`. */
    static readonly builderSlots: readonly string[] = builderSlotsOf(ACTION_BAR_SLOTS, 'start');

    private readonly _startBox: GtkBox;
    private readonly _endBox: GtkBox;
    private _centerWidget: View | null = null;
    private _revealed = true;

    constructor(props?: ConstructProps<GtkActionBar>) {
        super();

        this.className = 'adw-action-bar';
        this.addRow(new ItemSpec(1, 'auto'));

        const startBox = new GtkBox({ spacing: SPACING, styleClasses: 'adw-action-bar-start' });
        GridLayout.setColumn(startBox, 0);
        this.addChild(startBox);
        this._startBox = startBox;

        const endBox = new GtkBox({ spacing: SPACING, styleClasses: 'adw-action-bar-end' });
        GridLayout.setColumn(endBox, 2);
        this.addChild(endBox);
        this._endBox = endBox;
        this._layOutColumns();
        for (const box of [startBox, endBox])
            box.addEventListener(CHILDREN_EXPAND_CHANGED, () => this._layOutColumns());

        applyConstructProps(this, props);
    }

    /** With less room than the parts want, the labels in them give way as in a `Gtk.Box` (`box-view.ts`). */
    createNativeView(): object {
        return createBoxView(this, { gap: () => 0 }) ?? super.createNativeView();
    }

    /** Pack a widget from the start — `gtk_action_bar_pack_start`, an append. */
    pack_start(view: View): void {
        this._startBox.addChild(view);
    }

    /** Pack a widget from the end — `gtk_action_bar_pack_end`, a PREPEND. */
    pack_end(view: View): void {
        this._endBox.insertChild(view, 0);
    }

    /** `gtk_action_bar_set_center_widget` — replaces the previous centre; `null` clears it. */
    set_center_widget(view: View | null): void {
        if (this._centerWidget) this.removeChild(this._centerWidget);
        this._centerWidget = view;
        if (view) {
            view.verticalAlignment = 'middle';
            GridLayout.setColumn(view, 1);
            this.addChild(view);
        }
        this._layOutColumns();
    }

    /**
     * `star, auto, star` around a centre widget: the ends share what it leaves, so it stays in the
     * middle however unequal they are — a `GtkCenterBox`. Without one there is nothing to hold in
     * the middle: each end has the room it wants instead of at most half of the bar, and one with an
     * expanding child takes what the other leaves.
     */
    private _layOutColumns(): void {
        const centered = this._centerWidget !== null;
        const [start, end] = [this._startBox, this._endBox].map((box) => computesExpand(box, 'horizontal'));
        this._startBox.horizontalAlignment = start ? 'stretch' : 'left';
        this._endBox.horizontalAlignment = end ? 'stretch' : 'right';
        this.removeColumns();
        for (const star of [centered || start, !centered && !start && !end, centered || end]) {
            this.addColumn(new ItemSpec(1, star ? 'star' : 'auto'));
        }
    }

    /** `gtk_action_bar_remove` — from whichever of the three places holds it. */
    remove(view: View): void {
        if (view === this._centerWidget) this.set_center_widget(null);
        else if (view.parent === this._startBox) this._startBox.removeChild(view);
        else if (view.parent === this._endBox) this._endBox.removeChild(view);
        else throw new TypeError('GtkActionBar.remove(): the view is not in this bar.');
    }

    /** The centre widget, or `null`. */
    get centerWidget(): View | null {
        return this._centerWidget;
    }

    /** The start box — what {@link pack_start} appends to. */
    get startBox(): GtkBox {
        return this._startBox;
    }

    /** The end box — what {@link pack_end} prepends to. */
    get endBox(): GtkBox {
        return this._endBox;
    }

    /** XML inflation — route a template's child through the packing API. */
    _addChildFromBuilder(name: string, view: View): void {
        switch (resolveBuilderSlot(name, ACTION_BAR_SLOTS, 'start')) {
            case 'center':
                this.set_center_widget(view);
                return;
            case 'end':
                this.pack_end(view);
                return;
            default:
                this.pack_start(view);
        }
    }

    /** `GtkActionBar:revealed` — whether the bar shows its contents. Default `true`. */
    get revealed(): boolean {
        return this._revealed;
    }

    set revealed(raw: boolean | string) {
        this._revealed = xmlBoolean(raw, this._revealed);
        this.visibility = this._revealed ? 'visible' : 'collapse';
    }
}
