// AdwStatusPage — a Libadwaita-style empty-state page for NativeScript.
//
// Renders a REAL NativeScript `GridLayout` centering a vertical stack of: an
// optional icon (a symbolic SVG via {@link GtkImage}, or a glyph `Label`), a bold
// `title` `Label`, a dim `description` `Label`, and an optional child widget
// (e.g. an action button). Mirrors `Adw.StatusPage`: `icon`, `iconText`, `title`,
// `description`, `set_child()`.
//
// The stack is BUILT ONCE and its parts are shown or hidden, exactly as the
// upstream template does it — every part binds its `visible` to a closure over
// the property that feeds it (adw-status-page.ui:23-28, :41-46, :57-62), and the
// predicates live in `status-page-content.ts`. The port used to add and remove
// nodes instead, re-stacking the whole content to keep the icon at the top, and
// it still left an EMPTY title in the tree — so a status page with only a
// description opened with a blank line above it.
//
// Visual spec ported from `@gjsify/adwaita-web`'s `adw-status-page`.
// Reference: refs/libadwaita/src/adw-status-page.c (:83-96)
// Reference: refs/libadwaita/src/adw-status-page.ui
// Reference: refs/libadwaita/src/stylesheet/widgets/_misc.scss (AdwStatusPage)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import type { View } from '@nativescript/core';
import { GridLayout, ItemSpec, Label, StackLayout } from '@nativescript/core';
import { builderSlotsOf } from './builder-slots.js';
import { GtkImage } from './gtk-image.js';
import { statusPageIconVisibility, statusPageLabelVisibility } from './status-page-content.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { classNameOf, normalizeStyleClasses, wearPlaceClass, withCssClass, withoutCssClass } from './style-classes.js';
import { withSignals } from './signals.js';
import { onAdwaitaColorSchemeChanged, themeIconColor } from './color-scheme.js';
import { dimmedIconColor, onWindowFgChanged, publishedWindowFg } from './status-icon-color.js';

/** Default status-page icon size (DIPs) — `-gtk-icon-size: 128px` (_misc.scss, statuspage). */
const DEFAULT_STATUS_ICON_SIZE = 128;

/** The class every status page carries, which a `styleClasses` write keeps. */
const STATUS_PAGE_BASE_CLASS_NAME = 'adw-status-page';

export class AdwStatusPage extends withSignals(GridLayout) {
    static readonly GTypeName: string = 'AdwStatusPage';

    /**
     * The names this widget's `_addChildFromBuilder` honours — see `./builder-slots.ts`.
     * `Adw.StatusPage:child` is this widget's own property name, and its fallback: an
     * authored `child: …` and a bare child mean the same thing, the shape
     * `_addChildFromBuilder` below already has.
     */
    static readonly builderSlots: readonly string[] = builderSlotsOf(['child'], 'child');

    /** The centered vertical stack. */
    protected readonly _stack: StackLayout;
    /** The large symbolic icon (shown when an `icon` SVG is set). */
    protected readonly _icon: GtkImage;
    private _iconName = '';
    /** The large glyph label (shown when `iconText` is set — the legacy fallback). */
    protected readonly _iconLabel: Label;
    private _iconGlyph = '';
    /** The bold title label. */
    protected readonly _titleLabel: Label;
    /** The dim description label. */
    protected readonly _descriptionLabel: Label;
    private _child: View | null = null;
    private _styleClasses: string[] = [];
    private _explicitIconColor = false;
    private _unsubFg: (() => void) | null = null;
    private _unsubScheme: (() => void) | null = null;

