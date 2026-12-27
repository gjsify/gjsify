// AdwHeaderBar — a Libadwaita-style header bar for NativeScript.
//
// Renders a REAL NativeScript `GridLayout` (columns `auto, *, auto`): a start
// slot, a centered title widget, and an end slot. The centered title defaults to
// an {@link AdwWindowTitle} (so `title`/`subtitle` work out of the box) but can be
// replaced with any custom widget via {@link set_title_widget}. Mirrors
// `Adw.HeaderBar`: start/end packing + a centered title-widget. The `flat` STYLE CLASS
// (`styleClasses="flat"`, ADR 0049) drops the bottom hairline / background fill.
//
// ITS CHROME COMES FROM AROUND IT, as in libadwaita: the title of the page, dialog or window it sits
// in, a back button where a navigation view or a collapsed split view can go back, and a close
// button in a dialog or sheet. The rules are the core's, the walk is `header-bar-ancestry.ts`.
//
// FIDELITY: faithful for the structural layout (start / center / end + flat).
// The NS CSS subset has no box-shadow, so the non-flat header's bottom separator
// is a 1px bottom border rather than libadwaita's subtle shadow — a close visual
// approximation. The CENTRE BUILT HERE diverges in one point: `construct_title_label`
// (refs/libadwaita/src/adw-header-bar.c:512) builds a plain `gtk_label_new (NULL)`
// with no subtitle at all, where this bar defaults to an {@link AdwWindowTitle} —
// the same divergence `@gjsify/adwaita-web` carries, recorded as
// `HeaderBarRenderState.derivedSubtitle` in `@gjsify/adwaita-core`. Only
// `centering-policy` and `decoration-layout` are missing: the title is always centred on the bar, and
// no setting moves the buttons of a phone's window.
//
// Visual spec ported from `@gjsify/adwaita-web`'s `adw-header-bar` / `_headerbar.scss`.
// Reference: refs/libadwaita/src/stylesheet/widgets/_header-bar.scss
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import type { View } from '@nativescript/core';
import { GridLayout, ItemSpec, StackLayout } from '@nativescript/core';
import { goPreviousSymbolic } from '@gjsify/adwaita-icons/actions';
import { windowCloseSymbolic } from '@gjsify/adwaita-icons/ui';
import { AdwWindowTitle } from './adw-window-title.js';
import { GtkButton } from './gtk-button.js';
import { HeaderBarAncestry } from './header-bar-ancestry.js';
import { type SideChild, balancedSideWidth, sideNaturalWidth } from './header-bar-balance.js';
import { builderSlotsOf, resolveBuilderSlot } from './builder-slots.js';
import { classNameOf, normalizeStyleClasses } from './style-classes.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { withSignals } from './signals.js';
import { xmlBoolean } from './xml-values.js';

/**
 * The slots a template may name, spelled as this widget's own properties —
 * `<AdwHeaderBar.titleWidget>`, `<AdwHeaderBar.startBox>`, `<AdwHeaderBar.endBox>` — and
 * as GTK spells them. A projected `.blp` writes `title-widget: …`, `[start]` and `[end]`,
 * the names the web header bar routes too, so without them a real `.blp` header bar was
 * refused by the shared-tree builder.
 */
const HEADER_BAR_SLOTS = ['titleWidget', 'startBox', 'endBox', 'title-widget', 'start', 'end'] as const;

function childrenOf(box: StackLayout): SideChild[] {
    const out: SideChild[] = [];
    for (let i = 0; i < box.getChildrenCount(); i++) {
        const child = box.getChildAt(i);
        out.push({
            visible: child.visibility === 'visible',
            width: child.getActualSize().width,
            marginStart: Number(child.marginLeft) || 0,
            marginEnd: Number(child.marginRight) || 0,
        });
    }
    return out;
}

/** A button the bar builds itself: `.back` and `.close`, as libadwaita names them. */
function titleButton(name: 'back' | 'close', icon: string, label: string, onClicked: () => void): GtkButton {
    const button = new GtkButton({ iconName: icon, styleClasses: name === 'back' ? 'flat back' : 'circular close' });
    button.accessibilityLabel = label;
    button.connect('clicked', onClicked);
    return button;
}

