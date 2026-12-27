// GtkButton — the Adwaita-styled GTK button for NativeScript.
//
// NAMED FOR THE LIBRARY THAT OWNS THE GTYPE (ADR 0034 clause 1). libadwaita ships no
// button type: it styles `GtkButton` through `_buttons.scss`, so the widget is GTK's and
// the Adwaita part is the stylesheet — which is exactly what the `styleClasses` property
// below carries. The file used to be `adw-button.ts` exporting `AdwButton`, and that prefix
// named the design system while claiming to name the widget.
//
// IT WAS A TEXT-ONLY `@nativescript/core` `Button`, AND THAT WAS FOUR DOCUMENTED
// DIVERGENCES. `Gtk.Button` has one child and three ways to fill it — `label`,
// `icon-name`, `child` — and the platform `Button` can only ever be the first: it extends
// `TextBase` and hosts no child view. The gallery measured what that cost, and it was not
// one snippet: the icon-only `.circular` variant "has no counterpart at all", a button
// wrapping an `Adw.ButtonContent` had to be a hand-built `@nativescript/core` StackLayout
// carrying the Adwaita classes, an `Adw.ActionRow`'s trailing chevron had to be a bare
// `Gtk.Image` rather than a flat button, and every click was a `tap` listener where GJS
// spells it `connect('clicked', …)`.
//
// So this is now a TAPPABLE BIN: a `DockLayout` whose single child is stretched across the
// button's allocation and centred in it (`./bin-layout.ts`). It was a one-star-cell
// `GridLayout`, the construction the other button-shaped widgets here use, and that cell
// could not centre anything inside a `width-request` — a grid freezes its track lengths
// during `onMeasure` and a size floor is applied to the view afterwards, so Learn6502's
// 55×55 "A" drew its glyph 79px left of the button's centre. The incident, the three
// containers that were refused and why `Adw.Bin` keeps its grid are all in `bin-layout.ts`.
// What the shape costs is stated rather than hidden:
//
//   · the platform's automatic `:highlighted` state goes with the platform `Button`, so
//     the press-darken is wired by hand through `attachRowPressFeedback` — the same helper
//     the activatable rows use, and the same `*:highlighted` shades;
//   · `.adw-button`'s `color` and `font-weight` cannot reach a layout container, which has
//     no text, so the label carries `.adw-button-label` and the theme styles that in both
//     schemes — modelled on `.adw-button-content-label`, which already had to exist for
//     exactly this reason one widget over;
//   · `text` IS GONE. It was NativeScript's name for the label, INHERITED rather than
//     declared, so no gate could see it diverging from `Gtk.Button:label` —
//     `check-nativescript-widget-coverage.mjs` said so in as many words: "a divergence no
//     gate sees because `text` is inherited rather than declared here". `label` is the GIR
//     name and is the only one now, which is a breaking change in the same shape as the
//     methods-and-signals one before it.
//
// `clicked` IS A DECLARED GObject SIGNAL, and `tap` is only what raises it. NativeScript emits
// `tap`; the button turns that into `emit('clicked')`, which on Android with the real engine is
// `g_signal_emit` on a registered GType and on the pure-JS leg the seam's own handler table —
// one dispatch either way, so `button.connect('clicked', …)` runs once per tap and
// `button.emit('clicked')` from code behaves as in GJS. It is NOT a NativeScript event any
// more: `addEventListener('clicked')` and `notify({ eventName: 'clicked' })` are refused like
// every declared member's (`signals.ts`). `tap` stays the platform's own event and is not
// declared. `AdwSplitButton` declares `clicked` and `activate` the same way for its action half.
//
// THE ICON GOES THROUGH `GtkImage`, WHICH IS WHY IT TAKES A THEME NAME. `iconName` accepts
// `'list-add-symbolic'` and an Adwaita symbolic SVG string alike, and neither spelling is
// implemented here: the icon slot parents a `GtkImage` and writes the value straight onto
// its own `iconName`, so `resolveIconSource` (ADR 0034 § Amendment 18) answers for both.
// A property whose whole body is a delegation is the reason this widget inherited a
// capability it was written before — and why the same delegation is what a reader should
// follow rather than a second copy of the rule.
//
// Reference: refs/gtk gtk/gtkbutton.c (GtkButton)
// Reference: refs/libadwaita/src/stylesheet/widgets/_buttons.scss
// Copyright (c) The GTK Team, GNOME contributors. LGPLv2.1+.

import { DockLayout, Label, type View } from '@nativescript/core';

