// What each Adwaita renderer ships, read from the code that registers it.
//
// THE INCIDENT
//
// Three scripts needed one fact — which elements adwaita-web ships — and derived it
// separately. `check-adwaita-reset-components.mjs` scanned `customElements.define`
// over all of `src/`; `generate-status.mjs` and `check-storybook-widget-coverage.mjs`
// each listed FILENAMES matching `adw-*.ts` in `src/elements/`, non-recursively. Same
// CI job, 65 against 50, and the smaller answer fed the published widget matrix.
//
// A filename is not the element. `checks.ts` defines `gtk-check-button` and
// `adw-radio`: the matrix scored a widget no page can use, and none for either it can.
// `adw-preferences-dialog.ts` also defines `adw-preferences-page`, so the matrix
// published "adwaita-web does not have it" about an element consumers already use.
// `adw-source-view` sits in `src/source-view/`, invisible to both filename readers —
// the same blindness that had kept it out of the ADR 0010 reset list.
//
// So this module is the ONE reader, of BOTH renderers: the NativeScript widget scan
// was a second copy in the same two files, with the same drift ahead of it. A web tag
// carries the prefix of the library that owns its GType — `adw-action-row` and
// `gtk-entry` alike, ADR 0034 clause 1 — and stripping it ({@link elementName}) leaves
// the bare name widget files and `*.meta.ts` story names are already spelled in. The
// NativeScript surface carries the prefix too, since ADR 0034 clause 1 reached it, so
// both renderer readers key on the TAG and read the class off it ({@link tagClass});
// {@link widgetClass} keeps a fixed `Adw` for the React Native barrel, whose modules
// have no prefix to read.
//
// It answers the core-edge question here too ({@link coreReach}), for the same reason
// and one more: that derivation lived privately in `generate-status.mjs`, which CI
// never runs, so nothing could fail on a `CORE-VIA:` declaration that had stopped
// holding.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';

import {
    TS_SOURCE_EXTENSIONS,
    resolveLocalSource,
    sourceExtensionRe,
    toPosixPath,
} from '../packages/infra/manifest-conformance/lib/index.mjs';
import { stripComments } from '../packages/infra/manifest-conformance/lib/strip-comments.mjs';

/** Repo-relative source roots, so callers can name them in their own messages. */
export const ADWAITA_WEB_SRC = 'packages/web/adwaita-web/src';
export const ADWAITA_NS_WIDGETS = 'packages/nativescript-bridge/adwaita/src/widgets';
/** The GTK showcase owns the renderer-agnostic metas all three targets import. */
export const ADWAITA_STORY_SRC = 'showcases/gtk/adwaita-storybook/src';
/** …and the NativeScript showcase imports those metas and adds its own rendering. */
export const ADWAITA_NS_STORY_SRC = 'showcases/dom/adwaita-storybook-nativescript/src';

/**
 * Story files carrying `suffix`, anywhere under `dir` — `name` → absolute path.
 *
 * Four checks asked the same question of the same tree and each walked it itself.
 * The copies had not drifted yet, which is exactly the moment to lift one: it is
 * the same argument {@link elementName} above makes one level down.
 *
 * THE FILE SET IS NOT THE RENDERED SET. Two of the three targets register through a
 * hand-written list module, so a file here can render nowhere; `storybookRegistration`
 * in `storybook-registration.mjs` is the reader that answers that. The set-returning
 * wrapper this used to carry is gone with the story-parity gate that leaned on it.
 */
export function storyFilesWith(dir, suffix) {
    /** @type {Map<string, string>} */
    const found = new Map();
    const walk = (current) => {
        for (const entry of readdirSync(current, { withFileTypes: true })) {
            // A vendored copy under `src/` would put its stories into a required check.
            if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
            const child = join(current, entry.name);
            if (entry.isDirectory()) walk(child);
            else if (entry.name.endsWith(suffix)) found.set(entry.name.slice(0, -suffix.length), child);
        }
    };
    walk(dir);
    return found;
}

// A story's category is the part of its title before the first `/` — the same split
// StorybookController._groupByCategory makes. EVERY `title:` is read, not the first:
// three meta files declare two metas each, and a reader that stops at one would let
// the second land in an undeclared category with nothing failing.
const META_TITLE = /^\s*title:\s*'([^']+)'/gm;

/**
 * Every renderer-agnostic story meta, keyed by the bare name the widget files, the
 * three story renderings, the ledgers and the website gallery all spell it in.
 *
 * THROWS on an empty scan, for the reason {@link adwaitaWebElements} does: nothing
 * is missing from an empty set, so a moved showcase passes every consumer at once.
 *
 * @param {string} root repository root
 * @returns {Map<string, {path: string, file: string, titles: string[], source: string}>}
 */
export function adwaitaStoryMetas(root) {
    const dir = join(root, ADWAITA_STORY_SRC);
    /** @type {Map<string, {path: string, file: string, titles: string[], source: string}>} */
    const metas = new Map();
    const walk = (current) => {
        for (const entry of readdirSync(current, { withFileTypes: true })) {
            const path = join(current, entry.name);
            if (entry.isDirectory()) {
                walk(path);
                continue;
            }
            if (!entry.name.endsWith('.meta.ts')) continue;
            const source = readFileSync(path, 'utf8');
            metas.set(entry.name.slice(0, -'.meta.ts'.length), {
                path,
                file: toPosixPath(relative(root, path)),
                titles: [...source.matchAll(META_TITLE)].map(([, title]) => title),
                source,
            });
        }
    };
    if (existsSync(dir)) walk(dir);

    if (metas.size === 0) {
        throw new Error(
            `no *.meta.ts under ${ADWAITA_STORY_SRC}. Either the showcase moved or the naming ` +
                'convention changed — a scan that finds nothing passes vacuously, so this is a ' +
                'failure, not a pass.',
        );
    }
    return new Map([...metas].sort(([a], [b]) => a.localeCompare(b)));
}

