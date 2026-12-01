import { describe, expect, it } from '@gjsify/unit';
import {
    POINTER_ROW_HEIGHT,
    POINTER_ROW_HEIGHT_COMPACT,
    SWIPE_COMMIT_FRACTION,
    SWIPE_COMMIT_MIN_PX,
    TOUCH_TARGET,
    commitDistance,
    rowMinHeight,
    swipeOutcome,
} from './swipe-rules.js';

export default async () => {
    await describe('commitDistance', async () => {
        await it('uses the fraction of the row width', async () => {
            expect(commitDistance(400)).toBe(400 * SWIPE_COMMIT_FRACTION);
            expect(commitDistance(1000)).toBe(350);
        });

        await it('never goes under the minimum', async () => {
            expect(commitDistance(100)).toBe(SWIPE_COMMIT_MIN_PX);
            expect(commitDistance(0)).toBe(SWIPE_COMMIT_MIN_PX);
        });
    });

    await describe('swipeOutcome', async () => {
        await it('commits right as primary and left as secondary', async () => {
            expect(swipeOutcome(140, 400)).toBe('primary');
            expect(swipeOutcome(-140, 400)).toBe('secondary');
        });

        await it('does nothing just short of the threshold', async () => {
            expect(swipeOutcome(139, 400)).toBe('none');
            expect(swipeOutcome(-139, 400)).toBe('none');
            expect(swipeOutcome(0, 400)).toBe('none');
        });

        await it('holds a narrow row to the minimum distance', async () => {
            expect(swipeOutcome(71, 100)).toBe('none');
            expect(swipeOutcome(72, 100)).toBe('primary');
            expect(swipeOutcome(-72, 100)).toBe('secondary');
        });

        await it('refuses to read a swipe without a usable width', async () => {
            expect(swipeOutcome(500, 0)).toBe('none');
            expect(swipeOutcome(500, -100)).toBe('none');
            expect(swipeOutcome(500, Number.NaN)).toBe('none');
            expect(swipeOutcome(Number.NaN, 400)).toBe('none');
        });
    });

    await describe('rowMinHeight', async () => {
        await it('gives touch the full target on every size class', async () => {
            expect(rowMinHeight('compact', false)).toBe(TOUCH_TARGET);
            expect(rowMinHeight('wide', false)).toBe(TOUCH_TARGET);
        });

        await it('gives a pointer a lower row, least on a roomy window', async () => {
            expect(rowMinHeight('compact', true)).toBe(POINTER_ROW_HEIGHT_COMPACT);
            expect(rowMinHeight('medium', true)).toBe(POINTER_ROW_HEIGHT);
            expect(rowMinHeight('wide', true)).toBe(POINTER_ROW_HEIGHT);
        });
    });
};
