// <priel-context-bin> — `Priel.ContextBin`: one child and the context menu that belongs to it.
// A secondary click or a 500ms touch long press opens the menu where it happened, the Menu key
// or Shift+F10 at the bin's bottom start corner. In a list the ROW is the host: it wears
// `.has-open-popup` and takes the keyboard. Without a menu (no model, or one with no items)
// the bin claims nothing, so the browser's own context menu stays.
//
// Priel builds it on `Gtk.PopoverBin`; the web `<gtk-popover-bin>` has no `setup-menu`, no
// point to open at and no host row, so this element owns its popover.
//
// Children: the last element appended is the child, as `set_child` leaves it.
//
// Reference: Priel `src/priel-context-bin.c` and `docs/design/context-bin.md`.

import { PRIEL_CONTEXT } from '@gjsify/adwaita-core';
import type { AdwMenuModel } from '@gjsify/adwaita-core';

import type { DispatchedSignals } from '../signals.js';
import { WidgetElement } from '../widget-element.js';
import { MenuSlot } from './menu-slot.js';
import type { GtkPopoverMenu } from './gtk-popover-menu.js';
import './gtk-popover-menu.js';

const ANCHOR_CLASS = 'priel-context-anchor';
/** The parents a bin hands its popup state and its keyboard to. */
const ROWS = 'gtk-list-box-row, [role="listitem"], [role="option"]';

export class PrielContextBin extends WidgetElement {
    static readonly signals: DispatchedSignals = {
        'setup-menu': 'setup-menu',
        'notify::child': 'notify::child',
        'notify::menu-model': 'notify::menu-model',
    };

    static get observedAttributes() {
        return ['menu-model'];
    }

    private readonly _slot = new MenuSlot(() => this._syncMarks());
    private _anchor: HTMLSpanElement | null = null;
    private _popover: GtkPopoverMenu | null = null;
    private _host: HTMLElement | null = null;
    private _press: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
    /** The release that ends a long press activates nothing. */
    private _swallowClick = false;
    private _initialized = false;

    get child(): Element | null {
        const children = [...this.children].filter((c) => !c.classList.contains(ANCHOR_CLASS));
        return children.at(-1) ?? null;
    }

    set child(value: Element | null) {
        const previous = this.child;
        if (value === previous) return;
        previous?.remove();
        if (value !== null) this.prepend(value);
        this.dispatchEvent(new CustomEvent('notify::child', { detail: { child: value } }));
    }

    get_child(): Element | null {
        return this.child;
    }

    set_child(child: Element | null): void {
        this.child = child;
    }

    get menu_model(): AdwMenuModel | null {
        return this._slot.model;
    }

    set menu_model(value: AdwMenuModel | string | null) {
        const before = this._slot.model;
        this._slot.write(value);
        this._adoptModel(before);
    }

    get menuModel(): AdwMenuModel | null {
        return this.menu_model;
    }

    set menuModel(value: AdwMenuModel | string | null) {
        this.menu_model = value;
    }

    get_menu_model(): AdwMenuModel | null {
        return this.menu_model;
    }

    set_menu_model(model: AdwMenuModel | null): void {
        this.menu_model = model;
    }

    connectedCallback() {
        // A `<gtk-list-box-row>` keeps its child one wrapper down; a list view item does not.
        const parent = this.parentElement;
        const outer = parent?.classList.contains('adw-list-box-row-contents') ? parent.parentElement : parent;
        this._host = outer?.matches(ROWS) ? outer : null;
        // A menu set before the bin had a parent marked the bin itself.
        if (this._host !== null) this.removeAttribute('aria-haspopup');
        (this._host ?? this).addEventListener('keydown', this._onKeyDown);
        if (this._initialized) {
            this._syncMarks();
            return;
        }
        this._initialized = true;
        this.setAttribute('role', 'group');
        this.addEventListener('contextmenu', (event) => this._onContextMenu(event));
        this.addEventListener('pointerdown', (event) => this._onPointerDown(event));
        this.addEventListener('pointermove', (event) => this._onPointerMove(event));
        this.addEventListener('pointerup', () => this._cancelPress());
        this.addEventListener('pointercancel', () => this._cancelPress());
        this.addEventListener('click', (event) => this._onClick(event), true);
        if (this._slot.model === null) this._slot.writeMarkup(this.getAttribute('menu-model'));
        this._syncMarks();
    }

    disconnectedCallback() {
        this._cancelPress();
        this.popdown();
        (this._host ?? this).removeEventListener('keydown', this._onKeyDown);
    }

