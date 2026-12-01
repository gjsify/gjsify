import { describe, expect, it } from '@gjsify/unit';
import { MINUTES_PER_DAY } from '@gjsify/calendar-layout';
import {
    HOUR_HEIGHT,
    MAX_DAYS,
    MAX_UNITS,
    SLOT_MINUTES,
    clampDays,
    columnUnits,
    gridHeight,
    gridSlot,
    minuteAtOffset,
    nowOffset,
    offsetForMinute,
    scrollTarget,
    visibleRange,
} from './time-grid-rules.js';

export default async () => {
    await describe('clampDays', async () => {
        await it('keeps the day count between one and a week', async () => {
            expect(clampDays(1)).toBe(1);
            expect(clampDays(3.9)).toBe(3);
            expect(clampDays(7)).toBe(MAX_DAYS);
            expect(clampDays(9)).toBe(MAX_DAYS);
            expect(clampDays(0)).toBe(1);
            expect(clampDays(-2)).toBe(1);
        });

        await it('answers one day for a non-finite count', async () => {
            expect(clampDays(Number.NaN)).toBe(1);
            expect(clampDays(Number.POSITIVE_INFINITY)).toBe(1);
        });
    });

    await describe('visibleRange', async () => {
        await it('defaults to the whole day', async () => {
            const range = visibleRange();
            expect(range.startHour).toBe(0);
            expect(range.endHour).toBe(24);
        });

        await it('keeps the given hours', async () => {
            const range = visibleRange(8, 18);
            expect(range.startHour).toBe(8);
            expect(range.endHour).toBe(18);
            expect(visibleRange(8).endHour).toBe(24);
            expect(visibleRange(undefined, 18).startHour).toBe(0);
        });

        await it('rounds start down and end up', async () => {
            const range = visibleRange(8.7, 18.2);
            expect(range.startHour).toBe(8);
            expect(range.endHour).toBe(19);
        });

        await it('clamps to the day and keeps at least one hour', async () => {
            const late = visibleRange(23, 23);
            expect(late.startHour).toBe(23);
            expect(late.endHour).toBe(24);
            expect(visibleRange(25, 30).startHour).toBe(23);
            const narrow = visibleRange(10, 5);
            expect(narrow.startHour).toBe(10);
            expect(narrow.endHour).toBe(11);
            expect(visibleRange(-4, 4).startHour).toBe(0);
        });

        await it('treats a non-finite hour like an absent one', async () => {
            const range = visibleRange(Number.NaN, Number.POSITIVE_INFINITY);
            expect(range.startHour).toBe(0);
            expect(range.endHour).toBe(24);
            expect(visibleRange(8, Number.NaN).endHour).toBe(24);
        });
    });

    await describe('gridHeight', async () => {
        await it('turns visible hours into pixels', async () => {
            expect(gridHeight(8, 18)).toBe(10 * HOUR_HEIGHT);
            expect(gridHeight(0, 24)).toBe(24 * HOUR_HEIGHT);
            expect(gridHeight(10, 5)).toBe(HOUR_HEIGHT);
        });
    });

    await describe('offsetForMinute', async () => {
        await it('places a minute from the top of the visible range', async () => {
            expect(offsetForMinute(540, 9)).toBe(0);
            expect(offsetForMinute(600, 9)).toBe(HOUR_HEIGHT);
            expect(offsetForMinute(555, 9)).toBe(12);
            expect(offsetForMinute(1080, 9)).toBe(9 * HOUR_HEIGHT);
        });

        await it('goes negative above the visible range', async () => {
            expect(offsetForMinute(480, 9)).toBe(-HOUR_HEIGHT);
        });
    });

    await describe('minuteAtOffset', async () => {
        await it('reads a y offset as a snapped minute', async () => {
            expect(minuteAtOffset(0, 9)).toBe(540);
            expect(minuteAtOffset(HOUR_HEIGHT, 9)).toBe(600);
            expect(minuteAtOffset(30, 9)).toBe(570);
            expect(minuteAtOffset(7, 9)).toBe(540);
        });

        await it('honours the snap step', async () => {
            expect(minuteAtOffset(30, 9, 60)).toBe(540);
            expect(minuteAtOffset(30, 9, 0)).toBe(577);
        });

        await it('clamps to the day', async () => {
            expect(minuteAtOffset(-10, 9)).toBe(525);
            expect(minuteAtOffset(HOUR_HEIGHT * 24, 0)).toBe(MINUTES_PER_DAY - SLOT_MINUTES);
        });

        await it('answers the range start for a non-finite y', async () => {
            expect(minuteAtOffset(Number.NaN, 9)).toBe(540);
        });
    });

    await describe('nowOffset', async () => {
        await it('places a visible minute', async () => {
            expect(nowOffset(600, 8, 18)).toBe(2 * HOUR_HEIGHT);
            expect(nowOffset(480, 8, 18)).toBe(0);
        });

        await it('allows the bottom edge and rejects beyond it', async () => {
            expect(nowOffset(1080, 8, 18)).toBe(10 * HOUR_HEIGHT);
            expect(nowOffset(1081, 8, 18)).toBe(null);
            expect(nowOffset(479, 8, 18)).toBe(null);
        });

        await it('rejects a minute outside an inverted range', async () => {
            expect(nowOffset(700, 10, 8)).toBe(null);
            expect(nowOffset(600, 10, 8)).toBe(0);
        });
    });

    await describe('columnUnits', async () => {
        await it('uses one unit for nothing or a single cluster', async () => {
            expect(columnUnits([])).toBe(1);
            expect(columnUnits([1])).toBe(1);
            expect(columnUnits([2])).toBe(2);
            expect(columnUnits([1, 2])).toBe(2);
        });

        await it('takes the least common multiple of the cluster sizes', async () => {
            expect(columnUnits([2, 3])).toBe(6);
            expect(columnUnits([2, 3, 1])).toBe(6);
            expect(columnUnits([4, 6])).toBe(12);
            expect(columnUnits([5, 6])).toBe(30);
            expect(columnUnits([1, 2, 3, 4])).toBe(12);
        });

        await it('caps at the maximum unit count', async () => {
            expect(columnUnits([8, 9])).toBe(MAX_UNITS);
            expect(columnUnits([100])).toBe(MAX_UNITS);
            expect(columnUnits([2, 4, 8, 16, 32])).toBe(32);
        });

        await it('ignores unusable sizes', async () => {
            expect(columnUnits([0])).toBe(1);
            expect(columnUnits([-5])).toBe(1);
            expect(columnUnits([Number.NaN])).toBe(1);
        });
    });

    await describe('gridSlot', async () => {
        await it('spreads columns evenly over the units', async () => {
            const first = gridSlot(0, 2, 6);
            expect(first.start).toBe(0);
            expect(first.span).toBe(3);
            const second = gridSlot(1, 2, 6);
            expect(second.start).toBe(3);
            expect(second.span).toBe(3);
        });

        await it('keeps a slot inside the unit range', async () => {
            expect(gridSlot(2, 2, 6).start).toBe(3);
            expect(gridSlot(-1, 2, 6).start).toBe(0);
            expect(gridSlot(0, 1, 6).span).toBe(6);
            expect(gridSlot(1, 2, 5).start).toBe(2);
        });

        await it('gives at least one unit per column', async () => {
            expect(gridSlot(4, 5, 3).span).toBe(1);
            expect(gridSlot(4, 5, 3).start).toBe(2);
            const degenerate = gridSlot(0, 0, 0);
            expect(degenerate.start).toBe(0);
            expect(degenerate.span).toBe(1);
        });
    });

    await describe('scrollTarget', async () => {
        await it('scrolls an hour to the top where it can', async () => {
            expect(scrollTarget(8, 8, 18, 300)).toBe(0);
            expect(scrollTarget(10, 8, 18, 300)).toBe(2 * HOUR_HEIGHT);
            expect(scrollTarget(7, 8, 18, 300)).toBe(0);
        });

        await it('never scrolls past the end of the grid', async () => {
            expect(scrollTarget(12, 8, 18, 300)).toBe(10 * HOUR_HEIGHT - 300);
            expect(scrollTarget(18, 8, 18, 300)).toBe(10 * HOUR_HEIGHT - 300);
        });

        await it('stays at the top when the viewport shows everything', async () => {
            expect(scrollTarget(10, 8, 18, 1000)).toBe(0);
            expect(scrollTarget(10, 8, 18, -50)).toBe(2 * HOUR_HEIGHT);
        });
    });
};