// The registration WITH the class it registers, in any quote style: reading the class
// is what makes a HALF rename fail instead of shrinking the set (see the throw below).
//
// BOTH PREFIXES, because the web surface names an element after the library that owns
// its GType (ADR 0034 clause 1): `<gtk-entry>` is `GtkEntry` and `<adw-action-row>` is
// `AdwActionRow`. A pattern that read only `adw-` would not have MISSED those nine
// elements quietly — `DEFINE_CALL` below counts what it could not parse and the reader
// throws — but it would have made the rename unlandable, which is the same wall from
// the other side.
const DEFINE_PATTERN = /customElements\s*\.\s*define\(\s*['"`]((?:adw|gtk)-[a-z0-9-]+)['"`]\s*,\s*([A-Za-z0-9_]+)/g;

// The discriminator for the pattern itself: a call it cannot read is an element the
// whole tree is blind to, and counting only what matched can never show that.
const DEFINE_CALL = /customElements\s*\.\s*define\(/g;

// The one file allowed a define this reader cannot read, and the exact call it is allowed.
// `GObject.registerClass` (ADR 0096 § 3) defines an APPLICATION class under a tag derived from
// its `GTypeName` (`gjsify-<name>`). That is not an element the package ships, so it has no
// matrix row and no ADR 0010 reset entry to miss. Any other unreadable call there still fails.
const APPLICATION_DEFINE = {
    file: `${ADWAITA_WEB_SRC}/gobject-door.ts`,
    call: /customElements\s*\.\s*define\(\s*tag\s*,/g,
};

// The second: `Canvas2DBridge` (ADR 0107) is the web half of an `@gjsify/canvas2d` widget, not an
// Adwaita or Gtk element, so it has no matrix row and no ADR 0010 reset entry to miss. The tag is
// `gjsify-canvas2d-bridge`; any other unreadable call in that file still fails.
/**
 * `gi://Priel`'s two web widgets: another library's, so they have no Adwaita GIR name to be held
 * against, no NativeScript half and no matrix row. Their parity is `PRIEL_DOOR_VECTORS`, which
 * real libpriel answers too.
 */
const PRIEL_DEFINES = [
    {
        file: 'packages/web/adwaita-web/src/elements/priel-context-bin.ts',
        call: /customElements\s*\.\s*define\(\s*'priel-context-bin'/g,
    },
    {
        file: 'packages/web/adwaita-web/src/elements/priel-refresh-view.ts',
        call: /customElements\s*\.\s*define\(\s*'priel-refresh-view'/g,
    },
];

const CANVAS2D_BRIDGE_DEFINE = {
    file: `${ADWAITA_WEB_SRC}/canvas2d/canvas2d-bridge.ts`,
    call: /customElements\s*\.\s*define\(\s*TAG\s*,/g,
};

/**
 * Every non-spec `.ts` source file of the web renderer, absolute.
 *
 * Exported because a check about the CODE — rather than about the element SET — still
 * has to see the files no `customElements.define` names: `elements/modal-surface.ts`
 * and `elements/roving-focus.ts` are exactly where the two keyboard contracts live, and
 * a reader keyed on the element set is blind to both.
 *
 * @param {string} root repository root
 * @returns {string[]} absolute paths
 */
export function adwaitaWebSources(root) {
    return sourceFiles(join(root, ADWAITA_WEB_SRC));
}

/**
 * Every TypeScript source under `dir` — elements live outside `elements/` too
 * (`source-view/`).
 *
 * This walk feeds FOURTEEN gates (the five `check-adwaita-*` contracts, the four
 * storybook parity checks, vocabulary alignment, the two website checks,
 * `generate-status` and `storybook-registration`), so the `.ts`-only filter it carried
 * would have taken all fourteen blind at once the day an element was written as `.mts`
 * or `.tsx`. It throws when the set is EMPTY and says nothing when the set merely
 * shrinks, which is the half that costs.
 */
const SOURCE_RE = sourceExtensionRe(TS_SOURCE_EXTENSIONS);
const SPEC_RE = new RegExp(`\\.spec\\.(${TS_SOURCE_EXTENSIONS.join('|')})$`);

function sourceFiles(dir) {
    const found = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        // A vendored copy under `src/` would register its own tags into a required check.
        if (entry.name === 'node_modules') continue;
        const path = join(dir, entry.name);
        if (entry.isDirectory()) found.push(...sourceFiles(path));
        else if (SOURCE_RE.test(entry.name) && !SPEC_RE.test(entry.name)) found.push(path);
    }
    return found;
}

/** `adw-preferences-page` → `preferences-page`: the key rows, ledger entries and stories share. */
export const elementName = (tag) => tag.slice(tag.indexOf('-') + 1);

/** `preferences-page` → `PreferencesPage`, the tail every class name below ends in. */
const pascalCase = (name) =>
    name
        .split('-')
        .map((part) => part[0].toUpperCase() + part.slice(1))
        .join('');

/**
 * The tags whose GIR class name is NOT the derivation below, with the class the GIR
 * actually spells.
 *
 * WHY ONE IS NEEDED. `tagOf` in `packages/framework/gtk-host/src/tags.ts` runs the other
 * way and handles an acronym run explicitly — it says so, because without the rule
 * `GtkGLArea` becomes `gtk-g-l-area`. Deriving the class from that tag cannot recover
 * the acronym: `gl-area` and `glarea` are the same string's two readings, and the
 * derivation has to choose one. It chose `GtkGlArea`, which is not a GTK type, so a class
 * named after the GIR would have been refused by the check that exists to catch exactly
 * this. The list is the answer for the tags where the GIR's own spelling wins, and it is
 * a list rather than a rule because a rule would have to be a guess.
 */
const TAG_CLASS_EXCEPTIONS = {
    // `Gtk.GLArea` — the one GTK type in the gallery with an acronym in its tail.
    'gtk-gl-area': 'GtkGLArea',
};

/** `preferences-page` → `AdwPreferencesPage`: the class both renderers name it after. */
export const widgetClass = (name) => `Adw${pascalCase(name)}`;

/**
 * `gtk-entry` → `GtkEntry`, `adw-action-row` → `AdwActionRow`: the class a TAG names.
 *
 * The prefix is read off the tag rather than fixed at `Adw`, which is the whole of
 * ADR 0034 clause 1 as a function — the namespace belongs to whichever library owns the
 * GType, and `gtk-host/src/tags.ts` derives the tag from the GType by the same rule
 * running the other way. {@link widgetClass} stays `Adw`-only for the React Native
 * barrel, whose modules are a BARE name with no prefix to read.
 *
 * WHY A TAG-AWARE ONE EXISTS AT ALL: hard-coding `Adw` is wrong for anything keyed on a
 * tag, and silently so. ADR 0034 clause 1 gave nine web elements a `gtk-` spelling, and
 * deriving `AdwEntry` from `<gtk-entry>` made the namespace check report every one of
 * them as a member pointing at another widget.
 *
 * It was `widgetClassOfTag` under a second name for a while — two PRs added the same
 * derivation independently and neither could see the other. Two names for one rule read
 * as two rules the next time somebody changes one of them.
 */
export const tagClass = (tag) => {
    const exception = TAG_CLASS_EXCEPTIONS[tag];
    if (exception !== undefined) return exception;
    return `${pascalCase(tag.slice(0, tag.indexOf('-')))}${pascalCase(elementName(tag))}`;
};

/**
 * `GtkGLArea` → `gtk-gl-area`: the tag a class name answers to, the INVERSE of
 * {@link tagClass} and exactly as lossy — except for the tags listed above, which it
 * knows, so the two functions agree in both directions on every name in the tree.
 *
 * Written down because three gates need the class↔tag join and a third derivation of the
 * acronym rule is how `Gtk.GLArea` became three different widgets: `tagClass` said
 * `GtkGlArea`, the gallery's own `bareName` said `g-l-area`, and the file names said
 * `gl-area`. One list, both directions.
 */
export const classTag = (klass) => {
    const known = Object.entries(TAG_CLASS_EXCEPTIONS).find(([, value]) => value === klass);
    if (known !== undefined) return known[0];
    const prefix = /^[A-Z][a-z]*/.exec(klass)?.[0] ?? '';
    if (prefix === '') return '';
    // `(?<!^)` so the tail's OWN first capital does not open with a dash.
    const tail = klass
        .slice(prefix.length)
        .replaceAll(/(?<!^)([A-Z])/g, '-$1')
        .toLowerCase();
    return `${prefix.toLowerCase()}-${tail}`;
};

/** The shared headless behaviour both renderers are meant to delegate to. */
const CORE_PACKAGE = '@gjsify/adwaita-core';

// USING a sibling element and DELEGATING to one are the same import edge, so the
// difference is not derivable and is declared instead — in the delegating file's own
// header, where `CORE-ONLY:` already puts this kind of claim. Spelled with the
// specifier the file imports and HELD to it, so a declaration cannot outlive the
// edge it describes — which is how the last one survived its own deletion.
const CORE_VIA = 'CORE-VIA:';
const CORE_VIA_PATTERN = /CORE-VIA:\s*(\S+)\s*—\s*([^\n]*)/g;

// A floor on length, not on meaning — filler clears it, and no check reads a sentence.
// It is the LAST arm for that reason: what stands between an arbitrary sibling and a
// published `✅ core` is the import arm in {@link coreReach}, never this one.
const MIN_REASON = 40;

/** The leading comment block: a claim a reader of this file meets before the code. */
function fileHeader(text) {
    const header = [];
    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed !== '' && !trimmed.startsWith('//') && !trimmed.startsWith('/*') && !trimmed.startsWith('*')) break;
        header.push(trimmed);
    }
    return header.join('\n');
}

/**
 * `{ type A, type B }` — a named clause with no value binding at all. Neither renderer
 * sets `verbatimModuleSyntax`, so TypeScript erases such a statement whole; the web
 * `gtk-menu-button` carries a separate side-effect import for precisely that reason.
 */
function bindsOnlyTypes(clause) {
    const named = /^\{([^}]*)\}$/.exec(clause.trim());
    if (named === null) return false;
    const entries = named[1]
        .split(',')
        .map((entry) => entry.trim())
        .filter((entry) => entry !== '');
    return entries.length > 0 && entries.every((entry) => /^type\s+\S/.test(entry));
}

/**
 * A source with its comments removed, so a static reader claims only what the module
 * RUNS — #1123 is what a reader without it costs: `.osd` and `.linked` read as
 * implemented off a comment while the code spelled something else. Re-exported rather
 * than reimplemented: the two-regex version this replaced could not tell a `//` inside
 * a string from a comment, and no ordering of its two passes fixes that.
 */
export { stripComments };

/**
 * `observedAttributes` per CLASS, from the returned array literal.
 *
 * PER CLASS and not per file, because a file is not an element: `checks.ts`
 * defines `<gtk-check-button>` and `<adw-radio>`, and `adw-preferences-dialog.ts`
 * also defines `<adw-preferences-page>`. Reading a file's first literal and
 * attributing it to every tag the file registers is the same mistake as reading
 * a FILENAME for the element set, which is the incident at the top of this file.
 *
 * A class whose list this cannot work out is reported as UNREADABLE by
 * {@link observedAttributes} rather than as empty: an element with no attributes
 * and an element this cannot read are different facts, and only one of them is a
 * reason to document nothing. EVERY shape therefore has to land in one of those
 * two — the failure is a third outcome, a computed list read as the empty one,
 * which is a silent wrong answer wearing the shape of a right one. Two did:
 * `return [...PROPERTY_ATTRIBUTES];` (no quoted string in it, and not the bare
 * `return NAME;` shape either) and a subclass that simply inherits its base's
 * getter. `<adw-wrap-box>` published "observes nothing" over 14 attributes its own
 * `attributeChangedCallback` serves, and the website rendered no attribute pane at
 * all for it while every gate stayed green.
 *
 * A list can also be IMPORTED from a sibling module — `...FORWARDED_ARIA` from
 * `accessible.ts`, which four elements spread and `forwardAccessibleName` iterates, so
 * the names live once. Given the file's `path`, such a constant is read from the module
 * the relative import names; without one it stays unresolved and the class unreadable.
 *
 * @param {string} text the module source
 * @param {string} [path] the module's path, to follow its relative imports
 */
export function observedAttributesByClass(text, path) {
    const code = stripComments(text);
    /** @type {Map<string, string[]>} */
    const byClass = new Map();
    /** @type {Map<string, string>} */
    const extendsBase = new Map();
    /** @type {Map<string, string>} */
    const pending = new Map();
    /** Classes with NO getter of their own, which therefore use their base's. */
    /** @type {Map<string, string>} */
    const inherits = new Map();
    const unreadable = [];

    // A module-level `const NAME = ['a', 'b']` a getter can return by name.
    /** @type {Map<string, string[]>} */
    const constants = new Map();
    for (const [name, attrs] of moduleListConstants(code)) constants.set(name, attrs);
    if (path !== undefined) {
        for (const [name, attrs] of importedListConstants(code, path)) {
            if (!constants.has(name)) constants.set(name, attrs);
        }
    }

    const classes = [...code.matchAll(/\bclass\s+((?:Adw|Gtk)[A-Za-z0-9]*)(?:\s+extends\s+([A-Za-z0-9_.]+))?/g)];
    for (let i = 0; i < classes.length; i++) {
        const name = classes[i][1];
        if (classes[i][2]) extendsBase.set(name, classes[i][2]);
        const from = classes[i].index;
        const to = i + 1 < classes.length ? classes[i + 1].index : code.length;
        const body = code.slice(from, to);
        // The return-type annotation is optional and present on some: `(): string[]`.
        const getter = /static get observedAttributes\(\)\s*(?::[^{]*)?\{\s*return\s+([^;]+);/.exec(body);
        if (!getter) {
            if (/static get observedAttributes\(\)/.test(body)) unreadable.push(name);
            else {
                // No getter here is not "observes nothing" when there is a base to
                // take one from — `AdwCarouselIndicatorDots` has neither and observed
                // `for` through `AdwCarouselIndicator` all along. Recorded rather than
                // resolved, because the base can live in another file.
                byClass.set(name, []);
                if (classes[i][2]) inherits.set(name, classes[i][2]);
            }
            continue;
        }
        const expression = getter[1].trim();
        const literal = /^\[([\s\S]*)\]$/.exec(expression);
        if (!literal) {
            // `return PAGE_ATTRIBUTES;` — a named list declared in this module.
            const named = constants.get(expression);
            if (named) byClass.set(name, named);
            else unreadable.push(name);
            continue;
        }
        // Read the literal IN ORDER: the emitted list is documented as declaration
        // order, and a spread can sit anywhere in it.
        /** @type {string[]} */
        const own = [];
        let unresolvedSpread = null;
        for (const [, quoted, spreadName, ofBase] of literal[1].matchAll(
            /'([^']+)'|\.\.\.\s*([A-Za-z0-9_$]+)(\.observedAttributes)?/g,
        )) {
            if (quoted !== undefined) {
                own.push(quoted);
            } else if (ofBase) {
                // `[...AdwEntryRow.observedAttributes, 'revealed']` — resolved after
                // the whole pillar is read, because the base can live in another file.
                pending.set(name, spreadName);
            } else {
                // `[...PROPERTY_ATTRIBUTES]` — a named list in this module, spread
                // rather than returned by name. Unresolved it yields no attribute at
                // all, which is why it is a failure and not an empty list.
                const named = constants.get(spreadName);
                if (named === undefined) unresolvedSpread = spreadName;
                else own.push(...named);
            }
        }
        // A literal with text in it that yielded no name is the third outcome again,
        // in whatever shape comes next (a double-quoted string, a `.concat`): only
        // `return [];` may read as none.
        if (unresolvedSpread !== null || (own.length === 0 && !pending.has(name) && literal[1].trim() !== '')) {
            unreadable.push(name);
            continue;
        }
        byClass.set(name, own);
    }

    return { byClass, unreadable, pending, inherits, extendsBase };
}

/** Every module-level `const NAME = ['a', 'b']` in comment-stripped `code`. */
function moduleListConstants(code) {
    /** @type {Map<string, string[]>} */
    const constants = new Map();
    for (const [, name, body] of code.matchAll(/\bconst\s+([A-Z][A-Z0-9_]*)\s*(?::[^=]*)?=\s*\[([^\]]*)\]/g)) {
        constants.set(
            name,
            [...body.matchAll(/'([^']+)'/g)].map(([, attr]) => attr),
        );
    }
    return constants;
}

/**
 * The list constants `code` imports by name from a RELATIVE module, read from that
 * module's own exported `const NAME = [...]`. One hop: a re-export is not followed, and
 * a name it cannot find stays absent, which the caller reports as unreadable.
 */
function importedListConstants(code, path) {
    /** @type {Map<string, string[]>} */
    const imported = new Map();
    for (const [, names, spec] of code.matchAll(/\bimport\s*(?:type\s+)?\{([^}]*)\}\s*from\s*'(\.[^']+)'/g)) {
        const wanted = [...names.matchAll(/\b([A-Z][A-Z0-9_]*)(?:\s+as\s+([A-Z][A-Z0-9_]*))?/g)];
        if (wanted.length === 0) continue;
        const source = resolveLocalSource(path, spec);
        if (source === null) continue;
        const exported = moduleListConstants(stripComments(readFileSync(source, 'utf8')));
        for (const [, name, alias] of wanted) {
            const attrs = exported.get(name);
            if (attrs !== undefined) imported.set(alias ?? name, attrs);
        }
    }
    return imported;
}

