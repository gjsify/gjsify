import { describe, expect, it } from '@gjsify/unit';
import {
    COLUMN_GAP,
    COLUMN_PEEK,
    MIN_COLUMN_WIDTH,
    boardPresentation,
    canDrag,
    clampColumn,
    columnOffset,
    columnWidth,
    dropIndex,
    dropPlacement,
    moveColumn,
    neighbourFocus,
    snapColumn,
    visibleColumns,
} from './board-rules.js';

export default async () => {
    await describe('boardPresentation', async () => {
        await it('maps each size class to its layout', async () => {
            expect(boardPresentation('compact')).toBe('single');
            expect(boardPresentation('medium')).toBe('scroll');
            expect(boardPresentation('wide')).toBe('all');
        });
    });

    await describe('visibleColumns', async () => {
        await it('shows one column on compact, two in the strip and every column when wide', async () => {
            expect(visibleColumns('compact', 4)).toBe(1);
            expect(visibleColumns('medium', 4)).toBe(2);
            expect(visibleColumns('medium', 1)).toBe(1);
            expect(visibleColumns('wide', 5)).toBe(5);
        });

        await it('answers zero for no columns or nonsense', async () => {
            expect(visibleColumns('wide', 0)).toBe(0);
            expect(visibleColumns('medium', -2)).toBe(0);
            expect(visibleColumns('wide', Number.NaN)).toBe(0);
            expect(visibleColumns('wide', Number.POSITIVE_INFINITY)).toBe(0);
        });
    });

    await describe('columnWidth', async () => {
        await it('lets the single compact column fill the page', async () => {
            expect(columnWidth('compact', 1000, 4)).toBe(null);
        });

        await it('divides the room between the visible columns and their gaps', async () => {
            expect(columnWidth('medium', 1000, 5)).toBe(470);
            expect(columnWidth('medium', 1000, 2)).toBe(482);
            expect(columnWidth('wide', 1000, 4)).toBe(235);
        });

        await it('keeps a peek back only while the strip has more columns', async () => {
            const peeked = columnWidth('medium', 1000, 5);
            const fits = columnWidth('medium', 1000, 2);
            expect(peeked).toBe(Math.floor((1000 - COLUMN_GAP * 3 - COLUMN_PEEK) / 2));
            expect(fits).toBe(Math.floor((1000 - COLUMN_GAP * 3) / 2));
        });

        await it('stops shrinking at the minimum width', async () => {
            expect(columnWidth('wide', 300, 4)).toBe(MIN_COLUMN_WIDTH);
            expect(columnWidth('medium', 0, 3)).toBe(MIN_COLUMN_WIDTH);
        });

        await it('answers null without columns or a usable width', async () => {
            expect(columnWidth('medium', 1000, 0)).toBe(null);
            expect(columnWidth('medium', Number.NaN, 3)).toBe(null);
        });
    });

    await describe('clampColumn', async () => {
        await it('keeps an index inside the board', async () => {
            expect(clampColumn(2, 3)).toBe(2);
            expect(clampColumn(9, 3)).toBe(2);
            expect(clampColumn(-4, 3)).toBe(0);
            expect(clampColumn(1.6, 3)).toBe(2);
        });

        await it('answers -1 without a column', async () => {
            expect(clampColumn(0, 0)).toBe(-1);
            expect(clampColumn(1, -1)).toBe(-1);
            expect(clampColumn(Number.NaN, 3)).toBe(-1);
            expect(clampColumn(1, Number.NaN)).toBe(-1);
        });
    });

    await describe('neighbourFocus', async () => {
        const sizes = [0, 2, 0, 1];

        await it('skips empty columns in the arrow direction', async () => {
            expect(neighbourFocus(0, 1, 1, sizes)!.column).toBe(1);
            expect(neighbourFocus(1, 1, 1, sizes)!.column).toBe(3);
        });

        await it('clamps the card index to the target column', async () => {
            const target = neighbourFocus(0, 5, 1, [0, 1])!;
            expect(target.column).toBe(1);
            expect(target.index).toBe(0);
            expect(neighbourFocus(3, 4, -1, [0, 2, 0, 1])!.index).toBe(1);
        });

        await it('reads only the sign of dx', async () => {
            expect(neighbourFocus(0, 0, 7, sizes)!.column).toBe(1);
            expect(neighbourFocus(0, 0, -7, sizes)).toBe(null);
        });

        await it('answers null at the edge, without a step or an empty side', async () => {
            expect(neighbourFocus(0, 0, -1, sizes)).toBe(null);
            expect(neighbourFocus(3, 0, 1, sizes)).toBe(null);
            expect(neighbourFocus(1, 0, 0, sizes)).toBe(null);
            expect(neighbourFocus(0, 0, 1, [0, 0])).toBe(null);
        });
    });

    await describe('columnOffset', async () => {
        await it('puts the column at the strip start', async () => {
            expect(columnOffset(2, 220, 5)).toBe(2 * (220 + COLUMN_GAP));
            expect(columnOffset(9, 220, 5)).toBe(4 * (220 + COLUMN_GAP));
            expect(columnOffset(-1, 220, 5)).toBe(0);
        });

        await it('answers zero for an unusable width or no columns', async () => {
            expect(columnOffset(1, 0, 5)).toBe(0);
            expect(columnOffset(1, Number.NaN, 5)).toBe(0);
            expect(columnOffset(1, 220, 0)).toBe(0);
        });
    });

    await describe('snapColumn', async () => {
        const width = 220;
        const stride = width + COLUMN_GAP;

        await it('settles on the nearest column start', async () => {
            expect(snapColumn(0, width, 5)).toBe(0);
            expect(snapColumn(stride * 0.4, width, 5)).toBe(0);
            expect(snapColumn(stride * 0.6, width, 5)).toBe(1);
            expect(snapColumn(stride * 2, width, 5)).toBe(2);
        });

        await it('clamps to the last column', async () => {
            expect(snapColumn(stride * 9, width, 5)).toBe(4);
        });

        await it('answers the first column for a broken offset or width', async () => {
            expect(snapColumn(Number.NaN, width, 5)).toBe(0);
            expect(snapColumn(100, 0, 5)).toBe(0);
            expect(snapColumn(100, width, 0)).toBe(-1);
        });
    });

    await describe('canDrag', async () => {
        await it('needs a writable board and a writable card', async () => {
            expect(canDrag(false, true)).toBe(true);
            expect(canDrag(true, true)).toBe(false);
            expect(canDrag(false, false)).toBe(false);
            expect(canDrag(true, false)).toBe(false);
        });
    });

    await describe('dropIndex', async () => {
        const extents = [
            { top: 0, height: 20 },
            { top: 20, height: 20 },
        ];

        await it('splits a card at its middle', async () => {
            expect(dropIndex(5, extents)).toBe(0);
            expect(dropIndex(9, extents)).toBe(0);
            expect(dropIndex(10, extents)).toBe(1);
            expect(dropIndex(15, extents)).toBe(1);
            expect(dropIndex(39, extents)).toBe(2);
        });

        await it('lands at the end below every card and in an empty column', async () => {
            expect(dropIndex(100, extents)).toBe(2);
            expect(dropIndex(100, [])).toBe(0);
        });

        await it('lands at the end for a non-finite y', async () => {
            expect(dropIndex(Number.NaN, extents)).toBe(2);
        });
    });

    await describe('dropPlacement', async () => {
        await it('keeps a cross-column drop where the pointer says', async () => {
            expect(dropPlacement(false, 1, 3)).toBe(3);
            expect(dropPlacement(false, 1, -2)).toBe(0);
        });

        await it('shifts a downward in-column drop by the card still in the list', async () => {
            expect(dropPlacement(true, 1, 3)).toBe(2);
            expect(dropPlacement(true, 0, 2)).toBe(1);
            expect(dropPlacement(true, 2, 0)).toBe(0);
        });

        await it('asks for nothing when the card stays where it is', async () => {
            expect(dropPlacement(true, 1, 2)).toBe(null);
            expect(dropPlacement(true, 1, 1)).toBe(null);
            expect(dropPlacement(true, 0, 1)).toBe(null);
        });
    });

    await describe('moveColumn', async () => {
        await it('moves one column in the direction of dx', async () => {
            expect(moveColumn(0, 1, 3)).toBe(1);
            expect(moveColumn(1, 5, 3)).toBe(2);
            expect(moveColumn(1, -1, 3)).toBe(0);
        });

        await it('answers null at either end or without a step', async () => {
            expect(moveColumn(0, -1, 3)).toBe(null);
            expect(moveColumn(2, 1, 3)).toBe(null);
            expect(moveColumn(1, 0, 3)).toBe(null);
            expect(moveColumn(0, 1, 0)).toBe(null);
            expect(moveColumn(5, 1, 3)).toBe(null);
        });
    });
};
