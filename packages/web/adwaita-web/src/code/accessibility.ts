// `Gtk.Accessible` for widgets built in code: `accessible-role` and `update_property`, as ARIA on the
// element. An element whose role lives on an inner control hands its name and description on
// (`../accessible.ts`).
//
// Reference: gtk gtk/gtkaccessible.c, gtk/gtkaccessiblevalue.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { defineVerb, GTK_ACCESSIBLE_PROPERTIES, GTK_ACCESSIBLE_ROLES } from '@gjsify/adwaita-core';

import { WidgetElement } from '../widget-element.js';
import { defineProperty } from './widget.js';

const ariaName = (nick: string): string => nick.replaceAll('-', '');

/** The roles of GTK that ARIA has no name for; the element is then announced without one. */
const NO_ARIA_ROLE = new Set(
    (
        'command composite input label landmark range section section-head select structure widget window ' + 'terminal'
    ).split(' '),
);

function ariaRole(role: number): string | null {
    const nick = GTK_ACCESSIBLE_ROLES[role];
    if (nick === undefined) throw new Error(`${role} is not a valid value for Gtk.AccessibleRole`);
    if (NO_ARIA_ROLE.has(nick)) return null;
    return nick === 'toggle-button' ? 'button' : ariaName(nick);
}

/** The values of the properties that are an enum in GTK and a word in ARIA. */
const WORDS: Readonly<Record<string, readonly string[]>> = {
    autocomplete: ['none', 'inline', 'list', 'both'],
    orientation: ['horizontal', 'vertical'],
    sort: ['none', 'ascending', 'descending', 'other'],
};

/** ARIA has no help text of its own: a screen reader reads it as the description. */
const attributeOfProperty = (nick: string): string => `aria-${nick === 'help-text' ? 'description' : ariaName(nick)}`;

function updateProperty(
    this: WidgetElement,
    properties: readonly number[],
    values: readonly (string | number | boolean)[],
): void {
    for (const [index, property] of properties.entries()) {
        const nick = GTK_ACCESSIBLE_PROPERTIES[property];
        if (nick === undefined) throw new Error(`${property} is not a valid value for Gtk.AccessibleProperty`);
        const value = values[index];
        const attribute = attributeOfProperty(nick);
        if (value === undefined || value === null) this.removeAttribute(attribute);
        else this.setAttribute(attribute, WORDS[nick]?.[Number(value)] ?? String(value));
    }
}

const ROLES = new WeakMap<Element, number>();
let keeper: MutationObserver | null = null;

function writeRole(el: Element): void {
    const role = ariaRole(ROLES.get(el)!);
    if (el.getAttribute('role') === role) return;
    if (role === null) el.removeAttribute('role');
    else el.setAttribute('role', role);
}

/** An element writes the role of its class when it is built; the application's own one stays. */
function keepRole(el: Element): void {
    keeper ??= new MutationObserver((records) => {
        for (const { target } of records) writeRole(target as Element);
    });
    keeper.observe(el, { attributes: true, attributeFilter: ['role'] });
}

/** The role GTK gives the class, where the element carries none itself. */
function classRole(el: Element): number {
    const written = el.getAttribute('role');
    const nick = GTK_ACCESSIBLE_ROLES.findIndex((role) => ariaName(role) === written);
    if (nick !== -1) return nick;
    const own = { 'gtk-label': 'label', 'gtk-button': 'button' }[el.localName] ?? 'generic';
    return (GTK_ACCESSIBLE_ROLES as readonly string[]).indexOf(own);
}

export function installAccessibility(): void {
    defineProperty(WidgetElement.prototype, 'accessibleRole', {
        get(this: WidgetElement) {
            return ROLES.get(this) ?? classRole(this);
        },
        set(this: WidgetElement, role: number) {
            // Refuses an unknown one before anything is kept.
            ariaRole(role);
            ROLES.set(this, role);
            writeRole(this);
            keepRole(this);
        },
    });
    defineVerb(WidgetElement.prototype, 'update_property', updateProperty as never);
    defineVerb(WidgetElement.prototype, 'reset_property', function (this: WidgetElement, property: number) {
        updateProperty.call(this, [property], []);
    } as never);
}
