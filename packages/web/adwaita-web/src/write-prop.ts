// One property of a widget, written as the element reads it: the door `.blp` trees, breakpoint
// setters and code-built widgets all write through.

import {
    attributeOf,
    GTK_WIDGET_EXPAND,
    isValueBasedBooleanAttr,
    propertyOf,
    widgetLengthStyle,
} from '@gjsify/adwaita-core/tags';

import { writeBooleanAttribute } from './attributes.js';
import { hasInstalledVisible } from './gobject-elements.js';
import { isTemplateTag } from './template-classes.js';

/**
 * Whether `member` can be assigned on `el`: the nearest descriptor up the prototype chain is
 * a writable data property or an accessor WITH a setter. `in` alone answers true for a
 * getter-only accessor, whose assignment throws in strict code.
 */
export function isWritable(el: object, member: string): boolean {
    for (let at: object | null = el; at !== null; at = Object.getPrototypeOf(at) as object | null) {
        const descriptor = Object.getOwnPropertyDescriptor(at, member);
        if (descriptor === undefined) continue;
        return descriptor.set !== undefined || descriptor.writable === true;
    }
    return false;
}

/**
 * One authored property, written as the element reads it; a breakpoint setter takes the same door.
 *
 * BOOLEAN ATTRIBUTES are written per (widget, property), not per attribute name. The same
 * attribute name (e.g. `revealed`) can be VALUE-BASED for one widget (`gtk-action-bar`,
 * default TRUE) and PRESENCE-BASED for another (`adw-banner`, default FALSE). The
 * per-widget map in `@gjsify/adwaita-core/tags` ({@link isValueBasedBooleanAttr}) records this.
 *
 * - VALUE-BASED: `attr="false"` means false, absent means true (the GTK default).
 *   The builder writes `attr="true"|"false"` directly via {@link writeBooleanAttribute}.
 * - PRESENCE-BASED (style classes like `flat`, `round`, `compact`): `toggleAttribute`
 *   writes the bare attribute for `true`, removes it for `false`.
 *
 * EXCEPT an authored `false` on a NON-value-based, WRITABLE property: the property is set
 * directly (bypassing the attribute) because the element's setter will reflect it correctly.
 * A getter-only property of the same name (e.g. `AdwSplitButton.active`) falls back to the
 * presence rule since assignment would throw. `hexpand` / `vexpand` keep an authored `false`
 * as the attribute `"false"` and a later `true` rewrites it — `GTK_WIDGET_EXPAND` says why.
 */
export function writeProp(el: HTMLElement, prop: string, value: string | number | boolean): void {
    const attr = attributeOf(prop);
    const member = propertyOf(prop);
    const asProperty =
        GTK_WIDGET_EXPAND.every((name) => name !== attr) &&
        ((typeof value === 'boolean' && attr === 'visible' && hasInstalledVisible(el)) ||
            // An application class has no attributeChangedCallback: its properties are GObject
            // properties, set the way `Gtk.Builder` sets them, after the constructor.
            (isTemplateTag(el.localName) && member in el) ||
            // An authored `false` on a writable property that is not value-based goes to its setter.
            (value === false && !isValueBasedBooleanAttr(el.localName, attr) && isWritable(el, member)));
    if (asProperty) {
        (el as unknown as Record<string, unknown>)[member] = value;
        writeLength(el, attr, value);
    } else writeAttribute(el, attr, value);
}

/** The attribute half of {@link writeProp}, which the property accessors of `code/` write through. */
export function writeAttribute(el: HTMLElement, attr: string, value: string | number | boolean): void {
    const expand = GTK_WIDGET_EXPAND.find((name) => name === attr);
    if (expand !== undefined && typeof value === 'boolean') el.setAttribute(expand, value ? '' : 'false');
    else if (typeof value === 'boolean' && isValueBasedBooleanAttr(el.localName, attr)) {
        writeBooleanAttribute(el, attr, value);
    } else if (typeof value === 'boolean') {
        // Presence-based (style classes).
        el.toggleAttribute(attr, value);
    } else {
        el.setAttribute(attr, String(value));
    }
    writeLength(el, attr, value);
}

/**
 * A margin or a size request is also inline style (`GTK_WIDGET_MARGIN_CSS` says why); the
 * attribute stays, since it is what the tree authored and what a reader of the DOM looks for.
 */
function writeLength(el: HTMLElement, attr: string, value: string | number | boolean): void {
    const length = widgetLengthStyle(attr, value);
    if (length === undefined) return;
    if (length[1] === null) el.style.removeProperty(length[0]);
    else el.style.setProperty(length[0], length[1]);
}
