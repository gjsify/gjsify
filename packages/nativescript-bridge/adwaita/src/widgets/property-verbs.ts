// `get_<property>()` and `set_<property>()` for every property a widget of this port has.
//
// A GObject property has two spellings in GJS: the member (`row.title = 'x'`) and the C accessor pair
// (`row.set_title('x')`). Ported code uses both, so the pair is DERIVED from the members instead of
// being written 400 times by hand. A class that declares its own `get_<p>` / `set_<p>` keeps it: only
// a name nothing on the chain answers is filled in.
//
// AT THE FIRST CONSTRUCTION OF A CLASS, not when its module runs: a property declared through
// `withSignals(Base, meta)` has its accessor only once `realizeChain` has run, and a class's own
// accessors exist only after its body — which the mixin beneath it cannot see earlier.
//
// ONLY THE PORT'S OWN PROTOTYPES are read, never the platform's below them. That is ADR 0112 again: a
// name `@nativescript/core` owns (`direction`, `rows`) is no GTK property here and gets no verb, except
// for the four of `SHARED_PROPERTIES`, whose platform member IS the property.
//
// THE PAIR ANSWERS WHAT THE MEMBER ANSWERS. An enum property reads back as its nick (`get_halign()` is
// `'start'`, where GJS returns `Gtk.Align.START`), as `widget.halign` does.

import { lengthValue, type NsLength } from './ns-length.js';
import { SHARED_PROPERTIES } from './shadowed-properties.js';

type Members = Record<string, unknown>;

/** A property's name: camel case, no `_private` and no second spelling (`tooltip_text`, `icon-name`). */
const PROPERTY_NAME = /^[a-z][a-zA-Z0-9]*$/;

const snake = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

const INSTALLED = new WeakSet<object>();

function define(prototype: object, name: string, value: (this: Members, ...args: never[]) => unknown): void {
    Object.defineProperty(prototype, name, { value, writable: true, configurable: true, enumerable: false });
}

/** The verbs of the accessors `prototype` itself declares. */
function installOwn(prototype: object): void {
    for (const [name, { get, set }] of Object.entries(Object.getOwnPropertyDescriptors(prototype))) {
        if (!PROPERTY_NAME.test(name)) continue;
        // Through the member and not the descriptor: a subclass that overrides the accessor is asked.
        if (get !== undefined && !(`get_${snake(name)}` in prototype)) {
            define(prototype, `get_${snake(name)}`, function () {
                return this[name];
            });
        }
        if (set !== undefined && !(`set_${snake(name)}` in prototype)) {
            define(prototype, `set_${snake(name)}`, function (value: unknown) {
                this[name] = value;
            } as (this: Members, value: never) => void);
        }
    }
}

/**
 * The verbs of the properties the platform's own member carries (`margin-top`, `opacity`, …). Whether an
 * object has that member is asked when it is called: `orientation` is `StackLayout`'s alone.
 */
function installShared(prototype: object): void {
    for (const name of Object.keys(SHARED_PROPERTIES)) {
        const carried = (target: Members): Members => {
            if (name in target) return target;
            throw new TypeError(`${target.constructor.name} has no property '${name}'.`);
        };
        const margin = name.startsWith('margin');
        define(prototype, `get_${snake(name)}`, function () {
            const value = carried(this)[name];
            return margin ? (lengthValue(value as NsLength) ?? 0) : value;
        });
        define(prototype, `set_${snake(name)}`, function (value: unknown) {
            carried(this)[name] = value;
        } as (this: Members, value: never) => void);
    }
}

/**
 * Install the verbs on every port class `constructed` descends from, up to and including `root`, the
 * prototype of the mixin where the port meets the platform. An application's subclass gets none for
 * its own accessors: GJS has none for them either.
 */
export function installPropertyVerbs(constructed: abstract new (...args: never[]) => object, root: object): void {
    if (INSTALLED.has(constructed)) return;
    INSTALLED.add(constructed);
    let own = false;
    for (let at: object | null = constructed.prototype as object; at !== null; at = Object.getPrototypeOf(at)) {
        own ||= Object.hasOwn((at as { constructor: object }).constructor, 'GTypeName') || at === root;
        if (own && !INSTALLED.has(at)) {
            INSTALLED.add(at);
            installOwn(at);
            if (at === root) installShared(at);
        }
        if (at === root) return;
    }
}
