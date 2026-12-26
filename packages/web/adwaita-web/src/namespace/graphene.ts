// The Graphene half of `@gjsify/adwaita-web`'s vocabulary: `Graphene.Point` and
// `Rect`, the types `Gtk.Widget.compute_point` and `compute_bounds` take and return. The behaviour lives once in `@gjsify/adwaita-core`
// (`graphene.ts`).
//
// Both methods are installed on `WidgetElement` HERE rather than in `widget-element.ts`: that file
// is the helper every element sits one hop below, and a value import of core there would mark every
// element core-backed. Loading this namespace is what puts the method on a built-in.
//
// A TRUE SUBSET: everything else in Graphene is absent, and the `gi://Graphene` arm refuses it by name.

import { computePoint, Point, Rect } from '@gjsify/adwaita-core';

import { WidgetElement } from '../widget-element.js';

declare module '../widget-element.js' {
    interface WidgetElement {
        /** `gtk_widget_compute_point`: `[false, (0, 0)]` when the two share no tree. */
        compute_point(target: WidgetElement, point: Point): [boolean, Point];
        /** `gtk_widget_compute_bounds`: this widget's box in `target`'s coordinates; `[false, empty]` as above. */
        compute_bounds(target: WidgetElement): [boolean, Rect];
    }
}

WidgetElement.prototype.compute_point = function (this: WidgetElement, target, point) {
    return computePoint(this, target, point);
};

WidgetElement.prototype.compute_bounds = function (this: WidgetElement, target) {
    const [ok, origin] = computePoint(this, target, new Point());
    if (!ok) return [false, new Rect()];
    return [true, new Rect().init(origin.x, origin.y, this.offsetWidth, this.offsetHeight)];
};

export { Point, Rect };
