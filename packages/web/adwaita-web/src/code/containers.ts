// The members a `Gtk.Builder` file writes as markup, for widgets built in code: the properties an
// element reads from its attributes, the children it takes by slot, and GTK's verbs for adding them.
//
// A row in these tables is one GTK member. A member no row and no element answers stays absent, so
// the call or the constructor property is refused by name.
//
// References: gtk gtk/, libadwaita src/ (the class named in each row)
// Copyright (c) GNOME contributors (libadwaita, GTK). LGPLv2.1+.

import { defineVerb, deriveMethodVerbs, derivePropertyVerbs } from '@gjsify/adwaita-core';
import { attributeOf } from '@gjsify/adwaita-core/tags';

import * as Adw from '../namespace/adw.js';
import * as Gtk from '../namespace/gtk.js';
import { rowUsesMarkup } from '../row-markup.js';
import { writeAttribute } from '../write-prop.js';
import { defineProperty, ownedByPort } from './widget.js';

type ElementClass = { new (): HTMLElement; prototype: HTMLElement; observedAttributes?: readonly string[] };
type Members = Record<string, unknown>;

const camel = (name: string): string => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** The attribute-backed properties that are not strings, with the value an unset one means. */
const BOOLEANS: Readonly<Record<string, boolean>> = {
    canClose: true,
    canShrink: true,
    collapsed: false,
    compact: false,
    decorated: true,
    deletable: true,
    open: false,
    revealed: false,
    showContent: false,
    showEndTitleButtons: true,
    showInitials: false,
    showText: false,
    useUnderline: false,
};
const NUMBERS: Readonly<Record<string, number>> = {
    contentHeight: -1,
    contentWidth: -1,
    defaultHeight: 0,
    defaultWidth: 0,
    lines: -1,
    maximumSize: 600,
    maxChildrenPerLine: 7,
    minChildrenPerLine: 0,
    size: 0,
    subtitleLines: 0,
    tighteningThreshold: 400,
    titleLines: 0,
};

/** An attribute that is not a property of the widget: ARIA, the DOM's own, and the style classes. */
const NOT_A_PROPERTY = /^(aria-|class$|role$|type$|slot$|hidden$|width$|height$)/;

/** `name` over the attribute of the same spelling, unless the element's own class answers `name`. */
function attributeProperty(klass: ElementClass, name: string): void {
    if (ownedByPort(klass.prototype, name)) return;
    const attribute = attributeOf(name);
    defineProperty(klass.prototype, name, {
        get(this: HTMLElement) {
            const value = this.getAttribute(attribute);
            if (name in BOOLEANS) return value === null ? BOOLEANS[name] : value !== 'false';
            if (name in NUMBERS) return value === null ? NUMBERS[name] : Number(value);
            return value ?? '';
        },
        set(this: HTMLElement, value: unknown) {
            if (value === null || value === undefined) this.removeAttribute(attribute);
            // A property that is TRUE while unset needs its `false` spelled out.
            else if (BOOLEANS[name] === true) this.setAttribute(attribute, String(Boolean(value)));
            else writeAttribute(this, attribute, value as string | number | boolean);
        },
    });
}

function writable(prototype: object, name: string): boolean {
    for (let at: object | null = prototype; at; at = Object.getPrototypeOf(at)) {
        const descriptor = Object.getOwnPropertyDescriptor(at, name);
        if (descriptor !== undefined) return descriptor.set !== undefined || descriptor.writable === true;
    }
    return false;
}

const HELD = new WeakMap<HTMLElement, Map<string, Element | null>>();

/**
 * A property holding one child widget. `slot` names where the element routes it; an element that
 * takes its child unslotted passes `''`.
 */
function childProperty(klass: ElementClass, name: string, slot: string): void {
    const prototype = klass.prototype;
    if (ownedByPort(prototype, name) && writable(prototype, name)) return;
    // A read-only accessor of the element's own still answers for a child that was authored.
    let authored: (() => Element | null) | undefined;
    for (let at: object | null = prototype; at && !authored; at = Object.getPrototypeOf(at)) {
        authored = Object.getOwnPropertyDescriptor(at, name)?.get;
        if (at === HTMLElement.prototype) break;
    }
    defineProperty(prototype, name, {
        get(this: HTMLElement) {
            const held = HELD.get(this)?.get(name);
            // A child unparented by other means is no longer the widget's.
            if (held !== undefined) return held?.parentNode ? held : null;
            if (authored) return authored.call(this);
            return slot === '' ? null : this.querySelector(`[slot="${slot}"]`);
        },
        set(this: HTMLElement, child: Element | null) {
            const previous = (this as unknown as Members)[name] as Element | null;
            if (previous === child) return;
            if (previous) HTMLElement.prototype.remove.call(previous);
            let held = HELD.get(this);
            if (!held) HELD.set(this, (held = new Map()));
            held.set(name, child ?? null);
            if (!child) return;
            if (slot !== '') child.setAttribute('slot', slot);
            this.append(child);
        },
    });
}