export class AdwHeaderBar extends withSignals(GridLayout) {
    static readonly GTypeName: string = 'AdwHeaderBar';

    private _showStartTitleButtons = true;
    private _showEndTitleButtons = true;
    private _showBackButton = true;
    private _showTitle = true;
    /** The bar's own title; `''` leaves the centre to the page, dialog or window around it. */
    private _title = '';
    /** What is around the bar, while it is loaded. */
    private _ancestry: HeaderBarAncestry | null = null;
    /** Built when first needed: most bars have neither. */
    private _backButton: GtkButton | null = null;
    private _closeButton: GtkButton | null = null;
    private _goBack: (() => void) | null = null;
    private _closeSheet: (() => void) | null = null;

    /** The names this widget's `_addChildFromBuilder` honours — see `./builder-slots.ts`. */
    static readonly builderSlots: readonly string[] = builderSlotsOf(HEADER_BAR_SLOTS, 'startBox');

    /** The start (left) slot — a horizontal stack. */
    protected readonly _startBox: StackLayout;
    /** The end (right) slot — a horizontal stack. */
    protected readonly _endBox: StackLayout;
    /** The centered title widget (default {@link AdwWindowTitle}). */
    private _titleWidget: View;
    /** The title built here, `null` while a title widget holds the centre. */
    private _derivedTitle: AdwWindowTitle | null;
    private _styleClasses: string[] = [];
    /** The padding last written to each side, so an unchanged reading writes (and lays out) nothing. */
    private _balancePending = false;
    private readonly _balanced = { start: -1, end: -1 };

    constructor(props?: ConstructProps<AdwHeaderBar>) {
        super();

        this.className = 'adw-header-bar';

        // Columns: `auto, *, auto` — start hugs, center expands, end hugs.
        this.addColumn(new ItemSpec(1, 'auto'));
        this.addColumn(new ItemSpec(1, 'star'));
        this.addColumn(new ItemSpec(1, 'auto'));
        this.addRow(new ItemSpec(1, 'auto'));

        const startBox = new StackLayout();
        startBox.orientation = 'horizontal';
        startBox.className = 'adw-header-bar-start';
        GridLayout.setColumn(startBox, 0);
        this.addChild(startBox);
        this._startBox = startBox;

        const title = new AdwWindowTitle();
        this._placeTitle(title);
        this._titleWidget = title;
        this._derivedTitle = title;

        const endBox = new StackLayout();
        endBox.orientation = 'horizontal';
        endBox.className = 'adw-header-bar-end';
        endBox.horizontalAlignment = 'right';
        GridLayout.setColumn(endBox, 2);
        this.addChild(endBox);
        this._endBox = endBox;

        // Both sides take the width of the wider one, so the title is centred on the bar as
        // `Adw.HeaderBar` does it, whatever the number of buttons on either side.
        // A button shown or hidden on one side resizes that box and not the bar, so the bar's own
        // layout never fires for it: listen on the sides as well. Safe against looping, as the
        // reading is taken from the children and an unchanged result writes nothing.
        this.addEventListener('layoutChanged', () => this._scheduleBalance());
        startBox.addEventListener('layoutChanged', () => this._scheduleBalance());
        endBox.addEventListener('layoutChanged', () => this._scheduleBalance());

        // `root` and `unroot`: the page, dialog or window around the bar is known once it is loaded.
        this.addEventListener('loaded', () => {
            this._ancestry?.dispose();
            this._ancestry = new HeaderBarAncestry(this, () => this._syncChrome());
            this._syncChrome();
        });
        this.addEventListener('unloaded', () => {
            this._ancestry?.dispose();
            this._ancestry = null;
        });

        applyConstructProps(this, props);
    }

