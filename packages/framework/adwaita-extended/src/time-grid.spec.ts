// @gjsify/adwaita-extended — the time grid is built from `time-grid.blp`.
//
// GJS + a GTK runtime, no display. Reads the frame the template made and what the constructor and
// `setRange` wire into it.

import { describe, expect, it } from '@gjsify/unit';

import Gtk from 'gi://Gtk?version=4.0';

import { TimeGrid } from './time-grid.js';
import { GUTTER_WIDTH } from './time-grid-rules.js';

Gtk.init_check();

const count = (box: Gtk.Widget): number => {
    let n = 0;
    for (let child = box.get_first_child(); child; child = child.get_next_sibling()) n++;
    return n;
};

export default async (): Promise<void> => {
    await describe('time grid template', async () => {
        await it('stacks header, strip, grid and scrollbar with one gutter width', async () => {
            const grid = new TimeGrid();
            expect(count(grid)).toBe(4);
            expect(grid._strip_label.get_label()).toBe('All day');
            for (const spacer of [grid._header_spacer, grid._strip_label, grid._scroll_spacer]) {
                expect(spacer.get_size_request()[0]).toBe(GUTTER_WIDTH);
            }
            expect(grid._gutter.get_size_request()[0]).toBe(GUTTER_WIDTH);
            expect(grid._columns.get_homogeneous()).toBe(true);
        });

        await it('shares one horizontal adjustment across the three day rows', async () => {
            const grid = new TimeGrid();
            const sync = grid._days_scroller.get_hadjustment();
            expect(grid._header_scroller.get_hadjustment() === sync).toBe(true);
            expect(grid._strip_scroller.get_hadjustment() === sync).toBe(true);
            expect(grid._hscrollbar.get_adjustment() === sync).toBe(true);
        });

        await it('fills one header, strip cell and column per day', async () => {
            const grid = new TimeGrid();
            grid.setRange('2026-03-02', 3);
            expect(grid.dates.join()).toBe('2026-03-02,2026-03-03,2026-03-04');
            expect(count(grid._header_days)).toBe(3);
            expect(count(grid._strip_days)).toBe(3);
            expect(count(grid._columns)).toBe(3);
            grid.setRange('2026-03-02', 1);
            expect(count(grid._columns)).toBe(1);
        });
    });
};
