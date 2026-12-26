#!/usr/bin/env node
// Every widget `@gjsify/adwaita-nativescript` offers for XML use survives being reached
// FROM XML.
//
// WHY THIS IS NOT THE GALLERY'S CHECK
//
// `check-generated-website-data.mjs` holds the 28 templates the website ships. That is
// the wrong scope for this rule twice over: it leaves 46 setters no template happens to
// name unchecked, and it protects nobody who writes their own XML against the PUBLISHED
// package — which is most of the people this port exists for. The gallery's own arm was
// the narrower claim wearing the broader one's words.
//
// WHAT IT CHECKS
//
//   1. Every setter whose DECLARED type is `number` or `boolean` puts the value through
//      `xmlNumber`/`xmlBoolean` (or a `STRING_TOLERANT` normalizer). NativeScript's
//      `setPropertyValue` ends in `instance[name] = value`, so the setter is handed the
//      STRING — and both directions fail silently. MEASURED on an emulator before this
//      existed: `<AdwAvatar size="96">` rendered at 48 because `Number.isFinite('96')`
//      is false, and `<AdwAboutDialog open="false">` OPENED the dialog because
//      `!!'false'` is true. `'true'` working by accident is why this is a rule and not
//      four repairs.
//
//      AND EVERY SETTER IS ACCOUNTED FOR, which is the half that was missing. The first
//      version read declarations with one regex and dropped whatever it could not spell,
//      without a word: MEASURED by putting an uncoerced setter on `AdwAvatar` in four
//      spellings and watching the gate exit 0 each time — `set x(value)` with no
//      annotation (this package compiles with `"strict": false`, so that is legal),
//      `value: Pixels` where `Pixels` is `number`, `value: 1 | 2 | 3`, and
//      `value: (typeof SIZES)[number]`, whose parenthesis no `\(([^)]+)\)` can match.
//      Three of the four did not even move the counter. So the reader parses every
//      declaration, an unreadable one is a FAILURE rather than a skip, and a type an
//      attribute genuinely cannot carry is COUNTED — the totals have to add up to the
//      setters that exist, or "all of them coerce" is a claim about the parser. STRING
//      doors are counted for the same reason and were the last bucket that was not:
//      they need no coercion, so the loop skipped them, so a reader that stopped
//      resolving `string` at all printed the same summary as one that resolved every one.
//   2. No accessor in the package is a GETTER named after one of NativeScript's
//      setter-only accessors. `GridLayoutBase.rows` and `.columns` have setters and no
//      getters, so a same-named getter on a subclass shadows the setter and assignment
//      throws in strict mode — which every NativeScript bundle is. `AdwExpanderRow`
//      shipped `get rows()` for exactly one commit and broke `row.rows = 'auto,*'` for
//      apps that never touch XML.
//   3. Every exemption is checked back: a `STRING_TOLERANT` entry that stops accepting a
//      string, and a `NOT_AN_XML_WIDGET` file that turns up in the `ELEMENTS` map.
//   4. THE THIRD DOOR (ADR 0034 § 4). Every constructible widget class takes the optional
//      construct-props bag and APPLIES it as the last statement of its own constructor.
//      Both halves are the rule: a class that takes `props` and never routes it accepts a
//      bag and drops it, and one that applies it anywhere but last has its own setup
//      overwrite what the caller asked for. Never forwarded to `super()` either — a
//      subclass of a subclass would apply the same bag two or three times, once before its
//      own children exist. AND `NO_CONSTRUCT_PROPS` IS HELD FROM BOTH SIDES, because an
//      exemption is the one way this arm answers to SUBTRACTION — the incident is at the
//      loop that checks it.
//   5. THE `Gtk.Align` TABLE. Its nick list is `GtkAlignNick`'s, in that order and that
//      spelling; every declared ALIAS names a member that comes before it; and every member
//      is either mapped onto a NativeScript alignment on BOTH axes or refused with a
//      reason. The constants themselves are derived from those two, so there is no number
//      here to get wrong — which matters because nothing in this repository carries GIR
//      enum VALUES and these gates run with no install: `GTK_ALIGN_BASELINE` was deprecated
//      in GTK 4.12 into an alias of `GTK_ALIGN_BASELINE_FILL`, so 2 of the 7 members are
//      NOT their position, and both in-repo shortcuts (the nick order, and `@girs`'s
//      initialiser-less `enum Align`) say otherwise. What this arm CANNOT hold is that one
//      alias declaration; `construct-props.spec.ts` pins the seven derived numbers instead.
//   6. THE FOURTH DOOR (ADR 0034 § Amendment 15). Every widget class reaches GJS's
//      `connect` / `disconnect`: a class extending a `@nativescript/core` base wraps it in
//      `withSignals(…)` from `widgets/signals.ts`, and a class extending a port base
//      inherits the two and does NOT wrap again. Both directions fail — a bare platform
//      base is a widget a GJS event snippet cannot run on, and a second wrap is a second,
//      identical copy of the door one prototype up. The count is PRINTED, split by which
//      way each class got it, so "every class" is a number and not a sentence.
//      THE ONE THING A PORT BASE MAY TAKE is `withProperties(…)`, the seam's second door:
//      a DECLARATION with no routers, for a subclass that adds GObject properties to a
//      base that already has the first door (`AdwSwitchRow` over `AdwActionRow`). The two
//      wrappers are legal on opposite bases and the arm turns on which one it finds, so
//      `withProperties` on a platform base fails here as well — it declares properties
//      onto a class with no `connect` to declare them against.
//   7. THE `Gtk.IconSize` TABLE. Arm 5's shape with a second oracle. Its nick list is
//      `GtkIconSizeNick`'s, in that order and that spelling; every member carries a pixel
//      size; and the POSITIONS are held against the typelib-read values in
//      `generated/enum-values.mts`. That last half is the one arm 5 wishes it had:
//      `GTK_ICON_SIZE` derives its constants from the positions, which is legitimate only
//      for an enum with no alias — `Gtk.Align` is the counter-example where it is wrong for
//      2 of 7 members — so the premise is CHECKED rather than asserted, against a committed
//      artifact a `checkout` + `setup-node` job can read with no `@girs` install. What no
//      oracle here can look up is the PIXEL SIZE per member; that was measured on a live
//      `Gtk.Image` and is pinned literally by `icon-size.spec.ts`. The arm exists because
//      the table is the whole of #1584's fix: the port used to carry
//      `Gtk.Image:pixel-size` under `icon-size`'s name, and a name that agrees with a value
//      that does not is invisible to every gate that compares names.
//
// Plain Node over the repo's own files — no install, no build. It defines nothing that
// writes, and `nativescript-xml-doors.mjs` beside it is a library for the same reason.
//
// Usage: node scripts/check-nativescript-xml-doors.mjs [--root <dir>]

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    attributeKind,
    coerces,
    COERCERS,
    CONSTRUCT_PROPS_APPLIER,
    constructorOf,
    doorFor,
    extendsOf,
    GTK_HOST_ENUM_VALUES,
    GTK_HOST_NICKS,
    JSON_DOORS,
    jsonDoors,
    NO_CONSTRUCT_PROPS,
    NOT_AN_XML_WIDGET,
    NS_CONSTRUCT_PROPS,
    NS_GTK_ALIGN,
    NS_GTK_ICON_SIZE,
    NS_SIGNALS,
    NS_WIDGETS_DIR,
    readCoreClasses,
    readElements,
    readEnumValues,
    readNickUnion,
    readRecordLiteral,
    readStringArray,
    readTypeSources,
    isApplication,
    readWidgets,
    SETTER_ONLY_ON_BASE,
    settersOf,
    classReaderSelfTest,
    PROPERTIES_MIXIN,
    SIGNALS_MIXIN,
    stringTolerant,
    STRING_TOLERANT,
    WIDGET_CLASS,
} from './nativescript-xml-doors.mjs';

