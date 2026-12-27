// GtkBox — the plain one-axis container, for NativeScript.
//
// NAMED FOR THE LIBRARY THAT OWNS THE GTYPE (ADR 0034 clause 1). libadwaita ships no box
// type; `GtkBox` is GTK's, and libadwaita only styles what a caller puts in one. So this is
// `Gtk.Box` and there is no `adw-` spelling of it.
//
// WHY IT EXISTS AT ALL, when `@nativescript/core` already has a `StackLayout`. Because the
// gallery measured what its absence cost: every documented snippet that needed a box
// reached for `@nativescript/core` directly, and a pane that imports the platform's
// primitives is a DIFFERENT PROGRAM from the `gjs` pane beside it, not the same one spelled
// for another runtime (ADR 0034 § Amendment 14's `composition` kind).
//
// A ONE-AXIS `GridLayout` AND NOT A `StackLayout` (`box-layout.ts` has the reasoning): a
// `*` track per child that expands and an `auto` track for the rest is how this platform
// hands spare space to `hexpand` / `vexpand`, a `pixel` track between children is the
// `spacing`, and every track is `*` for `homogeneous`. What the box adds on top of the
// platform is what it has no word for:
//
//   · `spacing`, as the gap tracks;
//   · `append`/`prepend`/`remove`/`insert_child_after`/`reorder_child_after`, GTK's own
//     child verbs, with `gtk_widget_insert_after`'s NULL-means-FIRST rule;
//   · `add_css_class` and its siblings (`AdwStyledLayoutBase`), the line every Adwaita
//     snippet uses to give a widget a look.
//
// `orientation` IS THE BOX'S OWN, and its default is GTK's: `horizontal`
// (`gtkorientable.c`, and the shared `BOX_ORIENTATION_VECTORS`). A `GridLayout` has no
// orientation property of its own, so there is no platform accessor this could shadow.
//
// WHAT IT DOES NOT DO: `baseline-child` and `baseline-position` are declared gaps in
// `check-nativescript-widget-coverage.mjs`. NativeScript aligns boxes rather than text
// baselines — the same absence `gtk-align.ts` already declares for the three baseline members
// of `Gtk.Align`.
//
// Reference: refs/gtk gtk/gtkbox.c (GtkBox)
// Copyright (c) The GTK Team. LGPLv2.1+.

import { GridLayout, ItemSpec, type View } from '@nativescript/core';

import {
    boxChildTrack,
    boxPlacementStart,
    boxSpacingChanges,
    boxTrackDiff,
    boxTrackPlan,
    DEFAULT_BOX_SPACING,
    normalizeBoxSpacing,
    resolveBoxChildOrder,
    type BoxOrientation,
    type BoxTrack,
} from './box-layout.js';
import { normalizeBoxOrientation } from '@gjsify/adwaita-core';
import { xmlBoolean, xmlNumber } from './xml-values.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { AdwStyledLayoutBase } from './styled-layout-base.js';
import { createBoxView } from './box-view.js';
import { linkChildren, unlinkChild } from './linked.js';
import {
    CHILDREN_EXPAND,
    CHILDREN_EXPAND_CHANGED,
    computesExpand,
    NOTIFY_HEXPAND,
    NOTIFY_VEXPAND,
    NOTIFY_VISIBLE,
} from './widget-layout.js';

export { DEFAULT_BOX_SPACING };

export class GtkBox extends AdwStyledLayoutBase {
    static readonly GTypeName: string = 'GtkBox';

    private _spacing = DEFAULT_BOX_SPACING;
    private _orientation: BoxOrientation = 'horizontal';
    private _homogeneous = false;
    private _linked = false;
    private _childrenExpand: readonly [boolean, boolean] = [false, false];
    // The track list along the axis as it was last APPLIED, the axis it was applied for, and
    // the specs that carry it. NOT `_rows`/`_cols`: `GridLayoutBase` owns those and assigns
    // them in its constructor, so a subclass field of either name replaces the platform's own
    // list — and `getRows()` / `getColumns()` hand out a copy, which is a per-call O(n) the
    // whole point of the diff is to avoid. The specs this box made itself are the same list.
    private _tracks: readonly BoxTrack[] = [];
    private _tracksVertical: boolean | null = null;
    private readonly _specs: ItemSpec[] = [];
    // The children in the order their cells were last written, for {@link boxPlacementStart}.
    private _placed: readonly View[] = [];
    private readonly _followers = new Map<View, () => void>();

    constructor(props?: ConstructProps<GtkBox>) {
        super();

        // NO BASE CLASS OF ITS OWN, so the constructor writes no `className` at all.
        // GTK's `box` is a CSS NAME, never a member of `css-classes`
        // (`gtk_widget_get_css_classes` on a fresh box answers `[]`), and there is no
        // Adwaita fill, radius or padding for a box to carry — the widgets inside it are
        // what libadwaita styles. So `className` holds exactly what a caller puts there, and
        // an untouched box leaves the property as NativeScript left it rather than writing an
        // empty string through the CSS engine.

        applyConstructProps(this, props);
    }

