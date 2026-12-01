// When C creates one of our widgets (GtkBuilder for a Blueprint template, `g_object_new`), GJS
// still calls the JS constructor, with the construct properties as its one argument. A widget
// that takes positional arguments must not mistake that object for one of them.

/** `value` when it is a string, else `fallback`. */
export function textArg(value: unknown, fallback = ''): string {
    return typeof value === 'string' ? value : fallback;
}

/** `value` when it is a string, else `null`: for an optional colour. */
export function optionalTextArg(value: unknown): string | null {
    return typeof value === 'string' ? value : null;
}

/** `true` only for `true` itself, never for a properties object. */
export function flagArg(value: unknown): boolean {
    return value === true;
}