const rootFlag = process.argv.indexOf('--root');
const ROOT = rootFlag === -1 ? join(dirname(fileURLToPath(import.meta.url)), '..') : process.argv[rootFlag + 1];

const failures = [];
const notes = [];

// The shared class reader, proven here as well as in `check-nativescript-widget-coverage`:
// arm 6 below asks what each class extends, so a reader that misreads a wrapped base
// turns a correctly-wrapped class into a reported defect. It did exactly that.
failures.push(...classReaderSelfTest());

const { sources, files } = readWidgets(ROOT);
const types = readTypeSources(ROOT);
const elements = readElements(ROOT);

if (sources.size === 0) failures.push('no widget source was readable — every arm would pass vacuously');
if (elements.size === 0) failures.push("the widgets barrel's ELEMENTS map read as empty — arm 1 has no corpus");

failures.push(...stringTolerant(ROOT));
failures.push(...jsonDoors(ROOT));

// ---------------------------------------------------------------------------
// 1. every non-string setter reachable from XML coerces
// ---------------------------------------------------------------------------

/** Every class an XML element resolves to, its in-package ancestors included. */
const reachable = new Set();
for (const tag of elements) {
    if (!sources.has(tag)) {
        failures.push(`the ELEMENTS map offers <${tag}> for XML use, but no widget source declares that class.`);
        continue;
    }
    for (let name = tag; name !== undefined && sources.has(name);) {
        reachable.add(name);
        const { text } = sources.get(name);
        name = new RegExp(`export (?:abstract )?class ${name}\\b[^{]*?extends (${WIDGET_CLASS})`).exec(text)?.[1];
    }
}

