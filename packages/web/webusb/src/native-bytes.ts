// The typelib's `GBytes`, as GI hands it over.
//
// A `GBytes` is a GLib boxed type: an object with `get_data()` and
// `get_size()`, not an array. The typelib's own type is not in this
// package's `@girs/*` dependencies — the namespace is @gjsify/webusb-native's
// own — so the shape is written out here.

/** A `GBytes`, as the typelib hands it over. */
export interface NativeBytes {
    /** The bytes themselves. */
    get_data(): Uint8Array;
    /** How many bytes there are. */
    get_size(): number;
}