/** A verb appending a child into `slot` (`''`: the default one). */
function adder(klass: ElementClass, name: string, slot: string): void {
    defineVerb(klass.prototype, name, function (this: HTMLElement, child: Element) {
        if (slot !== '') child.setAttribute('slot', slot);
        this.append(child);
    });
}

const CHILDREN: ReadonlyArray<readonly [ElementClass, string, string]> = [
    [Adw.AlertDialog, 'extraChild', 'extra-child'],
    [Adw.Bin, 'child', ''],
    [Adw.BreakpointBin, 'child', 'child'],
    [Adw.Clamp, 'child', 'child'],
    [Adw.Dialog, 'child', 'child'],
    [Adw.HeaderBar, 'titleWidget', 'title-widget'],
    [Adw.NavigationPage, 'child', 'child'],
    [Adw.NavigationSplitView, 'content', 'content'],
    [Adw.NavigationSplitView, 'sidebar', 'sidebar'],
    [Adw.OverlaySplitView, 'content', 'content'],
    [Adw.OverlaySplitView, 'sidebar', 'sidebar'],
    [Adw.PreferencesGroup, 'headerSuffix', 'header-suffix'],
    [Adw.StatusPage, 'child', 'child'],
    [Adw.ToastOverlay, 'child', 'child'],
    [Adw.ToolbarView, 'content', 'content'],
    [Gtk.Button, 'child', ''],
    [Gtk.Frame, 'child', 'child'],
    [Gtk.ListBoxRow, 'child', 'child'],
    [Gtk.Overlay, 'child', 'child'],
    [Gtk.Popover, 'child', 'child'],
    [Gtk.Revealer, 'child', 'child'],
    [Gtk.ScrolledWindow, 'child', ''],
    [Gtk.Window, 'child', 'child'],
];

const ADDERS: ReadonlyArray<readonly [ElementClass, string, string]> = [
    [Adw.ActionRow, 'add_prefix', 'prefix'],
    [Adw.ActionRow, 'add_suffix', 'suffix'],
    [Adw.ComboRow, 'add_prefix', 'prefix'],
    [Adw.ComboRow, 'add_suffix', 'suffix'],
    [Adw.EntryRow, 'add_prefix', 'prefix'],
    [Adw.EntryRow, 'add_suffix', 'suffix'],
    [Adw.ExpanderRow, 'add_action', 'suffix'],
    [Adw.ExpanderRow, 'add_prefix', 'prefix'],
    [Adw.ExpanderRow, 'add_row', ''],
    [Adw.ExpanderRow, 'add_suffix', 'suffix'],
    [Adw.HeaderBar, 'pack_end', 'end'],
    [Adw.HeaderBar, 'pack_start', 'start'],
    [Adw.PreferencesGroup, 'add', ''],
    [Adw.PreferencesPage, 'add', ''],
    [Adw.SwitchRow, 'add_prefix', 'prefix'],
    [Adw.ToolbarView, 'add_bottom_bar', 'bottom'],
    [Adw.ToolbarView, 'add_top_bar', 'top'],
    [Gtk.ActionBar, 'pack_end', 'end'],
    [Gtk.ActionBar, 'pack_start', 'start'],
    [Gtk.Overlay, 'add_overlay', 'overlay'],
];