let checked = 0;
let uncarryable = 0;
let strings = 0;
for (const tag of [...reachable].sort()) {
    const { file, text } = sources.get(tag);
    // Only the setters this class DECLARES; an inherited one is checked on its owner.
    // EVERY one of them, read by {@link settersOf} rather than by a regex that could
    // only spell some: a declaration the reader cannot parse is REPORTED here, because
    // the alternative — the shape this loop used to have — is a setter that produces no
    // finding, does not move the counter, and leaves the arm claiming it held them all.
    for (const setter of settersOf(text)) {
        const { name } = setter;
        if (setter.annotation === null) {
            failures.push(
                setter.declared
                    ? `${file}: ${tag} declares the GObject property \`${name}\` at its \`extends\` with no ` +
                          `matching \`declare ${name}: <type>;\` in the class body, so nothing here can tell ` +
                          'whether an XML attribute may carry it. The mixin builds the accessor either way — the ' +
                          'declaration is the only place the property keeps its TYPE and its docs.'
                    : `${file}: \`set ${name}(${setter.params ?? '…'})\` declares no type for its parameter, so ` +
                          'nothing here can tell whether an XML attribute may carry it. This package compiles with ' +
                          '`"strict": false`, so the implicit `any` is not a type error either — annotate the ' +
                          'parameter, and the coercion rule applies to it like every other setter.',
            );
            continue;
        }
        const annotation = setter.annotation;
        const kind = attributeKind(types, annotation);
        // A string door needs no coercion — NativeScript hands the setter the raw string
        // and a string is what it wanted. COUNTED anyway, for the reason arm 1's header
        // gives about every other bucket: this was the one skip that moved no counter, so
        // "classified `string`" and "the reader never saw it" printed identically. Measured
        // on ADR 0048: `AdwTabView.selectedPage` went from an object type (uncarryable, 20)
        // to `string | null`, which is the whole claim that NativeScript XML got its tab
        // selection back — and the summary could not say it had.
        if (kind === 'string') {
            strings += 1;
            continue;
        }
        // `null` is "an XML attribute cannot carry this" — an array of options, another
        // View. COUNTED rather than passed over, so the arm's totals add up to the
        // setters it read: a skip nobody counts is how a resolver that stopped
        // understanding a type reads exactly like a package with nothing to check.
        if (kind === null) {
            uncarryable += 1;
            continue;
        }
        checked += 1;
        // A setter that delegates to a LOOSE normalizer must not also narrow it. Both
        // `resolveSpinnerSize` and `normalizeClampSize` `Number.parseFloat`, so
        // `size="24px"` and `maximum-size="50%"` are lengths; wrapping the argument in
        // `xmlNumber` replaces that with `Number` and both fall to the default. That
        // regression shipped in this file's first version and nothing could see it,
        // because "it calls a coercer" was all anything asked.
        const loose = Object.keys(STRING_TOLERANT).find((fn) => setter.executable.includes(`${fn}(`));
        if (
            kind !== 'json' &&
            kind !== 'id' &&
            loose !== undefined &&
            setter.executable.includes(`${COERCERS[kind]}(`)
        ) {
            failures.push(
                `${file}: ${tag}.${name} passes its value through ${COERCERS[kind]}() AND ${loose}(). ` +
                    `${loose}() already takes a string and parses it with Number.parseFloat, so the wrapper ` +
                    'only NARROWS it — a CSS-ish length like "24px" then falls back to the default. Drop the wrapper.',
            );
            continue;
        }
        if (coerces(setter, kind)) continue;
        failures.push(
            `${file}: ${tag}.${name} is declared \`${annotation}\` and does not go through ` +
                `${doorFor(kind)}(). NativeScript hands a plain accessor the raw STRING, so a number falls ` +
                'back to the default, "false" is truthy, and a JSON object is one long label — all silently, ' +
                'all rendering.',
        );
    }
}
notes.push(`${checked} non-string setter(s) on ${reachable.size} XML-reachable class(es), all coercing`);
notes.push(`${strings} setter(s) an attribute carries as-is, needing no coercion`);
notes.push(`${uncarryable} setter(s) typed as something no XML attribute can carry, held by no rule and counted`);
if (checked === 0) failures.push('no non-string setter was found at all — arm 1 proved nothing');
if (strings === 0) failures.push('no string setter was found at all — the reader stopped resolving `string`');

// ---------------------------------------------------------------------------
// 2. no getter shadows a NativeScript setter-only accessor
// ---------------------------------------------------------------------------

// A getter ALONE is the hazard: the property descriptor then carries `set: undefined`. A
// class declaring both halves answers the assignment itself and passes here; whether it may
// take a platform name at all is `check-gtk-host-member-clashes.mjs`'s question (ADR 0112),
// and today none does — `AdwDataGrid` carries its data behind `get_rows`/`set_rows`.
let owned = 0;
for (const [file, text] of files) {
    for (const [, name] of text.matchAll(/^ {4}get (\w+)\(\)/gm)) {
        if (!Object.hasOwn(SETTER_ONLY_ON_BASE, name)) continue;
        if (new RegExp(`^ {4}set ${name}\\(`, 'm').test(text)) {
            owned += 1;
            continue;
        }
        failures.push(
            `${file}: \`get ${name}()\` with no \`set ${name}()\` beside it shadows a setter-only accessor — ` +
                `${SETTER_ONLY_ON_BASE[name]} The descriptor then carries \`set: undefined\`, so assigning ` +
                `\`widget.${name} = …\` throws in strict mode, which every NativeScript bundle is. It breaks ` +
                'callers that never touch XML. Rename the getter, or declare a setter that means it.',
        );
    }
}
notes.push(
    `${Object.keys(SETTER_ONLY_ON_BASE).length} setter-only base accessor(s) unshadowed ` +
        `(${owned} deliberately re-declared with both halves)`,
);

// ---------------------------------------------------------------------------
// 3. the exemptions are still true
// ---------------------------------------------------------------------------

for (const [file, why] of Object.entries(NOT_AN_XML_WIDGET)) {
    const text = files.get(file);
    if (text === undefined) {
        failures.push(`NOT_AN_XML_WIDGET names ${NS_WIDGETS_DIR}/${file}, which is not there. Drop the entry.`);
        continue;
    }
    const declared = [...text.matchAll(new RegExp(`export (?:abstract )?class (${WIDGET_CLASS})`, 'g'))].map(
        (m) => m[1],
    );
    const offered = declared.filter((name) => elements.has(name) || reachable.has(name));
    if (offered.length > 0) {
        failures.push(
            `NOT_AN_XML_WIDGET says ${file} is "${why}", but ${offered.join(', ')} IS reachable from XML. ` +
                'Drop the entry — a stale exemption reads as considered.',
        );
    }
}

