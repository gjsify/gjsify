// `GLib.get_monotonic_time` and the slice of `GLib.DateTime` an application stamps a file name or a
// record with: the local time now or at given fields, its fields, and `format()`.
//
// A TRUE SUBSET: `format` knows `%Y %y %m %d %H %M %S %F %T %R %%` and throws naming any other
// conversion, so a locale-dependent one (`%x`, `%b`) is never answered in English. Time zones other
// than the local one, and arithmetic (`add_days`, `difference`), are absent.
//
// Reference: GLib glib/gdatetime.c (g_date_time_new_local, g_date_time_format), glib/gmain.c
// Copyright (c) GNOME contributors (GLib). LGPLv2.1+.

const clock: { now(): number } = (globalThis as { performance?: { now(): number } }).performance ?? Date;

/** `GLib.get_monotonic_time`: microseconds on a clock that does not jump. */
export function getMonotonicTime(): number {
    return Math.round(clock.now() * 1000);
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0');

export class GLibDateTime {
    readonly #date: Date;
    readonly #second: number;

    private constructor(date: Date, second: number) {
        this.#date = date;
        this.#second = second;
    }

    static new_now_local(): GLibDateTime {
        const now = new Date();
        return new GLibDateTime(now, now.getSeconds() + now.getMilliseconds() / 1000);
    }

    /** `g_date_time_new_local`: `null` for fields that name no time. */
    static new_local(
        year: number,
        month: number,
        day: number,
        hour: number,
        minute: number,
        seconds: number,
    ): GLibDateTime | null {
        if (year < 1 || year > 9999 || seconds < 0 || seconds >= 60) return null;
        const date = new Date(2000, 0, 1, hour, minute, Math.floor(seconds));
        date.setFullYear(year, month - 1, day);
        const fits =
            date.getMonth() === month - 1 &&
            date.getDate() === day &&
            hour >= 0 &&
            hour <= 23 &&
            minute >= 0 &&
            minute <= 59;
        return fits ? new GLibDateTime(date, seconds) : null;
    }

    get_year(): number {
        return this.#date.getFullYear();
    }

    get_month(): number {
        return this.#date.getMonth() + 1;
    }

    get_day_of_month(): number {
        return this.#date.getDate();
    }

    get_hour(): number {
        return this.#date.getHours();
    }

    get_minute(): number {
        return this.#date.getMinutes();
    }

    get_second(): number {
        return Math.floor(this.#second);
    }

    /** `g_date_time_to_unix`: whole seconds since 1970. */
    to_unix(): number {
        return Math.floor(this.#date.getTime() / 1000);
    }

    format(format: string): string {
        return format.replace(/%(.?)/g, (_match, conversion: string) => this.#convert(conversion));
    }

    #convert(conversion: string): string {
        switch (conversion) {
            case 'Y':
                return String(this.get_year());
            case 'y':
                return pad(this.get_year() % 100);
            case 'm':
                return pad(this.get_month());
            case 'd':
                return pad(this.get_day_of_month());
            case 'H':
                return pad(this.get_hour());
            case 'M':
                return pad(this.get_minute());
            case 'S':
                return pad(this.get_second());
            case 'F':
                return this.format('%Y-%m-%d');
            case 'T':
                return this.format('%H:%M:%S');
            case 'R':
                return this.format('%H:%M');
            case '%':
                return '%';
            default:
                throw new Error(`GLib.DateTime.format: %${conversion} is outside the subset.`);
        }
    }
}
