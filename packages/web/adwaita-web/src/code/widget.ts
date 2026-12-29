// `Gtk.Widget` for widgets built in code: the properties a `.blp` writes as attributes, as members,
// and the methods every widget has. The writes go through `write-prop.ts`, so a box built in code and
// one built from a template carry the same attributes and inline styles.
//
// Installed on `WidgetElement` here rather than written in `widget-element.ts`, for the reason
// `../namespace/graphene.ts` gives: that file is the helper every element sits one hop below.
//
// Reference: gtk gtk/gtkwidget.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import {
    bindingFlagsOf,
    bindProperties,
    defineVerb,
    findActionGroup,
    GTK_ALIGN,
    gtypeOf,
    RGBA,
    widgetDisplayMembers,
    type GObjectInstance,
    type GType,
} from '@gjsify/adwaita-core';

import { endpointOf, installElementApi } from '../gobject-elements.js';

import { gdk } from '../namespace/gdk.js';
import { WidgetElement } from '../widget-element.js';
import { rootOf } from '../widget-root.js';
import { writeAttribute } from '../write-prop.js';

type Members = Record<string, unknown>;

export function defineProperty(prototype: object, name: string, descriptor: PropertyDescriptor): void {
    Object.defineProperty(prototype, name, { configurable: true, enumerable: false, ...descriptor });
}

/** Whether the port's own classes, below `HTMLElement`, already have `name`. */
export function ownedByPort(prototype: object, name: string): boolean {
    for (let at: object | null = prototype; at && at !== HTMLElement.prototype; at = Object.getPrototypeOf(at)) {
        if (Object.getOwnPropertyDescriptor(at, name) !== undefined) return true;
    }
    return false;
}

/** `g_type_is_a` for an element: whether its class, or one it extends, has the token `type`. */
function isOfType(element: Element, type: GType): boolean {
    for (let at: unknown = element.constructor; typeof at === 'function'; at = Object.getPrototypeOf(at)) {
        if ((at as { $gtype?: GType }).$gtype === type) return true;
    }
    return false;
}

function nearestOfType(from: Element, type: GType): Element | null {
    for (let at: Element | null = from; at; at = at.parentElement) {
        if (isOfType(at, type)) return at;
    }
    return null;
}

/** The properties of `GtkWidget` that are one attribute each, with the value the absent one means. */
const ATTRIBUTE_PROPERTIES: Readonly<
    Record<string, readonly [attribute: string, fallback: string | number | boolean]>
> = {
    halign: ['halign', 'fill'],
    valign: ['valign', 'fill'],
    hexpand: ['hexpand', false],
    vexpand: ['vexpand', false],
    marginTop: ['margin-top', 0],
    marginBottom: ['margin-bottom', 0],
    marginStart: ['margin-start', 0],
    marginEnd: ['margin-end', 0],
    widthRequest: ['width-request', -1],
    heightRequest: ['height-request', -1],
    focusOnClick: ['focus-on-click', true],
    canTarget: ['can-target', true],
};

/** `Gtk.Align` as code writes it, a number, by the nick the stylesheet and a `.blp` use. */
const ALIGN_NICKS: ReadonlyMap<unknown, string> = new Map(
    // The first name of a value wins: `baseline` is an alias of `baseline-fill`.
    Object.entries(GTK_ALIGN)
        .reverse()
        .map(([nick, value]) => [value, nick]),
);

