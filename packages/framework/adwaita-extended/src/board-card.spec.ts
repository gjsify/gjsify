// @gjsify/adwaita-extended — the board card is built from `board-card.blp`.
//
// GJS + a GTK runtime, no display. Reads the widget tree the template made and what `setCard`
// puts into it.

import { describe, expect, it } from '@gjsify/unit';

import Gtk from 'gi://Gtk?version=4.0';

import { BoardCard, type BoardCardData, MAX_AVATARS } from './board-card.js';

Gtk.init_check();

const card = (over: Partial<BoardCardData> = {}): BoardCardData => ({
    id: 'card-7',
    title: 'Paint the fence',
    sourceLabel: 'Garden',
    sourceColour: '#33d17a',
    assignees: [],
    labels: [],
    due: null,
    readOnly: false,
    ...over,
});

const children = (box: Gtk.Widget): Gtk.Widget[] => {
    const out: Gtk.Widget[] = [];
    for (let child = box.get_first_child(); child; child = child.get_next_sibling()) out.push(child);
    return out;
};

export default async (): Promise<void> => {
    await describe('board card template', async () => {
        await it('builds the frame and keeps the card styles', async () => {
            const widget = new BoardCard();
            expect(widget.has_css_class('card')).toBe(true);
            expect(widget.has_css_class('gjsify-board-card')).toBe(true);
            expect(widget.get_focus_on_click()).toBe(true);
            expect(widget._title.get_lines()).toBe(3);
            expect(widget._lock.get_visible()).toBe(false);
            expect(widget._lock.get_tooltip_text()).toBe('Read-only');
        });

        await it('fills title, labels and at most the allowed avatars', async () => {
            const widget = new BoardCard();
            widget.setCard(card({ labels: ['outdoor', 'weekend'], assignees: ['AB', 'CD', 'EF', 'GH'] }));
            expect(widget.id).toBe('card-7');
            expect(widget._title.get_label()).toBe('Paint the fence');
            expect(children(widget._labels).length).toBe(2);
            expect(children(widget._avatars).length).toBe(MAX_AVATARS);
            expect(widget._lock.get_visible()).toBe(false);
        });

        await it('replaces the previous card and shows the lock when read-only', async () => {
            const widget = new BoardCard();
            widget.setCard(card({ labels: ['one', 'two', 'three'], assignees: ['AB'] }));
            widget.setCard(card({ id: 'card-8', labels: [], readOnly: true }));
            expect(widget.id).toBe('card-8');
            expect(widget.readOnly).toBe(true);
            expect(children(widget._labels).length).toBe(0);
            expect(widget._labels.get_visible()).toBe(false);
            expect(widget._avatars.get_visible()).toBe(false);
            expect(widget._lock.get_visible()).toBe(true);
        });
    });
};
