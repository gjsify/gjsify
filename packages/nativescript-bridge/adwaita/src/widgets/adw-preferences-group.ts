// AdwPreferencesGroup — a Libadwaita-style preferences group for NativeScript.
//
// Renders a REAL NativeScript `StackLayout`: a header row (a title + dimmed
// description label column, plus an optional trailing header-suffix view) above
// a `.boxed-list` container that holds rows (`AdwActionRow` / `AdwSwitchRow`).
// Styled like `Adw.PreferencesGroup` via the `adw-preferences-group` /
// `boxed-list` CSS classes (see `src/theme/adwaita.css`).
//
// Which of those parts is shown is NOT decided here: `preferencesGroupVisuals`
// (over `@gjsify/adwaita-core`'s `derivePreferencesGroupHeader`) answers it for
// this renderer and for the browser one alike, so the two cannot drift. This
// port previously derived only "the title is non-empty", and expressed it by
// adding and removing the `Label` from the tree — it had no description, no
// header suffix, no `single-line` state and no listbox rule.
//
// Visual spec ported from `@gjsify/adwaita-web`'s `adw-preferences-group` / `_preferences.scss`.
// Reference: refs/libadwaita/src/adw-preferences-group.c (add/remove, :91-156)
// Reference: refs/libadwaita/src/adw-preferences-group.ui (header_box layout)
// Reference: refs/libadwaita/src/stylesheet/widgets/_preferences.scss
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import type { View } from '@nativescript/core';
import { GridLayout, ItemSpec, Label, StackLayout } from '@nativescript/core';
import { builderSlotsOf, resolveBuilderSlot } from './builder-slots.js';
import { markLastRow } from './last-row.js';
import { drawTemplateText } from './template-label.js';
import { applyTemplateXalign } from './gtk-label.js';
import { PREFERENCES_GROUP_HEADER_CLASS, preferencesGroupVisuals } from './preferences-group-state.js';
import type { NsSearchableGroup, NsSearchableRow } from './preferences-search.js';
import { AdwSliderRow } from './adw-slider-row.js';
import { GtkListBoxRow } from './gtk-list-box-row.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { withSignals } from './signals.js';
import { type AdwStyleClassesInput, classNameOf, StyleClassList } from './style-classes.js';

/**
 * The one slot a template may name — everything else is a row. Spelled as this widget's own
 * property and as GTK's `header-suffix:`, which is what a projected `.blp` writes.
 */
const PREFERENCES_GROUP_SLOTS = ['headerSuffix', 'header-suffix'] as const;

export class AdwPreferencesGroup extends withSignals(StackLayout) implements NsSearchableGroup {
    static readonly GTypeName: string = 'AdwPreferencesGroup';

    /** The names this widget's `_addChildFromBuilder` honours — see `./builder-slots.ts`. */
    static readonly builderSlots: readonly string[] = builderSlotsOf(PREFERENCES_GROUP_SLOTS, 'row');

    /** The header box: labels on the leading edge, suffix on the trailing one. */
    protected readonly _header: GridLayout;
    /** The group header label. */
    protected readonly _titleLabel: Label;
    /** The dimmed description line below the title. */
    protected readonly _descriptionLabel: Label;
    /** Host for the optional `header-suffix` view. */
    protected readonly _suffixHost: StackLayout;
    /** The boxed-list container that actually holds the rows. */
    protected readonly _listbox: StackLayout;

    private _title = '';
    private _description = '';
    private _headerSuffix: View | null = null;

    private readonly _classList = new StyleClassList('adw-preferences-group');