/**
 * Registered tag → the attributes that tag observes, for the whole web pillar.
 *
 * Joined through {@link widgetClass}, the same rule `adwaitaWebElements` already
 * THROWS on when a tag and its class disagree — so the join cannot silently miss.
 */
export function observedAttributes(root) {
    const tags = adwaitaWebElements(root);
    /** @type {Map<string, string[]>} */
    const byTag = new Map();
    const unreadable = [];

    // Read every source once, then resolve. A `[...Base.observedAttributes, 'x']`
    // spread is the reason for two passes: `AdwPasswordEntryRow` extends
    // `AdwEntryRow` from ANOTHER file, so its own list is not complete until that
    // one has been read.
    const sources = new Map();
    /** @type {Map<string, string[]>} */
    const perClass = new Map();
    /** @type {Map<string, string>} */
    const spreads = new Map();
    /** @type {Map<string, string>} */
    const inherits = new Map();
    const badClasses = new Set();
    for (const file of new Set(tags.values())) {
        const read = observedAttributesByClass(readFileSync(join(root, file), 'utf8'), join(root, file));
        sources.set(file, read);
        for (const [klass, attrs] of read.byClass) perClass.set(klass, attrs);
        for (const [klass, base] of read.pending) spreads.set(klass, base);
        for (const [klass, base] of read.inherits) inherits.set(klass, base);
        for (const klass of read.unreadable) badClasses.add(klass);
    }
    for (const [klass, base] of spreads) {
        const inherited = perClass.get(base);
        if (inherited === undefined) {
            badClasses.add(klass);
            continue;
        }
        // Base first, so the order matches what the class itself returns.
        perClass.set(klass, [...inherited, ...(perClass.get(klass) ?? [])]);
    }
    // A subclass with no getter of its own answers with its base's list, exactly as
    // the platform does. `extends HTMLElement` resolves to nothing and stays empty,
    // which is the one case where empty is the true answer. Iterated to a fixpoint so
    // a two-step chain lands, and bounded so a cycle cannot spin.
    for (let pass = 0; pass < inherits.size; pass++) {
        let changed = false;
        for (const [klass, base] of inherits) {
            const inherited = perClass.get(base);
            if (inherited === undefined || inherited.length === 0) continue;
            if (perClass.get(klass)?.length) continue;
            perClass.set(klass, [...inherited]);
            changed = true;
        }
        if (!changed) break;
    }

    for (const [tag, file] of tags) {
        const klass = tagClass(tag);
        if (badClasses.has(klass)) {
            unreadable.push(`${tag} (${klass} in ${file})`);
            continue;
        }
        const attrs = perClass.get(klass);
        if (attrs === undefined) {
            unreadable.push(`${tag} (no class ${klass} in ${file})`);
            continue;
        }
        byTag.set(tag, attrs);
    }
    return { byTag, unreadable };
}

/** Where GJS's `connect` / `disconnect` come from, and the wrapper a class takes them with. */
export const SIGNALS_MIXIN = 'withSignals';

/**
 * The seam's second door: a DECLARATION on a class whose base is already a widget of this
 * package, which has `connect` / `disconnect` / `notify` already and must not take a second copy.
 *
 * Two names rather than one with an option, because the two are mutually exclusive per class and
 * arm 6 of `check-nativescript-xml-doors.mjs` turns on WHICH one a class used: `withSignals` on a
 * port base is the duplicated door it has always refused, and `withProperties` on a platform base
 * is a widget with no `connect` at all. Both readers below therefore carry the name, not a flag.
 */
export const PROPERTIES_MIXIN = 'withProperties';

/** The index of the `}` closing the `{` at {@link open}, or -1 when nothing does. */
export function matchingBrace(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return -1;
}

/** The index of the `)` closing the `(` at {@link open}, or -1 when nothing does. */
export function matchingParen(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '(') depth += 1;
        else if (text[i] === ')') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return -1;
}

/**
 * The JSON doors: a setter whose value is an OBJECT reaches XML as one of these.
 *
 * A THIRD kind beside `number` and `boolean`, and it exists because a portable VALUE is
 * not a primitive. `AdwSpinRow.adjustment` takes `Gtk.Adjustment`'s six numbers as one
 * object (ADR 0047) — an attribute can carry that, as the JSON text the setter parses,
 * which is a different thing from "an attribute cannot carry this" and was indistinguishable
 * from it before: `attributeKind` answered `null` for `AdwAdjustmentInput | string`, so the
 * setter landed in the UNCARRYABLE bucket and no rule looked at it again.
 *
 * The declared shape is what opts in: a setter annotated `<Something> | string` says the
 * attribute spelling exists. `AdwComboRow.model` is annotated `ComboWatchableModel | string
 * | null` — the object half is a `Gio.ListModel`, which has no attribute spelling at all, so
 * the `| string` beside it is the whole of what XML can write. The test reads the setter's own
 * annotation and not a resolved alias, because an alias can hide a `string` that means
 * something else: `AdwListModelInput` resolves to a union containing one, and a bare string
 * THERE is one ITEM rather than JSON.
 *
 * Each entry is VERIFIED against its own declaration by `jsonDoors()`, like
 * `STRING_TOLERANT` is: a door that stops taking a string stops being one.
 */
export const JSON_DOORS = {
    parseAdjustment: 'packages/web/adwaita-core/src/adjustment.ts',
    parseListModel: 'packages/web/adwaita-core/src/list.ts',
    readModelWrite: 'packages/web/adwaita-core/src/option-list.ts',
};

/**
 * The properties a class DECLARES at its `extends` instead of writing accessors for —
 * `withSignals(StackLayout, { Properties: { title: … } })` with `declare title: string;`
 * in the body (ADR 0105 § 2, route D).
 *
 * A MIGRATED WIDGET HAS NO `set title(…)` AND MUST STILL BE READ. On Android those
 * properties belong to a real GType registered over the NativeScript base, and node-gi
 * reads them out of the GObject's own store rather than through a JS getter — so an
 * accessor in the widget would shadow the registered one and leave the store stale. The
 * declaration is the only place the property lives, and a reader keyed on `set x(` sees a
 * class with no settable properties at all: `<AdwWindowTitle title=…>` would pass every
 * XML gate because nothing here could tell it the attribute exists.
 *
 * THIS IS THE ONE READER, and it lives here rather than in `nativescript-xml-doors.mjs`
 * because both files need it and that one already imports this one. A second copy over
 * there is the defect `classBases` was extracted to end: two readings of the same
 * declaration that can disagree while both stay green.
 *
 * The two halves are read TOGETHER on purpose. `Properties` carries the name and GObject's
 * kind; only the `declare` line carries the TypeScript type, which is the key every
 * downstream door turns on. A name in one half and not the other answers as an UNTYPED
 * property (`annotation: null`) rather than being skipped, so a caller REPORTS it: silence
 * is indistinguishable from a clean bill.
 *
 * The body is empty because there is none — the coercion such a property gets is the seam's
 * `coerceDeclared`, applied ahead of node-gi's `GValue` on one leg and of the plain store on
 * the other, neither of which is in this file. Arm 1 of `check-nativescript-xml-doors.mjs`
 * therefore takes a declared NUMBER or BOOLEAN as coerced (`coerces`), and arm 6 is what holds
 * that the seam still calls `coerceDeclared` on both legs. Before `AdwSpinner` this was a true
 * finding, not a formality: the pure-JS leg stored the raw string NativeScript handed it, and
 * node-gi read `'false'` as true.
 *
 * @param {string} text the module source
 * @returns {{ name: string, declared: true, params: string | null, annotation: string | null, body: string, executable: string }[]}
 */