// ---------------------------------------------------------------------------
// 4. the construct-props bag reaches every widget, and is applied last
// ---------------------------------------------------------------------------

let applierSource = '';
try {
    applierSource = readFileSync(join(ROOT, NS_CONSTRUCT_PROPS), 'utf8');
} catch {
    failures.push(`${NS_CONSTRUCT_PROPS} is not readable — arm 4 has nothing to hold the widgets against.`);
}
if (applierSource !== '' && !applierSource.includes('export function applyConstructProps(')) {
    failures.push(`${NS_CONSTRUCT_PROPS} no longer exports applyConstructProps — every widget below calls it.`);
}

// The exemption is checked back BEFORE it is used, because it is the one way this arm can
// be answered by SUBTRACTION. Everything below fails a widget that is missing something;
// an entry here removes a widget from the question entirely, and the count the arm prints
// then drops by one with nothing else to see. MEASURED on this arm: exempting `AdwAvatar` —
// concrete, XML-reachable — and deleting its bag took the printed count down by one at exit
// 0, and an entry for a class the package does not declare at all took it UP by one, also at
// exit 0, under the words "abstract base(s) declared exempt". So an entry has to name a class
// that IS here and IS abstract, which is what the note has been claiming on its own.
for (const [tag, why] of Object.entries(NO_CONSTRUCT_PROPS)) {
    const declared = sources.get(tag);
    if (declared === undefined) {
        failures.push(
            `NO_CONSTRUCT_PROPS names ${tag}, which no widget source declares. Drop the entry — a stale ` +
                'exemption reads as considered, and this one is counted in the number the arm prints.',
        );
        continue;
    }
    if (!new RegExp(`export abstract class ${tag}\\b`).test(declared.text)) {
        failures.push(
            `${declared.file}: NO_CONSTRUCT_PROPS exempts ${tag} because "${why}", but ${tag} is not ` +
                'declared `abstract`. Only a base nobody constructs directly may sit this rule out — a ' +
                'CONCRETE widget exempted here is a widget a caller can reach with `new`, silently without ' +
                'the bag, and the only trace is that the printed count is one lower.',
        );
    }
}

let bagged = 0;
for (const [tag, { file, text }] of [...sources].sort()) {
    if (isApplication(sources, tag)) continue;
    const exempt = NO_CONSTRUCT_PROPS[tag];
    const ctor = constructorOf(text, tag);
    if (ctor === null) {
        failures.push(`${file}: ${tag} declares no constructor, so nothing here can offer or refuse the bag.`);
        continue;
    }
    // `ConstructProps<Self, { direction: … }>` carries the GTK properties whose name the
    // platform owns (widgets/shadowed-properties.ts) — the same bag, typed off the same class.
    const takes = /\bprops\?: ConstructProps<\s*(\w+)\s*(?:>|,)/.exec(ctor.params);
    const statements = ctor.executable
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
    const applies = statements.filter((line) => line.startsWith(CONSTRUCT_PROPS_APPLIER));
    if (exempt !== undefined) {
        if (takes === null && applies.length === 0) continue;
        failures.push(
            `NO_CONSTRUCT_PROPS says ${tag} does not take a bag because "${exempt}" — but it does now. ` +
                'Drop the entry; a stale exemption reads as considered.',
        );
        continue;
    }
    if (takes === null) {
        failures.push(
            `${file}: ${tag}'s constructor takes no \`props?: ConstructProps<${tag}>\`. Every widget on this ` +
                'surface offers the bag (ADR 0034 § 4), so a caller porting `new Adw.X({ … })` off GJS meets ' +
                'one widget that silently does not. Add it, or declare the class in NO_CONSTRUCT_PROPS.',
        );
        continue;
    }
    if (takes[1] !== tag) {
        failures.push(
            `${file}: ${tag}'s constructor declares \`ConstructProps<${takes[1]}>\`. The bag is typed off the ` +
                'class it constructs, so the wrong one there accepts keys this widget does not have and ' +
                'refuses keys it does — at runtime, where the type said otherwise.',
        );
        continue;
    }
    if (applies.length === 0) {
        failures.push(
            `${file}: ${tag} takes a construct-props bag and never calls ${CONSTRUCT_PROPS_APPLIER}. It ` +
                'accepts the bag and drops it — the silent no-op this whole file exists to refuse, one door over.',
        );
        continue;
    }
    if (applies.length > 1) {
        failures.push(`${file}: ${tag} applies its bag ${applies.length} times; once, last, is the rule.`);
        continue;
    }
    if (statements.at(-1) !== `${CONSTRUCT_PROPS_APPLIER};`) {
        failures.push(
            `${file}: ${tag} applies its bag before the end of its constructor (last statement is ` +
                `\`${statements.at(-1)}\`). A construct property has to WIN over the constructor's own setup, ` +
                'which it only does if nothing runs after it.',
        );
        continue;
    }
    if (/super\([^)]*\bprops\b/.test(ctor.executable)) {
        failures.push(
            `${file}: ${tag} forwards its bag to super(). Each class applies its OWN bag, or a subclass of a ` +
                'subclass applies the same one twice — the second time before its own children exist.',
        );
        continue;
    }
    bagged += 1;
}
notes.push(
    `${bagged} widget class(es) take a construct-props bag and apply it last ` +
        `(${Object.keys(NO_CONSTRUCT_PROPS).length} abstract base(s) declared exempt)`,
);
if (bagged === 0) failures.push('no widget class was found to take a construct-props bag — arm 4 proved nothing');