    constructor(props?: ConstructProps<AdwPreferencesGroup>) {
        super();

        this.orientation = 'vertical';
        this._restyle();

        // Header: labels (col 0, expanding) + suffix (col 1, auto).
        const header = new GridLayout();
        header.className = PREFERENCES_GROUP_HEADER_CLASS;
        header.addColumn(new ItemSpec(1, 'star'));
        header.addColumn(new ItemSpec(1, 'auto'));
        header.addRow(new ItemSpec(1, 'auto'));

        const labels = new StackLayout();
        labels.orientation = 'vertical';
        labels.className = 'adw-preferences-group-labels';
        labels.verticalAlignment = 'middle';
        GridLayout.setColumn(labels, 0);
        header.addChild(labels);

        // Both carry the `xalign 0` that `adw-preferences-group.ui` puts on them, stated rather
        // than inherited from a platform whose default happens to agree (GTK's is 0.5).
        const titleLabel = new Label();
        titleLabel.className = 'adw-preferences-group-title';
        titleLabel.textWrap = true;
        applyTemplateXalign(titleLabel, 0);
        labels.addChild(titleLabel);

        const descriptionLabel = new Label();
        descriptionLabel.className = 'adw-preferences-group-description';
        descriptionLabel.textWrap = true;
        applyTemplateXalign(descriptionLabel, 0);
        labels.addChild(descriptionLabel);

        const suffixHost = new StackLayout();
        suffixHost.orientation = 'horizontal';
        suffixHost.className = 'adw-preferences-group-suffix';
        suffixHost.verticalAlignment = 'middle';
        GridLayout.setColumn(suffixHost, 1);
        header.addChild(suffixHost);

        const listbox = new StackLayout();
        listbox.orientation = 'vertical';
        listbox.className = 'boxed-list adw-preferences-group-listbox';

        this.addChild(header);
        this.addChild(listbox);

        this._header = header;
        this._titleLabel = titleLabel;
        this._descriptionLabel = descriptionLabel;
        this._suffixHost = suffixHost;
        this._listbox = listbox;

        this._applyVisuals();

        applyConstructProps(this, props);
    }

    /**
     * The group title, Pango markup as in `adw-preferences-group.ui`.
     *
     * `null`/`undefined` is the empty string, as
     * `adw_preferences_group_set_title` normalises it
     * (adw-preferences-group.c:508).
     */
    get title(): string {
        return this._title;
    }

    set title(value: string) {
        this._title = value ?? '';
        drawTemplateText(this._titleLabel, this._title, true);
        this._applyVisuals();
    }

    /**
     * The dimmed description line below the title.
     *
     * Normalised here even though `adw_preferences_group_set_description` passes
     * NULL straight through (:555) where its own `set_title` and
     * `adw_preferences_page_set_title` both normalise — the visibility test
     * treats NULL and `""` alike, so the inconsistency has no consequence.
     */
    get description(): string {
        return this._description;
    }

    set description(value: string) {
        this._description = value ?? '';
        drawTemplateText(this._descriptionLabel, this._description, true);
        this._applyVisuals();
    }

    /**
     * The `header-suffix` view — displayed above the list, next to the title and
     * description; commonly a button or a spinner for the whole group
     * (`adw_preferences_group_set_header_suffix`, :597-625).
     *
     * A suffix keeps the header alive even with no title AND makes it
     * single-line, which is why it feeds the derivation rather than only the
     * tree.
     */
    get headerSuffix(): View | null {
        return this._headerSuffix;
    }

    set headerSuffix(view: View | null) {
        if (view === this._headerSuffix) return;
        if (this._headerSuffix) this._suffixHost.removeChild(this._headerSuffix);
        this._headerSuffix = view;
        if (this._headerSuffix) this._suffixHost.addChild(this._headerSuffix);
        this._applyVisuals();
    }

    /**
     * XML inflation — a template's children go through {@link add}.
     *
     * `<AdwPreferencesGroup.headerSuffix>` reaches the suffix host; a row goes
     * into the boxed list, which is where it has to be to get the
     * card, the rounded ends and the separators. Without this the `StackLayout`
     * default appended each row NEXT TO the listbox: measured on Android, the
     * rows rendered — unboxed, on the page background, with no `.boxed-list`
     * around them — which is the failure that looks like a styling bug.
     */
    _addChildFromBuilder(name: string, view: View): void {
        const slot = resolveBuilderSlot(name, PREFERENCES_GROUP_SLOTS, 'row');
        if (slot === 'headerSuffix' || slot === 'header-suffix') {
            this.headerSuffix = view;
            return;
        }
        this.add(view);
    }

    /**
     * `adw_preferences_group_add`: a row goes into the boxed list, anything else below it, with no
     * card around it.
     */
    add(view: View): void {
        if (!(view instanceof GtkListBoxRow || view instanceof AdwSliderRow)) {
            this.addChild(view);
            return;
        }
        this._listbox.addChild(view);
        this._refreshRowEdges();
        this._applyVisuals();
    }

