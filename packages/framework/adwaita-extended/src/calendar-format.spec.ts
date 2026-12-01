import { describe, expect, it } from '@gjsify/unit';
import {
    dayHeading,
    hourLabel,
    isoDate,
    monthTitle,
    parseIsoDate,
    shortDayHeading,
    timeLabel,
    timeRangeLabel,
    usesHour12,
    weekdayNames,
} from './calendar-format.js';

export default async () => {
    await describe('isoDate', async () => {
        await it('pads month and day', async () => {
            expect(isoDate({ year: 2024, month: 1, day: 5 })).toBe('2024-01-05');
            expect(isoDate({ year: 2024, month: 12, day: 31 })).toBe('2024-12-31');
        });
    });

    await describe('parseIsoDate', async () => {
        await it('reads a plain date and trims it', async () => {
            const date = parseIsoDate(' 2024-01-05 ')!;
            expect(date.year).toBe(2024);
            expect(date.month).toBe(1);
            expect(date.day).toBe(5);
        });

        await it('round-trips through isoDate', async () => {
            expect(isoDate(parseIsoDate('2026-11-09')!)).toBe('2026-11-09');
        });

        await it('rejects anything not YYYY-MM-DD', async () => {
            expect(parseIsoDate('2024-1-5')).toBe(null);
            expect(parseIsoDate('05.01.2024')).toBe(null);
            expect(parseIsoDate('2024-01-05T09:00')).toBe(null);
            expect(parseIsoDate('')).toBe(null);
            expect(parseIsoDate('tomorrow')).toBe(null);
        });

        await it('rejects month and day outside their widest ranges', async () => {
            expect(parseIsoDate('2024-00-10')).toBe(null);
            expect(parseIsoDate('2024-13-10')).toBe(null);
            expect(parseIsoDate('2024-01-00')).toBe(null);
            expect(parseIsoDate('2024-01-32')).toBe(null);
        });

        await it('refuses a day the month does not have, and knows leap years', async () => {
            expect(parseIsoDate('2024-02-31')).toBe(null);
            expect(parseIsoDate('2023-02-29')).toBe(null);
            expect(parseIsoDate('2024-04-31')).toBe(null);
            expect(parseIsoDate('2024-02-29')!.day).toBe(29);
            expect(parseIsoDate('2024-12-31')!.day).toBe(31);
        });
    });

    await describe('weekdayNames', async () => {
        await it('starts at the requested weekday and wraps', async () => {
            expect(weekdayNames(0, 'en-US')).toEqualArray(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
            expect(weekdayNames(1, 'en-US')).toEqualArray(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
            expect(weekdayNames(6, 'en-US')).toEqualArray(['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
        });

        await it('honours the width', async () => {
            const long = weekdayNames(0, 'en-US', 'long');
            expect(long.length).toBe(7);
            expect(long[0]).toBe('Sunday');
            const narrow = weekdayNames(0, 'en-US', 'narrow');
            expect(narrow.length).toBe(7);
            expect(narrow[0]).toBe('S');
        });
    });

    await describe('month and day headings', async () => {
        await it('writes a month title', async () => {
            expect(monthTitle(2024, 1, 'en-US')).toBe('January 2024');
            expect(monthTitle(2024, 12, 'en-US')).toBe('December 2024');
            expect(monthTitle(2024, 1, 'de-DE')).toBe('Januar 2024');
        });

        await it('writes a day heading in long and short form', async () => {
            expect(dayHeading({ year: 2024, month: 1, day: 8 }, 'en-US')).toBe('Monday, January 8');
            expect(shortDayHeading({ year: 2024, month: 1, day: 8 }, 'en-US')).toBe('Mon, Jan 8');
        });
    });

    await describe('clock format', async () => {
        await it('detects the 12-hour locales', async () => {
            expect(usesHour12('en-US')).toBe(true);
            expect(usesHour12('de-DE')).toBe(false);
            expect(usesHour12('en-GB')).toBe(false);
        });

        await it('writes an hour for the gutter', async () => {
            expect(hourLabel(9, 'en-US')).toBe('9 AM');
            expect(hourLabel(0, 'en-US')).toBe('12 AM');
            expect(hourLabel(12, 'en-US')).toBe('12 PM');
            expect(hourLabel(13, 'en-US')).toBe('1 PM');
            expect(hourLabel(9, 'de-DE')).toBe('09');
            expect(hourLabel(23, 'de-DE')).toBe('23');
        });

        await it('wraps the hour into the day', async () => {
            expect(hourLabel(25, 'en-US')).toBe('1 AM');
            expect(hourLabel(-1, 'de-DE')).toBe('23');
            expect(hourLabel(24, 'de-DE')).toBe('00');
        });

        await it('writes a time of day', async () => {
            expect(timeLabel(545, 'en-US')).toBe('9:05 AM');
            expect(timeLabel(545, 'de-DE')).toBe('09:05');
            expect(timeLabel(0, 'en-US')).toBe('12:00 AM');
            expect(timeLabel(0, 'de-DE')).toBe('00:00');
            expect(timeLabel(600, 'en-US')).toBe('10:00 AM');
        });

        await it('wraps minutes past either end of the day', async () => {
            expect(timeLabel(1440, 'de-DE')).toBe('00:00');
            expect(timeLabel(-1, 'de-DE')).toBe('23:59');
        });

        await it('joins a range with the dash', async () => {
            expect(timeRangeLabel(540, 630, 'de-DE')).toBe('09:00 – 10:30');
            expect(timeRangeLabel(540, 630, 'en-US')).toBe('9:00 AM – 10:30 AM');
        });
    });
};