    attributeChangedCallback() {
        if (!this._initialized) return;
        const before = this._slot.model;
        this._slot.writeMarkup(this.getAttribute('menu-model'));
        this._adoptModel(before);
    }

    /** `priel_context_bin_popup`: at the bin's bottom start corner. */
    popup(): void {
        this._open(null);
    }

    popdown(): void {
        this._popover?.popdown();
    }

    private get _hasMenu(): boolean {
        return !this._slot.isEmpty;
    }

    private _adoptModel(before: AdwMenuModel | null): void {
        if (this._slot.model === before) return;
        if (this._popover !== null && this._slot.model !== null) this._popover.menuModel = this._slot.model;
        this._syncMarks();
        this.dispatchEvent(new CustomEvent('notify::menu-model', { detail: { menuModel: this._slot.model } }));
    }

    private _syncMarks(): void {
        const target = this._host ?? this;
        if (this._hasMenu) target.setAttribute('aria-haspopup', 'menu');
        else target.removeAttribute('aria-haspopup');
    }

    /** `point` is relative to the bin; `null` is its bottom start corner. */
    private _open(point: { x: number; y: number } | null): boolean {
        if (!this._hasMenu) return false;
        this.dispatchEvent(new CustomEvent('setup-menu'));
        if (!this._hasMenu) return false;
        const popover = this._ensurePopover();
        const anchor = this._anchor!;
        const rtl = getComputedStyle(this).direction === 'rtl';
        const at = point ?? { x: rtl ? this.offsetWidth : 0, y: this.offsetHeight };
        anchor.style.left = `${at.x}px`;
        anchor.style.top = `${at.y}px`;
        popover.menuModel = this._slot.model;
        popover.popup();
        return true;
    }

    private _openAt(clientX: number, clientY: number): boolean {
        const box = this.getBoundingClientRect();
        return this._open({ x: clientX - box.left, y: clientY - box.top });
    }

    private _ensurePopover(): GtkPopoverMenu {
        if (this._popover !== null) return this._popover;
        const anchor = document.createElement('span');
        anchor.className = ANCHOR_CLASS;
        // The menu's own clicks are not the row's.
        anchor.addEventListener('click', (event) => event.stopPropagation());
        const popover = document.createElement('gtk-popover-menu') as GtkPopoverMenu;
        popover.setAttribute('position', 'bottom');
        popover.setAttribute('align', 'start');
        anchor.appendChild(popover);
        this.appendChild(anchor);
        popover.subscribe((open) => (this._host ?? this.child)?.classList.toggle('has-open-popup', open));
        this._anchor = anchor;
        this._popover = popover;
        return popover;
    }

    private _onContextMenu(event: MouseEvent): void {
        if (!this._hasMenu) return;
        event.preventDefault();
        event.stopPropagation();
        this._cancelPress();
        // Android fires this on the long press this element may already have answered.
        if (this._popover?.open !== true) this._openAt(event.clientX, event.clientY);
    }

    private _onPointerDown(event: PointerEvent): void {
        this._swallowClick = false;
        this._cancelPress();
        if (event.pointerType !== 'touch' || !this._hasMenu) return;
        const { clientX: x, clientY: y } = event;
        const timer = setTimeout(() => {
            this._press = null;
            if (!this._openAt(x, y)) return;
            this._swallowClick = true;
            navigator.vibrate?.(10);
        }, PRIEL_CONTEXT.longPressMs);
        this._press = { x, y, timer };
    }

    private _onPointerMove(event: PointerEvent): void {
        const press = this._press;
        if (press === null) return;
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > PRIEL_CONTEXT.dragThresholdPx)
            this._cancelPress();
    }

    private _cancelPress(): void {
        if (this._press !== null) clearTimeout(this._press.timer);
        this._press = null;
    }

    private _onClick(event: Event): void {
        if (!this._swallowClick) return;
        this._swallowClick = false;
        event.preventDefault();
        event.stopPropagation();
    }

    private readonly _onKeyDown = (event: Event): void => {
        const { key, shiftKey, altKey } = event as KeyboardEvent;
        if (key === 'ContextMenu' || (key === 'F10' && shiftKey)) {
            if (!this._open(null)) return;
        } else {
            const back = getComputedStyle(this).direction === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
            if (this._popover?.open !== true || !(key === 'BrowserBack' || (altKey && key === back))) return;
            this.popdown();
        }
        event.preventDefault();
        event.stopPropagation();
    };
}

customElements.define('priel-context-bin', PrielContextBin);
