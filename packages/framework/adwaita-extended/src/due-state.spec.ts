import { describe, expect, it } from '@gjsify/unit';
import { SOON_DAYS, dueState } from './due-state.js';

const now = new Date(2026, 0, 5, 12, 0);

export default async () => {
    await describe('dueState', async () => {
        await it('answers none without a usable due date', async () => {
            expect(dueState(null, now)).toBe('none');
            expect(dueState(new Date(Number.NaN), now)).toBe('none');
        });

        await it('reads the whole local day, not the hour', async () => {
            expect(dueState(new Date(2026, 0, 5, 0, 0), now)).toBe('today');
            expect(dueState(new Date(2026, 0, 5, 23, 59), now)).toBe('today');
        });

        await it('is overdue from the first earlier day on', async () => {
            expect(dueState(new Date(2026, 0, 4, 23, 59), now)).toBe('overdue');
            expect(dueState(new Date(2025, 11, 31, 9, 0), now)).toBe('overdue');
        });

        await it('is soon up to the documented horizon', async () => {
            expect(dueState(new Date(2026, 0, 6, 0, 0), now)).toBe('soon');
            expect(dueState(new Date(2026, 0, 5 + SOON_DAYS, 9, 0), now)).toBe('soon');
        });

        await it('is later beyond the horizon', async () => {
            expect(dueState(new Date(2026, 0, 6 + SOON_DAYS, 9, 0), now)).toBe('later');
        });

        await it('counts calendar days across a year end', async () => {
            const eve = new Date(2026, 11, 31, 23, 0);
            expect(dueState(new Date(2027, 0, 1, 1, 0), eve)).toBe('soon');
            expect(dueState(new Date(2026, 11, 30, 23, 59), eve)).toBe('overdue');
            expect(dueState(new Date(2027, 0, 3, 0, 0), eve)).toBe('soon');
            expect(dueState(new Date(2027, 0, 4, 0, 0), eve)).toBe('later');
        });

        await it('survives a clock change because it counts local days', async () => {
            const spring = new Date(2026, 2, 29, 12, 0);
            expect(dueState(new Date(2026, 2, 28, 12, 0), spring)).toBe('overdue');
            expect(dueState(new Date(2026, 2, 30, 12, 0), spring)).toBe('soon');
            const autumn = new Date(2026, 9, 25, 12, 0);
            expect(dueState(new Date(2026, 9, 26, 12, 0), autumn)).toBe('soon');
        });
    });
};