import { labelDisplayText } from '@gjsify/adwaita-core';
import { adoptIntoBin } from './bin-layout.js';
import { buttonSlotAfterWrite, buttonSlotDetaches, type ButtonSlot } from './button-slot.js';
import { builderSlotsOf } from './builder-slots.js';
import { GtkImage } from './gtk-image.js';
import { activateWidgetAction } from './actions.js';
import { applyNativeTooltip } from './native-tooltip.js';
import { attachRowPressFeedback } from './row-press.js';
import { needsOwnSizePass, ownSizeSpecs } from './star-cell.js';
import { classNameOf, normalizeStyleClasses, withCssClass, withoutCssClass } from './style-classes.js';
import { xmlBoolean } from './xml-values.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { withSignals } from './signals.js';

/** Event name emitted when the button is tapped. Mirrors `Gtk.Button::clicked`. */
export const GTK_BUTTON_CLICKED = 'clicked';

/** The class GTK puts on a button whose only content is an icon (`icon-name`). */
export const GTK_BUTTON_IMAGE_CLASS = 'image-button';

/** The class GTK gives a button that shows a label. */
export const GTK_BUTTON_TEXT_CLASS = 'text-button';

/** The class the button's own label carries, so the theme can give it Adwaita's type. */
export const GTK_BUTTON_LABEL_CLASS = 'adw-button-label';

