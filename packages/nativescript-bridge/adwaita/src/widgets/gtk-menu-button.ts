// GtkMenuButton — the Adwaita-styled GTK menu button for NativeScript.
//
// NAMED FOR THE LIBRARY THAT OWNS THE GTYPE (ADR 0034 clause 1), which this file's own
// FIDELITY note already stated: "libadwaita has no menu button of its own; it styles the
// GTK one".
//
// A flat icon button (extends {@link AdwImageButton}) that, when tapped, opens an Android
// `PopupMenu` anchored at it, built from {@link GtkMenuButton.menuModel}, fires the chosen item's
// action and emits `menuItemActivated` with it. Mirrors `Gtk.MenuButton` used with a
// `Gio.Menu` model — the app/primary-menu pattern in an Adwaita header bar
// (`open-menu-symbolic` → About / Preferences / Quit …). libadwaita has no menu
// button of its own; it styles the GTK one.
//
// FIDELITY: a `menu-model` opens a native menu rather than a popover; a `popover` opens the
// real one ({@link GtkPopover}). `Gtk.MenuButton` shows an in-app popover for both; the model
// opens `android.widget.PopupMenu` at the button (ADR 0097 § 2), which draws sections as groups,
// submenus as submenus and a check or radio as a checkable row, and shows an insensitive item
// disabled. What it cannot draw (`custom`, a section label, a radio run that shares a group) is
// refused by name (`popup-menu.ts`). The flat rounded-square icon-button shape + press feedback
// are inherited from {@link AdwImageButton} and are faithful.
//
// Reference: refs/gtk/gtk/gtkmenubutton.c (GtkMenuButton)
// Reference: refs/libadwaita/src/stylesheet/widgets/_buttons.scss (menubutton)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { GioMenuModel, TYPE_OBJECT } from '@gjsify/adwaita-core';
import type { AdwMenuActions, AdwMenuModel } from '@gjsify/adwaita-core';
import type { EventData, View } from '@nativescript/core';
import { AdwImageButton } from './adw-image-button.js';
import { builderSlotsOf, resolveBuilderSlot } from './builder-slots.js';
import type { GtkPopover } from './gtk-popover.js';
import { MenuSlot } from './menu-slot.js';
import { readDeclaredValue, withProperties } from './signals.js';
import { showMenuPopup } from './popup-menu-view.js';
import { xmlBoolean } from './xml-values.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { classNameOf, normalizeStyleClasses, withCssClass, withoutCssClass } from './style-classes.js';

/** Event name emitted when a menu item is chosen. */
export const MENU_ITEM_ACTIVATED = 'menuItemActivated';

/** Payload of the {@link MENU_ITEM_ACTIVATED} event. */
export interface MenuItemActivatedEventData extends EventData {
    /** The chosen item's id (or its label when no id was given). */
    id: string;
    /** The chosen item's label. */
    label: string;
    /**
     * Where the item sits in {@link GtkMenuButton.menuModel} — a PATH since ADR 0042,
     * because a submenu is a model of its own and a flat index cannot name one.
     */
    path: readonly number[];
    /** The chosen item's detailed action name, when the item carried one. */
    action?: string;
}

/**
 * What the `menu-model` declaration reads off the button. Structural, because the hooks are
 * handed a bare `object` and `_slot` is private — the `SplitButtonMenu` precedent next door.
 */
interface MenuButtonMenu {
    readonly _slot: MenuSlot;
    readonly menuModel: AdwMenuModel | null;
}

/** What the button wears while it holds a child in place of its icon. */
const CHILD_CLASS = 'adw-menu-button-content';

/** The names `_addChildFromBuilder` honours; `child` is the fallback. */
const MENU_BUTTON_SLOTS = ['child', 'popover'] as const;