    /** Title, back button and close button as the surroundings ask for them. */
    private _syncChrome(): void {
        const chrome = this._ancestry?.chrome(this._showEndTitleButtons);
        if (this._derivedTitle !== null) this._derivedTitle.title = this._title || (chrome?.title ?? '');
        this._goBack = (this._showBackButton ? chrome?.back?.pop : null) ?? null;
        this._closeSheet = chrome?.close ?? null;
        if (this._goBack !== null && this._backButton === null) {
            this._backButton = titleButton('back', goPreviousSymbolic, 'Back', () => this._goBack?.());
            this._startBox.insertChild(this._backButton, 0);
        }
        if (this._closeSheet !== null && this._closeButton === null) {
            this._closeButton = titleButton('close', windowCloseSymbolic, 'Close', () => this._closeSheet?.());
            this._endBox.addChild(this._closeButton);
        }
        if (this._backButton !== null) {
            this._backButton.visibility = this._goBack === null ? 'collapse' : 'visible';
            this._backButton.tooltipText = chrome?.back?.tooltip ?? '';
        }
        if (this._closeButton !== null) {
            this._closeButton.visibility = this._closeSheet === null ? 'collapse' : 'visible';
        }
    }

    /**
     * `layoutChanged` fires while the box is being laid out, before its children have their new
     * size, so a button shown just now still reads as zero wide. One read after the pass, however
     * many sides fired.
     */
    private _scheduleBalance(): void {
        if (this._balancePending) return;
        this._balancePending = true;
        setTimeout(() => {
            this._balancePending = false;
            this._balanceSides();
        }, 0);
    }

    private _balanceSides(): void {
        // The room each side's children need, read from the children: the box's own size
        // includes the padding written here, which would only ever grow.
        const start = sideNaturalWidth(childrenOf(this._startBox), 0);
        const end = sideNaturalWidth(childrenOf(this._endBox), 0);
        const width = balancedSideWidth(start, end);
        // Padding on the inside edge keeps the buttons against the window's edge, which a
        // minimum width would not: a horizontal stack lays its children out from the left.
        if (this._balanced.start !== width - start) this._startBox.paddingRight = this._balanced.start = width - start;
        if (this._balanced.end !== width - end) this._endBox.paddingLeft = this._balanced.end = width - end;
    }

    /**
     * The header title. `Adw.HeaderBar` has no such property: its centre shows the title of the
     * navigation page, the dialog or the window around it, and so does this one until a title is
     * written here. With an {@link AdwWindowTitle} as title widget it is that widget's.
     */
    get title(): string {
        return this._titleWidget instanceof AdwWindowTitle ? this._titleWidget.title : '';
    }

    set title(value: string) {
        if (this._derivedTitle !== null) {
            this._title = value ?? '';
            this._syncChrome();
        } else if (this._titleWidget instanceof AdwWindowTitle) {
            this._titleWidget.title = value ?? '';
        }
    }

    /** The header subtitle — forwarded to the default {@link AdwWindowTitle}. */
    get subtitle(): string {
        return this._titleWidget instanceof AdwWindowTitle ? this._titleWidget.subtitle : '';
    }

    set subtitle(value: string) {
        if (this._titleWidget instanceof AdwWindowTitle) {
            this._titleWidget.subtitle = value ?? '';
        }
    }

    /**
     * The style classes this header bar carries (`GtkWidget:css-classes`), without the
     * `adw-header-bar` class that makes it one — GTK's own rule for the property.
     *
     * IT WAS `flat`, A BOOLEAN (ADR 0049), and the port's own doc said what it really was:
     * "matching `Adw.HeaderBar`'s `.flat` style. Toggling swaps the `flat` class." A style
     * class is `GtkWidget:css-classes` on GTK, which is a LIST — so `flat` was one look
     * with a property of its own while every other look had none.
     *
     * NOT `cssClasses`: `ViewBase` owns that name as a live `Set<string>` the CSS engine
     * rebuilds on every `className` write, and shadowing it kills the widget in its own
     * constructor — see `style-classes.ts`.
     *
     * `header.styleClasses = 'flat'` replaces `header.flat = true`, and from XML
     * `styleClasses="flat"` replaces `flat="true"`.
     */
    get styleClasses(): string[] {
        return [...this._styleClasses];
    }

    set styleClasses(value: string | null | undefined) {
        this._styleClasses = normalizeStyleClasses(value);
        this.className = classNameOf(this, 'adw-header-bar', this._styleClasses);
    }

    /** `Adw.HeaderBar:show-back-button`: whether a page that can be left offers the way back. */
    get showBackButton(): boolean {
        return this._showBackButton;
    }