export function declaredGObjectProperties(text) {
    const code = stripComments(text);
    const declared = [];
    for (const open of mixinMetaBlocks(code)) {
        const close = matchingBrace(code, open);
        if (close === -1) continue;
        const meta = code.slice(open, close + 1);
        const head = /\bProperties\s*:\s*\{/.exec(meta);
        if (head === null) continue;
        const start = head.index + head[0].length - 1;
        const end = matchingBrace(meta, start);
        if (end === -1) continue;
        const block = meta.slice(start + 1, end);
        for (const { name, at } of topLevelKeys(block)) {
            // The declaration carries the CANONICAL name and the `declare` line the JS one, and
            // for a dashed property those differ: `'icon-name'` is declared as `declare iconName`.
            // Looked up under the dashed spelling the half is simply never found, and the property
            // answers as untyped — which every door reads as a property with no TypeScript type
            // rather than as a reader that looked in the wrong place.
            const js = camelOf(name);
            const typed = new RegExp(String.raw`^ {4}declare ${js}\s*:\s*([^;]+);`, 'm').exec(code);
            const descriptor = descriptorAt(block, at);
            // The `declare` line types what a CONSUMER assigns, and for a declared property that
            // is the normalized type alone: `declare model: ComboWatchableModel | null`. The
            // hand-written setter it replaced was annotated `… | string` because the one function
            // did both jobs. Dropping the `| string` is right for the consumer and wrong for every
            // XML door, which read that union as "an attribute carries this as text" — and the
            // text half did not go anywhere, it moved into the descriptor's `normalize`. So where
            // the descriptor calls a JSON door, the annotation says so again.
            const annotation = typed === null ? null : typed[1].trim();
            const json =
                annotation !== null &&
                !annotation.split('|').some((p) => p.trim() === 'string') &&
                Object.keys(JSON_DOORS).some((fn) => descriptor.includes(`${fn}(`));
            const widened = json ? `${annotation} | string` : annotation;
            declared.push({
                name,
                declared: true,
                params: widened === null ? null : `value: ${widened}`,
                annotation: widened,
                body: descriptor,
                executable: descriptor,
            });
        }
    }
    return declared;
}

/**
 * A GObject property's canonical DASHED name in the spelling JavaScript writes.
 *
 * The seam installs all three — `icon-name`, `icon_name` and `iconName` — on both legs, so for
 * every "can a caller write this name" question the camel one is as real as the declared one.
 * A name with no dash in it is already both.
 *
 * @param {string} name a property name as declared
 * @returns {string}
 */
export const camelOf = (name) => name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

/**
 * The keys of an object literal's OWN level, `{` and `}` stripped.
 *
 * By brace depth rather than by indentation: `title: { kind: 'string' }` on one line and
 * the same descriptor broken over four are the same declaration, and an indentation rule
 * reads only whichever the formatter happens to produce today. The keys inside a
 * property's own descriptor — `kind`, `default`, `blurb` — sit deeper and are not
 * properties.
 *
 * A QUOTED key counts, and it has to: a GObject property's canonical spelling is DASHED, so
 * `'icon-name'` is not a legal identifier and the formatter writes it in quotes. Reading only
 * bare identifiers did not fail loudly — the declaration simply was not there, and every gate
 * over it read the property as one the port does not have.
 */
function topLevelKeys(block) {
    const keys = [];
    let depth = 0;
    const key = /[{}[\]()]|(?:'([^']+)'|"([^"]+)"|([A-Za-z_$][\w$]*))\s*:/g;
    for (const match of block.matchAll(key)) {
        const name = match[1] ?? match[2] ?? match[3];
        if (name !== undefined) {
            if (depth === 0) keys.push({ name, at: match.index + match[0].length });
            continue;
        }
        depth += '{[('.includes(match[0]) ? 1 : -1;
    }
    return keys;
}

/**
 * The source of ONE property's descriptor — `{ kind: …, normalize: …, afterNotify: … }` — or `''`
 * where the value is not an object literal.
 *
 * Read because a declared property's DOOR lives in there. A hand-written setter carries its
 * coercion in a body every gate can read; a declared one has no body at all, and the string
 * `<adw:ComboRow model='[…]'>` hands it is parsed by the `normalize` in this descriptor. Without
 * this slice `coerces()` sees an empty string and answers "no door" for a property that has one.
 */
function descriptorAt(block, at) {
    const brace = block.indexOf('{', at);
    if (brace === -1 || block.slice(at, brace).trim() !== '') return '';
    const close = matchingBrace(block, brace);
    return close === -1 ? '' : block.slice(brace, close + 1);
}

/**
 * The index of each `{` opening a `withSignals(Base, { … })` meta argument in {@link code} — or a
 * `withProperties(Base, { … })` one, which carries the SAME declaration for a class one prototype
 * down. A reader that knew only the first door would read a migrated subclass as declaring
 * nothing, and "declares nothing" is exactly what every door here takes as a clean bill.
 */
function mixinMetaBlocks(code) {
    const opens = [];
    const opener = new RegExp(String.raw`\b(?:${SIGNALS_MIXIN}|${PROPERTIES_MIXIN})\s*\(`, 'g');
    for (const match of code.matchAll(opener)) {
        const paren = match.index + match[0].length - 1;
        const close = matchingParen(code, paren);
        if (close === -1) continue;
        const brace = code.indexOf('{', paren);
        if (brace !== -1 && brace < close) opens.push(brace);
    }
    return opens;
}

/**
 * Every property a widget class lets a caller SET — `set <name>(`, PLUS the
 * attributes it observes.
 *
 * The question is "can this target honour that control at all". A settable
 * property of the control's own name is one answer a story cannot argue with;
 * an OBSERVED ATTRIBUTE of that name is the other, and leaving it out made 11
 * of the web pillar's elements invisible here — the attribute-only ones, which
 * carry no `set` accessor at all. Accessors alone: a `setFoo(value)` method is
 * the widget's internal wiring, and a control is bound to a property.
 */
export const settableProperties = (text, path) => {
    const setters = new Set(
        [...stripComments(text).matchAll(/\bset\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)].map(([, name]) => name),
    );
    // A property the signals mixin builds from a real GType has no `set` accessor anywhere
    // in the file, and is settable in exactly the sense this asks about
    // ({@link declaredGObjectProperties}). Both spellings, for the reason below: the seam
    // installs `icon-name` and `iconName` alike ({@link camelOf}).
    for (const { name } of declaredGObjectProperties(text)) {
        setters.add(name);
        setters.add(camelOf(name));
    }
    // `show-apply-button` is the attribute; `showApplyButton` is the control name
    // a meta declares. Both spellings go in, so the caller can ask either way.
    for (const attrs of observedAttributesByClass(text, path).byClass.values()) {
        for (const attr of attrs) {
            setters.add(attr);
            setters.add(attr.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase()));
        }
    }
    return setters;
};

/**
 * The properties ONE class lets a caller set — `set <name>(` inside its own body.
 *
 * {@link settableProperties} answers the same question for a whole FILE, which is the
 * right unit for the web pillar (a module registers several elements and the question is
 * "can this target honour that control at all"). The property LEDGER needs the finer
 * unit: every disagreement it records is attributed to one widget, and a helper class
 * sharing a file would put its setters on the widget's row. Measured today at 0 files
 * with two classes under the NativeScript widget directory — which is exactly when a
 * reader should stop depending on that being true.
 *
 * Sliced between class declarations, the same way {@link observedAttributesByClass}
 * partitions a file. Returns `null` when the class is not there at all: a reader that
 * silently answered "no settable properties" would make a widget's whole row vanish from
 * the comparison, and an empty row is indistinguishable from an aligned one.
 *
 * @param {string} text the module source
 * @param {string} className the class to read
 * @returns {Set<string>|null}
 */