/** A computed colour, which a browser answers as `rgb(…)`, `rgba(…)` or `color(srgb …)`. */
function computedColor(css: string): RGBA {
    const numbers = (css.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
    const [red = 0, green = 0, blue = 0, alpha = 1] = numbers;
    const most = css.startsWith('rgb') ? 255 : 1;
    return new RGBA({ red: red / most, green: green / most, blue: blue / most, alpha });
}

const USER_CLASSES = /^(?!adw-|gtk-)/;

const METHODS: Readonly<Record<string, (this: WidgetElement, ...args: never[]) => unknown>> = {
    add_css_class(name: string) {
        this.classList.add(name);
    },
    remove_css_class(name: string) {
        this.classList.remove(name);
    },
    has_css_class(name: string) {
        return this.classList.contains(name);
    },
    set_size_request(width: number, height: number) {
        const widget = this as unknown as Members;
        widget.widthRequest = width;
        widget.heightRequest = height;
    },
    get_allocated_width() {
        return this.offsetWidth;
    },
    get_allocated_height() {
        return this.offsetHeight;
    },
    /** `gtk_widget_measure`: `[minimum, natural, -1, -1]` along `orientation`; the size request is the minimum. */
    measure(orientation: number, _forSize: number) {
        const horizontal = orientation === 0;
        const request = Math.max(0, Number(this.getAttribute(horizontal ? 'width-request' : 'height-request') ?? -1));
        const natural = Math.max(request, horizontal ? this.scrollWidth : this.scrollHeight);
        return [request, natural, -1, -1];
    },
    /** `gtk_widget_grab_focus`: the widget, or the first thing inside it that takes the focus. */
    grab_focus() {
        const inner = this.querySelector<HTMLElement>('input, textarea, button, select, [tabindex]');
        const target = this.hasAttribute('tabindex') || inner === null ? this : inner;
        target.focus();
        return this.matches(':focus-within');
    },
    get_root() {
        return rootOf(this);
    },
    /**
     * `gtk_widget_get_ancestor`: the nearest one of `type`, the widget itself included. GJS takes the
     * `$gtype` or the class that has it, and so does this.
     */
    get_ancestor(type: GType | { readonly $gtype: GType }) {
        return nearestOfType(this, '$gtype' in type ? type.$gtype : type);
    },
    /** `gtk_widget_get_color`: the colour text is drawn in. */
    get_color() {
        return computedColor(getComputedStyle(this).color);
    },
    /** `g_object_bind_property` for the flags the port's binding engine has. */
    bind_property(property: string, target: HTMLElement, targetProperty: string, flags: number = 0) {
        installElementApi(this);
        installElementApi(target);
        return bindProperties(
            endpointOf(this) as unknown as GObjectInstance,
            property,
            endpointOf(target) as unknown as GObjectInstance,
            targetProperty,
            bindingFlagsOf(flags),
        );
    },
    unparent() {
        HTMLElement.prototype.remove.call(this);
    },
    /**
     * `remove(child)` of every GTK container. Without an argument it is the DOM's own `remove()`,
     * which takes the element itself out.
     */
    remove(child?: Element) {
        if (child === undefined) HTMLElement.prototype.remove.call(this);
        else HTMLElement.prototype.remove.call(child);
    },
    activate_action(name: string, parameter: unknown = null) {
        const dot = name.indexOf('.');
        if (dot <= 0) return false;
        const group = findActionGroup(this, name.slice(0, dot), (node) => (node as Element).parentElement);
        const action = group?.lookup_action(name.slice(dot + 1));
        if (!action?.enabled) return false;
        action.activate(parameter);
        return true;
    },
};

export function installWidgetMembers(): void {
    const prototype = WidgetElement.prototype;
    for (const [name, [attribute, fallback]] of Object.entries(ATTRIBUTE_PROPERTIES)) {
        defineProperty(prototype, name, {
            get(this: WidgetElement) {
                const value = this.getAttribute(attribute);
                if (value === null) return fallback;
                if (typeof fallback === 'number') return Number(value);
                return typeof fallback === 'boolean' ? value !== 'false' : value;
            },
            set(this: WidgetElement, value: string | number | boolean) {
                // A property that is TRUE while unset needs its `false` spelled out.
                const written = fallback === 'fill' ? (ALIGN_NICKS.get(value) ?? value) : value;
                writeAttribute(this, attribute, fallback === true ? String(written) : written);
            },
        });
    }
    defineProperty(prototype, 'cssClasses', {
        get(this: WidgetElement) {
            return [...this.classList];
        },
        // The elements' own `adw-` / `gtk-` classes are their structure, not the application's.
        set(this: WidgetElement, classes: readonly string[]) {
            this.classList.remove(...[...this.classList].filter((name) => USER_CLASSES.test(name)));
            this.classList.add(...classes);
        },
    });
    defineProperty(prototype, 'name', {
        get(this: WidgetElement) {
            return this.getAttribute('name') ?? this.localName;
        },
        set(this: WidgetElement, value: string) {
            this.setAttribute('name', value);
        },
    });
    defineProperty(prototype, 'focusable', {
        get(this: WidgetElement) {
            return this.tabIndex >= 0;
        },
        set(this: WidgetElement, value: boolean) {
            this.tabIndex = value ? 0 : -1;
        },
    });
    defineProperty(prototype, 'opacity', {
        get(this: WidgetElement) {
            return this.style.opacity === '' ? 1 : Number(this.style.opacity);
        },
        set(this: WidgetElement, value: number) {
            this.style.opacity = String(value);
        },
    });
    defineProperty(prototype, 'tooltipText', {
        get(this: WidgetElement) {
            return this.getAttribute('tooltip-text');
        },
        set(this: WidgetElement, value: string | null) {
            if (value) this.setAttribute('tooltip-text', value);
            else this.removeAttribute('tooltip-text');
            // An element that draws its own tooltip observes the attribute; the rest get the browser's,
            // unless `title` is a property of theirs.
            const observed = (this.constructor as { observedAttributes?: string[] }).observedAttributes;
            if (observed?.includes('tooltip-text') || observed?.includes('title')) return;
            if (value) this.setAttribute('title', value);
            else this.removeAttribute('title');
        },
    });
    for (const name of ['hasFocus', 'has_focus']) {
        defineProperty(prototype, name, {
            get(this: WidgetElement) {
                return this.matches(':focus-within');
            },
        });
    }
    for (const [name, method] of Object.entries({ ...METHODS, ...widgetDisplayMembers(gdk) })) {
        // A class's own method wins: it is further down the chain than this prototype.
        defineVerb(prototype, name, method as (this: never, ...args: never[]) => unknown);
    }
    Object.defineProperty(WidgetElement, '$gtype', {
        configurable: true,
        get(this: object): GType {
            return gtypeOf(this as never);
        },
    });
}