    constructor(props?: ConstructProps<AdwStatusPage>) {
        super();

        this.className = STATUS_PAGE_BASE_CLASS_NAME;
        this.addColumn(new ItemSpec(1, 'star'));
        this.addRow(new ItemSpec(1, 'star'));

        const stack = new StackLayout();
        stack.orientation = 'vertical';
        stack.className = 'adw-status-page-content';
        stack.horizontalAlignment = 'center';
        stack.verticalAlignment = 'middle';
        GridLayout.setColumn(stack, 0);
        GridLayout.setRow(stack, 0);
        this.addChild(stack);
        this._stack = stack;

        // The order is the template's and it is fixed for the life of the widget:
        // icon, title, description, then the optional child. Nothing is ever
        // re-stacked, so nothing can end up in the wrong place.
        // Every part starts empty, and its own predicate says an empty part is not
        // in the layout — so the page opens as a bare centered stack, not as three
        // blank lines waiting to be filled.
        const icon = new GtkImage();
        icon.className = `${icon.className} adw-status-page-icon`.trim();
        icon.horizontalAlignment = 'center';
        icon.iconColor = dimmedIconColor(publishedWindowFg(), themeIconColor());
        icon.pixelSize = DEFAULT_STATUS_ICON_SIZE;
        icon.visibility = statusPageIconVisibility(this._iconName);
        this._icon = icon;

        const iconLabel = new Label();
        iconLabel.className = 'adw-status-page-icon-glyph';
        iconLabel.horizontalAlignment = 'center';
        iconLabel.visibility = statusPageIconVisibility(this._iconGlyph);
        this._iconLabel = iconLabel;

        const titleLabel = new Label();
        titleLabel.className = 'adw-status-page-title';
        titleLabel.horizontalAlignment = 'center';
        titleLabel.textAlignment = 'center';
        titleLabel.textWrap = true;
        titleLabel.visibility = statusPageLabelVisibility(titleLabel.text);
        this._titleLabel = titleLabel;

        const descriptionLabel = new Label();
        descriptionLabel.className = 'adw-status-page-description';
        descriptionLabel.horizontalAlignment = 'center';
        descriptionLabel.textAlignment = 'center';
        descriptionLabel.textWrap = true;
        descriptionLabel.visibility = statusPageLabelVisibility(descriptionLabel.text);
        this._descriptionLabel = descriptionLabel;

        for (const part of [icon, iconLabel, titleLabel, descriptionLabel]) stack.addChild(part);

        // The icon is a bitmap, so CSS cannot recolour it: follow the window foreground (and the
        // scheme) by hand, until a caller pins a colour.
        this.addEventListener('loaded', () => {
            this._syncIconColor();
            this._unsubFg ??= onWindowFgChanged(() => this._syncIconColor());
            this._unsubScheme ??= onAdwaitaColorSchemeChanged(() => this._syncIconColor());
        });
        this.addEventListener('unloaded', () => {
            this._unsubFg?.();
            this._unsubFg = null;
            this._unsubScheme?.();
            this._unsubScheme = null;
        });

        applyConstructProps(this, props);
    }

    /**
     * The large icon shown above the title — an Adwaita icon NAME
     * (`'folder-symbolic'`) or a symbolic SVG SOURCE string (e.g.
     * `folderSymbolic`). Setting a non-empty value shows the symbolic icon; empty
     * hides it. Matches `Adw.StatusPage`'s themed icon. Mutually exclusive with
     * {@link iconText} — whichever was set last wins.
     */
    get iconName(): string {
        return this._iconName;
    }

    set iconName(value: string) {
        this._iconName = value ?? '';
        this._icon.iconName = this._iconName;
        this._icon.visibility = statusPageIconVisibility(this._iconName);
        // Last one set wins: showing the SVG hides the glyph, and clearing it
        // leaves the page with no icon rather than falling back to a stale glyph.
        this._iconLabel.visibility = 'collapse';
    }

    /**
     * A large glyph shown above the title (emoji / font glyph — the legacy
     * fallback for callers that have no symbolic SVG). Mutually exclusive with
     * {@link icon}; prefer `icon` for real Adwaita symbolics.
     */
    get iconText(): string {
        return this._iconGlyph;
    }