    set showBackButton(value: boolean | string) {
        this._showBackButton = xmlBoolean(value, this._showBackButton);
        this._syncChrome();
    }

    /** `Adw.HeaderBar:show-title`: whether the centre is shown, a title widget included. */
    get showTitle(): boolean {
        return this._showTitle;
    }

    set showTitle(value: boolean | string) {
        this._showTitle = xmlBoolean(value, this._showTitle);
        this._titleWidget.visibility = this._showTitle ? 'visible' : 'collapse';
    }

    /**
     * `Adw.HeaderBar:show-start-title-buttons` — held; a window here has no buttons of its own,
     * and the one of a dialog is at the end (there is no `gtk-decoration-layout` to move it).
     */
    get showStartTitleButtons(): boolean {
        return this._showStartTitleButtons;
    }

    set showStartTitleButtons(value: boolean | string) {
        this._showStartTitleButtons = xmlBoolean(value, this._showStartTitleButtons);
    }

    /** `Adw.HeaderBar:show-end-title-buttons`: the close button of the dialog or sheet around the bar. */
    get showEndTitleButtons(): boolean {
        return this._showEndTitleButtons;
    }

    set showEndTitleButtons(value: boolean | string) {
        this._showEndTitleButtons = xmlBoolean(value, this._showEndTitleButtons);
        this._syncChrome();
    }

    /** Pack a widget at the start (left) of the bar — `adw_header_bar_pack_start`, a `gtk_box_append`. */
    pack_start(view: View): void {
        // adw-header-bar.c:1083 — appended, so successive children run left to
        // right and the first one packed sits furthest from the centre.
        this._startBox.addChild(view);
    }

    /**
     * Pack a widget at the end (right) of the bar.
     *
     * `adw_header_bar_pack_end` PREPENDS (`gtk_box_prepend`,
     * adw-header-bar.c:1106): "packed with reference to the end" means the FIRST
     * widget packed is the one nearest the end of the bar, and each later one
     * goes in front of it. The port appended instead, so every end slot came out
     * mirrored — `pack_end(menu); pack_end(search)` drew `menu | search` where
     * libadwaita draws `search | menu`, with the menu button in the corner.
     */
    pack_end(view: View): void {
        this._endBox.insertChild(view, 0);
    }

    /**
     * Replace the centered title widget with a custom one — `adw_header_bar_set_title_widget`.
     * `null` brings the title of the page, dialog or window back.
     */
    set_title_widget(view: View | null): void {
        this.removeChild(this._titleWidget);
        this._derivedTitle = view === null ? new AdwWindowTitle() : null;
        this._titleWidget = (view ?? this._derivedTitle) as View;
        this._placeTitle(this._titleWidget);
        if (!this._showTitle) this._titleWidget.visibility = 'collapse';
        this._syncChrome();
    }

    private _placeTitle(view: View): void {
        view.horizontalAlignment = 'center';
        view.verticalAlignment = 'middle';
        GridLayout.setColumn(view, 1);
        this.addChild(view);
    }

    /**
     * XML inflation — route a template's child through the packing API.
     *
     * NativeScript spells a slot as a complex property, so `<AdwHeaderBar.endBox>`
     * arrives here as `endBox`; a bare child arrives under its element name and
     * takes the fallback, `pack_start`. Without this the `GridLayout` default added
     * the view straight to the grid at column 0: measured on Android, a header bar
     * written in markup left `startBox` and `endBox` empty while the button still
     * appeared, so it LOOKED packed and was not — a second one would have been
     * drawn on top of the first rather than beside it.
     */
    _addChildFromBuilder(name: string, view: View): void {
        switch (resolveBuilderSlot(name, HEADER_BAR_SLOTS, 'startBox')) {
            case 'titleWidget':
            case 'title-widget':
                this.set_title_widget(view);
                return;
            case 'endBox':
            case 'end':
                this.pack_end(view);
                return;
            default:
                this.pack_start(view);
        }
    }

    /** The centered title widget. */
    get titleWidget(): View {
        return this._titleWidget;
    }

    /** The start (left) slot container. */
    get startBox(): StackLayout {
        return this._startBox;
    }

    /** The end (right) slot container. */
    get endBox(): StackLayout {
        return this._endBox;
    }
}
