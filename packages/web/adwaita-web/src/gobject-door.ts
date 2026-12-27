// The web door of the GObject subset (ADR 0096 § 1): how custom elements dispatch and listen for a
// named event, build a template, and take the built children.
//
// A registered class is a custom element. `registerClass` defines it under a tag derived from
// its `GTypeName`, and the instance is built in the order of GJS's `Gtk.Widget._init` by a class
// inserted between the class and its widget base, because the base is an element that knows
// nothing of GObject and `super(params)` is the only place a subclass hands control down.
//
// CHILDREN ARE ATTACHED AT THE FIRST `connectedCallback`, so a widget built and thrown away moves
// nothing. They are created, and wired to their handlers and binds, from the constructor on, so
// `this._x.connect(…)` in a subclass constructor works.
//
// THE TEMPLATE'S OWN PROPERTIES ARE WRITTEN IN THE CONSTRUCTOR. Written at the first connect they
// overruled what the code had set in between: `visible: false` in the `.blp` hid a row again whose
// caller had just shown it. The custom element rules allow a constructor to write attributes when
// it is called with `new`, which is how GObject code and the tree builder make an instance;
// `document.createElement` of a registered class with such a template throws, and says so.

import {
    constructRegistered,
    type BuiltTemplate,
    type ClassLike,
    type GObjectDoor,
    type RegisteredClass,
    type TemplateScope,
    syncDirection,
    widgetControllerMembers,
    widgetDisplayMembers,
    widgetTreeMembers,
} from '@gjsify/adwaita-core';
import { propertyOf } from '@gjsify/adwaita-core/tags';

import { gdk } from './namespace/gdk.js';
import { webPlatformHost } from './platform-host.js';
import { inheritStyles, registerStyleBase } from './registered-styles.js';
import { dispatchElement, listenElement } from './gobject-elements.js';
import { buildTemplateTree, type BuiltTemplateTree } from './shared-tree-builder.js';
import { REGISTERED_CLASSES } from './code/construct.js';
import { registerTemplateClass } from './template-classes.js';

type Ctor = new (...args: never[]) => HTMLElement;

const PENDING = new WeakMap<HTMLElement, BuiltTemplateTree[]>();
const CONSTRUCTED = new WeakSet<HTMLElement>();
const DEFINED_FOR = new Map<string, string>();

/** `Hexdump` → `gjsify-hexdump`, `GoVecNotify` → `gjsify-go-vec-notify`. */
export function tagForTypeName(typeName: string): string {
    const kebab = typeName
        .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
        .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return `gjsify-${kebab}`;
}

function isElementClass(klass: ClassLike): boolean {
    return (klass as { prototype: object }).prototype instanceof HTMLElement;
}

/** The signals a registered element declares: its widget base's, one `notify::` per property, its own. */
function declareSignals(klass: ClassLike, info: RegisteredClass): void {
    const inherited = (klass as unknown as { signals?: Record<string, string> }).signals ?? {};
    const signals: Record<string, string> = { ...inherited };
    for (const spec of info.properties) signals[`notify::${spec.name}`] = `notify::${spec.name}`;
    for (const name of Object.keys(info.signals)) signals[name] = name;
    Object.defineProperty(klass, 'signals', { value: signals, configurable: true, writable: true });
}

/**
 * A widget is an element here, and the port moves its children with the element's own methods. A
 * class with a method of the same name, `append()` say, is fine on GTK and would answer those calls
 * itself, which shows as a widget that stays empty. So it is refused where its name is known.
 */
function refuseElementMethods(proto: object, typeName: string): void {
    for (const name of Object.getOwnPropertyNames(proto)) {
        if (name === 'constructor' || typeof Object.getOwnPropertyDescriptor(proto, name)?.value !== 'function')
            continue;
        for (
            let at: object | null = HTMLElement.prototype;
            at && at !== Object.prototype;
            at = Object.getPrototypeOf(at)
        ) {
            if (typeof Object.getOwnPropertyDescriptor(at, name)?.value !== 'function') continue;
            throw new Error(
                `GObject.registerClass: ${typeName}.${name}() would replace the ${name}() its element is built with. ` +
                    'Give the method another name.',
            );
        }
    }
}

