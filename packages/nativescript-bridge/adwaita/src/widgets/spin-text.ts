// What a spin row writes for a value, and which value a typed text means (`gtk_spin_button_default_output`
// and `gtk_spin_button_default_input`, which print and read in the locale's notation).
//
// Reference: refs/gtk/gtk/gtkspinbutton.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

/** The locale's decimal separator, `.` where the engine carries no locale data. */
function decimalSeparator(): string {
    return (1.5).toLocaleString().charAt(1) === ',' ? ',' : '.';
}

export function formatSpinValue(value: number, digits: number): string {
    return value.toFixed(digits).replace('.', decimalSeparator());
}

/**
 * The number in `text`, rounded to `digits` places, or 0 when it is none, as in GTK.
 *
 * Comma and point are both the decimal separator: the platform's number keyboard types a point in
 * every language. Text with more than one separator is no number: `1.234,5` and `1,234.5` cannot be told
 * apart without guessing.
 */
export function parseSpinText(text: string, digits: number): number {
    const plain = text.trim().replace(',', '.');
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(plain)) return 0;
    return Number(Number(plain).toFixed(digits));
}
