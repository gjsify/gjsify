// A compiled gettext catalogue (`.mo`) read from its bytes, for a platform without libintl.
//
// Reference: gettext manual, "The Format of GNU MO Files" and "Translating plural forms"; the plural
// grammar is gettext-runtime/intl/plural.y. The hash table of the file is not read: a Map is one.

const MAGIC = 0x950412de;
const MAGIC_SWAPPED = 0xde120495;
/** Between a message context and its msgid (`GETTEXT_CONTEXT_GLUE`, gettext.h). */
const GLUE = '\u0004';

/** Which `msgstr[n]` a count takes. */
export type PluralRule = (n: number) => number;

/** C's binary operators, loosest first; each level is left-associative. */
const LEVELS: readonly ReadonlyMap<string, (a: number, b: number) => number>[] = [
    new Map([['||', (a, b) => Number(a !== 0 || b !== 0)]]),
    new Map([['&&', (a, b) => Number(a !== 0 && b !== 0)]]),
    new Map([
        ['==', (a, b) => Number(a === b)],
        ['!=', (a, b) => Number(a !== b)],
    ]),
    new Map([
        ['<=', (a, b) => Number(a <= b)],
        ['>=', (a, b) => Number(a >= b)],
        ['<', (a, b) => Number(a < b)],
        ['>', (a, b) => Number(a > b)],
    ]),
    new Map([
        ['+', (a, b) => a + b],
        ['-', (a, b) => a - b],
    ]),
    new Map([
        ['*', (a, b) => a * b],
        ['/', (a, b) => Math.trunc(a / b)],
        ['%', (a, b) => a % b],
    ]),
];

/**
 * The expression after `plural=`, parsed and not evaluated as JavaScript: a catalogue is data, and a
 * page may forbid `eval`.
 */
export function parsePluralRule(source: string): PluralRule {
    const tokens = source.match(/\d+|n|\|\||&&|[=!<>]=|[-+*/%<>!?:()]|\S/g) ?? [];
    let at = 0;
    const fail = (): never => {
        throw new Error(`The plural rule '${source}' is no expression gettext knows, at '${tokens[at] ?? 'its end'}'.`);
    };
    const expect = (token: string): void => {
        if (tokens[at++] !== token) {
            at--;
            fail();
        }
    };

    const ternary = (): PluralRule => {
        const condition = binary(0);
        if (tokens[at] !== '?') return condition;
        at++;
        const yes = ternary();
        expect(':');
        const no = ternary();
        return (n) => (condition(n) !== 0 ? yes(n) : no(n));
    };
    const binary = (level: number): PluralRule => {
        const operators = LEVELS[level];
        if (operators === undefined) return unary();
        let left = binary(level + 1);
        for (;;) {
            const apply = operators.get(tokens[at] ?? '');
            if (apply === undefined) return left;
            at++;
            const [a, b] = [left, binary(level + 1)];
            left = (n) => apply(a(n), b(n));
        }
    };
    const unary = (): PluralRule => {
        const token = tokens[at++];
        if (token === 'n') return (n) => n;
        if (token !== undefined && /^\d+$/.test(token)) {
            const value = Number(token);
            return () => value;
        }
        if (token === '!') {
            const operand = unary();
            return (n) => Number(operand(n) === 0);
        }
        if (token === '(') {
            const inner = ternary();
            expect(')');
            return inner;
        }
        at--;
        return fail();
    };

    const rule = ternary();
    if (at < tokens.length) fail();
    return rule;
}

/** One domain in one language. A lookup answers `undefined` for what the catalogue does not have. */
export interface MoCatalogue {
    text(msgid: string, context?: string): string | undefined;
    plural(msgid: string, n: number): string | undefined;
}

/** What gettext takes for a catalogue without a `Plural-Forms` header (`germanic_plural`, plural-exp.c). */
const GERMANIC: PluralRule = (n) => Number(n !== 1);

export function readMoCatalogue(bytes: Uint8Array): MoCatalogue {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const magic = bytes.byteLength < 28 ? 0 : view.getUint32(0, true);
    if (magic !== MAGIC && magic !== MAGIC_SWAPPED) throw new Error('This is no compiled gettext catalogue (.mo).');
    const little = magic === MAGIC;
    const word = (offset: number): number => view.getUint32(offset, little);
    const revision = word(4) >>> 16;
    if (revision > 1) throw new Error(`A .mo file of revision ${revision} is not one this reader knows.`);

    const decoder = new TextDecoder('utf-8', { fatal: true });
    const stringAt = (table: number, index: number): string => {
        const entry = table + index * 8;
        const start = word(entry + 4);
        return decoder.decode(bytes.subarray(start, start + word(entry)));
    };
    const [count, originals, translations] = [word(8), word(12), word(16)];
    const messages = new Map<string, string[]>();
    for (let index = 0; index < count; index++) {
        // `msgid \0 msgid_plural`: a lookup knows the first, as `dngettext` does.
        const [msgid = ''] = stringAt(originals, index).split('\0');
        messages.set(msgid, stringAt(translations, index).split('\0'));
    }

    const header = messages.get('')?.[0] ?? '';
    messages.delete('');
    const charset = /^Content-Type:.*charset=([^\s;]+)/im.exec(header)?.[1];
    if (charset !== undefined && !/^(utf-?8|us-ascii|ascii)$/i.test(charset)) {
        throw new Error(`The catalogue is in ${charset}; only UTF-8 is read.`);
    }
    const [, forms, expression] =
        /^Plural-Forms:\s*nplurals\s*=\s*(\d+)\s*;\s*plural\s*=\s*([^;\n]+)/im.exec(header) ?? [];
    const rule = expression === undefined ? GERMANIC : parsePluralRule(expression);
    const last = Number(forms ?? 2) - 1;

    return {
        text: (msgid, context) => messages.get(context === undefined ? msgid : `${context}${GLUE}${msgid}`)?.[0],
        // A rule that answers outside its forms takes the first one, as `plural_lookup` does.
        plural(msgid, n) {
            const index = rule(n);
            return messages.get(msgid)?.[index >= 0 && index <= last ? index : 0];
        },
    };
}
