// The `Pango` half of the vocabulary: the two enums `Gtk.Label` takes and the font weights. The
// tables are `@gjsify/adwaita-core`'s (`pango.ts`).
//
// A TRUE SUBSET: everything else in Pango is absent, and the `gi://Pango` arm refuses it by name.

export {
    PangoEllipsizeMode as EllipsizeMode,
    PangoWeight as Weight,
    PangoWrapMode as WrapMode,
} from '@gjsify/adwaita-core';