    set iconText(value: string) {
        this._iconGlyph = value ?? '';
        this._iconLabel.text = this._iconGlyph;
        this._iconLabel.visibility = statusPageIconVisibility(this._iconGlyph);
        this._icon.visibility = 'collapse';
    }

    /** The icon fill colour (hex). Defaults to a dim grey; light/dark callers may override. */
    get iconColor(): string {
        return this._icon.iconColor;
    }

    set iconColor(value: string) {
        this._explicitIconColor = true;
        this._icon.iconColor = value;
    }

    /** Adopt the window foreground at libadwaita's icon opacity (no-op once a caller pinned a colour). */
    private _syncIconColor(): void {
        if (this._explicitIconColor) return;
        this._icon.iconColor = dimmedIconColor(publishedWindowFg(), themeIconColor());
    }

    /** The page title (bold, centered). An empty title takes no space. */
    get title(): string {
        return this._titleLabel.text ?? '';
    }

    set title(value: string) {
        const text = value ?? '';
        this._titleLabel.text = text;
        this._titleLabel.visibility = statusPageLabelVisibility(text);
    }

    /**
     * The dim description below the title. An empty description takes no space,
     * so a descriptionless page has no blank gap.
     */
    get description(): string {
        return this._descriptionLabel.text ?? '';
    }

    set description(value: string) {
        const text = value ?? '';
        this._descriptionLabel.text = text;
        this._descriptionLabel.visibility = statusPageLabelVisibility(text);
    }

    /** Set (or replace) the optional child widget below the description — `adw_status_page_set_child`. */
    set_child(view: View | null): void {
        if (this._child) {
            this._stack.removeChild(this._child);
            this._child = null;
        }
        if (view) {
            wearPlaceClass(view, 'adw-status-page-child');
            view.horizontalAlignment = 'center';
            // The stack offers its last child the rest of the page; GTK's box gives it what it wants.
            if ((view.verticalAlignment ?? 'stretch') === 'stretch') view.verticalAlignment = 'top';
            this._stack.addChild(view);
            this._child = view;
        }
    }

    /** The currently-installed child, or `null`. */
    get child(): View | null {
        return this._child;
    }

    /**
     * `Adw.StatusPage:child` — {@link set_child} under the property spelling the
     * counterpart declares, so the one slot a status page has can arrive in the
     * construct-props bag instead of a second statement after it.
     */
    set child(view: View | null) {
        this.set_child(view);
    }

    /**
     * The one destination an XML child can have: the slot under the description,
     * where `AdwStatusPage:child` goes. The name is ignored because
     * `<AdwStatusPage.child>` and a bare child mean the same thing — the shape
     * `AdwClamp` already has.
     */
    _addChildFromBuilder(_name: string, view: View): void {
        this.set_child(view);
    }

    /**
     * `GtkWidget:css-classes`, spelled `styleClasses` for the reason `style-classes.ts` gives.
     * A status page has one documented style class, `.compact` (style-classes.md "Compact
     * Status Page"), and a `.blp` writes it as `styles ["compact"]`; the shared-tree builder
     * refuses a style class the widget has no door for, so the gallery's carousel of compact
     * pages did not build here.
     */
    get styleClasses(): string[] {
        return [...this._styleClasses];
    }

    set styleClasses(value: string | null | undefined) {
        this._setClasses(normalizeStyleClasses(value));
    }

    /** `gtk_widget_add_css_class`. A class the page already carries is a no-op. */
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

    /** `gtk_widget_get_css_classes` — the list, without the page's own class. */
    get_css_classes(): string[] {
        return [...this._styleClasses];
    }

    /** `gtk_widget_set_css_classes` — REPLACES the list, as in C. */
    set_css_classes(names: readonly string[]): void {
        this._setClasses(normalizeStyleClasses([...names].join(' ')));
    }

    private _setClasses(classes: string[]): void {
        this._styleClasses = classes;
        this.className = classNameOf(this, STATUS_PAGE_BASE_CLASS_NAME, classes);
    }
}