    /** The platform's grid, or one that cuts labels where the box gets too little (`box-view.ts`). */
    createNativeView(): object {
        const gap = () => (this._orientation === 'vertical' || this._homogeneous ? null : this._spacing);
        return createBoxView(this, { gap }) ?? super.createNativeView();
    }

    // --- child list ---

    /** Append a child — `gtk_box_append`. */
    append(view: View): void {
        this.addChild(view);
    }

    /** Insert a child at the START — `gtk_box_prepend`. */
    prepend(view: View): void {
        this.insertChild(view, 0);
    }

    /** Remove a previously-added child — `gtk_box_remove`. */
    remove(view: View): void {
        this.removeChild(view);
    }

    /**
     * Every path a child can enter by — `append()`, a direct `addChild()`, and XML
     * inflation through `_addChildFromBuilder` — ends in one of these three, which is why
     * the tracks are planned here and not in `append()`. `AdwWrapBox` records the incident
     * that rule comes from: applied in `append()` only, a child declared in markup got no
     * spacing at all.
     */
    addChild(view: View): void {
        super.addChild(view);
        this._follow(view);
        this._applyChildren();
    }

    insertChild(child: View, atIndex: number): boolean {
        const inserted = super.insertChild(child, atIndex);
        this._follow(child);
        this._applyChildren();
        return inserted;
    }

    removeChild(view: View): void {
        this._unfollow(view);
        super.removeChild(view);
        this._applyChildren();
    }

    /**
     * `gtk_box_insert_child_after`.
     *
     * A NULL/absent `sibling` inserts at the FIRST position, not the last —
     * `gtk_widget_insert_after`'s documented rule. Returns whether the insert happened; a
     * refusal is where C would have hit a `g_return_if_fail`.
     */
    insert_child_after(view: View, sibling: View | null = null): boolean {
        return this._applyOrder('insert-after', view, sibling);
    }

    /** `gtk_box_reorder_child_after`. Same NULL rule. */
    reorder_child_after(view: View, sibling: View | null = null): boolean {
        return this._applyOrder('reorder-after', view, sibling);
    }

    // --- properties ---

    /** `Gtk.Box:spacing` — the gap between children, in DIPs. Defaults to 0, as in C. */
    get spacing(): number {
        return this._spacing;
    }

    set spacing(value: number | string) {
        // `xmlNumber` and not `normalizeBoxSpacing` alone: `Gtk.Box:spacing` is an `int`,
        // so a CSS-ish `"12px"` is not a spacing GTK has — unlike the clamp's `maximum-size`,
        // which is a LENGTH and is why `normalizeClampSize` is declared string-tolerant.
        const next = xmlNumber(value, this._spacing);
        if (!boxSpacingChanges(this._spacing, next)) return;
        this._spacing = normalizeBoxSpacing(next);
        this._applyChildren();
        this.notify({ eventName: 'notify::spacing', object: this });
    }

    /** `Gtk.Orientable:orientation` — `horizontal` (the default) or `vertical`. */
    get orientation(): BoxOrientation {
        return this._orientation;
    }

    set orientation(value: BoxOrientation) {
        // `Gtk.Orientation.VERTICAL` is 1 — a number from a GJS snippet — and the type names the
        // nicks an attribute carries; `normalizeBoxOrientation` is the shared reading of both.
        const next = normalizeBoxOrientation((value as unknown) === 1 ? 'vertical' : value);
        if (next === this._orientation) return;
        this._orientation = next;
        this._applyChildren();
        this.notify({ eventName: 'notify::orientation', object: this });
    }

    /** `Gtk.Box:homogeneous` — every child the same share of the axis (`*` tracks). */
    get homogeneous(): boolean {
        return this._homogeneous;
    }

    set homogeneous(value: boolean | string) {
        const next = xmlBoolean(value, this._homogeneous);
        if (next === this._homogeneous) return;
        this._homogeneous = next;
        this._applyChildren();
    }

    // --- layout ---

    private _childViews(): View[] {
        const views: View[] = [];
        for (let i = 0; i < this.getChildrenCount(); i++) views.push(this.getChildAt(i));
        return views;
    }

    private _applyOrder(op: 'insert-after' | 'reorder-after', view: View, sibling: View | null): boolean {
        const children = this._childViews();
        const next = resolveBoxChildOrder({ children, child: view, sibling, op });
        if (next === null) return false;
        // `insertChild` does not MOVE an existing child, so a reorder detaches first. An
        // insert never needs it — the resolver only accepted the child because it has no
        // parent in this box.
        if (children.includes(view)) this.removeChild(view);
        this.insertChild(view, next.indexOf(view));
        return true;
    }