export function settablePropertiesOfClass(text, className) {
    const code = stripComments(text);
    const classes = [...code.matchAll(/\bclass\s+([A-Za-z0-9_$]+)/g)];
    const at = classes.findIndex(([, name]) => name === className);
    if (at < 0) return null;
    const from = classes[at].index;
    const to = at + 1 < classes.length ? classes[at + 1].index : code.length;
    const body = code.slice(from, to);
    const settable = new Set([...body.matchAll(/\bset\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g)].map(([, name]) => name));
    // The slice starts AT the `class` keyword, so the `extends withSignals(Base, { … })` that
    // declares a route-D property is inside this class's body and belongs to this class alone.
    // Both spellings go in: the counterpart's property list is camelCase
    // (`ConstructorProps.iconName`), the declaration is canonical (`'icon-name'`), and the seam
    // installs both ({@link camelOf}). One spelling made the migrated `AdwActionRow` — and the
    // `AdwExpanderRow` that inherits from it — read as not setting a property they both set.
    for (const { name } of declaredGObjectProperties(body)) {
        settable.add(name);
        settable.add(camelOf(name));
    }
    // A GTK property whose name the platform base owns has no accessor: the class types it in
    // the second half of its bag, `ConstructProps<Self, { direction: … }>`, and sets it through
    // `set_<p>()` (widgets/shadowed-properties.ts). That is a property it sets.
    const bag = /ConstructProps<\s*\w+\s*,\s*\{([\s\S]*?)\}\s*,?\s*>/.exec(body)?.[1] ?? '';
    for (const [, name] of bag.matchAll(/(\w+)\??:/g)) {
        const verb = `set_${name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;
        if (new RegExp(`^\\s*(?:override\\s+)?${verb}\\s*\\(`, 'm').test(body)) settable.add(name);
    }
    return settable;
}

/**
 * What a module imports or re-exports AS VALUES — comments out, and BOTH `type`
 * spellings out: the statement-level `import type { X } from` and the inline
 * `import { type X } from`, which emits nothing either ({@link bindsOnlyTypes}).
 *
 * A clause this cannot read as a value binding counts as no edge. That direction is
 * deliberate: an unseen edge under-claims a widget, which the matrix already words as
 * "no path is VISIBLE", while a claimed edge nothing runs is the incident below.
 */
function valueImports(text) {
    const code = stripComments(text);
    const specs = [...code.matchAll(/(?:^|[\n;])\s*import\s*['"]([^'"]+)['"]/g)].map(([, spec]) => spec);
    for (const [, clause, spec] of code.matchAll(
        /(?:^|[\n;])\s*(?:import|export)\s+(?!type[\s{])([^'"]*)from\s*['"]([^'"]+)['"]/g,
    )) {
        if (!bindsOnlyTypes(clause)) specs.push(spec);
    }
    return specs;
}

/**
 * Does a module reach `@gjsify/adwaita-core`? — the question the matrix's "core"
 * cell asks, for `rendererFiles`, the element files of the renderer(s) in scope.
 *
 * "Backed by core" is an import edge we can SEE, which a sentence about core and an
 * erased `import type` are not — both were counted: `adw-header-bar` imports core
 * NOWHERE and was published core-backed off a comment, `gtk-menu-button` off a type.
 *
 * ONE HOP, and never DERIVED into another renderer element. A renderer delegates through a
 * helper for a reason the tree makes visible: an NS spec cannot import a module that
 * `extends GridLayout`, so the pure half moves out (`chrome.ts`, `avatar-color.ts`)
 * and the helper is where the core edge lives. A transitive walk would report a
 * widget as core-backed because something four modules away imports core, which is
 * not the same claim; and `adw-source-view` embeds `gtk-image`, whose edge is not a
 * claim about the source view. The verdict is per FILE: every tag
 * `adw-alert-dialog.ts` registers carries that one file's edge, no finer.
 *
 * THROWS on a `CORE-VIA:` header that does not hold — see {@link CORE_VIA}. Held in
 * order: the declaring file must IMPORT the specifier it names (a declaration whose
 * own first edge is missing is the incident above, restored — the marker outlives the
 * import and the widget stays core-backed off prose); the named module must be a
 * SIBLING ELEMENT of this renderer, because a helper is what the one hop already
 * covers and needs no marker; and it must reach core BY IMPORT, not by a marker of its
 * own, since a chain of declarations is a ledger whose first link alone stays checkable.
 *
 * @param {Set<string>} rendererFiles absolute paths of the renderer element files
 * @param {string} root repository root, for naming files in a failure
 * @returns {(file: string) => boolean}
 */
/**
 * The helper modules the one hop deliberately does NOT traverse.
 *
 * `widgets/signals.ts` is the seam EVERY NativeScript widget takes its base through
 * (`extends withSignals(GridLayout)`), and since ADR 0105 § 2 route D it imports
 * `engineForTarget` from `@gjsify/adwaita-core` to ask which GObject engine the build runs
 * on. That edge belongs to the MIXIN, not to any widget: traversed, it would score all 46
 * wrapping classes core-backed at once, off one import none of them wrote — the same claim
 * this reader exists to refuse, since `adw-header-bar` was published core-backed off a
 * comment and a universally shared import is a comment with a semicolon.
 *
 * `adwaita-web/src/widget-element.ts` is the same seam on the web: the base class 113 of the
 * 137 elements extend, and it imports `isWidgetNode` from `@gjsify/adwaita-core` so the five
 * `Gtk.Widget` tree walkers it installs step over the nodes a port builds for a widget's own
 * insides. That edge belongs to the BASE CLASS, and traversing it would hand every element
 * that extends it a core-backed score off one import none of them wrote — which is how
 * `adw-header-bar` was published core-backed the first time.
 *
 * Kept short on purpose. A helper here is one EVERY element imports; anything a few of them
 * import is a delegation and the one hop is what reads it.
 */
const NOT_A_DELEGATION = new Set([
    'packages/nativescript-bridge/adwaita/src/widgets/signals.ts',
    'packages/web/adwaita-web/src/widget-element.ts',
]);

export function coreReach(rendererFiles, root) {
    for (const path of NOT_A_DELEGATION) {
        // A stale entry reads as considered and silently widens the hop back. Same rule as
        // `NOT_AN_XML_WIDGET`'s: the exemption has to still name something.
        if (!existsSync(join(root, path))) {
            throw new Error(
                `NOT_A_DELEGATION names ${path}, which is not there. Drop the entry or point it at ` +
                    'the module that took over — an exemption for a file nobody has reads as considered.',
            );
        }
    }
    const read = (file) => {
        try {
            return readFileSync(file, 'utf8');
        } catch {
            return '';
        }
    };
    const importsCore = (text) => valueImports(text).some((spec) => spec.startsWith(CORE_PACKAGE));
    // TS sources import the EMITTED `.js` sibling; the file on disk is the TypeScript
    // one, and which extension that is comes from the disk rather than from a suffix
    // rewrite that can only ever land on `.ts`.
    const sibling = (file, spec) => resolveLocalSource(file, spec) ?? resolve(file, '..', spec.replace(/\.js$/, '.ts'));
    const byImport = (file) => {
        const text = read(file);
        if (importsCore(text)) return true;
        return valueImports(text).some((spec) => {
            if (!spec.startsWith('.')) return false;
            const target = sibling(file, spec);
            if (rendererFiles.has(target)) return false;
            if (NOT_A_DELEGATION.has(toPosixPath(relative(root, target)))) return false;
            return importsCore(read(target));
        });
    };

    return (file) => {
        const text = read(file);
        const direct = byImport(file);
        if (!text.includes(CORE_VIA)) return direct;

        const where = `${relative(root, file)}: CORE-VIA`;
        // EVERY occurrence is held, not the first one found: an unread marker is
        // decoration, it can carry a second module that never gets checked, and a bare
        // `TODO` parked in it hides from `gjsify/todo-needs-anchor` at the same time.
        const markers = [...fileHeader(text).matchAll(CORE_VIA_PATTERN)];
        if (markers.length !== text.split(CORE_VIA).length - 1) {
            throw new Error(
                `${where} is not in the file header, or is not spelled \`CORE-VIA: <module> — <reason>\`. ` +
                    'Nothing reads it where it stands, so the widget is scored as if it were not there.',
            );
        }
        if (direct) {
            throw new Error(
                `${where} declares a delegation, but this file reaches ${CORE_PACKAGE} on its own. ` +
                    'The marker carries nothing and outlives its reason — delete it.',
            );
        }
        const imported = valueImports(text);
        for (const [, spec, reason] of markers) {
            if (!imported.includes(spec)) {
                throw new Error(
                    `${where} names ${spec}, which this file does not import as a value. ` +
                        'A delegation with no import edge behind it is a sentence, and a sentence is ' +
                        'what published this widget core-backed the first time.',
                );
            }
            const target = sibling(file, spec);
            if (!rendererFiles.has(target)) {
                throw new Error(
                    `${where} names ${spec} (${relative(root, target)}), which is not an element of ` +
                        'this renderer. A helper is already the one hop above and needs no marker; a ' +
                        'sibling ELEMENT is the only edge that hop deliberately refuses to see.',
                );
            }
            if (!byImport(target)) {
                throw new Error(
                    `${where} names ${spec}, which does not reach ${CORE_PACKAGE} itself. ` +
                        'Delegating to a second copy is still two copies.',
                );
            }
            if (reason.trim().length < MIN_REASON) {
                throw new Error(
                    `${where} names ${spec} with no real reason — say what behaviour runs there instead of here.`,
                );
            }
        }
        return true;
    };
}

/**
 * Every custom element adwaita-web defines → the file defining it, so a failure
 * can name the file to open. Sorted by tag; several files define two or three.
 *
 * THROWS on an empty scan: nothing is missing from an empty set, so a reader that
 * finds nothing lets every consumer pass vacuously — which is exactly what a moved
 * package or a stale pattern produces. An unreadable `define(` and a tag registering
 * something other than its `Adw<Tag>` throw for the same reason: both shrink the set.
 *
 * @param {string} root repository root
 * @returns {Map<string, string>} tag → repo-relative defining file
 */
