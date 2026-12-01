import { describe, expect, it } from '@gjsify/unit';
import {
    BAR_HEIGHT,
    DAY_NUMBER_HEIGHT,
    MAX_BAR_ROWS,
    MAX_DOTS,
    OVERFLOW_HEIGHT,
    barRows,
    dotsForDay,
    monthDensity,
    moveGridFocus,
} from './month-rules.js';

export default async () => {
    await describe('monthDensity', async () => {
        await it('shows dots on compact and bars otherwise', async () => {
            expect(monthDensity('compact')).toBe('dots');
            expect(monthDensity('medium')).toBe('bars');
            expect(monthDensity('wide')).toBe('bars');
        });
    });

    await describe('barRows', async () => {
        await it('gives compact no bars, whatever the height', async () => {
            expect(barRows('compact')).toBe(0);
            expect(barRows('compact', 500)).toBe(0);
        });

        await it('falls back per size class before the first allocation', async () => {
            expect(barRows('medium')).toBe(2);
            expect(barRows('wide')).toBe(3);
            expect(barRows('wide', Number.NaN)).toBe(3);
        });

        await it('counts rows from the measured cell height', async () => {
            expect(barRows('medium', 100)).toBe(2);
            expect(barRows('wide', 100)).toBe(2);
            expect(barRows('medium', 143)).toBe(4);
            expect(barRows('wide', 200)).toBe(MAX_BAR_ROWS);
        });

        await it('never drops below one row', async () => {
            expect(barRows('medium', 0)).toBe(1);
            expect(barRows('wide', DAY_NUMBER_HEIGHT + OVERFLOW_HEIGHT)).toBe(1);
        });

        await it('agrees with the constants it budgets for', async () => {
            const height = DAY_NUMBER_HEIGHT + OVERFLOW_HEIGHT + 3 * BAR_HEIGHT;
            expect(barRows('wide', height)).toBe(3);
        });
    });

    await describe('dotsForDay', async () => {
        await it('draws one dot per item up to the maximum', async () => {
            const none = dotsForDay(0);
            expect(none.dots).toBe(0);
            expect(none.more).toBe(0);
            const three = dotsForDay(MAX_DOTS);
            expect(three.dots).toBe(3);
            expect(three.more).toBe(0);
        });

        await it('counts the items beyond the maximum as more', async () => {
            const seven = dotsForDay(7);
            expect(seven.dots).toBe(3);
            expect(seven.more).toBe(4);
            const custom = dotsForDay(3, 1);
            expect(custom.dots).toBe(1);
            expect(custom.more).toBe(2);
        });

        await it('floors fractional and rejects unusable counts', async () => {
            expect(dotsForDay(2.9).dots).toBe(2);
            expect(dotsForDay(-2).dots).toBe(0);
            expect(dotsForDay(-2).more).toBe(0);
            expect(dotsForDay(Number.NaN).dots).toBe(0);
        });
    });

    await describe('moveGridFocus', async () => {
        await it('moves one cell sideways and a week up or down', async () => {
            expect(moveGridFocus(10, 'left', 31)).toBe(9);
            expect(moveGridFocus(10, 'right', 31)).toBe(11);
            expect(moveGridFocus(10, 'up', 31)).toBe(3);
            expect(moveGridFocus(10, 'down', 31)).toBe(17);
        });

        await it('jumps to the ends of the focused week', async () => {
            expect(moveGridFocus(10, 'home', 31)).toBe(7);
            expect(moveGridFocus(10, 'end', 31)).toBe(13);
            expect(moveGridFocus(28, 'end', 30)).toBe(29);
        });

        await it('leaves the grid when the move would step out', async () => {
            expect(moveGridFocus(0, 'left', 31)).toBe(-1);
            expect(moveGridFocus(30, 'right', 31)).toBe(-1);
            expect(moveGridFocus(3, 'up', 31)).toBe(-1);
            expect(moveGridFocus(30, 'down', 31)).toBe(-1);
        });

        await it('answers -1 for an index outside the grid', async () => {
            expect(moveGridFocus(-1, 'right', 31)).toBe(-1);
            expect(moveGridFocus(31, 'left', 31)).toBe(-1);
            expect(moveGridFocus(Number.NaN, 'down', 31)).toBe(-1);
            expect(moveGridFocus(0, 'down', 0)).toBe(-1);
        });
    });
};
