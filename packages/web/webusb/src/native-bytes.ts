// The typelib's `GBytes`, as GI hands it over.
//
// The type comes from the GENERATED declarations (`@girs/glib-2.0`), not from
// a hand-written shape: the typelib's `GBytes` is a boxed GLib type, and
// hand-writing its members is how a marshalling mismatch slips through the
// compiler. `GLib.Bytes` offers both `get_data()` and `toArray()`; `toArray()`
// is the one that cannot return null, and it is what this package uses.

import type GLib from '@girs/glib-2.0';

/** A `GBytes`, as the typelib hands it over. */
export type NativeBytes = GLib.Bytes;
