// AdwViewStackPage — the page record an `Adw.ViewStack` is AUTHORED with, for NativeScript.
//
// NOT A VIEW, AS UPSTREAM. `AdwViewStackPage` descends from `GObject.Object`: it carries a
// page's `name`, `title`, `icon-name` and badge state beside the `child` that is the page, and
// the stack adopts the child and keeps the record. A Blueprint spells a titled stack with it —
// `Adw.ViewStack { Adw.ViewStackPage { name: "inbox"; title: _("Inbox"); child: … } }` — and
// this port had no class for it, so the shared-tree builder refused every such `.blp` and the
// gallery's view-switcher blocks could not be built from one file. The imperative door
// (`add_titled_with_icon`) was there; the declarative one was not.
//
// IT STAYS LIVE. `AdwViewStack._addChildFromBuilder` takes the record's values and its child into
// the stack's headless page list (`ViewStackState`), which is what a bound switcher reads, and a
// later write goes there too, so the switcher shows it: `page.visible = false` hides the tab. The
// child is the exception, as upstream, where it is construct-only. The stack's own `add` and
// `add_titled` hand one out as well.
//
// Reference: refs/libadwaita/src/adw-view-stack.c (AdwViewStackPage, adw_view_stack_add_child)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import type { ViewStackPageChanges } from '@gjsify/adwaita-core';
import { Observable, type View } from '@nativescript/core';

import { builderSlotsOf } from './builder-slots.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { withSignals } from './signals.js';
import { xmlBoolean, xmlNumber } from './xml-values.js';

/** The stack calls a record needs once adopted. The child names the page: it is in the stack once. */
interface AdoptingStack {
    _setPageVisible(child: View, visible: boolean): void;
    _updatePage(child: View, changes: ViewStackPageChanges): void;
}

/** A stack this record was handed to before it had a child — see {@link AdwViewStackPage._awaitChild}. */
interface AwaitingStack {
    _addChildFromBuilder(name: string, view: AdwViewStackPage): void;
}

export class AdwViewStackPage extends withSignals(Observable) {
    static readonly GTypeName: string = 'AdwViewStackPage';

    /** `child:` in a `.blp` — the page itself. The fallback too: a bare child IS the page. */
    static readonly builderSlots: readonly string[] = builderSlotsOf(['child'], 'child');

    private _child: View | null = null;
    private _name = '';
    private _title: string | null = null;
    private _iconName: string | null = null;
    private _needsAttention = false;
    private _badgeNumber = 0;
    private _visible = true;
    private _useUnderline = false;
    /** The stack that adopted this record, or `null` while it is still being authored. */
    private _stack: AdoptingStack | null = null;
    /** The stack waiting for this record's child, while it has none. */
    private _awaiting: AwaitingStack | null = null;

    constructor(props?: ConstructProps<AdwViewStackPage>) {
        super();
        applyConstructProps(this, props);
    }

    /** `AdwViewStackPage:child` — the view the stack shows for this page. */
    get child(): View | null {
        return this._child;
    }

    set child(view: View | null) {
        if (this._stack !== null) {
            throw new Error(`AdwViewStackPage '${this._name}' is in a stack and its child is fixed. Remove the page.`);
        }
        this._child = view;
        const stack = this._awaiting;
        if (stack === null || view === null) return;
        this._awaiting = null;
        stack._addChildFromBuilder('', this);
    }

    /** `AdwViewStackPage:name` — what `visible-child-name` and a bound switcher select by. */
    get name(): string {
        return this._name;
    }

    set name(value: string | null) {
        this._name = value ?? '';
        this._forward({ name: this._name, title: this._title });
    }

    /** `AdwViewStackPage:title` — `null` until written; the stack falls back to the name. */
    get title(): string | null {
        return this._title;
    }

    set title(value: string | null) {
        this._title = value;
        this._forward({ title: value });
    }

    /** `AdwViewStackPage:icon-name`. */
    get iconName(): string | null {
        return this._iconName;
    }

    set iconName(value: string | null) {
        this._iconName = value;
        this._forward({ icon: value ?? undefined });
    }

    /** `AdwViewStackPage:needs-attention` — the dot a switcher draws beside the title. */
    get needsAttention(): boolean {
        return this._needsAttention;
    }

    set needsAttention(raw: boolean | string) {
        this._needsAttention = xmlBoolean(raw, this._needsAttention);
        this._forward({ needsAttention: this._needsAttention });
    }

    /** `AdwViewStackPage:badge-number` — `0` shows no badge. */
    get badgeNumber(): number {
        return this._badgeNumber;
    }

    set badgeNumber(raw: number | string) {
        this._badgeNumber = xmlNumber(raw, this._badgeNumber);
        this._forward({ badgeNumber: this._badgeNumber });
    }

    /** `AdwViewStackPage:use-underline` — whether an `_` in the title marks a mnemonic. */
    get useUnderline(): boolean {
        return this._useUnderline;
    }

    set useUnderline(raw: boolean | string) {
        this._useUnderline = xmlBoolean(raw, this._useUnderline);
        this._forward({ useUnderline: this._useUnderline });
    }

    /** `AdwViewStackPage:visible` — whether the page can be selected at all. */
    get visible(): boolean {
        return this._visible;
    }

    set visible(raw: boolean | string) {
        this._visible = xmlBoolean(raw, this._visible);
        if (this._child !== null) this._stack?._setPageVisible(this._child, this._visible);
    }

    /**
     * An XML child is the page's `child` — there is nothing else a record holds, which is why
     * the slot and the fallback are one name.
     */
    _addChildFromBuilder(_name: string, view: View): void {
        this.child = view;
    }

    /**
     * Called by the stack that takes this record. Not API: the stack is the only caller, and
     * a record adopted twice is refused, since two stacks cannot show one child.
     */
    _adoptBy(stack: AdoptingStack): void {
        if (this._stack !== null) {
            throw new Error(`AdwViewStackPage '${this._name}' already belongs to a stack.`);
        }
        this._stack = stack;
    }

    /**
     * Called by a stack handed this record while it has no child yet. NativeScript's XML
     * builder hands a child to its parent at the child's START tag, so a template's
     * `<adw:ViewStackPage>` reaches the stack before its own `<adw:ViewStackPage.child>` has
     * been read — where GtkBuilder adds the page once it is whole. The stack takes the record
     * when the child arrives, which is still before the next page's start tag, so the pages
     * keep document order.
     */
    _awaitChild(stack: AwaitingStack): void {
        this._awaiting = stack;
    }

    private _forward(changes: ViewStackPageChanges): void {
        if (this._child !== null) this._stack?._updatePage(this._child, changes);
    }

    /** Called by the stack that lets this page go: it may be added to another one. */
    _release(): void {
        this._stack = null;
    }

    /** `adw_view_stack_page_get_visible` and its siblings, as GJS code calls them. */
    get_visible(): boolean {
        return this._visible;
    }

    set_visible(visible: boolean): void {
        this.visible = visible;
    }

    get_title(): string | null {
        return this._title;
    }

    set_title(title: string | null): void {
        this.title = title;
    }

    get_name(): string {
        return this._name;
    }

    get_child(): View | null {
        return this._child;
    }

    set_needs_attention(needsAttention: boolean): void {
        this.needsAttention = needsAttention;
    }

    set_badge_number(badgeNumber: number): void {
        this.badgeNumber = badgeNumber;
    }
}
