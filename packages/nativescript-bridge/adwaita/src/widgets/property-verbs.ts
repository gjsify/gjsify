// `get_<property>()` and `set_<property>()` for every property a widget of this port has.
//
// The derivation itself is `@gjsify/adwaita-core`'s `property-verbs.ts`; this file says which
// prototypes of this port get it, and when.
//
// AT THE FIRST CONSTRUCTION OF A CLASS, not when its module runs: a property declared through
// `withSignals(Base, meta)` has its accessor only once `realizeChain` has run, and a class's own
// accessors exist only after its body — which the mixin beneath it cannot see earlier.
//
// ONLY THE PORT'S OWN PROTOTYPES are read, never the platform's below them. That is ADR 0112 again: a
// name `@nativescript/core` owns (`direction`, `rows`) is no GTK property here and gets no verb, except
// for the four of `SHARED_PROPERTIES`, whose platform member IS the property.

import { defineVerb, derivePropertyVerbs } from '@gjsify/adwaita-core';
import { lengthValue, type NsLength } from './ns-length.js';
import { SHARED_PROPERTIES } from './shadowed-properties.js';

type Members = Record<string, unknown>;

const snake = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

const INSTALLED = new WeakSet<object>();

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
        defineVerb(prototype, `get_${snake(name)}`, function (this: Members) {
            const value = carried(this)[name];
            return margin ? (lengthValue(value as NsLength) ?? 0) : value;
        });
        defineVerb(prototype, `set_${snake(name)}`, function (this: Members, value: unknown) {
            carried(this)[name] = value;
        } as (this: never, value: never) => void);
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
            derivePropertyVerbs(at);
            if (at === root) installShared(at);
        }
        if (at === root) return;
    }
}
