// `gtk_widget_get_ancestor` over a REAL GObject type system (route D). There `$gtype` is node-gi's
// handle, which has no `name` to compare; a search by name found nothing, so a menu entry that closes
// the popover it stands in left it open on Android.

import { describe, expect, it } from '@gjsify/unit';

import * as GObject from './namespace/gobject.js';
import * as Gtk from './namespace/gtk.js';

export const WidgetAncestorRouteDNodeGiTest = async () => {
    await describe('the way up from a widget, over real GTypes', async () => {
        await it('finds the nearest ancestor of a type, itself and base classes included', () => {
            class AncestorEntry extends Gtk.Button {}
            GObject.registerClass({ GTypeName: 'RouteDAncestorEntry' }, AncestorEntry as never);
            const entry = new AncestorEntry();
            const box = new Gtk.Box();
            box.append(entry);
            const popover = new Gtk.Popover();
            popover.child = box as never;

            expect(entry.get_ancestor(Gtk.Popover.$gtype)).toBe(popover as never);
            expect(entry.get_ancestor(Gtk.Box.$gtype)).toBe(box as never);
            expect(entry.get_ancestor(Gtk.Button.$gtype)).toBe(entry as never);
            expect(entry.get_ancestor(AncestorEntry.$gtype)).toBe(entry as never);
            expect(entry.get_ancestor(Gtk.Window.$gtype)).toBeNull();
        });
    });
};
