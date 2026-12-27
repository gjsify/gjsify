// `get_<property>()` and `set_<property>()` for every accessor a port's widget class declares.
//
// A GObject property has two spellings in GJS: the member (`row.title = 'x'`) and the C accessor pair
// (`row.set_title('x')`). Ported code uses both, so each port derives the pair from its members
// instead of writing it 400 times by hand. A class that declares its own `get_<p>` / `set_<p>` keeps
// it: only a name nothing on the chain answers is filled in.
//
// THE PAIR ANSWERS WHAT THE MEMBER ANSWERS. An enum property reads back as its nick (`get_halign()` is
// `'start'`, where GJS returns `Gtk.Align.START`), as `widget.halign` does.

type Members = Record<string, unknown>;

/** A property's name: camel case, no `_private` and no second spelling (`tooltip_text`, `icon-name`). */
const PROPERTY_NAME = /^[a-z][a-zA-Z0-9]*$/;

const snake = (name: string) => name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** A verb on `prototype`: writable, so a class can replace it, and not enumerable. */
export function defineVerb(prototype: object, name: string, value: (this: never, ...args: never[]) => unknown): void {
    Object.defineProperty(prototype, name, { value, writable: true, configurable: true, enumerable: false });
}

/** Installs the verbs of the accessors `prototype` itself declares. */
export function derivePropertyVerbs(prototype: object): void {
    for (const [name, { get, set }] of Object.entries(Object.getOwnPropertyDescriptors(prototype))) {
        if (!PROPERTY_NAME.test(name)) continue;
        // Through the member and not the descriptor: a subclass that overrides the accessor is asked.
        if (get !== undefined && !(`get_${snake(name)}` in prototype)) {
            defineVerb(prototype, `get_${snake(name)}`, function (this: Members) {
                return this[name];
            });
        }
        if (set !== undefined && !(`set_${snake(name)}` in prototype)) {
            defineVerb(prototype, `set_${snake(name)}`, function (this: Members, value: unknown) {
                this[name] = value;
            } as (this: never, value: never) => void);
        }
    }
}

/**
 * Installs `select_row()` for a `selectRow()` that `prototype` itself declares. A port names its
 * methods in camel case, ported code calls them by their C name; the arguments are the same.
 */
export function deriveMethodVerbs(prototype: object): void {
    for (const [name, { value }] of Object.entries(Object.getOwnPropertyDescriptors(prototype))) {
        if (typeof value !== 'function' || !PROPERTY_NAME.test(name) || name.endsWith('Callback')) continue;
        const verb = snake(name);
        if (verb === name || verb in prototype) continue;
        // Through the member, so that a subclass which overrides the method is asked.
        defineVerb(prototype, verb, function (this: Members, ...args: unknown[]) {
            return (this[name] as (...args: unknown[]) => unknown).apply(this, args);
        } as (this: never, ...args: never[]) => unknown);
    }
}