/** Properties an element reads from no attribute of its own; each is answered where it is set. */
function otherProperties(): void {
    const { ActionRow, ButtonRow, ComboRow, EntryRow, ExpanderRow, SpinRow, SwitchRow } = Adw;
    for (const klass of [ActionRow, ButtonRow, ComboRow, EntryRow, ExpanderRow, SpinRow, SwitchRow]) useMarkup(klass);
    // The row answers `activatable` itself and leaves the writing to its attribute.
    const activatable = Object.getOwnPropertyDescriptor(Adw.ActionRow.prototype, 'activatable')!;
    defineProperty(Adw.ActionRow.prototype, 'activatable', {
        get: activatable.get!,
        set(this: HTMLElement, value: boolean) {
            this.toggleAttribute('activatable', Boolean(value));
        },
    });
    style(Adw.ActionRow, 'subtitleSelectable', 'userSelect', (value) => (value ? 'text' : ''));
    style(Gtk.Label, 'singleLineMode', 'whiteSpace', (value) => (value ? 'nowrap' : ''));
    // A measuring hint with no CSS counterpart: the browser picks the wrap width itself.
    held(Gtk.Label, 'naturalWrapMode', 0);
    // The port draws neither an arrow on a popover nor the buttons of a window; the close button of a
    // dialog is on the end side alone.
    held(Gtk.Popover, 'hasArrow', false);
    held(Adw.HeaderBar, 'showStartTitleButtons', false);
    defineProperty(Gtk.Image.prototype, 'pixelSize', {
        get(this: HTMLElement) {
            return Number(this.getAttribute('size') ?? -1);
        },
        set(this: HTMLElement, value: number) {
            if (value < 0) this.removeAttribute('size');
            else this.setAttribute('size', String(value));
        },
    });
    defineVerb(Gtk.Image.prototype, 'set_from_icon_name', function (this: HTMLElement, name: string | null) {
        if (name) this.setAttribute('icon-name', name);
        else this.removeAttribute('icon-name');
    });
    Object.defineProperty(Gtk.DropDown, 'new_from_strings', {
        configurable: true,
        value(this: typeof Gtk.DropDown, strings: readonly string[]) {
            const dropDown = new this();
            (dropDown as unknown as Members).model = Gtk.StringList.new([...strings]);
            return dropDown;
        },
    });
}

/** A property the port has nothing to draw for: it reads back what was written. */
function held(klass: ElementClass, name: string, fallback: unknown): void {
    const values = new WeakMap<HTMLElement, unknown>();
    defineProperty(klass.prototype, name, {
        get(this: HTMLElement) {
            return values.has(this) ? values.get(this) : fallback;
        },
        set(this: HTMLElement, value: unknown) {
            values.set(this, value);
        },
    });
}

/** `use-markup`, TRUE unless written `false` (`../row-markup.js`). */
function useMarkup(klass: ElementClass): void {
    defineProperty(klass.prototype, 'useMarkup', {
        get(this: HTMLElement) {
            return rowUsesMarkup(this);
        },
        set(this: HTMLElement, value: boolean) {
            if (value) this.removeAttribute('use-markup');
            else this.setAttribute('use-markup', 'false');
        },
    });
}

function style(
    klass: ElementClass,
    name: string,
    property: 'userSelect' | 'whiteSpace',
    css: (value: unknown) => string,
): void {
    const values = new WeakMap<HTMLElement, unknown>();
    defineProperty(klass.prototype, name, {
        get(this: HTMLElement) {
            return values.get(this) ?? false;
        },
        set(this: HTMLElement, value: unknown) {
            values.set(this, value);
            this.style[property] = css(value);
        },
    });
}

function menuButtonPopover(): void {
    defineProperty(Gtk.MenuButton.prototype, 'popover', {
        get(this: Gtk.MenuButton) {
            return this.get_popover();
        },
        set(this: Gtk.MenuButton, popover: Gtk.Popover | null) {
            this.set_popover(popover);
        },
    });
}

/** `gtk_list_box_remove_all`, `gtk_flow_box_remove_all`. */
function removeAll(): void {
    for (const klass of [Gtk.ListBox, Gtk.FlowBox]) {
        defineVerb(klass.prototype, 'remove_all', function (this: HTMLElement) {
            this.replaceChildren();
        });
    }
}

function gridAttach(): void {
    defineVerb(
        Gtk.Grid.prototype,
        'attach',
        function (this: HTMLElement, child: HTMLElement, column: number, row: number, width: number, height: number) {
            child.style.gridColumn = `${column + 1} / span ${width}`;
            child.style.gridRow = `${row + 1} / span ${height}`;
            this.append(child);
        },
    );
}

export function installContainers(): void {
    const exported: unknown[] = [...Object.values(Adw), ...Object.values(Gtk)];
    const classes = exported.filter(
        (value): value is ElementClass => typeof value === 'function' && value.prototype instanceof HTMLElement,
    );
    otherProperties();
    for (const [klass, name, slot] of CHILDREN) childProperty(klass, name, slot);
    for (const [klass, name, slot] of ADDERS) adder(klass, name, slot);
    gridAttach();
    removeAll();
    menuButtonPopover();
    defineVerb(Adw.NavigationView.prototype, 'add', function (this: Adw.NavigationView, page: Adw.NavigationPage) {
        this.addPage(page);
    });
    for (const klass of classes) {
        for (const attribute of klass.observedAttributes ?? []) {
            if (!NOT_A_PROPERTY.test(attribute)) attributeProperty(klass, camel(attribute));
        }
    }
    for (const klass of classes) {
        let prototype: object = klass.prototype;
        while (prototype !== HTMLElement.prototype) {
            derivePropertyVerbs(prototype);
            deriveMethodVerbs(prototype);
            prototype = Object.getPrototypeOf(prototype);
        }
    }
}