export class GtkButton extends withSignals(DockLayout, {
    GTypeName: 'GtkButton',
    // `G_SIGNAL_RUN_FIRST | G_SIGNAL_ACTION`, no arguments. Declared, so on Android with the real
    // engine it is a real GObject signal and `emit('clicked')` / `connect('clicked', …)` are
    // GObject's, as in GJS (`emit` takes declared signals only — see `signals.ts`).
    Signals: { clicked: {} },
}) {
    static readonly GTypeName: string = 'GtkButton';

    /**
     * The names this widget's `_addChildFromBuilder` honours — see `./builder-slots.ts`.
     * `Gtk.Button:child` is the property a `.blp` writes as `child: Adw.ButtonContent { … }`,
     * which projects as `slot: 'child'`. Undeclared, the shared-tree builder refused that
     * placement, so the gallery's button-content `.blp` did not build here at all.
     */
    static readonly builderSlots: readonly string[] = builderSlotsOf(['child'], 'child');

    private _styleClasses: string[] = [];
    private _label = '';
    private _iconName = '';
    private _tooltipText = '';
    private _useUnderline = false;
    private _canShrink = false;
    private _slot: ButtonSlot = 'empty';
    /** The view currently in the single cell, whichever slot filled it. */
    private _content: View | null = null;

    constructor(props?: ConstructProps<GtkButton>) {
        super();

        this.className = classNameOf(this, 'adw-button', this._styleClasses);

        // Adwaita darkens a button on press rather than showing a Material ripple, and
        // NativeScript auto-applies `:highlighted` only to `Button` — which this is no
        // longer. Same helper, same shades in the theme.
        attachRowPressFeedback(this);

        // A tap IS the user's click: one GObject emission, so each handler runs once on both legs.
        this.addEventListener('tap', () => {
            this.emit(GTK_BUTTON_CLICKED);
            if (this.actionName) activateWidgetAction(this, this.actionName);
        });
        // The native view exists only once loaded, and a tooltip written before that is lost.
        this.addEventListener('loaded', () => {
            applyNativeTooltip(this, this.tooltipText);
            // The dark fill is a container's (`toolbar.osd`) and only the mounted tree says so.
            this._pinIconColor();
        });

        applyConstructProps(this, props);
    }

    /**
     * Measure, then measure again at the size the first pass settled on, so the single `star`
     * cell is as big as the button and the content's centre alignment has something to centre
     * in. Why that is not already true, and what it looked like when it was not:
     * `./star-cell.ts`.
     */
    onMeasure(widthMeasureSpec: number, heightMeasureSpec: number): void {
        super.onMeasure(widthMeasureSpec, heightMeasureSpec);
        if (!needsOwnSizePass(widthMeasureSpec, heightMeasureSpec)) return;
        const [width, height] = ownSizeSpecs(this.getMeasuredWidth(), this.getMeasuredHeight());
        super.onMeasure(width, height);
    }

    // --- content: one child, three ways to fill it, last write wins ---

    /**
     * `Gtk.Button:label` — the button's text.
     *
     * Writing it REPLACES whatever was in the child, which is `gtk_button_set_label`
     * building a fresh `GtkLabel` and handing it to `set_child`. An empty label is still a
     * label: the button keeps its child and shows nothing, rather than collapsing.
     */
    get label(): string {
        return this._label;
    }

    set label(value: string) {
        this._label = value ?? '';
        this._fill('label', this._label);
    }

    /**
     * `Gtk.Actionable:action-name` — `prefix.name`, resolved on click through the action
     * groups `insertActionGroup` put on this button or an ancestor (`./actions.ts`). A name
     * nothing answers is a no-op, where GTK logs a warning; `clicked` fires either way.
     */
    actionName: string | null = null;

    /** `Gtk.Button:can-shrink` — held; a label here never asks for less than its text. */
    get canShrink(): boolean {
        return this._canShrink;
    }

    set canShrink(value: boolean | string) {
        this._canShrink = xmlBoolean(value, this._canShrink);
    }

    /**
     * `Gtk.Button:icon-name` — an Adwaita symbolic SVG string, not a theme name (see the
     * header). Writing it replaces the child, as `gtk_button_set_icon_name` does.
     */
    get iconName(): string {
        return this._iconName;
    }

    set iconName(value: string) {
        this._iconName = value ?? '';
        this._fill('icon', this._iconName);
    }

    /**
     * `GtkWidget:tooltip-text`. GTK shows it on hover and hands it to assistive technology
     * as the description: that half is `accessibilityHint`, and on Android the native view
     * also gets `setTooltipText`, which shows it on long press (`./native-tooltip.ts`).
     * An icon-only button is where a `.blp` writes one. It is the description only until an
     * `accessibility { description }` writes its own, as GTK falls back to the tooltip.
     */
    get tooltipText(): string {
        return this._tooltipText;
    }

    set tooltipText(value: string) {
        const next = value ?? '';
        if ((this.accessibilityHint ?? '') === this._tooltipText) this.accessibilityHint = next;
        this._tooltipText = next;
        applyNativeTooltip(this, next);
    }

    /**
     * `Gtk.Button:child` — any view, which is how a button wraps an `Adw.ButtonContent`.
     *
     * `null` empties the button. Setting it also hands an `AdwButtonContent` the host it
     * needs: that widget stamps `image-text-button` on the button around it, which C gets
     * from `gtk_widget_get_ancestor` and NativeScript has no rooting protocol for — so the
     * button that receives the content is what tells it.
     */
    get child(): View | null {
        return this._slot === 'child' ? this._content : null;
    }

    set child(view: View | null) {
        this._fill('child', view ?? null);
    }

    /** `gtk_button_set_child`. The method spelling of {@link child}. */
    set_child(view: View | null): void {
        this.child = view;
    }

    /** `gtk_button_get_child`. */
    get_child(): View | null {
        return this.child;
    }

    /**
     * XML inflation — every child a template declares is THE button's child.
     *
     * Without this, `LayoutBase`'s default calls `addChild`, which drops the view into the
     * cell without the slot bookkeeping: a second child would paint on top of the first
     * and `child` would read back `null`, both at exit 0.
     */
    _addChildFromBuilder(_name: string, view: View): void {
        this.child = view;
    }

    // --- properties ---

    /**
     * `Gtk.Button:use-underline` — whether an `_` in {@link label} marks a mnemonic.
     *
     * The marker is REMOVED and no key is bound: NativeScript has no accelerator layer.
     * Same reduction `Adw.ButtonContent` and `Gtk.Label` make, through the same helper.
     */
    get useUnderline(): boolean {
        return this._useUnderline;
    }

    set useUnderline(raw: boolean | string) {
        this._useUnderline = xmlBoolean(raw, this._useUnderline);
        if (this._slot === 'label') this._fill('label', this._label);
    }

    /**
     * The style classes this button carries (`GtkWidget:css-classes`), without the
     * `adw-button` class that makes it a button — GTK's own rule for the property.
     *
     * IT WAS `variant`, AN ENUM, AND THAT WAS ONE LOOK AT A TIME (ADR 0049). Its own doc
     * said so: "`pill` is the rounded SHAPE and combines with no other variant here (set
     * the shape OR the accent intent)". GTK holds a LIST, so `.pill.suggested-action` is
     * an ordinary Adwaita button and was unreachable through the enum. The names are the
     * CLASS names now, not the web element's attribute spellings: `suggested-action`,
     * not `suggested`.
     *
     * NOT `cssClasses`: `ViewBase` owns that name as a live `Set<string>` the CSS engine
     * rebuilds on every `className` write, and shadowing it kills the widget in its own
     * constructor — see `style-classes.ts`.
     *
     * From XML it is a space-separated list, which is what an attribute can carry:
     * `<gtk:Button styleClasses="pill suggested-action" />`.
     */
    get styleClasses(): string[] {
        return [...this._styleClasses];
    }

    set styleClasses(value: string | null | undefined) {
        this._setClasses(normalizeStyleClasses(value));
    }

    // --- style classes, under GTK's own method names ---

    /** `gtk_widget_add_css_class`. A class the button already carries is a no-op. */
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

    /** `gtk_widget_get_css_classes` — the list, without the widget's own CSS name. */
    get_css_classes(): string[] {
        return [...this._styleClasses];
    }

    /** `gtk_widget_set_css_classes` — REPLACES the list, as in C. */
    set_css_classes(names: readonly string[]): void {
        this._setClasses(normalizeStyleClasses([...names].join(' ')));
    }

    private _setClasses(classes: readonly string[]): void {
        this._styleClasses = [...classes];
        this._restyle();
    }

    /**
     * Rewrite `className` from the base class, the caller's list and whatever state classes a
     * subclass adds (`Gtk.ToggleButton`'s `checked`) — which are NOT in `styleClasses`, as
     * GTK's `:checked` is a state and never a member of `css-classes`.
     */
    protected _restyle(): void {
        this.className = classNameOf(this, 'adw-button', [...this._styleClasses, ...this._stateClasses()]);
        this._pinIconColor();
    }

    /**
     * The state classes a button wears beside the caller's list. `image-button` and `text-button`
     * are the ones GTK adds itself (`gtk_button_set_icon_name`, `gtk_button_set_label`), and
     * libadwaita sizes the button through them; a button with a child of its own has neither.
     */
    protected _stateClasses(): readonly string[] {
        if (this._slot === 'icon') return [GTK_BUTTON_IMAGE_CLASS];
        return this._slot === 'label' ? [GTK_BUTTON_TEXT_CLASS] : [];
    }

    /**
     * Put `value` in the single cell under `wrote`'s slot, detaching whatever the previous
     * slot had parented.
     *
     * The detach is the whole reason `button-slot.ts` exists: two views left in one bin
     * paint on top of each other and nothing complains. It is also what keeps the content
     * the LAST child, which is the one `DockLayout` stretches.
     */
    private _fill(wrote: 'label' | 'icon' | 'child', value: unknown): void {
        const next = buttonSlotAfterWrite(wrote, value);
        if (buttonSlotDetaches(this._slot, next)) this._detach();
        const before = this._slot;
        this._slot = next;
        if (before !== next) this._restyle();

        if (next === 'empty') {
            this._detach();
            return;
        }
        if (next === 'child') {
            const view = value as View;
            if (this._content === view) return;
            this._detach();
            this._adopt(view);
            // NS has no rooting protocol, so the content is told which view plays the
            // `GtkButton` ancestor `adw_button_content_root` finds. Duck-typed rather than
            // imported: `adw-button-content.ts` imports this module's sibling
            // `gtk-image.ts` and importing the content back would be a module cycle.
            const content = view as unknown as { hostButton?: View | null };
            if ('hostButton' in content) content.hostButton = this;
            return;
        }
        if (next === 'label') {
            const label = this._content instanceof Label ? this._content : this._adopt(new Label());
            label.className = GTK_BUTTON_LABEL_CLASS;
            label.text = labelDisplayText(this._label, false, this._useUnderline);
            return;
        }
        const image = this._content instanceof GtkImage ? this._content : this._adopt(new GtkImage());
        image.iconName = this._iconName;
        this._pinIconColor();
    }

    /**
     * A glyph is rasterised, so it cannot inherit `color`: on a fill that is dark in both
     * schemes (`osd`, `suggested-action`) it is pinned white, as GTK's symbolic recolouring
     * does there. Pinning is one-way (`GtkImage.iconColor`), so a class removed later keeps it.
     */
    private _pinIconColor(): void {
        if (!(this._content instanceof GtkImage)) return;
        if (
            this._styleClasses.some((name) => name === 'osd' || name === 'suggested-action') ||
            this._inOsdContainer()
        ) {
            this._content.iconColor = '#ffffff';
        }
    }

    /**
     * Whether a container above wears `osd`: its buttons sit on the same dark fill, so their
     * glyphs need the same white (`.osd .adw-button` in the theme paints the fill away).
     */
    private _inOsdContainer(): boolean {
        for (let parent = this.parent; parent; parent = parent.parent) {
            if ((parent.className ?? '').split(/\s+/).includes('osd')) return true;
        }
        return false;
    }

    private _detach(): void {
        if (this._content) this.removeChild(this._content);
        this._content = null;
    }

    /** Parent `view` as the bin's one child, centred, and remember it as the content. */
    private _adopt<T extends View>(view: T): T {
        adoptIntoBin(this, view);
        this._content = view;
        return view;
    }
}