export function adwaitaWebElements(root) {
    const src = join(root, ADWAITA_WEB_SRC);
    /** @type {Map<string, string>} */
    const defined = new Map();
    const unreadable = [];
    const files = sourceFiles(src);
    const elements = new Set();
    for (const file of files) {
        const text = readFileSync(file, 'utf8');
        const calls = (text.match(DEFINE_CALL) ?? []).length;
        const posix = toPosixPath(relative(root, file));
        let matched = 0;
        for (const allowed of [APPLICATION_DEFINE, CANVAS2D_BRIDGE_DEFINE, ...PRIEL_DEFINES]) {
            if (posix === allowed.file) matched += (text.match(allowed.call) ?? []).length;
        }
        for (const [, tag, registered] of text.matchAll(DEFINE_PATTERN)) {
            matched += 1;
            const expected = tagClass(tag);
            if (registered !== expected) {
                throw new Error(
                    `${relative(root, file)} registers <${tag}> as ${registered}, not ${expected}. ` +
                        'A tag and its class are renamed together or not at all: rename one alone and ' +
                        'the widget drops out of the set both renderers share with no gate failing.',
                );
            }
            defined.set(tag, relative(root, file));
            elements.add(file);
        }
        if (matched < calls) unreadable.push(relative(root, file));
    }

    if (unreadable.length > 0) {
        throw new Error(
            `customElements.define(…) this reader could not parse, in ${unreadable.join(', ')}: a tag ` +
                'outside the `adw-`/`gtk-` rule, or a spelling DEFINE_PATTERN does not match. Either way ' +
                'that element has no matrix row and no ADR 0010 reset entry, and nothing else would say so.',
        );
    }

    if (defined.size === 0) {
        throw new Error(
            `no customElements.define('adw-…'/'gtk-…') calls found under ${ADWAITA_WEB_SRC}. ` +
                'Either the package moved or DEFINE_PATTERN stopped matching — a scan that ' +
                'finds nothing passes vacuously, so this is a failure, not a pass.',
        );
    }

    verifyCoreVia(files, elements, root);
    return new Map([...defined].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Every `CORE-VIA:` declaration in one renderer package, held against that package's
 * tree — {@link coreReach} throws on one that does not.
 *
 * IT RUNS HERE because `generate-status.mjs`, the only consumer that asks about core
 * edges, is not a gate: CI never runs it, so an arm living there could never fail a
 * PR. This reader is what `check-adwaita-reset-components` and
 * `check-storybook-widget-coverage` call, and both already refuse whatever it refuses.
 */
function verifyCoreVia(files, elements, root) {
    const reach = coreReach(elements, root);
    for (const file of files) reach(file);
}

// `gtk-button.ts`, plus the `.android`/`.ios` halves NativeScript splits a module into
// (`icons.android.ts` beside `icons.ios.ts` here already): two files, one widget. Any
// other dotted name — `gtk-button.d.ts` — is not a widget name and is not read as one,
// which the `[a-z0-9-]+` base still guarantees.
//
// The extension comes from the shared vocabulary because `.ts` alone CONTRADICTED the
// rule one layer down: `nativescript-platforms.mjs` declares `VARIANT_EXTENSIONS`
// including `tsx` and `mts` for this very naming scheme, so the build resolves a
// `gtk-button.android.tsx` that this scan could not see.
const NS_WIDGET_FILE = new RegExp(
    `^((?:adw|gtk)-[a-z0-9-]+)(?:\\.(?:android|ios))?\\.(?:${TS_SOURCE_EXTENSIONS.join('|')})$`,
);

/** Declaring a class AT ALL is what makes a file a widget file — the word in prose is not. */
const CLASS_DECLARATION = /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+[A-Za-z0-9_]+/m;

/** The class must LEAVE the file; how it is spelled on the way out is free. */
const exportsClass = (text, name) =>
    new RegExp(`export\\s+(?:default\\s+)?(?:abstract\\s+)?class\\s+${name}\\b`).test(text) ||
    new RegExp(`export\\s*\\{[^}]*\\b${name}\\b[^}]*\\}`).test(text);

/**
 * Every widget the NativeScript Adwaita port ships → its repo-relative file.
 *
 * NativeScript has no `customElements.define`. A widget here is a class extending a
 * `@nativescript/core` view, named after the library that owns its GType — `AdwSwitchRow`
 * in `adw-switch-row.ts`, `GtkEntry` in `gtk-entry.ts` (ADR 0034 clause 1) — and every
 * file here but one is that. The exception is `adw-accent.ts`, two functions that push CSS
 * at `Application`: no view, nothing to place in a layout, and the directory listing
 * scored it as a NativeScript-only WIDGET the browser had yet to port.
 *
 * DECLARING NO CLASS is therefore the exemption and the only one — a file that declares
 * one and does not export it under the name its filename promises THROWS. Same
 * vacuous-scan contract as {@link adwaitaWebElements}.
 *
 * KEYED ON THE TAG, not on the bare name, because the prefix is now information: `button`
 * alone cannot say whether the file is `adw-button.ts` or `gtk-button.ts`, and the ledger
 * this feeds is keyed on exactly that distinction. Callers wanting the bare name have
 * {@link elementName}, the same hop `adwaitaWebElements`' callers already make.
 *
 * @param {string} root repository root
 * @returns {Map<string, string>} widget tag → repo-relative file
 */
export function adwaitaNativeScriptWidgets(root) {
    const dir = join(root, ADWAITA_NS_WIDGETS);
    /** @type {Map<string, string>} */
    const widgets = new Map();
    const files = sourceFiles(dir);
    const elements = new Set();
    for (const file of files) {
        const match = NS_WIDGET_FILE.exec(basename(file));
        if (!match) continue;
        const text = readFileSync(file, 'utf8');
        if (!CLASS_DECLARATION.test(text)) continue;
        const expected = tagClass(match[1]);
        if (!exportsClass(text, expected)) {
            throw new Error(
                `${relative(root, file)} declares a class but does not export ${expected}. ` +
                    'A widget file names its class after itself; without that this file drops out ' +
                    'of the widget set silently, and every consumer of it shrinks with no failure.',
            );
        }
        widgets.set(match[1], relative(root, file));
        elements.add(file);
    }

    if (widgets.size === 0) {
        throw new Error(
            `no adw-<name>.ts / gtk-<name>.ts file under ${ADWAITA_NS_WIDGETS} exports the class ` +
                'its filename promises. Either the package moved or the naming convention changed — ' +
                'a scan that finds nothing passes vacuously, so this is a failure, not a pass.',
        );
    }

    verifyCoreVia(files, elements, root);
    return new Map([...widgets].sort(([a], [b]) => a.localeCompare(b)));
}

/** The React Native surface: one barrel, and the base module each widget lives in. */
export const ADWAITA_RN_SRC = 'packages/framework/adwaita-react-native/src';

/**
 * `import { AdwClamp as Clamp } from './widgets/clamp.js';` — the only shape the barrel
 * uses, and since ADR 0034 § Amendment 8 the ONLY mention each widget gets there.
 *
 * It USED to be `export { AdwClamp } from './widgets/clamp.js'`, read beside an import
 * line that duplicated it. The flat re-exports are gone with the second spelling, so the
 * coupling this reader needs moved onto the line that stayed — which carries one more
 * half than the old one did, the namespace member, and is held on all three.
 *
 * THE TRAILING COMMA IS OPTIONAL AND THAT IS NOT COSMETIC. oxfmt writes one as soon as an
 * import wraps, so a regex without it drops the longest-named widget of the set on the day
 * the file is reformatted — silently, because a shorter widget set is a set nothing counts.
 * Found by a vector, not by the tree: nothing in the barrel has wrapped yet.
 */
const RN_NAMESPACE_IMPORT =
    /import\s*\{\s*(Adw[A-Za-z0-9]*)\s+as\s+([A-Za-z0-9]*)\s*,?\s*\}\s*from\s*'\.\/widgets\/([a-z0-9-]+)\.js'/g;

/**
 * Every widget `@gjsify/adwaita-react-native` ships → its repo-relative base module.
 *
 * A THIRD naming convention, because the package has neither of the other two: no
 * `customElements.define`, and its modules are `clamp.ts` rather than `adw-clamp.ts`
 * (the `Adw` lives in the exported component, and the platform split puts
 * `clamp.gtk.tsx` beside it). So the widget set is the BASE BARREL's namespace IMPORT
 * list, one hop from what `exports['.']` resolves for a condition-blind tool — that
 * resolution is `Adw`'s MEMBERS, and § Amendment 8 replaced the flat `export … from`
 * list, which used to be the barrel's whole surface, with the import lines beside the
 * literal that builds it. Also what `check-adwaita-rn-platform-split.mjs` rules 5 and 8
 * already hold for completeness.
 *
 * BOTH HALVES OF THE LINE ARE HELD against the module name, the same way the other two
 * readers hold theirs: `import { AdwClamp as Clamp } from './widgets/bin.js'` is refused
 * rather than recorded, and so is `import { AdwBin as Clamp } from './widgets/bin.js'`.
 * A widget under a name its module does not promise drops out of every set derived from
 * here with nothing failing, and the alias is now the name the package publishes.
 *
 * @param {string} root repository root
 * @returns {Map<string, string>} bare widget name → repo-relative base module
 */
export function adwaitaReactNativeWidgets(root) {
    const barrel = join(root, ADWAITA_RN_SRC, 'index.ts');
    const modules = reactNativeBarrelWidgets(stripComments(readFileSync(barrel, 'utf8')), `${ADWAITA_RN_SRC}/index.ts`);
    /** @type {Map<string, string>} */
    const widgets = new Map();
    for (const module of modules) {
        const source = resolveLocalSource(barrel, `./widgets/${module}.js`);
        if (source === null) {
            throw new Error(
                `${ADWAITA_RN_SRC}/index.ts binds ${widgetClass(module)} from ./widgets/${module}.js, which ` +
                    'resolves to no source file. The barrel names the type authority for both platform halves, ' +
                    'so a specifier with nothing behind it is a widget nothing can read.',
            );
        }
        widgets.set(module, toPosixPath(relative(root, source)));
    }
    return new Map([...widgets].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * The widget MODULES a React Native barrel names, from source and nothing else.
 *
 * Split out of {@link adwaitaReactNativeWidgets} so the parse can be held by vectors
 * without a tree on disk, which it needs more than it did before ADR 0034 § Amendment 8:
 * the reader used to have a second mention of every widget to disagree with, and now it
 * has one. An under-reading regex here does not go loud — it hands every consumer a
 * SHORTER widget set, and a table compared against a shorter set agrees with it. That is
 * the "scan that is merely narrower than it reads" § Amendment 6 found in two browser
 * drivers, arriving where nothing counts what was skipped.
 *
 * A FLAT `export { AdwClamp } from './widgets/clamp.js'` IS NOT A MEMBER, deliberately.
 * It is the spelling § Amendment 8 removed, and a reader that still accepted it would let
 * the second vocabulary back in without anything going red — which is why the vector for
 * it wants a throw rather than a widget.
 *
 * @param {string} code already-comment-stripped barrel source
 * @param {string} where the barrel's repo-relative path, for the throws
 * @returns {string[]} bare widget module names, sorted
 */
export function reactNativeBarrelWidgets(code, where) {
    /** @type {Set<string>} */
    const modules = new Set();
    for (const [, bound, member, module] of code.matchAll(RN_NAMESPACE_IMPORT)) {
        const expected = widgetClass(module);
        if (bound !== expected) {
            throw new Error(
                `${where} binds ${bound} from ./widgets/${module}.js, not ${expected}. ` +
                    'A widget and its module are renamed together or not at all: rename one alone and the ' +
                    'widget leaves the set this reader feeds with no gate failing.',
            );
        }
        const expectedMember = pascalCase(module);
        if (member !== expectedMember) {
            throw new Error(
                `${where} names ${expected} \`Adw.${member}\`, not \`Adw.${expectedMember}\`. ` +
                    'Since the flat exports went, the member IS the name this package publishes the widget ' +
                    'under, so a member its module name does not promise is a widget nothing here can find.',
            );
        }
        modules.add(module);
    }

    if (modules.size === 0) {
        throw new Error(
            `no \`import { Adw… as … } from './widgets/…'\` line in ${where}. ` +
                'Either the barrel moved or its import shape changed — a scan that finds nothing ' +
                'passes vacuously, so this is a failure, not a pass.',
        );
    }
    return [...modules].sort((a, b) => a.localeCompare(b));
}

/**
 * The members a clause-2 namespace carries as VALUES rather than widgets.
 *
 * RE-EXPORTED, not owned: the ledger's other reader is `scripts/generate-value-types.mjs`,
 * which runs under `gjs -m`, where this module's `node:fs` import is an `ImportError`
 * (measured). So it lives in `value-types.mjs`, which imports nothing, and the two Node
 * consumers — the vocabulary gate and the NativeScript template generator — still read it
 * from the vocabulary module rather than each reaching for a list of their own.
 */
export { CONSTRUCTIBLE_VALUES } from './value-types.mjs';

/**
 * The namespaces clause 2 covers.
 *
 * `Gio` JOINED THEM, and it was invisible until it did: a port shipped
 * `export * as Gio` and every check that reads a barrel simply skipped it, so a bogus
 * `Gio.Ghost` passed `check-vocabulary-alignment.mjs` at exit 0 — measured, 2026-09-22,
 * before this line changed. A namespace the tooling cannot see is worse than one it
 * refuses: the refusal is a sentence, the blindness is a green run.
 *
 * Why a namespace that owns no widget belongs here at all is ADR 0034 § Amendment 19: the
 * reference surface is GJS, an author there writes `new Gio.Menu()`, and the ports carry
 * that spelling so the two dialects are one.
 */
const NAMESPACE_NAMES = ['Adw', 'Gtk', 'Gio'];

/** `export const Adw = { … }` — one flat object literal, which is all the clause needs. */
const NAMESPACE_DECLARATION = /export const (Adw|Gtk|Gio) = \{([^}]*)\}/g;

/** `export { Adw, Gtk } from './namespace.js'` — the one hop {@link namespaceExport} follows. */
const NAMESPACE_REEXPORT = /export\s*\{([^}]*)\}\s*from\s*'(\.[^']*)'/g;

/** `export * as Adw from './namespace/adw.js'` — the OTHER shape, one module per namespace. */
const NAMESPACE_STAR_REEXPORT = /export\s*\*\s*as\s+([A-Za-z0-9_$]+)\s*from\s*'(\.[^']*)'/g;

/** `export { AdwActionRow as ActionRow } from '…'` — a member of a namespace BARREL. */
const NAMESPACE_BARREL_MEMBER = /export\s*\{([^}]*)\}\s*from\s*'[^']*'/g;

/**
 * The members of a namespace BARREL — a module that IS the namespace, reached by
 * `export * as Adw from '…'`. Every `export { <binding> as <member> } from '…'` line is
 * one member; a re-export without an `as` binds a member to its own name.
 *
 * A module namespace is the other legal spelling of clause 2 and, on the web surface,
 * the only one that survives the toolchain: `export const Adw = { … }` merged with an
 * `export namespace Adw { … }` of instance types is what makes `Adw.HeaderBar` usable in
 * TYPE position, `tsc` accepts that merge, and rolldown's oxc parser rejects it at PARSE
 * time (`Identifier `Adw` has already been declared`). A module namespace carries both
 * meanings off one list and needs no merge, so the reader has to know this shape.
 *
 * THROWS on a barrel with no member: a namespace module that exports nothing is a broken
 * file, and answering it with an empty member map would report it as a surface whose
 * vocabulary happens to be empty — the vacuous pass this whole module refuses elsewhere.
 *
 * EXPORTED for the reader vectors in `check-vocabulary-alignment.mjs`, not for callers:
 * {@link namespaceExport} is the entry point. It is a reader, and an under-reading reader
 * here does not go quiet — it reports `Adw.Clamp is missing from the namespace barrels`
 * about a file that has the line, which is the loud-and-wrong shape those vectors exist
 * for.
 *
 * @param {string} code already-comment-stripped source of the namespace module
 * @param {string} where the module's repo-relative path, for the throw
 * @returns {Map<string, string>} member → bound identifier
 */
