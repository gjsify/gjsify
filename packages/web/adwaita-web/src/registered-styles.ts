// The stylesheet of a registered class. `<adw-bin>` is styled by a rule on the tag `adw-bin`, and a
// subclass that `GObject.registerClass` defines as `<gjsify-hexdump>` is another tag, so none of its
// base's rules (a `display: block`, the box-model reset, the `:only-child` fill) reach it: a Bin
// subclass collapsed to an inline box of zero width. GTK has no such seam because a subclass keeps
// its parent's CSS node name.
//
// So an instance says which tags it derives from (`data-gjsify-base`), and every rule that names
// such a tag as a type selector also takes the elements that derive from it:
//
//     adw-bin > gtk-box   →   :is(adw-bin, :where([data-gjsify-base~="adw-bin"])) > gtk-box
//
// `:is()` counts as its most specific argument and `:where()` as nothing, so the rule keeps the
// specificity of the bare tag, and its place in the cascade. The rules are changed in place and not
// copied per class: a copy of `:is(gtk-box, gtk-label)` for a box subclass still names `gtk-label`,
// so the next label subclass copied both, and the number of rules doubled with every class.

const ATTRIBUTE = 'data-gjsify-base';

/** The tags a registered tag derives from, nearest first. */
const BASES = new Map<string, readonly string[]>();

/** The registered tags whose bases were looked up in the stylesheets of the page. */
const DONE = new Set<string>();

/** The rules of a sheet by every word in their selector. */
interface SheetIndex {
    /** Top-level rules already indexed; a sheet that only grew is continued from here. */
    seen: number;
    byWord: Map<string, CSSStyleRule[]>;
}

// Reading `selectorText` serialises the selector, so each sheet is read once and not once per class.
const INDEX = new WeakMap<CSSStyleSheet, SheetIndex>();
const WIDENED = new WeakMap<CSSStyleRule, Set<string>>();

function rulesOf(sheet: CSSStyleSheet): CSSRuleList | null {
    try {
        return sheet.cssRules;
    } catch {
        return null; // a cross-origin sheet is not readable
    }
}

function indexRule(rule: CSSRule, byWord: Map<string, CSSStyleRule[]>): void {
    if (rule instanceof CSSStyleRule) {
        for (const word of new Set(rule.selectorText.match(/[\w-]+/g) ?? [])) {
            const list = byWord.get(word);
            if (list) list.push(rule);
            else byWord.set(word, [rule]);
        }
    }
    // @media, @supports, @layer, and what is nested in a style rule
    if ('cssRules' in rule) {
        for (const inner of Array.from((rule as CSSGroupingRule).cssRules)) indexRule(inner, byWord);
    }
}

function rulesNaming(sheet: CSSStyleSheet, word: string): readonly CSSStyleRule[] {
    const rules = rulesOf(sheet);
    if (!rules) return [];
    let index = INDEX.get(sheet);
    if (!index || index.seen > rules.length) {
        index = { seen: 0, byWord: new Map() };
        INDEX.set(sheet, index);
    }
    for (; index.seen < rules.length; index.seen++) indexRule(rules[index.seen], index.byWord);
    return index.byWord.get(word) ?? [];
}

/** Lets the rules that name `base` also take what derives from it. */
function widen(base: string): void {
    // A type selector only: not `.adw-bin`, `#adw-bin`, `:adw-bin`, nor a word in an attribute.
    const type = new RegExp(`(?<![\\w\\-.#:"'=\\\\\\[])${base}(?![\\w-])`, 'g');
    const either = `:is(${base}, :where([${ATTRIBUTE}~="${base}"]))`;
    for (const sheet of [...Array.from(document.styleSheets), ...document.adoptedStyleSheets]) {
        for (const rule of rulesNaming(sheet, base)) {
            const done = WIDENED.get(rule) ?? new Set();
            if (done.has(base)) continue;
            WIDENED.set(rule, done.add(base));
            const selector = rule.selectorText.replace(type, either);
            if (selector !== rule.selectorText) rule.selectorText = selector;
        }
    }
}

/** Notes at registration that `tag` derives from `base`, the tag of its parent class. */
export function registerStyleBase(tag: string, base: string | null | undefined): void {
    if (base) BASES.set(tag, [base, ...(BASES.get(base) ?? [])]);
}

/** Gives a connecting instance of a registered class the rules its base tags have in the page. */
export function inheritStyles(element: HTMLElement): void {
    const tag = element.localName;
    const bases = BASES.get(tag);
    if (!bases) return;
    if (!element.hasAttribute(ATTRIBUTE)) element.setAttribute(ATTRIBUTE, bases.join(' '));
    if (DONE.has(tag)) return;
    DONE.add(tag);
    for (const base of bases) widen(base);
}
