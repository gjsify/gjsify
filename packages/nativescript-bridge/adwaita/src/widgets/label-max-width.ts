// `Gtk.Label:max-width-chars` on a native text view: the width past which a label asks for no more.
//
// GTK caps only the NATURAL width, and never below the minimum. A label that neither wraps nor
// ellipsizes has its whole text as its minimum, so the cap does nothing there (`gtk_label_measure`).
// `TextView.setMaxWidth` is the same cap: it bounds what the view asks for, and a parent that gives an
// exact width still wins. The width of a character comes from the view's own font, as Pango's
// approximate width does: the wider of an average letter and a digit.

/** What this file needs of an `android.widget.TextView`. Another platform's view has no `setMaxWidth`. */
interface CappedTextView {
    setMaxWidth?(pixels: number): void;
    getPaint?(): { measureText(text: string): number };
    getCompoundPaddingLeft?(): number;
    getCompoundPaddingRight?(): number;
}

/** `Integer.MAX_VALUE`: the maximum width a `TextView` starts with. */
const NO_MAX_WIDTH = 2147483647;

/** Pango's own sample sentence for Latin script (`pango_language_get_sample_string`). */
const SAMPLE = 'The quick brown fox jumps over the lazy dog.';
const DIGITS = '0123456789';

/** Cap `native` at `chars` characters, or lift the cap when `chars` is `null`. */
export function applyLabelMaxWidth(native: object | null | undefined, chars: number | null): void {
    const view = native as CappedTextView | null | undefined;
    if (!view?.setMaxWidth) return;
    const paint = chars === null ? undefined : view.getPaint?.();
    if (chars === null || !paint) return view.setMaxWidth(NO_MAX_WIDTH);
    const letter = paint.measureText(SAMPLE) / SAMPLE.length;
    const digit = paint.measureText(DIGITS) / DIGITS.length;
    const padding = (view.getCompoundPaddingLeft?.() ?? 0) + (view.getCompoundPaddingRight?.() ?? 0);
    view.setMaxWidth(Math.ceil(Math.max(letter, digit) * chars) + padding);
}