    /** Re-plan when a child's `hexpand` / `vexpand` changes after it was added. */
    private _follow(view: View): void {
        if (this._followers.has(view)) return;
        const follower = () => this._applyChildren();
        this._followers.set(view, follower);
        view.addEventListener(NOTIFY_HEXPAND, follower);
        view.addEventListener(NOTIFY_VEXPAND, follower);
        view.addEventListener(CHILDREN_EXPAND_CHANGED, follower);
        view.addEventListener(NOTIFY_VISIBLE, follower);
    }

    private _unfollow(view: View): void {
        const follower = this._followers.get(view);
        if (follower === undefined) return;
        view.removeEventListener(NOTIFY_HEXPAND, follower);
        view.removeEventListener(NOTIFY_VEXPAND, follower);
        view.removeEventListener(CHILDREN_EXPAND_CHANGED, follower);
        view.removeEventListener(NOTIFY_VISIBLE, follower);
        unlinkChild(view);
        this._followers.delete(view);
    }

    /**
     * Give every child its track and the box the track list that matches.
     *
     * RE-PLANNED FROM THE WHOLE SET, APPLIED AS A DIFF. Adding a second child changes the
     * FIRST one's answer too when the box is re-ordered, and a removal shifts every index
     * after it, so the plan is always read off every child. But this runs on EVERY
     * `addChild` / `insertChild` / `removeChild`, and re-adding every `ItemSpec` and
     * re-writing every cell made that quadratic in the child count — `boxTrackDiff` and
     * `boxPlacementStart` hold the measurement and the reasoning. An append and a
     * remove-from-the-end are one track pair and one cell each.
     */
    private _applyChildren(): void {
        const vertical = this._orientation === 'vertical';
        const children = this._childViews();
        this._passExpandOn(children);
        const expands = children.map((child) =>
            child.visibility === 'collapse' ? null : computesExpand(child, this._orientation),
        );
        const plan = boxTrackPlan(expands, this._spacing, this._homogeneous);

        if (vertical !== this._tracksVertical) {
            // The axis itself moved, so the along-tracks are now the cross axis and there is
            // no leading run to keep: the grid starts over. The cross axis is one `*` track —
            // a child's own `halign` / `valign` place it in it.
            this.removeColumns();
            this.removeRows();
            if (vertical) this.addColumn(new ItemSpec(1, 'star'));
            else this.addRow(new ItemSpec(1, 'star'));
            this._tracksVertical = vertical;
            this._tracks = [];
            this._specs.length = 0;
            this._placed = [];
        }

        const { keep, add } = boxTrackDiff(this._tracks, plan);
        if (keep < this._tracks.length || add.length > 0) {
            while (this._specs.length > keep) {
                const spec = this._specs.pop();
                if (vertical) this.removeRow(spec);
                else this.removeColumn(spec);
            }
            for (const { unit, value } of add) {
                const spec = new ItemSpec(value, unit);
                this._specs.push(spec);
                if (vertical) this.addRow(spec);
                else this.addColumn(spec);
            }
            this._tracks = plan;
        }

        for (let index = boxPlacementStart(this._placed, children); index < children.length; index += 1) {
            const child = children[index];
            GridLayout.setColumn(child, vertical ? 0 : boxChildTrack(index));
            GridLayout.setRow(child, vertical ? boxChildTrack(index) : 0);
        }
        this._placed = children;
        this._relink();
    }

    protected _restyle(): void {
        super._restyle();
        this._relink();
    }

    /** `.linked` joins the visible children, so it follows the children, their order and the class. */
    private _relink(): void {
        const linked = this.has_css_class('linked');
        // Nearly every box is not linked, and this runs on every child that comes or goes.
        if (!linked && !this._linked) return;
        this._linked = linked;
        linkChildren(this._childViews(), this._orientation, linked);
    }

    /** What this box answers for its children, for the container around it. */
    get [CHILDREN_EXPAND](): readonly [boolean, boolean] {
        return this._childrenExpand;
    }

    /** A hidden child asks for nothing, as in `gtk_widget_compute_expand`. */
    private _passExpandOn(children: readonly View[]): void {
        const shown = children.filter((child) => child.visibility !== 'collapse');
        const next = (['horizontal', 'vertical'] as const).map((axis) =>
            shown.some((child) => computesExpand(child, axis)),
        );
        const [horizontal, vertical] = this._childrenExpand;
        if (next[0] === horizontal && next[1] === vertical) return;
        this._childrenExpand = [next[0], next[1]];
        this.notify({ eventName: CHILDREN_EXPAND_CHANGED, object: this });
    }
}
