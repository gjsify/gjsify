// GtkCenterBox — three children, the middle one centred, for NativeScript.
//
// `star, auto, star`: the two sides share what the centre leaves, so the centre stays in the
// middle however unequal they are. A vertical box uses the same tracks as rows.
//
// Reference: refs/gtk/gtk/gtkcenterbox.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { GridLayout, ItemSpec, type View } from '@nativescript/core';

import { builderSlotsOf, resolveBuilderSlot } from './builder-slots.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { GTK_ORIENTATIONS } from './gtk-enums.js';
import { AdwStyledLayoutBase } from './styled-layout-base.js';
import { transitionNick } from './transition-type.js';

const CENTER_BOX_SLOTS = ['start', 'center', 'end'] as const;
type Slot = (typeof CENTER_BOX_SLOTS)[number];

/** `[start]` names a child type and `start-widget:` a property; a `.blp` may write either. */
const CENTER_BOX_PROPERTIES = ['start-widget', 'center-widget', 'end-widget'] as const;

export class GtkCenterBox extends AdwStyledLayoutBase {
    static readonly GTypeName: string = 'GtkCenterBox';

    static readonly builderSlots: readonly string[] = builderSlotsOf(
        [...CENTER_BOX_SLOTS, ...CENTER_BOX_PROPERTIES],
        'start',
    );

    private readonly _held: Record<Slot, View | null> = { start: null, center: null, end: null };
    private _orientation: (typeof GTK_ORIENTATIONS)[number] = 'horizontal';

    constructor(props?: ConstructProps<GtkCenterBox>) {
        super();
        this._layoutTracks();
        applyConstructProps(this, props);
    }

    /** `Gtk.CenterBox:start-widget`. */
    get startWidget(): View | null {
        return this._held.start;
    }

    set startWidget(view: View | null) {
        this._put('start', view);
    }

    /** `Gtk.CenterBox:center-widget`. */
    get centerWidget(): View | null {
        return this._held.center;
    }

    set centerWidget(view: View | null) {
        this._put('center', view);
    }

    /** `Gtk.CenterBox:end-widget`. */
    get endWidget(): View | null {
        return this._held.end;
    }

    set endWidget(view: View | null) {
        this._put('end', view);
    }

    /** `Gtk.Orientable:orientation`. */
    get orientation(): (typeof GTK_ORIENTATIONS)[number] {
        return this._orientation;
    }

    set orientation(value: (typeof GTK_ORIENTATIONS)[number] | number) {
        this._orientation = transitionNick(value, GTK_ORIENTATIONS, 'Gtk.Orientation');
        this._layoutTracks();
        for (const slot of CENTER_BOX_SLOTS) this._place(slot);
    }

    _addChildFromBuilder(name: string, view: View): void {
        this._put(resolveBuilderSlot(name.replace(/-widget$/, ''), CENTER_BOX_SLOTS, 'start'), view);
    }

    private _put(slot: Slot, view: View | null): void {
        const held = this._held[slot];
        if (held === view) return;
        if (held !== null) this.removeChild(held);
        this._held[slot] = view ?? null;
        if (view === null) return;
        this._place(slot);
        this.addChild(view);
    }

    private _place(slot: Slot): void {
        const view = this._held[slot];
        if (view === null) return;
        const track = CENTER_BOX_SLOTS.indexOf(slot);
        const horizontal = this._orientation === 'horizontal';
        GridLayout.setColumn(view, horizontal ? track : 0);
        GridLayout.setRow(view, horizontal ? 0 : track);
        // An outer child is as big as it asks for and sits at its own end, unless it expands.
        if (slot === 'center' || (view as View & { hexpand?: boolean }).hexpand === true) return;
        if (horizontal) view.horizontalAlignment = slot === 'start' ? 'left' : 'right';
        else view.verticalAlignment = slot === 'start' ? 'top' : 'bottom';
    }

    private _layoutTracks(): void {
        const tracks = [new ItemSpec(1, 'star'), new ItemSpec(1, 'auto'), new ItemSpec(1, 'star')];
        this.removeColumns();
        this.removeRows();
        const horizontal = this._orientation === 'horizontal';
        for (const track of tracks) {
            if (horizontal) this.addColumn(track);
            else this.addRow(track);
        }
        if (horizontal) this.addRow(new ItemSpec(1, 'star'));
        else this.addColumn(new ItemSpec(1, 'star'));
    }
}