function attachPending(host: HTMLElement): void {
    const pending = PENDING.get(host);
    if (pending === undefined) return;
    PENDING.delete(host);
    for (const built of pending) host.append(...built.children);
}

export const webDoor: GObjectDoor = {
    name: 'adwaita-web',

    dispatch(target, event, args) {
        if (!(target instanceof HTMLElement)) throw new Error(`No signal '${event}' on object '${String(target)}'`);
        dispatchElement(target, event, args);
    },

    listen(target, event, handler) {
        if (!(target instanceof HTMLElement)) throw new Error(`No signal '${event}' on object '${String(target)}'`);
        return listenElement(target, event, handler as never);
    },

    createFromTree(tree, scope: TemplateScope, host): BuiltTemplate {
        return buildTemplateTree(tree, scope, host as HTMLElement);
    },

    attach(host, built) {
        const pending = PENDING.get(host as HTMLElement) ?? [];
        pending.push(built as BuiltTemplateTree);
        (built as BuiltTemplateTree).finish();
        PENDING.set(host as HTMLElement, pending);
    },

    register(klass, info) {
        // A class with no widget model beneath it is built by `GObject.Object`, which is the core's.
        if (!isElementClass(klass)) return;
        const tag = tagForTypeName(info.typeName);
        const known = DEFINED_FOR.get(tag) ?? (customElements.get(tag) === undefined ? undefined : 'another class');
        if (known !== undefined) {
            throw new Error(
                `GObject.registerClass: ${info.typeName} would be <${tag}>, which ${known} already defines. ` +
                    'Give the class a distinct GTypeName.',
            );
        }

        refuseElementMethods((klass as { prototype: object }).prototype, info.typeName);

        const Parent = Object.getPrototypeOf(klass) as Ctor;
        // `getName` is missing from some non-browser evaluators; without it a registered class just inherits no styles.
        const baseTag = typeof customElements.getName === 'function' ? customElements.getName(Parent) : null;
        registerStyleBase(tag, baseTag);
        class Constructing extends Parent {
            constructor(...args: unknown[]) {
                // Forwarded: a registered parent's own constructor may take arguments of any shape.
                super(...(args as never[]));
                // A registered base ran the whole chain already, for the most derived class.
                if (CONSTRUCTED.has(this)) return;
                CONSTRUCTED.add(this);
                const rest = constructRegistered(this, args[0] as Record<string, unknown> | undefined);
                for (const [key, value] of Object.entries(rest)) {
                    const member = propertyOf(key);
                    if (!(member in this)) throw new Error(`No property ${key} on <${tag}>`);
                    (this as unknown as Record<string, unknown>)[member] = value;
                }
            }
        }
        Object.setPrototypeOf(klass, Constructing);
        Object.setPrototypeOf((klass as { prototype: object }).prototype, Constructing.prototype);

        const proto = (klass as { prototype: Record<string, unknown> }).prototype;
        // `this.get_display()`, `this.set_direction()`, `this.insert_action_group()` …, as on a Gtk.Widget; a class's own wins.
        for (const [name, member] of Object.entries({
            ...widgetDisplayMembers(gdk),
            ...widgetTreeMembers(),
            ...widgetControllerMembers(webPlatformHost),
        })) {
            if (!(name in proto))
                Object.defineProperty(proto, name, { value: member, writable: true, configurable: true });
        }
        const inherited = proto.connectedCallback as (() => void) | undefined;
        Object.defineProperty(proto, 'connectedCallback', {
            configurable: true,
            writable: true,
            value(this: HTMLElement) {
                attachPending(this);
                syncDirection(this);
                inheritStyles(this);
                inherited?.call(this);
            },
        });

        declareSignals(klass, info);
        customElements.define(tag, klass as unknown as CustomElementConstructor);
        DEFINED_FOR.set(tag, info.typeName);
        REGISTERED_CLASSES.add(klass);
        registerTemplateClass(info.typeName, tag);
    },
};
