// AdwButtonRow — a Libadwaita-style button row for NativeScript.
//
// Extends {@link AdwActionRow}: a boxed-list row that is itself tappable, with a
// centered title between an optional leading glyph and an optional
// trailing one. Mirrors `Adw.ButtonRow`: the whole row acts as a button,
// emitting `activated` (the Adw signal) on tap. Use inside an
// {@link AdwPreferencesGroup} like any other row.
//
// FIDELITY: faithful. The row is a real tappable `GridLayout`; the centered
// label matches `Adw.ButtonRow`'s default. Both icons are REAL Adwaita symbolic
// icons ({@link GtkImage}, in the colour of the title).
//
// The title/icon visibility rules are HEADLESS and live in
// `@gjsify/adwaita-core` (ADR 0004) as `ButtonRowState`, shared with
// `@gjsify/adwaita-web`. What this closes: `Adw.ButtonRow:end-icon-name`
// (adw-button-row.c:213-223, bound at adw-button-row.ui:52-65) has existed since
// libadwaita 1.6 and neither renderer had it, so a trailing chevron could only be
// faked with a suffix widget the widget does not have. The row is also
// unconditionally activatable, which is what `Adw.ButtonRow` is
// (adw-button-row.ui:5; "AdwButtonRow is always activatable.", C:31).
//
// Visual spec ported from `@gjsify/adwaita-web`'s `adw-button-row`.
// Reference: refs/libadwaita/src/adw-button-row.c, adw-button-row.ui
// Reference: refs/libadwaita/src/stylesheet/widgets/_buttons.scss (.row.button)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { StackLayout } from '@nativescript/core';
import { AdwActionRow } from './adw-action-row.js';
import { GtkImage } from './gtk-image.js';
import { applyTemplateXalign } from './gtk-label.js';
import { attachRowPressFeedback } from './row-press.js';
import { ButtonRowState, buttonRowIconVisuals } from './row-state.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { classNameOf, normalizeStyleClasses, withCssClass, withoutCssClass } from './style-classes.js';

/** The classes every button row carries, which a `styleClasses` write keeps. */
const BUTTON_ROW_BASE_CLASS_NAME = 'adw-row adw-action-row adw-button-row';

/** Event name emitted when the row is tapped. Mirrors `Adw.ButtonRow::activated`. */
export { ACTIVATED } from './adw-action-row.js';

export class AdwButtonRow extends AdwActionRow {
    static readonly GTypeName: string = 'AdwButtonRow';

    /** `AdwButtonRow` derives from `AdwPreferencesRow` in C
     *  (adw-button-row.c:74), so the search does not consult a subtitle here. */
    override readonly isActionRow: boolean = false;

    /** The horizontal content box (leading icon + centered title + trailing icon). */
    protected readonly _contentBox: StackLayout;
    /** The leading symbolic icon. */
    protected readonly _startIcon: GtkImage;
    /** The trailing symbolic icon. */
    protected readonly _endIcon: GtkImage;
    /**
     * The headless start/end icon state (ADR 0004).
     *
     * ICONS ONLY. `ButtonRowState` also carries the title, and the browser
     * renderer uses that half — but here the title is the action row's inherited
     * `Label`, painted from the action row's own state, and feeding it into a
     * second state object would give one label two sources of truth.
     */
    private readonly _buttonState = new ButtonRowState();
    private _styleClasses: string[] = [];

    constructor(props?: ConstructProps<AdwButtonRow>) {
        super();

        this.className = BUTTON_ROW_BASE_CLASS_NAME;

        // Replace the inherited title stack content presentation: present a
        // centered content box in place of the plain title label. We reuse the
        // inherited `_titleLabel`.
        this._titleLabel.className = 'adw-button-row-title';
        this._titleLabel.horizontalAlignment = 'center';
        // `adw-button-row.ui` is the one row template that centres its title: `xalign 0.5`,
        // overriding the `xalign 0` AdwActionRow's template put on the inherited label.
        applyTemplateXalign(this._titleLabel, 0.5);

        // Wrap the inherited title label inside a horizontal box so the optional
        // glyphs can sit either side of it, all centered.
        this._textStack.removeChild(this._titleLabel);
        const contentBox = new StackLayout();
        contentBox.orientation = 'horizontal';
        contentBox.className = 'adw-button-row-content';
        contentBox.horizontalAlignment = 'center';

        this._startIcon = AdwButtonRow._makeIcon('adw-button-row-start-icon');
        this._endIcon = AdwButtonRow._makeIcon('adw-button-row-end-icon');

        // Fixed child order — start icon, title, end icon — with the icons
        // collapsed when empty. The old port re-ordered children on every icon
        // change, which is what made a SECOND icon awkward enough to skip.
        contentBox.addChild(this._startIcon);
        contentBox.addChild(this._titleLabel);
        contentBox.addChild(this._endIcon);
        this._textStack.addChild(contentBox);
        this._textStack.horizontalAlignment = 'center';
        this._contentBox = contentBox;

        // `Adw.ButtonRow` is always activatable — there is no opt-out to model.
        this.activatable = true;
        this._applyIcons();

        // …and darkens on press, like an Adwaita `.button` row.
        attachRowPressFeedback(this);

        applyConstructProps(this, props);
    }

