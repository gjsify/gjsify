// UTF-8 sizes without `TextEncoder`, which not every host of this package has.

/** The bytes one code point takes. */
export function utf8Size(char: string): number {
    const code = char.codePointAt(0) as number;
    return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
}

export function utf8Length(text: string): number {
    let length = 0;
    for (const char of text) length += utf8Size(char);
    return length;
}
