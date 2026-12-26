// The value table of a GIR enum that has no alias: each nick's POSITION is its constant, and the
// constant is spelled the way GIR spells it (`word-char` -> `WORD_CHAR`).

/** `word-char` -> `WORD_CHAR`, the spelling GIR gives a constant. */
type Snake<Nick extends string> = Nick extends `${infer Head}-${infer Tail}`
    ? `${Uppercase<Head>}_${Snake<Tail>}`
    : Uppercase<Nick>;

export type EnumTable<Nicks extends readonly string[]> = Readonly<{
    [Nick in Nicks[number] as Snake<Nick>]: number;
}>;

export function constantName(nick: string): string {
    return nick.toUpperCase().replace(/-/g, '_');
}

export function tableOf<const Nicks extends readonly string[]>(nicks: Nicks): EnumTable<Nicks> {
    // A loop: a consumer compiles this source with a `lib` older than es2019's `fromEntries`.
    const table: Record<string, number> = {};
    nicks.forEach((nick, value) => {
        table[constantName(nick)] = value;
    });
    return Object.freeze(table) as EnumTable<Nicks>;
}

/** The nick a write means: the nick itself or its constant; `undefined` for anything else. */
export function nickOf<const Nicks extends readonly string[]>(value: unknown, nicks: Nicks): Nicks[number] | undefined {
    if (typeof value === 'number') return nicks[value];
    return nicks.includes(value as string) ? (value as Nicks[number]) : undefined;
}

/** The nick an enum setter stores: the one a constant names, else the write as it came, for the reader to judge. */
export function enumNick<Value>(value: Value, nicks: readonly string[]): Exclude<Value, number> {
    return (typeof value === 'number' ? (nicks[value] ?? String(value)) : value) as Exclude<Value, number>;
}