    /**
     * `GtkWidget:css-classes`, spelled `styleClasses` for the reason `style-classes.ts`
     * gives. The Adwaita page documents a button row by its style classes
     * (`.suggested-action`, `.destructive-action`), and a `.blp` writes them as
     * `styles [...]`; the shared-tree builder refuses a style class the widget has no door
     * for, so without this the gallery's button-row `.blp` did not build here.
     */
    get styleClasses(): string[] {
        return [...this._styleClasses];
    }

    set styleClasses(value: string | null | undefined) {
        this._setClasses(normalizeStyleClasses(value));
    }

    /** `gtk_widget_add_css_class`. A class the row already carries is a no-op. */
    add_css_class(name: string): void {
        this._setClasses(withCssClass(this._styleClasses, name));
    }

    /** `gtk_widget_remove_css_class`. A class it does not carry is a no-op. */
    remove_css_class(name: string): void {
        this._setClasses(withoutCssClass(this._styleClasses, name));
    }

    /** `gtk_widget_has_css_class`. */
    has_css_class(name: string): boolean {
        return this._styleClasses.includes((name ?? '').trim());
    }

    /** `gtk_widget_get_css_classes` — the list, without the row's own classes. */
    get_css_classes(): string[] {
        return [...this._styleClasses];
    }

    /** `gtk_widget_set_css_classes` — REPLACES the list, as in C. */
    set_css_classes(names: readonly string[]): void {
        this._setClasses(normalizeStyleClasses([...names].join(' ')));
    }

    private _setClasses(classes: string[]): void {
        this._styleClasses = classes;
        this.className = classNameOf(this, BUTTON_ROW_BASE_CLASS_NAME, classes);
        for (const icon of [this._startIcon, this._endIcon]) icon.syncColor();
    }

    /** A centered symbolic icon, collapsed until it has content. Its fill is the row's foreground,
     *  which the row's style classes decide (`image-style-classes.ts`). */
    private static _makeIcon(className: string): GtkImage {
        const icon = new GtkImage();
        icon.className = `${icon.className} ${className}`.trim();
        icon.verticalAlignment = 'middle';
        return icon;
    }

    /**
     * The leading icon before the centered title — an Adwaita icon NAME
     * (`'list-add-symbolic'`) or a symbolic SVG SOURCE string (e.g.
     * `listAddSymbolic`). Empty collapses the icon.
     */
    get startIconName(): string {
        return this._buttonState.startIconName;
    }

    set startIconName(value: string) {
        if (this._buttonState.setStartIconName(value)) this._applyIcons();
    }

    /**
     * The trailing icon after the centered title — an Adwaita icon NAME
     * (`'go-next-symbolic'`) or a symbolic SVG SOURCE string (e.g.
     * `goNextSymbolic`) — `Adw.ButtonRow:end-icon-name`. Empty collapses it.
     */
    get endIconName(): string {
        return this._buttonState.endIconName;
    }

    set endIconName(value: string) {
        if (this._buttonState.setEndIconName(value)) this._applyIcons();
    }

    /**
     * The icons' fill colour (hex). They follow the title without it: the bitmap is pre-coloured, so
     * CSS cannot recolour it. A colour set here outranks that; an empty value gives it back.
     */
    get startIconColor(): string {
        return this._startIcon.iconColor;
    }

    set startIconColor(value: string) {
        this._startIcon.iconColor = value;
        this._endIcon.iconColor = value;
    }

    /** Push the derived icon payload + visibility onto the two `GtkImage`s. */
    private _applyIcons(): void {
        const visuals = buttonRowIconVisuals(this._buttonState.state);
        this._startIcon.iconName = visuals.startIcon;
        this._startIcon.visibility = visuals.startIconVisibility;
        this._endIcon.iconName = visuals.endIcon;
        this._endIcon.visibility = visuals.endIconVisibility;
    }
}
