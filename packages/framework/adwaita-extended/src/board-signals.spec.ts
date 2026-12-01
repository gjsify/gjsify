// @gjsify/adwaita-extended — the board forwards a card's activation with the card id.
//
// GJS + a GTK runtime, no display. A card is "clicked" by emitting the button's own signal; the
// assertions read what reaches a handler on the column and on the board.

import { describe, expect, it } from '@gjsify/unit';

import Gtk from 'gi://Gtk?version=4.0';

import type { BoardColumnData } from './board-column.js';
import { BoardColumn } from './board-column.js';
import { KanbanBoard } from './kanban-board.js';
import { onSignal } from './signals.js';

Gtk.init_check();

const column = (): BoardColumnData => ({
    id: 'todo',
    title: 'To do',
    cards: [
        {
            id: 'card-1',
            title: 'Water the plants',
            sourceLabel: 'Home',
            sourceColour: '#3584e4',
            assignees: [],
            labels: [],
            due: null,
            readOnly: false,
        },
    ],
});

export default async (): Promise<void> => {
    await describe('board card activation', async () => {
        await it('reaches a column handler as the card id', async () => {
            const widget = new BoardColumn();
            widget.setColumn(column());
            const seen: unknown[] = [];
            onSignal(widget, 'card-activated', (_self, id: unknown) => seen.push(id));
            widget.cards[0].emit('clicked');
            expect(seen.length).toBe(1);
            expect(seen[0]).toBe('card-1');
        });

        await it('reaches a board handler as the card id', async () => {
            const board = new KanbanBoard();
            board.setColumns([column()]);
            const seen: unknown[] = [];
            onSignal(board, 'card-activated', (_self, id: unknown) => seen.push(id));
            const host = new Gtk.Box();
            host.append(board);
            const card = findCard(board);
            expect(card !== null).toBe(true);
            card?.emit('clicked');
            expect(seen).toEqualArray(['card-1']);
        });
    });
};

function findCard(widget: Gtk.Widget): Gtk.Button | null {
    for (let child = widget.get_first_child(); child !== null; child = child.get_next_sibling()) {
        if (child instanceof BoardColumn) return child.cards[0] ?? null;
        const found = findCard(child);
        if (found) return found;
    }
    return null;
}