    /** `adw_preferences_group_remove`. */
    remove(view: View): void {
        if (view.parent !== this._listbox) {
            this.removeChild(view);
            return;
        }
        this._listbox.removeChild(view);
        this._refreshRowEdges();
        this._applyVisuals();
    }

    /**
     * The rows this group contributes to a preferences search, in listbox order.
     *
     * Reads the live children rather than a parallel list, so a consumer that
     * empties the listbox directly (the storybook's controls panel does) cannot
     * leave a stale index behind.
     */
    searchRows(): readonly NsSearchableRow[] {
        const rows: NsSearchableRow[] = [];
        const count = this._listbox.getChildrenCount();
        for (let index = 0; index < count; index++) {
            rows.push(this._listbox.getChildAt(index) as unknown as NsSearchableRow);
        }
        return rows;
    }

    /**
     * Push the derived header/listbox state onto the views.
     *
     * Re-reads the live child count on every call — `update_listbox_visibility`
     * is wired to the row model's `items-changed`
     * (adw-preferences-group.c:335-339), so the rule has to hold after every
     * mutation and not only at construction.
     */
    private _applyVisuals(): void {
        const visuals = preferencesGroupVisuals({
            title: this._title,
            description: this._description,
            hasHeaderSuffix: this._headerSuffix !== null,
            rowCount: this._listbox.getChildrenCount(),
        });

        this._titleLabel.visibility = visuals.titleVisibility;
        this._descriptionLabel.visibility = visuals.descriptionVisibility;
        this._header.visibility = visuals.headerVisibility;
        this._header.className = visuals.headerClassName;
        this._listbox.visibility = visuals.listboxVisibility;
    }

    /**
     * Mark the FIRST row so it draws no top separator. Adwaita draws hairline
     * separators BETWEEN rows only; the `.boxed-list .adw-row` top-border rule
     * would otherwise also stroke above the first row (NS does not clip it under
     * the card's rounded corner), reading as a stray line. NS has no
     * `:first-child`, so toggle an `adw-row-flush-top` class. Recomputes from the
     * live children, so it stays correct after a `listbox.removeChildren()` +
     * re-add (the controls panel's refresh path). */
    private _refreshRowEdges(): void {
        const rows = Array.from({ length: this._listbox.getChildrenCount() }, (_, i) => this._listbox.getChildAt(i));
        for (const [index, row] of rows.entries()) this._setFlushTop(row, index === 0);
        markLastRow(rows);
    }

    private _setFlushTop(view: View, flush: boolean): void {
        const base = (view.className ?? '').replace(/\s*\badw-row-flush-top\b/g, '');
        view.className = flush ? `${base} adw-row-flush-top`.trim() : base.trim();
    }

    /** The boxed-list container (column of rows). */
    get listbox(): StackLayout {
        return this._listbox;
    }

    /**
     * `GtkWidget:css-classes`, spelled `styleClasses` (`style-classes.ts`). Learn6502's colour groups
     * are `css-classes: ["custom-color-group"]`.
     */
    get styleClasses(): string[] {
        return this._classList.classes;
    }

    set styleClasses(value: AdwStyleClassesInput) {
        this._classList.replace(value);
        this._restyle();
    }

    /** `gtk_widget_add_css_class`. */
    add_css_class(name: string): void {
        this._classList.add(name);
        this._restyle();
    }

    /** `gtk_widget_remove_css_class`. */
    remove_css_class(name: string): void {
        this._classList.remove(name);
        this._restyle();
    }

    /** `gtk_widget_has_css_class`. */
    has_css_class(name: string): boolean {
        return this._classList.has(name);
    }

    /** `gtk_widget_get_css_classes` — the list, without the widget's own class. */
    get_css_classes(): string[] {
        return this._classList.classes;
    }

    /** `gtk_widget_set_css_classes` — REPLACES the list. */
    set_css_classes(names: readonly string[]): void {
        this._classList.replaceAll(names);
        this._restyle();
    }

    private _restyle(): void {
        this.className = classNameOf(this, this._classList.className, []);
    }
}