const CORE_GTK_ENUMS_PATH = 'packages/web/adwaita-core/src/gtk-enums.ts';

// ---------------------------------------------------------------------------
// 5. the Gtk.Align table agrees with the GIR-derived nick list
// ---------------------------------------------------------------------------

let alignSource = null;
let nicks = null;
try {
    alignSource = readFileSync(join(ROOT, NS_GTK_ALIGN), 'utf8');
} catch {
    failures.push(`${NS_GTK_ALIGN} is not readable — arm 5 would pass vacuously.`);
}
let alignTables = null;
try {
    alignTables = readFileSync(join(ROOT, CORE_GTK_ENUMS_PATH), 'utf8');
} catch {
    failures.push(`${CORE_GTK_ENUMS_PATH} is not readable — arm 5 would pass vacuously.`);
}
try {
    nicks = readNickUnion(readFileSync(join(ROOT, GTK_HOST_NICKS), 'utf8'), 'GtkAlignNick');
} catch {
    failures.push(`${GTK_HOST_NICKS} is not readable — arm 5 has no independent side to compare against.`);
}
if (nicks === null && alignSource !== null) {
    failures.push(`${GTK_HOST_NICKS} declares no GtkAlignNick — the table below would be held against nothing.`);
}
if (alignSource !== null && alignTables !== null && nicks !== null) {
    const order = readStringArray(alignTables, 'GTK_ALIGN_NICKS');
    const aliases = readRecordLiteral(alignTables, 'GTK_ALIGN_ALIASES');
    const horizontal = readRecordLiteral(alignSource, 'NS_HORIZONTAL_ALIGNMENT');
    const vertical = readRecordLiteral(alignSource, 'NS_VERTICAL_ALIGNMENT');
    const refusals = readRecordLiteral(alignSource, 'GTK_ALIGN_REFUSALS');
    const unreadable = [
        ['GTK_ALIGN_NICKS', order],
        ['GTK_ALIGN_ALIASES', aliases],
        ['NS_HORIZONTAL_ALIGNMENT', horizontal],
        ['NS_VERTICAL_ALIGNMENT', vertical],
        ['GTK_ALIGN_REFUSALS', refusals],
    ].filter(([, read]) => read === null);
    if (unreadable.length > 0) {
        failures.push(
            `${NS_GTK_ALIGN}: ${unreadable.map(([name]) => name).join(', ')} could not be read as a flat ` +
                'declaration. A reader that cannot read one has to say so; silence here is a clean bill for ' +
                'a table nothing looked at.',
        );
    } else {
        if (order.join(' ') !== nicks.join(' ')) {
            failures.push(
                `GTK_ALIGN_NICKS is [${order.join(', ')}] where GtkAlignNick in ${GTK_HOST_NICKS} is ` +
                    `[${nicks.join(', ')}]. ORDER is part of the comparison, not only membership: the ` +
                    'constants are derived from this sequence, so a member in the wrong place shifts every ' +
                    'number after it and a misspelling silently loses one.',
            );
        }
        for (const [alias, target] of aliases) {
            const stripped = target.replace(/^'|'$/g, '');
            const at = order.indexOf(alias);
            const to = order.indexOf(stripped);
            if (at === -1) {
                failures.push(`GTK_ALIGN_ALIASES names '${alias}', which is not a Gtk.Align member.`);
            } else if (to === -1) {
                failures.push(`GTK_ALIGN_ALIASES points '${alias}' at '${stripped}', which is not a member.`);
            } else if (to >= at) {
                failures.push(
                    `GTK_ALIGN_ALIASES points '${alias}' at '${stripped}', which does not come before it. An ` +
                        'alias takes the value of a member already counted; pointing forward would make the ' +
                        'derivation depend on a number that does not exist yet.',
                );
            }
        }
        for (const nick of order) {
            const mapped = [horizontal.has(nick), vertical.has(nick)];
            const refused = refusals.has(nick);
            if (mapped[0] !== mapped[1]) {
                failures.push(
                    `Gtk.Align '${nick}' is mapped on one axis and not the other. Every member of this enum ` +
                        'means something on both, or on neither — an axis-shaped hole is the silent omission ' +
                        'ADR 0034 § 1 refuses.',
                );
                continue;
            }
            if (mapped[0] === refused) {
                failures.push(
                    refused
                        ? `Gtk.Align '${nick}' is both mapped onto a NativeScript alignment and declared refused.`
                        : `Gtk.Align '${nick}' is neither mapped onto a NativeScript alignment nor declared in ` +
                              'GTK_ALIGN_REFUSALS with a reason. A member with no counterpart is a DECLARATION ' +
                              '(ADR 0034 § 1), never an absence.',
                );
            }
        }
        for (const [nick, why] of refusals) {
            if (!order.includes(nick)) {
                failures.push(`GTK_ALIGN_REFUSALS names '${nick}', which is not a Gtk.Align member.`);
            } else if (why.length < 20) {
                failures.push(`GTK_ALIGN_REFUSALS['${nick}'] gives no reason worth the name: ${why}`);
            }
        }
        notes.push(
            `${order.length} Gtk.Align member(s) held against GtkAlignNick in order — ` +
                `${horizontal.size} mapped per axis, ${refusals.size} declared refused, ` +
                `${aliases.size} declared alias(es); the constants are derived from those and the alias ` +
                'declaration is the one GIR fact no in-repo oracle can check',
        );
    }
}

