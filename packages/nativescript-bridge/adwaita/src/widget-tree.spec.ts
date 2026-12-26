// The `Gtk.Widget` tree members every NativeScript widget carries — `get_first_child` and its
// siblings, `get_parent`, `set_direction`. Built as the REAL classes against the platform double
// (the TREES entry), because a scroller's inner `ScrollView` is the case worth measuring: GTK has
// no such layer, so the walk must see through it.

import { describe, expect, it } from '@gjsify/unit';
import { Point } from '@gjsify/adwaita-core';

import * as Adw from './namespace/adw.js';
import * as Gtk from './namespace/gtk.js';

export const GtkWidgetTreeNsTest = async () => {
    await describe('Gtk.Widget tree members', async () => {
        await it('walks first child to next sibling', () => {
            const box = new Gtk.Box();
            const first = new Gtk.Label();
            const second = new Gtk.Label();
            box.append(first);
            box.append(second);
            expect(box.get_first_child()).toBe(first);
            expect(box.get_last_child()).toBe(second);
            expect(first.get_next_sibling()).toBe(second);
            expect(second.get_prev_sibling()).toBe(first);
            expect(second.get_next_sibling()).toBeNull();
            expect(first.get_parent()).toBe(box);
        });

        await it('finds the viewport a scrolled window puts around its child', () => {
            const scrolled = new Gtk.ScrolledWindow();
            const child = new Gtk.Label();
            scrolled.set_child(child);
            const viewport = scrolled.get_first_child() as Gtk.Viewport;
            expect(viewport instanceof Gtk.Viewport).toBe(true);
            expect(scrolled.get_child()).toBe(viewport);
            expect(viewport.get_first_child()).toBe(child);
            expect(child.get_parent()).toBe(viewport);
        });

        await it('puts no viewport around a text view, which scrolls itself', () => {
            const scrolled = new Gtk.ScrolledWindow();
            const text = new Gtk.TextView();
            scrolled.set_child(text);
            expect(scrolled.get_first_child()).toBe(text);
            expect(scrolled.get_child()).toBe(text);
        });

        await it('computes a point from window locations, in the unit getActualSize answers in', () => {
            const box = new Gtk.Box();
            const label = new Gtk.Label();
            box.append(label);
            const at = (view: object, x: number, y: number) =>
                ((view as { getLocationInWindow(): { x: number; y: number } }).getLocationInWindow = () => ({ x, y }));
            at(box, 10, 100);
            at(label, 14, 130);
            const [ok, point] = label.compute_point(box, Point.zero());
            expect(ok).toBe(true);
            expect(point.x).toBe(4);
            expect(point.y).toBe(30);
            const [back, offset] = box.compute_point(label, new Point({ x: 1, y: 2 }));
            expect(back).toBe(true);
            expect(offset.x).toBe(-3);
            expect(offset.y).toBe(-28);
        });

        await it('computes its box in the coordinates of another widget', () => {
            const box = new Gtk.Box();
            const label = new Gtk.Label();
            box.append(label);
            const place = (view: object, x: number, y: number, width: number, height: number) =>
                Object.assign(view, {
                    getLocationInWindow: () => ({ x, y }),
                    getActualSize: () => ({ width, height }),
                });
            place(box, 10, 100, 200, 50);
            place(label, 14, 130, 60, 20);
            const [ok, rect] = label.compute_bounds(box);
            expect([ok, rect.get_x(), rect.get_y(), rect.get_width(), rect.get_height()]).toStrictEqual([
                true,
                4,
                30,
                60,
                20,
            ]);
            expect(new Gtk.Label().compute_bounds(box)[0]).toBe(false);
        });

        await it('reports the allocated size in DIPs, rounded, and 0 before a layout pass', () => {
            const label = new Gtk.Label();
            const scrolled = new Gtk.ScrolledWindow();
            expect(label.get_width()).toBe(0);
            expect(scrolled.get_height()).toBe(0);
            (scrolled as unknown as { getActualSize(): object }).getActualSize = () => ({ width: 200.4, height: 99.6 });
            expect(scrolled.get_width()).toBe(200);
            expect(scrolled.get_height()).toBe(100);
        });

        await it('computes a label point inside a scrolled window, and follows the scroll', () => {
            const scrolled = new Gtk.ScrolledWindow();
            const label = new Gtk.Label();
            scrolled.set_child(label);
            let scroll = 0;
            const at = (view: object, locate: () => { x: number; y: number }) =>
                ((view as { getLocationInWindow(): { x: number; y: number } }).getLocationInWindow = locate);
            at(scrolled, () => ({ x: 0, y: 100 }));
            at(label, () => ({ x: 0, y: 100 + 200 - scroll }));
            const [ok, before] = label.compute_point(scrolled, Point.zero());
            expect(ok).toBe(true);
            expect(before.y).toBe(200);
            scroll = 80;
            const [okAfter, after] = label.compute_point(scrolled, Point.zero());
            expect(okAfter).toBe(true);
            expect(after.y).toBe(120);
        });

        await it('computes no point between widgets that share no tree', () => {
            const first = new Gtk.Label();
            const second = new Gtk.Label();
            const [ok, point] = first.compute_point(second, new Point({ x: 5, y: 5 }));
            expect(ok).toBe(false);
            expect(point.x).toBe(0);
            expect(point.y).toBe(0);
        });

        await it('reads back the direction it was given', () => {
            const bin = new Adw.Bin();
            expect(bin.get_direction()).toBe(Gtk.TextDirection.LTR);
            bin.set_direction(Gtk.TextDirection.RTL);
            expect(bin.get_direction()).toBe(Gtk.TextDirection.RTL);
            expect(() => bin.set_direction(9)).toThrow();
        });
    });
};
