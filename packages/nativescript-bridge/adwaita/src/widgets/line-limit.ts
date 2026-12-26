// A line limit on a NativeScript label, and the way back to none.
//
// `maxLines <= 0` READS AS "NO LIMIT" AND IS NOT ONE ON ANDROID. `maxLinesProperty.setNative`
// (`ui/text-base/index.android.js`) answers it with `setMaxLines(Number.MAX_SAFE_INTEGER)`, and the
// Java `int` that arrives is the number's low 32 bits: -1. A `TextView` measures with the line before
// its first one then and the app ends in `ArrayIndexOutOfBoundsException: index=-4` in
// `StaticLayout.getLineTop` (measured: Android 16, `@nativescript/core` 9.1, a label in a page that
// was shown after the start). So no limit is written only where one has to be lifted, and as the
// value `TextView` itself starts with.

/** `Integer.MAX_VALUE`: the line limit a `TextView` starts with. */
export const NO_LINE_LIMIT = 2147483647;

/** Hold `label` to `lines` lines; `0`, a negative number or `null` is no limit. */
export function applyLineLimit(label: { maxLines: number | undefined }, lines: number | null): void {
    if (lines !== null && lines > 0) label.maxLines = lines;
    else if ((label.maxLines ?? 0) > 0) label.maxLines = NO_LINE_LIMIT;
}