// `withProperties` and not a second `withSignals`: {@link AdwImageButton} is already
// `withSignals(GridLayout)`, so `connect`, `emit` and `notify` come down the chain and answer
// this leaf's declaration too (route D keys on the instance's GType). This is the first declared
// property in that chain.
export class GtkMenuButton extends withProperties(AdwImageButton, {
    GTypeName: 'GtkMenuButton',
    // `gtk_menu_button_set_menu_model` (gtkmenubutton.c) — a real `Gio.MenuModel` since
    // ADR 0128, so object-kind over `GMenuModel`, measured as `value_type=GMenuModel` on
    // GJS 1.88 / GTK 4.22.
    //
    // `changed: () => true` BECAUSE THERE IS NO GUARD. The pspec carries no
    // `G_PARAM_EXPLICIT_NOTIFY` (measured, `flags=227`), so GObject notifies for the write
    // itself and does it unconditionally: measured, every write emits once — a new model, the
    // SAME model again, `null` over a held model, `null` over `null`, and `null` on a FRESH
    // button. That is the opposite of `Adw.SplitButton` next door, where identity guards, and
    // without this hook the seam's default identity check would silence four of those five.
    //
    // No `explicitNotify`, for the same reason it is not on the pspec: nothing on this widget
    // repaints from the model — the `PopupMenu` is built from the snapshot when it OPENS — so
    // there is no side effect a `notify::menu-model` handler could catch half-done, and the
    // seam's own emission is in the right place.
    Properties: {
        'menu-model': {
            kind: 'object',
            valueType: GioMenuModel.$gtype,
            blurb: 'The model from which the popup is created',
            normalize: (value, self) => (self as MenuButtonMenu)._slot.read(value),
            changed: () => true,
            afterNotify: (self) => {
                const button = self as MenuButtonMenu;
                button._slot.adopt(button.menuModel);
            },
        },
        // `gtk_menu_button_set_popover` reparents the popover onto the button, which is what the
        // afterNotify does with `set_parent`. Measured on GTK 4.22: the property notifies on
        // every write and a popover set here reads `get_parent() === button` back.
        popover: {
            kind: 'object',
            valueType: TYPE_OBJECT,
            blurb: 'The popover that will be popped up when the menu button is clicked',
            normalize: (value) => readDeclaredValue('popover', 'object', value) as GtkPopover | null,
            afterNotify: (self) => {
                const button = self as GtkMenuButton;
                button.popover?.set_parent(button);
            },
        },
    },
}) {
    static readonly GTypeName: string = 'GtkMenuButton';

    /**
     * `popover:` in a `.blp` is an object-valued property, which the shared tree carries as a
     * slot (as `bottom-bar:` on a bottom sheet); `child` is the fallback for a bare child.
     */
    static readonly builderSlots: readonly string[] = builderSlotsOf(MENU_BUTTON_SLOTS, 'child');

    /**
     * `GtkMenuButton:popover` — shown on tap in place of the menu. When both are set GTK
     * prefers the popover, and so does this.
     */
    declare popover: GtkPopover | null;

    private _child: View | null = null;
    private _createPopup: ((button: this) => void) | null = null;

    /**
     * The menu — a real `Gio.MenuModel` since ADR 0128 — opened as an Android `PopupMenu`
     * on tap. `null` is the one spelling of "no menu".
     *
     * IT TAKES A MODEL AND NOTHING ELSE: `Gio.Menu` from this package's `Gio` namespace, or
     * `buildMenu([…])` for the authored shorthands (a bare `string[]` included). An array
     * written straight here is refused by the GObject value check, word for word as GJS
     * refuses it. A JSON STRING is refused too, with its own message — see
     * `AdwSplitButton.menuModel` for why the XML door stays shut until a probe can prove
     * it, and why being shut is not the same as being silent.
     *
     * A CHANGE IS `notify::menu-model` through {@link connect}, not the NativeScript
     * `menuModelChange` this property emitted while it was hand-rolled.
     */
    declare menuModel: AdwMenuModel | null;

    /** The menu this button holds, with its `items-changed` watcher and the tree the popup reads. */
    private readonly _slot = new MenuSlot('GtkMenuButton', () => undefined);
    private _actions: AdwMenuActions | null = null;
    private _menuTitle = '';
    private _primary = false;
    /** The image button's own classes, which every `styleClasses` write keeps. */
    private readonly _baseClassName: string;
    private _styleClasses: string[] = [];

    constructor(props?: ConstructProps<GtkMenuButton>) {
        super();
        // Keep the AdwImageButton base styling; add a marker class for any tweaks.
        this._baseClassName = `${this.className} adw-menu-button`.trim();
        this.className = this._baseClassName;
        this.addEventListener('tap', () => this._openMenu());

        applyConstructProps(this, props);
    }

    /**
     * `GtkMenuButton:child` — arbitrary content in place of the icon. Setting it clears the icon
     * for as long as it is held, as GTK does (`icon-name` and `child` exclude each other);
     * `null` brings the icon back.
     */
    get child(): View | null {
        return this._child;
    }

    set child(value: View | null) {
        if (value === this._child) return;
        if (this._child !== null) this.removeChild(this._child);
        this._child = value ?? null;
        if (this._child !== null) {
            this._image.visibility = 'collapse';
            // Laid out taller than it measured, a box keeps its content at the top; in the middle it
            // looks as the filled child does in GTK.
            if ((this._child.verticalAlignment ?? 'stretch') === 'stretch') this._child.verticalAlignment = 'middle';
            this.addChild(this._child);
        } else {
            this._image.visibility = 'visible';
        }
        this._setClasses(this._styleClasses);
    }

    set_child(view: View | null): void {
        this.child = view;
    }

    get_child(): View | null {
        return this.child;
    }

    /** XML inflation — a `popover` slot is the popover, every other child THE button's child. */
    _addChildFromBuilder(name: string, view: View): void {
        if (resolveBuilderSlot(name, MENU_BUTTON_SLOTS, 'child') === 'popover') this.popover = view as GtkPopover;
        else this.child = view;
    }

    get_popover(): GtkPopover | null {
        return this.popover;
    }

    set_popover(value: GtkPopover | null): void {
        this.popover = value;
    }

    get_menu_model(): AdwMenuModel | null {
        return this.menuModel;
    }

    set_menu_model(value: AdwMenuModel | null): void {
        this.menuModel = value;
    }

    /**
     * What the action group publishes about the actions this menu names — the portable
     * stand-in for a `GActionGroup`. Left `null`, the registry above the button answers
     * (`insertActionGroup`, ADR 0097 § 3); set, it is the application's word and wins.
     */
    get actions(): AdwMenuActions | null {
        return this._actions;
    }

    set actions(value: AdwMenuActions | null) {
        this._actions = value ?? null;
    }

    /** Carried for `menu-title`; a `PopupMenu` has no title row to put it in. */
    get menuTitle(): string {
        return this._menuTitle;
    }

    set menuTitle(value: string) {
        this._menuTitle = value ?? '';
    }

    /**
     * `GtkWidget:css-classes`, spelled `styleClasses` for the reason `style-classes.ts`
     * gives. A `.blp` header bar writes `styles ["flat"]` on its menu button, and the
     * shared-tree builder refuses a style class the widget has no door for, so without it
     * that header bar did not build here at all.
     */
    get styleClasses(): string[] {
        return [...this._styleClasses];
    }

    set styleClasses(value: string | null | undefined) {
        this._setClasses(normalizeStyleClasses(value));
    }

    /**
     * `GtkMenuButton:primary` — held and read back. What GTK adds on top is the F10 shortcut, and
     * this port has no hardware-key route to a button, so the flag changes nothing on screen.
     */
    get primary(): boolean {
        return this._primary;
    }

    set primary(value: boolean | string) {
        this._primary = xmlBoolean(value, this._primary);
    }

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

    private _setClasses(classes: string[]): void {
        this._styleClasses = classes;
        // An icon has a square of its own; a child gives the button its size.
        const own = this._child === null ? this._baseClassName : `${this._baseClassName} ${CHILD_CLASS}`;
        this.className = classNameOf(this, own, classes);
    }

    /**
     * `gtk_menu_button_set_create_popup_func` — called before each opening, to set the popover or the
     * menu. A button that has neither afterwards opens nothing, as in GTK.
     */
    set_create_popup_func(func: ((button: this) => void) | null): void {
        this._createPopup = func;
    }

    /** `Gtk.MenuButton:active` — whether the popover is open; writing it opens or closes. */
    get active(): boolean {
        return this.popover?.open === true;
    }

    set active(value: boolean | string) {
        const next = xmlBoolean(value, this.active);
        if (next !== this.active) this._openMenu();
    }

    private _openMenu(): void {
        if (!this.active) this._createPopup?.(this);
        if (this.popover !== null) {
            if (this.popover.open) this.popover.popdown();
            else this.popover.popup();
            return;
        }
        if (this._slot.isEmpty) return;
        showMenuPopup(this, {
            tree: this._slot.tree,
            actions: this._actions,
            onActivated: (item, path) => {
                const data: MenuItemActivatedEventData = {
                    eventName: MENU_ITEM_ACTIVATED,
                    object: this,
                    id: item.id ?? item.label,
                    label: item.label,
                    path,
                    action: item.action,
                };
                this.notify(data);
            },
        });
    }
}
