// @gjsify/adwaita-extended — the board column is built from `board-column.blp`.
//
// GJS + a GTK runtime, no display. Reads the widget tree the template made and what `setColumn`
// puts into it.

import { describe, expect, it } from '@gjsify/unit';

import Gtk from 'gi://Gtk?version=4.0';

import type { BoardCardData } from './board-card.js';
import { BoardColumn } from './board-column.js';
import { CARD_SPACING } from './board-rules.js';

Gtk.init_check();

const card = (id: string): BoardCardData => ({
    id,
    title: `Task ${id}`,
    sourceLabel: 'Home',
    sourceColour: '#3584e4',
    assignees: [],
    labels: [],
    due: null,
    readOnly: false,
});

export default async (): Promise<void> => {
    await describe('board column template', async () => {
        await it('builds the frame with the shared card spacing and an empty caption', async () => {
            const widget = new BoardColumn();
            expect(widget.has_css_class('gjsify-board-column')).toBe(true);
            expect(widget.get_orientation()).toBe(Gtk.Orientation.VERTICAL);
            expect(widget._list.get_spacing()).toBe(CARD_SPACING);
            expect(widget._empty.get_label()).toBe('No cards');
            expect(widget._title_label.has_css_class('heading')).toBe(true);
        });

        await it('fills title, count and cards, and hides the empty caption', async () => {
            const widget = new BoardColumn();
            widget.setColumn({ id: 'doing', title: 'In progress', cards: [card('a'), card('b')] });
            expect(widget.id).toBe('doing');
            expect(widget._title_label.get_label()).toBe('In progress');
            expect(widget._count.get_label()).toBe('2');
            expect(widget.cards.length).toBe(2);
            expect(widget.cards[1].get_parent() === widget._list).toBe(true);
            expect(widget._empty.get_visible()).toBe(false);
        });

        await it('replaces the cards of the previous column', async () => {
            const widget = new BoardColumn();
            widget.setColumn({ id: 'doing', title: 'In progress', cards: [card('a'), card('b')] });
            widget.setColumn({ id: 'done', title: 'Done', cards: [] });
            expect(widget.cards.length).toBe(0);
            expect(widget._list.get_first_child() === widget._empty).toBe(true);
            expect(widget._list.get_first_child()?.get_next_sibling()).toBe(null);
            expect(widget._empty.get_visible()).toBe(true);
        });
    });
};