export function namespaceBarrelMembers(code, where) {
    /** @type {Map<string, string>} */
    const members = new Map();
    for (const [, names] of code.matchAll(NAMESPACE_BARREL_MEMBER)) {
        for (const entry of names.split(',')) {
            const name = entry.trim();
            if (name === '' || name.startsWith('type ')) continue;
            const [binding, member] = name.split(/\s+as\s+/).map((half) => half.trim());
            members.set(member === undefined || member === '' ? binding : member, binding);
        }
    }
    if (members.size === 0) {
        throw new Error(
            `${where} is re-exported as a namespace and has no \`export { X as Y } from '…'\` member. ` +
                'Either the barrel moved or its export shape changed — a namespace that reads as empty ' +
                'passes every consumer of this reader at once, so this is a failure, not a pass.',
        );
    }
    return new Map([...members].sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * The `Adw`/`Gtk` object literals in one already-comment-stripped source.
 *
 * @param {string} code
 * @returns {Map<string, Map<string, string>>} namespace → member → bound identifier
 */
function namespaceMembers(code) {
    /** @type {Map<string, Map<string, string>>} */
    const found = new Map();
    for (const [, namespace, body] of code.matchAll(NAMESPACE_DECLARATION)) {
        /** @type {Map<string, string>} */
        const members = new Map();
        for (const part of body.split(',')) {
            const entry = part.trim();
            if (entry === '') continue;
            const [member, binding] = entry.split(':').map((half) => half.trim());
            members.set(member, binding === undefined || binding === '' ? member : binding);
        }
        found.set(namespace, new Map([...members].sort(([a], [b]) => a.localeCompare(b))));
    }
    return found;
}

/**
 * The namespace object a surface exports, or `null` when it exports none.
 *
 * ADR 0034 clause 2: a surface's vocabulary is also reachable as `Adw.Bin`, not only as
 * `AdwBin`. Read generically from the package's own `src/index.ts` rather than listed
 * per surface, so a renderer that adopts the clause is picked up by having done it —
 * the alternative is a table saying who has adopted it, which is the thing that goes
 * stale while the code moves.
 *
 * Reports, never throws on absence: a renderer that has not adopted the clause is the
 * state this reader exists to make visible rather than a fault.
 *
 * Only the GIR namespace names count. Clause 2 is satisfied by `Adw`/`Gtk`, not by any
 * exported object literal that happens to start with a capital — matching those would
 * report a config bag or a lookup table as an adopted namespace, which is worse than
 * reporting nothing.
 *
 * ONE RE-EXPORT HOP IS FOLLOWED, because the entry point a surface must not grow is the
 * one this reader looks at first: the repo rule is that an `index.ts` is barrel re-exports
 * only, and a member per widget plus an import per module would make the barrel mostly
 * construction. So `export { Adw, Gtk } from './namespace.js'` resolves and the
 * declaration is read THERE. Exactly one hop: a chain would make "where is this surface's
 * vocabulary" a search rather than a lookup. A specifier that resolves to nothing THROWS
 * — the surface names a namespace module it does not have, and reporting that as "no
 * namespace" would answer a broken file with the word for an honest absence.
 *
 * TWO SHAPES ARE READ, and the second one is not a style choice. A surface may build the
 * namespace as an object literal (`export const Adw = { Bin, Clamp }` — React Native, and
 * the shape NativeScript will take) or AS A MODULE (`export * as Adw from
 * './namespace/adw.js'`, whose every `export { AdwBin as Bin } from '…'` line is a
 * member — `@gjsify/adwaita-web`). The web surface has to use the second: the object
 * literal alone gives `Adw.Bin` in value position only, and the merged `export namespace
 * Adw { … }` that would add the instance types is a rolldown PARSE_ERROR
 * (`Identifier `Adw` has already been declared`) even though `tsc` accepts the merge.
 * A module namespace carries the value AND the type meaning off ONE list. Both shapes
 * yield the same member → binding map, which is the only thing callers see.
 *
 * THE BINDING IS READ, not only the member name. `Gtk.Entry` naming `AdwEntry` and
 * `Gtk.Entry` naming `AdwButton` are the same member list and different vocabularies,
 * so a consumer that holds the members against the widgets on disk needs the right-hand
 * side too. Shorthand (`{ Bin, Clamp }`) binds a member to its own name.
 *
 * @param {string} root repository root
 * @param {string} srcDir the package's `src`, repo-relative
 * @returns {Map<string, Map<string, string>> | null} namespace → member → bound
 *   identifier, or null if the surface exports no namespace
 */
export function namespaceExport(root, srcDir) {
    const path = join(root, srcDir, 'index.ts');
    if (!existsSync(path)) return null;
    const code = stripComments(readFileSync(path, 'utf8'));
    const found = namespaceMembers(code);

    /** Resolve one hop, or throw naming what the barrel pointed at. */
    const hop = (specifier, what) => {
        const source = resolveLocalSource(path, specifier);
        if (source === null) {
            throw new Error(
                `${srcDir}/index.ts re-exports ${what} from '${specifier}', which resolves to no source file.`,
            );
        }
        return source;
    };

    for (const [, names, specifier] of code.matchAll(NAMESPACE_REEXPORT)) {
        const exported = names.split(',').map((name) => name.trim());
        if (!exported.some((name) => NAMESPACE_NAMES.includes(name))) continue;
        const source = hop(specifier, exported.filter((name) => NAMESPACE_NAMES.includes(name)).join(', '));
        for (const [namespace, members] of namespaceMembers(stripComments(readFileSync(source, 'utf8')))) {
            found.set(namespace, members);
        }
    }

    for (const [, namespace, specifier] of code.matchAll(NAMESPACE_STAR_REEXPORT)) {
        if (!NAMESPACE_NAMES.includes(namespace)) continue;
        const source = hop(specifier, `\`* as ${namespace}\``);
        found.set(
            namespace,
            namespaceBarrelMembers(stripComments(readFileSync(source, 'utf8')), toPosixPath(relative(root, source))),
        );
    }

    return found.size === 0 ? null : found;
}

/**
 * The VALUE names a package root exports flat, from its own `src/index.ts`.
 *
 * ADR 0034 § Amendments 6 and 9 removed the prefixed widget classes from two package
 * roots, and nothing held them gone: the amendments are prose, and a re-added
 * `export { AdwStatusPage }` line would restore the second vocabulary in one commit with
 * every gate green. This is the reader the namespace half holds that against.
 *
 * `export { X } from '…'` and `export { X as Y } from '…'` only — which is the entire
 * shape of a barrel (root AGENTS.md § Code anti-patterns, monolithic entry points), and
 * the `export * as Adw from …` lines the namespace itself uses are deliberately NOT
 * members here: a namespace is one name, not forty.
 *
 * @param {string} root repository root
 * @param {string} srcDir the package's `src`, repo-relative
 * @returns {Set<string>} the exported names, empty when the file is unreadable
 */
export function rootValueExports(root, srcDir) {
    const path = join(root, srcDir, 'index.ts');
    if (!existsSync(path)) return new Set();
    const code = stripComments(readFileSync(path, 'utf8'));
    const names = new Set();
    for (const [, clause] of code.matchAll(NAMESPACE_BARREL_MEMBER)) {
        for (const entry of clause.split(',')) {
            const name = entry.trim();
            if (name === '' || name.startsWith('type ')) continue;
            const [binding, member] = name.split(/\s+as\s+/).map((half) => half.trim());
            names.add(member === undefined || member === '' ? binding : member);
        }
    }
    return names;
}

/**
 * Where a CALLER of a widget surface can live. Declared rather than walked from the root,
 * because `refs/` alone is 16 GB of read-only submodules and a scan that has to skip its
 * way past them is a scan nobody will keep correct.
 */
export const VOCABULARY_CALLER_DIRS = ['showcases', 'examples', 'packages', 'tests', 'templates', 'website/src'];

/**
 * `import { A, B } from '<pkg>'` and `export { A, B } from '<pkg>'` — the only shapes a
 * caller reaches a widget surface by. Double quotes and the re-export form are both
 * live: `.mdx` is on the formatter ignore list so nothing normalises quoting in the very
 * corpus this gate was written for, and the re-export is how the migrated docs teach an
 * application to build its own barrel. The keyword is captured because only an `import`
 * binds a local name: a re-export names the class without bringing it into scope.
 */
const CALLER_IMPORT = /(import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*(['"])([^'"]+)\3/g;

/**
 * Every file OUTSIDE a widget surface that names one of its exports, with the names.
 *
 * `.mdx` is in the extension list and is the reason this reader exists at all: the
 * published fences are the one corpus with no compiler behind it, `showcases/dom/*` are
 * excluded from the workspace globs and are type-checked by no CI job either, and the
 * XML dialect has no type-checker anywhere. So "the flat export is gone" is enforced by
 * the bundler for exactly the callers that are BUILT, which is none of the ones that
 * teach the vocabulary.
 *
 * A file inside the surface's own package is not a caller: the classes still exist there
 * and are still named after the library that owns their GType (clause 1).
 *
 * @param {string} root repository root
 * @param {Map<string, string>} owners package name -> the repo-relative package dir it lives in
 * @returns {{file: string, package: string, names: string[]}[]}
 */
export function vocabularyCallers(root, owners) {
    const found = [];
    walkCallerFiles(root, (rel, text) => {
        for (const [, , clause, , specifier] of text.matchAll(CALLER_IMPORT)) {
            const owner = owners.get(specifier);
            if (owner === undefined || rel.startsWith(`${owner}/`)) continue;
            const names = importedNames(clause).map(({ imported }) => imported);
            if (names.length > 0) found.push({ file: rel, package: specifier, names });
        }
    });
    return found;
}

/**
 * Every caller file under {@link VOCABULARY_CALLER_DIRS}, as (repo-relative path, text).
 *
 * ONE walk for both readers below. The second one was a copy for about an hour, and the
 * copy is the shape this module's own header is about: two scans of the same corpus
 * answer two questions, and the day one of them learns to skip a directory the other
 * keeps reporting findings from it.
 *
 * @param {string} root repository root
 * @param {(rel: string, text: string) => void} visit
 */
function walkCallerFiles(root, visit) {
    const walk = (dir) => {
        let entries = [];
        try {
            entries = readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) {
                if (['node_modules', 'lib', 'dist', 'platforms', 'generated'].includes(entry.name)) continue;
                walk(path);
                continue;
            }
            if (!/\.(ts|tsx|mts|cts|js|mjs|mdx)$/.test(entry.name)) continue;
            let text;
            try {
                text = readFileSync(path, 'utf8');
            } catch {
                continue;
            }
            visit(toPosixPath(relative(root, path)), text);
        }
    };
    for (const dir of VOCABULARY_CALLER_DIRS) walk(join(root, dir));
}

/** `{ Adw, Gtk as G, type StoryMeta }` -> the imported name and the local one it binds. */
function importedNames(clause) {
    return clause
        .split(',')
        .map((entry) => entry.trim().replace(/^type\s+/, ''))
        .filter((entry) => entry !== '')
        .map((entry) => {
            const [imported, local] = entry.split(/\s+as\s+/).map((part) => part.trim());
            return { imported, local: local ?? imported };
        });
}

/**
 * How a caller NAMES a widget it constructs, and every property it then writes on it.
 *
 * WHAT THIS IS FOR. {@link vocabularyCallers} holds the IMPORT CLAUSE: a caller may not
 * name a class the surface stopped exporting flat. That is one line of a caller file, and
 * the rename that produced this reader moved a PROPERTY: `Gtk.Button`'s label was NS's
 * inherited `text` and became the GIR name `label`, so every `button.text = 'Save'` in
 * the storybook went on compiling, went on running, and rendered an empty pill on the
 * device. The import clause was correct in all sixteen of them. ADR 0034 § Amendment 7
 * records the same miss one rename earlier — "four story files and one fence writing a
 * property name that had moved" — which is what makes this the second half of one rule
 * rather than a new one.
 *
 * WHY A GATE AND NOT THE COMPILER, again and harder. A write to a name the class does not
 * declare is TS2339 — for a caller that is compiled. `showcases/dom/*` are outside the
 * workspace globs and no CI job type-checks them; the widget bases come from an ambient
 * `@nativescript/core` slice; and the receiver is a class instance, so there is not even
 * an `any` to blame. Nothing in this repository looked at these lines.
 *
 * WHAT IT READS. A binding is a local `const`/`let`/`var` or a class field whose value is
 * `new <Ns>.<Member>(…)` or whose ANNOTATION is `<Ns>.<Member>`, where `<Ns>` is a name
 * this file imported from a surface package — the alias is resolved back to the imported
 * name, so `import { Adw as A }` still reports `Adw.Bin`. A local function whose RETURN
 * type is such a member binds every variable it is assigned to, which is how the factory
 * in `button-styles.ns.ts` (`function button(…): Gtk.Button`) reaches its callers.
 *
 * A receiver bound MORE THAN ONCE in a file carries every spelling it was bound to, and
 * the rule holds a write against the UNION. `overview/widgets.ns.ts` declares two `const
 * child` in sibling branches — an `Adw.SwitchRow` and an `Adw.ActionRow` — and a reader
 * that let the last binding win reported `child.active` (real, on the switch row) as a
 * write into nothing. Sound direction first: this reader would rather miss a write than
 * invent one, because only one of those gets a gate switched off.
 *
 * @param {string} root repository root
 * @param {Map<string, string>} owners package name -> the repo-relative package dir it lives in
 * @returns {{file: string, package: string, receiver: string, spellings: string[], property: string, line: number}[]}
 */
export function vocabularyCallerWrites(root, owners) {
    const found = [];
    walkCallerFiles(root, (rel, raw) => {
        /** local identifier -> `{package, imported}` for the namespaces this file brought in. */
        const namespaces = new Map();
        for (const [, keyword, clause, , specifier] of raw.matchAll(CALLER_IMPORT)) {
            if (keyword !== 'import') continue;
            const owner = owners.get(specifier);
            if (owner === undefined || rel.startsWith(`${owner}/`)) continue;
            for (const { imported, local } of importedNames(clause)) {
                namespaces.set(local, { package: specifier, imported });
            }
        }
        if (namespaces.size === 0) return;

        const code = stripComments(raw);
        const member = `(${[...namespaces.keys()].map(escapeForPattern).join('|')})\\.(\\w+)`;
        /** receiver expression -> the `<pkg>\u0000<Ns>.<Member>` spellings it was bound to. */
        const receivers = new Map();
        /** How many times each receiver was bound HERE, to compare against every binding site. */
        const sites = new Map();
        /** A `this.x` whose field declaration carries a port type: the annotation decides. */
        const annotated = new Set();
        const bind = (receiver, ns, name) => {
            const binding = namespaces.get(ns);
            if (binding === undefined) return;
            const spelling = `${binding.package}\u0000${binding.imported}.${name}`;
            const bound = receivers.get(receiver);
            if (bound === undefined) receivers.set(receiver, new Set([spelling]));
            else bound.add(spelling);
            sites.set(receiver, (sites.get(receiver) ?? 0) + 1);
        };

        // `const btn = new Gtk.Button()` and `private _demo: Gtk.Button | null = null`,
        // plus the `this.`-qualified forms of both. A class field is matched at its own
        // indentation so a local declaration inside a method cannot be read as one.
        for (const [, name, ns, klass] of code.matchAll(
            new RegExp(
                String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+)?=\s*new\s+${member}\s*\(`,
                'g',
            ),
        ))
            bind(name, ns, klass);
        for (const [, name, ns, klass] of code.matchAll(
            new RegExp(String.raw`\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*:\s*${member}`, 'g'),
        ))
            bind(name, ns, klass);
        const FIELD = String.raw`^ {4}(?:(?:private|protected|public|readonly|override|declare|static)\s+)*([A-Za-z_$][\w$]*)[!?]?`;
        for (const [, name, ns, klass] of code.matchAll(new RegExp(`${FIELD}\\s*:\\s*${member}`, 'gm'))) {
            bind(`this.${name}`, ns, klass);
            annotated.add(`this.${name}`);
        }
        for (const [, name, ns, klass] of code.matchAll(new RegExp(`${FIELD}\\s*=\\s*new\\s+${member}\\s*\\(`, 'gm')))
            bind(`this.${name}`, ns, klass);

        // A local factory: `function button(label: string): Gtk.Button`. Its callers are
        // bound to what it returns, which is the only reason the three writes in
        // `button-styles.ns.ts` are visible at all.
        const factories = new Map();
        for (const [, fn, ns, klass] of code.matchAll(
            new RegExp(String.raw`\bfunction\s+([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*:\s*${member}`, 'g'),
        ))
            factories.set(fn, [ns, klass]);
        if (factories.size > 0) {
            const call = new RegExp(
                String.raw`\b(?:(?:const|let|var)\s+([A-Za-z_$][\w$]*)|(this\.[A-Za-z_$][\w$]*))\s*=\s*([A-Za-z_$][\w$]*)\s*\(`,
                'g',
            );
            for (const [, local, field, fn] of code.matchAll(call)) {
                const made = factories.get(fn);
                if (made !== undefined) bind(local ?? field, made[0], made[1]);
            }
        }
        // A NAME IS NOT A VARIABLE, and this is where that bites. `storybook/src/app.ts`
        // declares `const header = new Adw.HeaderBar()` in one method and `const header =
        // new Label()` in another; a reader that binds the name holds the Label's `text`
        // against the header bar and reports a write that is perfectly correct. So a
        // receiver is held only when EVERY binding site of that name in the file is one
        // of the port bindings above: a second declaration, a parameter of that name, or
        // a bare reassignment retires it. A field is the exception, because its
        // ANNOTATION is the author's own statement of the type and outranks the
        // assignments — which is what makes `this._demo`, declared `Gtk.Button | null`
        // and filled from a factory, readable at all.
        // Iterating the Map's own keys while the body deletes the CURRENT key is safe —
        // the iterator skips entries removed before it reaches them and never revisits
        // one it has yielded — so the snapshot copy this used to take was dead weight.
        for (const receiver of receivers.keys()) {
            if (annotated.has(receiver)) continue;
            const name = receiver.startsWith('this.') ? receiver.slice(5) : receiver;
            const pattern = escapeForPattern(name);
            const declarations = receiver.startsWith('this.')
                ? [
                      ...code.matchAll(
                          new RegExp(
                              String.raw`(?:^ {4}(?:\w+\s+)*${pattern}[!?]?\s*[:=]|\bthis\.${pattern}\s*=(?!=))`,
                              'gm',
                          ),
                      ),
                  ].length
                : [...code.matchAll(new RegExp(String.raw`\b(?:const|let|var)\s+${pattern}\s*[:=]`, 'g'))].length;
            // A PARAMETER of the same name, and nothing else that merely LOOKS like one:
            // `stack.addChild(button)` is an argument, and an earlier spelling of this
            // test read that `(button)` as a parameter list and retired twelve of the
            // sixteen real findings — a guard against false names that deleted the true
            // ones. So: an annotated parameter, an untyped arrow parameter, or a bare
            // reassignment, each of which really can hand the name another object.
            const shadowed =
                !receiver.startsWith('this.') &&
                (new RegExp(String.raw`[(,]\s*${pattern}\s*:`).test(code) ||
                    new RegExp(String.raw`[(,]\s*${pattern}\s*\)?\s*=>`).test(code) ||
                    new RegExp(String.raw`(?:^|[;{}])\s*${pattern}\s*=(?!=)`, 'm').test(code));
            if (declarations !== sites.get(receiver) || shadowed) receivers.delete(receiver);
        }
        if (receivers.size === 0) return;

        // The write itself. `a.b.c = …` matches nothing — the outer receiver is not `a.b`
        // and the inner one is preceded by a dot — which is a miss and never a false name.
        const write = /(?:^|[^.\w$])((?:this\.)?[A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g;
        for (const match of code.matchAll(write)) {
            const bound = receivers.get(match[1]);
            if (bound === undefined) continue;
            const byPackage = new Map();
            for (const spelling of bound) {
                const [pkg, name] = spelling.split('\u0000');
                byPackage.set(pkg, [...(byPackage.get(pkg) ?? []), name]);
            }
            const line = lineAt(code, match.index);
            for (const [pkg, spellings] of byPackage) {
                found.push({ file: rel, package: pkg, receiver: match[1], spellings, property: match[2], line });
            }
        }
    });
    return found;
}

/** The 1-based line `index` falls on. */
const lineAt = (text, index) => {
    let line = 1;
    for (let i = 0; i < index; i += 1) if (text[i] === '\n') line += 1;
    return line;
};

/** An identifier, safe to interpolate. Callers alias imports, and an alias is user text. */
const escapeForPattern = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
