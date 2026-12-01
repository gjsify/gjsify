import { describe, expect, it } from '@gjsify/unit';
import { dayNumber, type CalendarItem } from '@gjsify/calendar-layout';
import { groupByDay } from './agenda-rules.js';

const allDay = (id: string, day: number, endDay = day + 1): CalendarItem<string> => ({
    id,
    start: { year: 2026, month: 1, day },
    end: { year: 2026, month: 1, day: endDay },
    allDay: true,
    payload: id,
});

const timed = (
    id: string,
    day: number,
    hour: number,
    minute: number,
    endDay: number,
    endHour: number,
    endMinute: number,
): CalendarItem<string> => ({
    id,
    start: { year: 2026, month: 1, day, hour, minute },
    end: { year: 2026, month: 1, day: endDay, hour: endHour, minute: endMinute },
    allDay: false,
    payload: id,
});

const ids = (entries: { id: string }[]): string => entries.map((entry) => entry.id).join(',');

export default async () => {
    await describe('groupByDay', async () => {
        await it('puts all-day entries first, then timed ones by start', async () => {
            const days = groupByDay([
                timed('late', 5, 9, 0, 5, 10, 0),
                allDay('party', 5),
                timed('early', 5, 8, 0, 5, 8, 30),
            ]);
            expect(days.length).toBe(1);
            expect(days[0]!.day).toBe(dayNumber({ year: 2026, month: 1, day: 5 }));
            expect(days[0]!.date.year).toBe(2026);
            expect(days[0]!.date.month).toBe(1);
            expect(days[0]!.date.day).toBe(5);
            expect(ids(days[0]!.entries)).toBe('party,early,late');
            expect(days[0]!.entries[0]!.start).toBe(null);
            expect(days[0]!.entries[1]!.start).toBe(480);
        });

        await it('breaks equal starts by end, then by id', async () => {
            const days = groupByDay([
                timed('c', 5, 9, 0, 5, 11, 0),
                timed('b', 5, 9, 0, 5, 10, 0),
                timed('a', 5, 9, 0, 5, 10, 0),
            ]);
            expect(ids(days[0]!.entries)).toBe('a,b,c');
        });

        await it('orders equal all-day entries by id', async () => {
            const days = groupByDay([allDay('b', 5), allDay('a', 5)]);
            expect(ids(days[0]!.entries)).toBe('a,b');
        });

        await it('lists a spanning all-day item on every day it touches', async () => {
            const days = groupByDay([allDay('conf', 5, 8)]);
            expect(days.length).toBe(3);
            expect(days.map((group) => group.date.day).join(',')).toBe('5,6,7');
            expect(days[0]!.entries[0]!.start).toBe(null);
            expect(days[0]!.entries[0]!.continuesBefore).toBe(false);
            expect(days[0]!.entries[0]!.continuesAfter).toBe(true);
            expect(days[1]!.entries[0]!.continuesBefore).toBe(true);
            expect(days[1]!.entries[0]!.continuesAfter).toBe(true);
            expect(days[2]!.entries[0]!.continuesBefore).toBe(true);
            expect(days[2]!.entries[0]!.continuesAfter).toBe(false);
        });

        await it('clips a timed item crossing midnight to each day', async () => {
            const days = groupByDay([timed('night', 5, 22, 0, 7, 2, 0)]);
            expect(days.length).toBe(3);
            const [first, middle, last] = days.map((group) => group.entries[0]!);
            expect(first.start).toBe(1320);
            expect(first.end).toBe(1440);
            expect(first.continuesBefore).toBe(false);
            expect(first.continuesAfter).toBe(true);
            expect(middle.start).toBe(0);
            expect(middle.end).toBe(1440);
            expect(middle.continuesBefore).toBe(true);
            expect(middle.continuesAfter).toBe(true);
            expect(last.start).toBe(0);
            expect(last.end).toBe(120);
            expect(last.continuesBefore).toBe(true);
            expect(last.continuesAfter).toBe(false);
        });

        await it('does not spill an item ending exactly at midnight', async () => {
            const days = groupByDay([timed('evening', 5, 22, 0, 6, 0, 0)]);
            expect(days.length).toBe(1);
            expect(days[0]!.entries[0]!.end).toBe(1440);
            expect(days[0]!.entries[0]!.continuesAfter).toBe(false);
        });

        await it('treats an item ending before it starts as zero length', async () => {
            const days = groupByDay([timed('broken', 5, 10, 0, 5, 9, 0)]);
            expect(days.length).toBe(1);
            expect(days[0]!.entries[0]!.start).toBe(600);
            expect(days[0]!.entries[0]!.end).toBe(600);
        });

        await it('leaves out days without an entry', async () => {
            const days = groupByDay([allDay('a', 5), allDay('b', 8)]);
            expect(days.length).toBe(2);
            expect(days[0]!.date.day).toBe(5);
            expect(days[1]!.date.day).toBe(8);
            expect(days[1]!.day - days[0]!.day).toBe(3);
        });

        await it('clips to first and days and pads nothing', async () => {
            const items = Array.from({ length: 10 }, (_unused, index) => allDay(`d${index + 1}`, index + 1));
            const windowed = groupByDay(items, { first: { year: 2026, month: 1, day: 3 }, days: 4 });
            expect(windowed.length).toBe(4);
            expect(windowed.map((group) => group.date.day).join(',')).toBe('3,4,5,6');
            expect(windowed.map((group) => ids(group.entries)).join(',')).toBe('d3,d4,d5,d6');

            const spanning = groupByDay([timed('trip', 1, 22, 0, 5, 2, 0)], {
                first: { year: 2026, month: 1, day: 3 },
                days: 2,
            });
            expect(spanning.map((group) => group.date.day).join(',')).toBe('3,4');
            expect(spanning[0]!.entries[0]!.continuesBefore).toBe(true);
            expect(spanning[1]!.entries[0]!.end).toBe(1440);
            expect(spanning[1]!.entries[0]!.continuesAfter).toBe(true);
        });

        await it('returns nothing for zero or negative days', async () => {
            const items = [allDay('a', 5)];
            expect(groupByDay(items, { first: { year: 2026, month: 1, day: 5 }, days: 0 }).length).toBe(0);
            expect(groupByDay(items, { first: { year: 2026, month: 1, day: 5 }, days: -3 }).length).toBe(0);
        });

        await it('returns nothing without items', async () => {
            expect(groupByDay([]).length).toBe(0);
            expect(groupByDay([], { first: { year: 2026, month: 1, day: 5 }, days: 7 }).length).toBe(0);
        });
    });
};