// ---------------------------------------------------------------------------
// 6. every widget class reaches connect/disconnect, through exactly one application
// ---------------------------------------------------------------------------

let signalsSource = '';
try {
    signalsSource = readFileSync(join(ROOT, NS_SIGNALS), 'utf8');
} catch {
    failures.push(`${NS_SIGNALS} is not readable — arm 6 has nothing to hold the widgets against.`);
}
for (const mixin of [SIGNALS_MIXIN, PROPERTIES_MIXIN]) {
    if (signalsSource !== '' && !signalsSource.includes(`export function ${mixin}<`)) {
        failures.push(`${NS_SIGNALS} no longer exports ${mixin} — every wrapped class below calls one of the two.`);
    }
}
// The claim `coerces()` makes for every declared number and boolean: the seam parses the string
// before it reaches the store (pure-JS leg) and before it reaches node-gi (route D). One
// definition and two call sites; fewer means a leg lost the coercion and the declared setters
// above are passing on a promise nothing keeps.
if (signalsSource !== '' && (signalsSource.match(/\bcoerceDeclared\(/g)?.length ?? 0) < 3) {
    failures.push(
        `${NS_SIGNALS} no longer calls coerceDeclared() on both legs (pure-JS setter and route-D accessor) — ` +
            'a property declared at the `extends` would hand an XML string to the store or to node-gi raw.',
    );
}
const coreClasses = readCoreClasses(ROOT);
if (coreClasses.size === 0)
    failures.push('ns-core.d.ts declares no class — arm 6 cannot tell a platform base from a typo');

let wrapped = 0;
let inherited = 0;
let declaring = 0;
/** Both doors live in `signals.ts`, so either wrapper has to be imported from there. */
const importsSeam = (text) => text.includes(`from './signals.js'`);
for (const [tag, { file, text }] of [...sources].sort()) {
    if (isApplication(sources, tag)) continue;
    const head = extendsOf(text, tag);
    if (head === null) {
        failures.push(
            `${file}: ${tag} extends nothing this reader can spell, so nothing here can say whether it gets the door.`,
        );
        continue;
    }
    if (sources.has(head.base)) {
        if (head.wrapper === SIGNALS_MIXIN) {
            failures.push(
                `${file}: ${tag} wraps ${head.base} in ${SIGNALS_MIXIN}(), but ${head.base} is a widget of this ` +
                    'package and already carries connect/disconnect. A second application is a second, identical ' +
                    `copy one prototype up — inherit, and use ${PROPERTIES_MIXIN}() if what you wanted was to ` +
                    'declare properties.',
            );
            continue;
        }
        if (head.wrapper === PROPERTIES_MIXIN) {
            // The second door on the base it is for: a declaration over a class that already has
            // the routers. Counted apart from a bare `extends` because the two are different
            // claims — this one says the subclass adds GObject properties of its own.
            if (!importsSeam(text)) {
                failures.push(
                    `${file}: ${tag} wraps ${head.base} in ${PROPERTIES_MIXIN}() without importing it from ` +
                        './signals.js.',
                );
                continue;
            }
            declaring += 1;
            continue;
        }
        inherited += 1;
        continue;
    }
    if (head.wrapper === null) {
        failures.push(
            `${file}: ${tag} extends ${head.base} bare. Every class that meets @nativescript/core takes GJS's ` +
                `connect/disconnect there — \`extends ${SIGNALS_MIXIN}(${head.base})\` — or a GJS event snippet ` +
                'runs on every widget but this one (ADR 0034 § Amendment 15).',
        );
        continue;
    }
    if (head.wrapper === PROPERTIES_MIXIN) {
        failures.push(
            `${file}: ${tag} wraps the platform base ${head.base} in ${PROPERTIES_MIXIN}(), which declares ` +
                'properties and installs no routers. On a @nativescript/core base there is no connect/disconnect ' +
                `for them to be declared against — \`extends ${SIGNALS_MIXIN}(${head.base}, { … })\` takes the ` +
                'declaration too.',
        );
        continue;
    }
    if (!coreClasses.has(head.base)) {
        failures.push(
            `${file}: ${tag} wraps ${head.base}, which is neither a widget of this package nor a class ` +
                '`ns-core.d.ts` declares. The wrapper goes on a PLATFORM base; a base nothing declares is a chain ' +
                'that leaves the package at a name no gate can read.',
        );
        continue;
    }
    if (!importsSeam(text)) {
        failures.push(`${file}: ${tag} wraps its base in ${SIGNALS_MIXIN}() without importing it from ./signals.js.`);
        continue;
    }
    wrapped += 1;
}
notes.push(
    `${wrapped + inherited + declaring} widget class(es) reach connect/disconnect — ${wrapped} wrap their ` +
        `@nativescript/core base in ${SIGNALS_MIXIN}(), ${inherited} inherit it through a port base, ${declaring} ` +
        `inherit it and declare properties of their own with ${PROPERTIES_MIXIN}()`,
);
if (wrapped === 0) failures.push('no widget class wraps a platform base — arm 6 proved nothing');

// ---------------------------------------------------------------------------
// 7. the Gtk.IconSize table: the GIR nick list, and a pixel size for every member
// ---------------------------------------------------------------------------

let iconSizeSource = null;
let iconSizeNicks = null;
try {
    iconSizeSource = readFileSync(join(ROOT, NS_GTK_ICON_SIZE), 'utf8');
} catch {
    failures.push(`${NS_GTK_ICON_SIZE} is not readable — arm 7 would pass vacuously.`);
}
try {
    iconSizeNicks = readNickUnion(readFileSync(join(ROOT, GTK_HOST_NICKS), 'utf8'), 'GtkIconSizeNick');
} catch {
    failures.push(`${GTK_HOST_NICKS} is not readable — arm 7 has no independent side to compare against.`);
}
if (iconSizeNicks === null && iconSizeSource !== null) {
    failures.push(`${GTK_HOST_NICKS} declares no GtkIconSizeNick — the table below would be held against nothing.`);
}
if (iconSizeSource !== null && iconSizeNicks !== null) {
    const order = readStringArray(iconSizeSource, 'GTK_ICON_SIZE_NICKS');
    const pixels = readRecordLiteral(iconSizeSource, 'GTK_ICON_SIZE_PIXELS');
    if (order === null || pixels === null) {
        failures.push(
            `${NS_GTK_ICON_SIZE}: ${[
                ['GTK_ICON_SIZE_NICKS', order],
                ['GTK_ICON_SIZE_PIXELS', pixels],
            ]
                .filter(([, read]) => read === null)
                .map(([name]) => name)
                .join(', ')} could not be read as a flat declaration. A reader that cannot read one has to ` +
                'say so; silence here is a clean bill for a table nothing looked at.',
        );
    } else {
        if (order.join(' ') !== iconSizeNicks.join(' ')) {
            failures.push(
                `GTK_ICON_SIZE_NICKS is [${order.join(', ')}] where GtkIconSizeNick in ${GTK_HOST_NICKS} is ` +
                    `[${iconSizeNicks.join(', ')}]. ORDER is part of the comparison: no member of this enum is ` +
                    'an alias, so the positions are the GIR constants and a member in the wrong place renames two.',
            );
        }
        for (const nick of order) {
            const size = pixels.get(nick);
            if (size === undefined) {
                failures.push(
                    `Gtk.IconSize '${nick}' has no entry in GTK_ICON_SIZE_PIXELS. Every member resolves to a ` +
                        'size here — a missing one would fall through to `undefined` and size an image to NaN, ' +
                        'which is the silent shape #1584 was.',
                );
                continue;
            }
            if (!/^\d+$/.test(size) || Number(size) <= 0) {
                failures.push(`GTK_ICON_SIZE_PIXELS['${nick}'] is ${size}, which is not a positive pixel count.`);
            }
        }
        for (const [nick] of pixels) {
            if (!order.includes(nick)) {
                failures.push(`GTK_ICON_SIZE_PIXELS names '${nick}', which is not a Gtk.IconSize member.`);
            }
        }
        // `GTK_ICON_SIZE` derives its constants from the POSITIONS above, which is only
        // legitimate for an enum with no alias. That premise is exactly what `Gtk.Align`
        // fails, so it is checked rather than asserted — against the committed,
        // typelib-read table, the second oracle arm 5 says it does not have.
        let enumValues = null;
        try {
            enumValues = readEnumValues(readFileSync(join(ROOT, GTK_HOST_ENUM_VALUES), 'utf8'), 'GtkIconSize');
        } catch {
            failures.push(`${GTK_HOST_ENUM_VALUES} is not readable — the positions would be held against nothing.`);
        }
        if (enumValues !== null && enumValues.size === 0) {
            failures.push(`${GTK_HOST_ENUM_VALUES} declares no GtkIconSize value — the same silence, one file over.`);
        }
        if (enumValues !== null && enumValues.size > 0) {
            for (const [index, nick] of order.entries()) {
                const value = enumValues.get(nick);
                if (value === undefined) {
                    failures.push(`Gtk.IconSize '${nick}' has no value in ${GTK_HOST_ENUM_VALUES}.`);
                } else if (value !== index) {
                    failures.push(
                        `Gtk.IconSize '${nick}' sits at position ${index} but the typelib registers it as ` +
                            `${value}. GTK_ICON_SIZE derives its constants from the POSITIONS, which is only ` +
                            'right for an enum with no alias — Gtk.Align is the member-shifting counter-example ' +
                            'and this is the check that keeps the premise from being an assumption.',
                    );
                }
            }
            if (enumValues.size !== order.length) {
                failures.push(
                    `${GTK_HOST_ENUM_VALUES} declares ${enumValues.size} Gtk.IconSize member(s) where ` +
                        `GTK_ICON_SIZE_NICKS has ${order.length}. A member the port does not know is one no ` +
                        'setter can take.',
                );
            }
        }
        notes.push(
            `${order.length} Gtk.IconSize member(s) held against GtkIconSizeNick in order and against the ` +
                'typelib-read values in generated/enum-values.mts, each with a pixel size; the pixel sizes are ' +
                'the one GIR fact no in-repo oracle can check and are pinned by icon-size.spec.ts',
        );
    }
}

// ---------------------------------------------------------------------------
// 8. the enum lists of the pass-through containers, position for typelib constant
// ---------------------------------------------------------------------------

/**
 * `transition-type.ts`, `scrolled-window-policy.ts`, `window-state.ts`, `list-box-state.ts`, `gtk-enums.ts` and
 * `adw-enums.ts` (which also derive the `Gtk.*` / `Adw.*` value tables from them) take a GIR enum as a nick list whose
 * POSITION is the constant a GJS snippet writes (`Gtk.PolicyType.NEVER` is 2), so a number
 * resolves by index. That is legitimate only for an enum with no alias; the typelib-read
 * table is what says so, the same premise arm 7 checks for `Gtk.IconSize`.
 */
const CORE_GTK_ENUMS = CORE_GTK_ENUMS_PATH;
const CORE_ADW_ENUMS = 'packages/web/adwaita-core/src/adw-enums.ts';
const ENUM_LISTS = [
    {
        file: `${NS_WIDGETS_DIR}/transition-type.ts`,
        array: 'GTK_REVEALER_TRANSITIONS',
        gtype: 'GtkRevealerTransitionType',
    },
    { file: CORE_GTK_ENUMS, array: 'GTK_STACK_TRANSITIONS', gtype: 'GtkStackTransitionType' },
    { file: CORE_GTK_ENUMS, array: 'GTK_POLICY_TYPES', gtype: 'GtkPolicyType' },
    {
        file: `${NS_WIDGETS_DIR}/window-state.ts`,
        array: 'ADW_DIALOG_PRESENTATION_MODES',
        gtype: 'AdwDialogPresentationMode',
    },
    { file: CORE_GTK_ENUMS, array: 'GTK_SELECTION_MODES', gtype: 'GtkSelectionMode' },
    { file: CORE_GTK_ENUMS, array: 'GTK_DIRECTION_TYPES', gtype: 'GtkDirectionType' },
    { file: CORE_GTK_ENUMS, array: 'GTK_ACCESSIBLE_ROLES', gtype: 'GtkAccessibleRole' },
    { file: CORE_GTK_ENUMS, array: 'GTK_ORIENTATIONS', gtype: 'GtkOrientation' },
    { file: CORE_GTK_ENUMS, array: 'GTK_WRAP_MODES', gtype: 'GtkWrapMode' },
    {
        file: CORE_GTK_ENUMS,
        array: 'LABEL_NATURAL_WRAP_MODES',
        gtype: 'GtkNaturalWrapMode',
    },
    { file: CORE_GTK_ENUMS, array: 'GTK_CONTENT_FITS', gtype: 'GtkContentFit' },
    { file: CORE_GTK_ENUMS, array: 'GTK_SIZE_GROUP_MODES', gtype: 'GtkSizeGroupMode' },
    { file: CORE_GTK_ENUMS, array: 'GTK_PROPAGATION_PHASES', gtype: 'GtkPropagationPhase' },
    { file: CORE_GTK_ENUMS, array: 'GTK_ACCESSIBLE_PROPERTIES', gtype: 'GtkAccessibleProperty' },
    { file: CORE_ADW_ENUMS, array: 'ADW_JUSTIFY_MODES', gtype: 'AdwJustifyMode' },
    { file: CORE_GTK_ENUMS, array: 'GTK_INPUT_PURPOSES', gtype: 'GtkInputPurpose' },
    { file: 'packages/web/adwaita-core/src/label.ts', array: 'LABEL_JUSTIFICATIONS', gtype: 'GtkJustification' },
    { file: CORE_ADW_ENUMS, array: 'ADW_RESPONSE_APPEARANCES', gtype: 'AdwResponseAppearance' },
];
let enumListMembers = 0;
let allEnumValues = null;
try {
    allEnumValues = readFileSync(join(ROOT, GTK_HOST_ENUM_VALUES), 'utf8');
} catch {
    failures.push(`${GTK_HOST_ENUM_VALUES} is not readable — arm 8 has nothing to hold the enum lists against.`);
}
for (const { file, array, gtype } of ENUM_LISTS) {
    if (allEnumValues === null) break;
    let list = null;
    try {
        list = readStringArray(readFileSync(join(ROOT, file), 'utf8'), array);
    } catch {
        failures.push(`${file} is not readable — ${array} would be held by nothing.`);
        continue;
    }
    const values = readEnumValues(allEnumValues, gtype);
    if (list === null || list.length === 0 || values.size === 0) {
        failures.push(
            `${file}: ${array} (or ${gtype} in ${GTK_HOST_ENUM_VALUES}) could not be read — a clean bill for nothing.`,
        );
        continue;
    }
    if (values.size !== list.length) {
        failures.push(
            `${array} has ${list.length} member(s) where ${gtype} in ${GTK_HOST_ENUM_VALUES} has ${values.size}.`,
        );
    }
    for (const [index, nick] of list.entries()) {
        if (values.get(nick) !== index) {
            failures.push(
                `${array} puts '${nick}' at position ${index} but the typelib registers ${gtype}.${nick} as ` +
                    `${values.get(nick)}. A number from a GJS snippet resolves by position here.`,
            );
        }
    }
    enumListMembers += list.length;
}
notes.push(`${enumListMembers} GIR enum member(s) of ${ENUM_LISTS.length} lists held position for typelib constant`);

for (const note of notes) console.log(`check-nativescript-xml-doors: ${note}`);

if (failures.length > 0) {
    console.error(`\ncheck-nativescript-xml-doors: ${failures.length} problem(s):\n`);
    for (const line of failures) console.error(`  ${line}`);
    process.exit(1);
}

console.log(
    `check-nativescript-xml-doors: OK — ${elements.size} element(s), ` +
        `${Object.keys(STRING_TOLERANT).length} string-tolerant normalizer(s) and ` +
        `${Object.keys(JSON_DOORS).length} JSON door(s) verified.`,
);
