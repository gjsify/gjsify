// `new Gtk.Box({ orientation, spacing })`: the constructor properties of a widget built in code,
// assigned through the same members a later write uses.
//
// Each element's constructor ends with {@link construct}, after its own fields exist. A subclass
// reaches its base with `super()`, so the properties apply once, in the class `new` named; a
// registered application class takes its own (`../gobject-door.ts`).

/** The properties a constructor takes, by name in either spelling. */
export type ConstructProperties = Readonly<Record<string, unknown>>;

/** `css_classes` and `cssClasses` name one property. */
const camel = (name: string): string => name.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());

export function construct(widget: HTMLElement, properties: ConstructProperties = {}): void {
    for (const [key, value] of Object.entries(properties)) {
        const name = camel(key);
        if (!(name in widget)) throw new TypeError(`No property ${key} on <${widget.localName}>`);
        (widget as unknown as Record<string, unknown>)[name] = value;
    }
}
