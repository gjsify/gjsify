// `new Gtk.Box({ orientation, spacing })`: the constructor properties of a widget built in code,
// assigned through the same members a later write uses.
//
// Each element's constructor ends with {@link construct}, after its own fields exist. A subclass
// reaches its base with `super()`, so the properties apply once, in the class `new` named. A
// registered application class takes its own (`../gobject-door.ts`), in GJS's order: its
// arguments also reach the element it extends, which leaves them alone.

/** The properties a constructor takes, by name in either spelling. */
export type ConstructProperties = Readonly<Record<string, unknown>>;

/** `css_classes` and `cssClasses` name one property. */
const camel = (name: string): string => name.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** The classes `GObject.registerClass` took over. */
export const REGISTERED_CLASSES = new WeakSet<object>();

function isRegistered(widget: HTMLElement): boolean {
    for (let klass: object | null = widget.constructor; klass !== null; klass = Object.getPrototypeOf(klass)) {
        if (REGISTERED_CLASSES.has(klass)) return true;
    }
    return false;
}

export function construct(widget: HTMLElement, properties: ConstructProperties = {}): void {
    if (isRegistered(widget)) return;
    for (const [key, value] of Object.entries(properties)) {
        const name = camel(key);
        if (!(name in widget)) throw new TypeError(`No property ${key} on <${widget.localName}>`);
        (widget as unknown as Record<string, unknown>)[name] = value;
    }
}
