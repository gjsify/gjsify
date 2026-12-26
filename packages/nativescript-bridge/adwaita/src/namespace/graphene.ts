// The Graphene half of `@gjsify/adwaita-nativescript`'s vocabulary: `Graphene.Point` and `Rect`, the types
// `Gtk.Widget.compute_point` and `compute_bounds` take and return. The behaviour lives once in `@gjsify/adwaita-core`
// (`graphene.ts`).
//
// A TRUE SUBSET: everything else in Graphene is absent, and the `gi://Graphene` arm refuses it by name.

export { Point, Rect } from '@gjsify/adwaita-core';
