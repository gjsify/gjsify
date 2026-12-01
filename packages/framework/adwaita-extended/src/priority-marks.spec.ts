import { describe, expect, it } from '@gjsify/unit';
import { priorityLevel, priorityMarks } from './priority-marks.js';

export default async () => {
    await describe('priorityLevel', async () => {
        await it('maps the RFC 5545 ranges', async () => {
            expect(priorityLevel(1)).toBe('high');
            expect(priorityLevel(4)).toBe('high');
            expect(priorityLevel(5)).toBe('medium');
            expect(priorityLevel(6)).toBe('low');
            expect(priorityLevel(9)).toBe('low');
        });

        await it('treats absent, zero and out-of-range values as none', async () => {
            expect(priorityLevel(0)).toBe('none');
            expect(priorityLevel(10)).toBe('none');
            expect(priorityLevel(100)).toBe('none');
            expect(priorityLevel(-1)).toBe('none');
            expect(priorityLevel(null)).toBe('none');
            expect(priorityLevel(undefined)).toBe('none');
        });

        await it('rejects fractional and non-finite numbers', async () => {
            expect(priorityLevel(2.5)).toBe('none');
            expect(priorityLevel(Number.NaN)).toBe('none');
            expect(priorityLevel(Number.POSITIVE_INFINITY)).toBe('none');
        });
    });

    await describe('priorityMarks', async () => {
        await it('draws one mark per level and none for no priority', async () => {
            expect(priorityMarks(1)).toBe('!!!');
            expect(priorityMarks(5)).toBe('!!');
            expect(priorityMarks(9)).toBe('!');
            expect(priorityMarks(0)).toBe('');
            expect(priorityMarks(null)).toBe('');
        });
    });
};
