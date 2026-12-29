#!/usr/bin/env node
// ONE widget vocabulary across the surfaces that claim to share it — and the check proves
// itself on broken input before it looks at the repository.
//
// WHAT ADR 0027 § 9 PROMISED, and what was missing
//
// One vocabulary across native GTK, Blueprint/XML, TSX/JSX, Vue templates and the web
// pillar's `adw-*` elements is an explicit goal. ADR 0028 § 6 named the mechanism — a
// data-only vocabulary export plus "a cross-dialect NAME-AGREEMENT check against
// adwaita-web's custom elements, an independent source, which is the part that can
// actually go red" — and `status/open-todos/README.md` carried it as the missing piece, cheap
// once the generator existed. The generator exists. This is that check.
//
// THE THREE PARTS, and which of them can find a surprise
//
//  1. THE THREE DIALECTS. `jsx-runtime.ts`, `react-jsx-runtime.ts` and
//     `vue-components.ts` are mapped types over the GENERATED maps, so asking whether
//     they name the same widgets is, today, asking whether a mapped type agrees with its
//     own source: it does, by construction. Checking that would be the green-without-
//     measuring class this repository pays most for. So this half asserts the two things
//     that are NOT structural:
//
//       a) the four generated maps agree with the RUNTIME table and with the test-only
//          surface data — four separately emitted artifacts, three files, one generator
//          run. A tag in `WidgetPropsByTag` with no row in `generated/widgets.ts` is a
//          tag JSX accepts and `createElement` refuses, and nothing else notices;
//       b) each dialect module still DERIVES its element list from those maps. The day
//          one of them grows a list of its own, the mapped-type argument stops holding —
//          and that is exactly the hand-maintained per-framework table ADR 0027 § 7
//          exists to prevent. `src/adapters/` already has that guard
//          (`check-adapter-import-direction.mjs`); the dialect modules at `src/` did not.
//
//  2. THE WEB ELEMENTS. `packages/web/adwaita-web` registers its `adw-*` custom elements
//     from its own source, with no reference to the GIR, the descriptor table or any
//     generated file. Two independent sources, so this half can carry a surprise. Every
//     element whose spelling is not a GTK tag has to be declared — as naming the same
//     widget under a different spelling, or as deliberately web-only — and either way
//     WITH A REASON.
//
//     AND THE SAME ELEMENTS AGAIN AS A NAMESPACE. ADR 0034 clause 2 wants the vocabulary
//     reachable as `Adw.ActionRow` / `Gtk.Entry`, not only as `AdwActionRow`; the members
//     are derived from the registered elements and the table above (an element's own tag
//     puts it in `Adw`, a declared `gtk-*` alias puts it in `Gtk`, a `webOnly` declaration
//     gives it no member and says why) and held in both directions.
//
//     No count is written in this header any more. The one that used to be here ("65
//     elements against 164 GTK tags, 43 sharing a spelling exactly") was already wrong
//     when ADR 0034 cited this line: the generated table grew to 168 the same week and
//     the prose did not follow. Every number is DERIVED and printed by the summary at
//     the bottom of this file, which is the only place that cannot drift.
//
//  3. THE NATIVESCRIPT WIDGETS. `packages/nativescript-bridge/adwaita` names widgets
//     too — one exported class per `<library>-<name>.ts` file — and appeared in this
//     check nowhere, which is how four GTK widgets came to wear an `Adw` prefix there
//     unnoticed: `AdwButton`, `AdwDropDown`, `AdwEntry` and `AdwMenuButton`, none of
//     which libadwaita subclasses. The surface carrying the defect sat outside the world
//     of the check that would have found it, so no gate could have failed. ADR 0034 § 5
//     widens the check to every widget surface for exactly that reason, and this is the
//     NativeScript half of it. Those four have since converged — the ledger gave the
//     distance a number first, and the rename followed it.
//
//  4. THE PROPERTY LEDGER. One level below the names. `NS_PROPERTY_ALIGNMENT` holds every
//     settable property of a NativeScript widget that its GIR counterpart's props
//     interface has no key for — `GtkEntry.placeholder` against
//     `Gtk.Entry:placeholder-text` — and each one is a different SPELLING for the same
//     control (it should converge), a control whose counterpart name this port cannot
//     take (declared and left), or undecided, which is what fails. Collapsing those
//     into one bucket would leave a number nobody can act on.
//
//     The comparison target is `packages/framework/gtk-host/src/generated/props.ts`,
//     resolved through its `extends` chain. It is a second READER of our own source, not
//     a second source — that file imports `@girs/*`, and ADR 0034 says so in the section
//     the ledger's own header cites. Held to one surface, named in the summary.
//
//     AND THE SAME PROPERTIES AGAIN AT THE CALLER, which is where the ledger's reasoning
//     stops and a device starts. The ledger holds what the widget DECLARES; nothing held
//     what a caller WRITES. When `Gtk.Button`'s label converged from NativeScript's
//     inherited `text` to the GIR name `label`, sixteen `button.text = …` in twelve
//     NativeScript storybook stories kept compiling, kept running, and rendered empty
//     pills — found on an emulator, not by a gate. `callerWriteProblems` is that half:
//     every property a caller writes on a port widget is a member the class or its
//     `@nativescript/core` base chain declares, with no ledger, because a write to a name
//     the widget does not have is never a decision. It shares one corpus scan with
//     `callerProblems`, the clause-2 rule that reads the same files' import clauses.
//
//  5. ENROLMENT. Which surfaces exist is a per-package DECLARATION —
//     `gjsify.widgetVocabulary` — joined to the readers in `scripts/widget-surfaces.mjs`,
//     and a declared surface with no reader FAILS. Before that, this file knew about its
//     surfaces because they were named in it, and a list binds exactly what is on it: the
//     NativeScript port, the surface carrying the defect, sat outside the list for its
//     whole life. `manifest-conformance`'s `field-coverage` rule then refuses any
//     `gjsify.*` key no rule claims, so the declaration arrived with
//     `scripts/manifest-conformance/rules/widget-vocabulary.mjs` beside it — the same
//     mechanism, one level up.
//
//  6. THE METHOD LEDGER. The third axis, and the one no ledger and no gate touched:
//     the word "method" appeared in this file only inside prose reasons while the
//     gallery's NativeScript panes called 24 verbs the GJS panes never do (`setContent`,
//     `addRow`, `addTopBar`, …) and the GJS panes 34 the port had none of (`append`,
//     `add_css_class`, `add_top_bar`, …), three names shared between them. AND THE
//     SPELLING IS NOT FREE: GJS installs `add_top_bar` and nothing else — measured,
//     `Adw.ToolbarView.prototype.addTopBar` is undefined — so a method converges to the
//     snake_case name or does not converge. `NS_METHOD_ALIGNMENT` holds every public
//     method of a NativeScript widget that its GIR counterpart's chain has no method of
//     that exact spelling for, the three verdicts of the property ledger, and the count
//     of `gir` entries is the printed method distance.
//
//     The comparison target is `packages/framework/gtk-host/src/generated/methods.mts`,
//     read from the INSTALLED TYPELIB by `scripts/generate-widget-methods.mjs` — not
//     from `@girs/*`, whose `vocabulary` entry carries no method table (measured on the
//     published 4.6.0; the gap is in `status/open-todos/README.md`). That is a different kind
//     of side from `props.ts`, and the difference is stated below where it matters.
//
//  7. THE VALUE LEDGER. A clause-2 namespace carries the non-widget GObjects an author
//     CONSTRUCTS as well as its widgets (ADR 0034 § Amendment 19) — on GJS a menu is
//     `new Gio.Menu()`, and until the ports carried that name every such pane had to be
//     written twice. `Gio` is a namespace here for that reason and owns no widget at all.
//     Rule 5's "a member with no widget outlives the widget it named" would refuse every
//     one of them, so `CONSTRUCTIBLE_VALUES` in `scripts/value-types.mjs` names each
//     exempted member with the GIR type it is — and an exemption table is only worth
//     what holds it, so it is held from four sides against
//     `packages/framework/gtk-host/src/generated/value-types.mts`, written from the
//     INSTALLED TYPELIB by `scripts/generate-value-types.mjs`.
//
//     THE ARTIFACT IS THE POINT. The first version of this rule read `node_modules/@girs`
//     directly; this check runs in a job that performs no install, so it could only ever
//     fail — which it did, on every push. `generated/methods.mts` had already stated the
//     arrangement in its own header, and this is the third use of it.
//
// WHICH HALF CAN GO RED — INCLUDING THE PARTS ADDED LAST
//
// The § 1 argument above is that a rule comparing a mapped type with its own source is
// green by construction. Every rule added since has to answer the same question, so:
//
//   CAN go red, because two independent sources disagree. Both Adwaita surfaces spell
//   their widget names BY HAND — in `customElements.define('adw-…')` on the web and in
//   the `<library>-<name>.ts` filename plus its exported class on NativeScript — while the
//   widget table is emitted from the GIR by a generator that reads neither. A widget
//   with no GIR counterpart and no entry fails; an entry whose target stops being a GIR
//   type or a tag fails; an entry for a widget the surface no longer ships fails; an
//   entry for a widget whose spelling already matches fails as redundant. This is the
//   half that would have caught the four flattened GTK widgets, and the half that goes
//   red the first time either surface grows a widget under a name that is not its
//   GType's.
//
//   CAN go red, on the namespace half, for the third time in the same shape. The members
//   are hand-written in `adwaita-web`'s `namespace.ts`; the element set is the hand-written
//   `customElements.define(…)` calls, and the tag table that decides which namespace a
//   member belongs in is emitted from the GIR. A registered element with no member fails, a
//   member with no element fails, and a member bound to a class that is not that element's
//   fails. What it does NOT hold is identity — it compares identifiers, not constructors.
//
//   CAN go red, on the property half, for the same reason one level down. The setters are
//   hand-typed accessors in the port; `generated/props.ts` is emitted from the GIR by a
//   generator that reads none of them. A settable property that is neither a key nor
//   declared fails; a convergence target that stops being a key fails; an entry for a
//   property the widget no longer sets fails; an entry for a property that IS a key fails
//   as redundant. This half goes red the first time somebody adds an accessor under a
//   name GTK does not use — which is the event the 52 entries below all are.
//
//   CAN go red, on the method half, and against a side that is more independent than
//   the property half's. The methods are hand-typed declarations in the port;
//   `generated/methods.mts` is read from the typelib GJS itself loads, by a generator that
//   reads no port file. A public method that is neither a method of the counterpart's
//   chain nor declared fails; a convergence target that is not such a method fails; an
//   entry for a method the widget no longer declares fails; an entry for a method that
//   already spells one fails as redundant. And the failure SAYS when the snake_case twin
//   exists, because that is the one case where the fix is a rename and not a reason.
//
//   CAN go red, on enrolment, in BOTH directions, because the declarations live in
//   `package.json` files and the readers live in `scripts/widget-surfaces.mjs`. A package
//   that declares itself a widget surface with no reader fails; a reader whose package
//   stopped declaring fails; two references, or no renderer, fails.
//
//   CANNOT go red, said here rather than left to be assumed. The REASON rules — `why`
//   required on an alias, the minimum length, `#NNNN` on a `gap`, and the same three on
//   every property entry — hold a table in this file against a constant in this file. They can only fail on an edit to this file and
//   can never notice anything about the tree: they refuse a shortcut, they do not
//   measure. Worth having (an alias with no reason is indistinguishable from a decision
//   nobody made, which is the hole ADR 0034 § 1 closes) and NOT evidence about the
//   repository. The empty-corpus guards cannot fire against real data either: both
//   readers in `adwaita-elements.mjs` THROW on an empty scan, so those two rules exist
//   only to keep `alignmentProblems` from passing vacuously over a world some future
//   caller built by hand — which is what the self-test does.
//
//   CANNOT go red, second instance, and it is the one worth naming twice: the PROPERTY
//   counts are held against a file this repository generates from the same `.gir`
//   ts-for-gir reads. Agreement between them is evidence about two hand-typed
//   vocabularies and is NOT evidence about GTK. `AdwSpinner`'s empty writable surface is
//   a fact about `generated/props.ts`, which is a fact about the GIR — one source, read
//   twice.
//
//   CANNOT go red, third instance, and it is narrower than the second: the method table
//   is COMMITTED, so agreement with it is agreement with the host that generated it.
//   Whether that host's typelib still describes the GTK a reader has is held one package
//   over — gtk-host's `generated.spec.ts` asks the running GJS for every name — and this
//   job cannot ask, having no GJS. What this half proves is that two spellings agree; what
//   it cannot prove is that `add_prefix` on the port does what `adw_action_row_add_prefix`
//   does, and on that widget it does not (one slot where libadwaita keeps a box, declared
//   in place and in ADR 0034 § Amendment 15).
//
//   WHAT NO HALF PROVES: behaviour. `<gtk-check-button>` and NativeScript's `GtkEntry`
//   SHARE a spelling with the GTK tag and the GTK type, and `AdwSpinRow.min` is DECLARED
//   to be `adjustment`; nothing here asserts any of the three behaves like one. Sharing
//   the name is if anything the weaker of the two — a declaration at least says somebody
//   looked. The closing criterion stays ADR 0027 § 9's conformance vectors, and every
//   surface added to this file inherits that limit unchanged.
//
// WHY THE TABLE IS NOT gtkx's `omittedProps`
//
// ADR 0029 § 4 refuses to copy gtkx's 40 hand-typed omissions because they are "two
// parallel hand-maintained tables joined by a shared `string[]` with no consistency
// check". The two tables below are hand-written too; the difference is that every entry
// is held against two live sets in both directions. A target that stops being a tag or a
// GType fails. An entry for a widget that no longer exists fails. A widget the table does
// not mention fails. An entry for a widget whose spelling already matches fails as
// redundant. Neither table can rot quietly, which is the whole objection.
//
// SELF-TEST FIRST
//
// The rules are pure functions over plain data, and every one of them runs against a
// synthetic input that must FAIL before the real data is read. A check that cannot show
// its own red is asserting its own configuration.

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    adwaitaNativeScriptWidgets,
    CONSTRUCTIBLE_VALUES,
    namespaceBarrelMembers,
    reactNativeBarrelWidgets,
    rootValueExports,
    settablePropertiesOfClass,
    tagClass,
    vocabularyCallers,
    vocabularyCallerWrites,
    VOCABULARY_CALLER_DIRS,
} from './adwaita-elements.mjs';
import {
    extendsOf,
    publicMethodsOf,
    readNamespaceSpellings,
    readWidgets,
    widgetClassOf,
    writeSurfaces,
} from './nativescript-xml-doors.mjs';
import { METHODS_FILE, methodsOf, readMethodTable, snakeOf } from './widget-methods.mjs';
import { ENUM_VALUES_FILE, readNumberRecord, splitKey } from './enum-values.mjs';
import { readValueTypes, VALUE_TYPES_FILE } from './value-types.mjs';
// `stripComments`, so a rule about DECLARATIONS is not answered by prose: these files
// explain what they deliberately do not contain, and they name those things. A naive match
// reports the explanation as the violation — measured on the sibling check for the
// generated surface, whose first run failed on a word inside its own header.
import { stripComments } from '../packages/infra/manifest-conformance/lib/strip-comments.mjs';
import { WIDGET_SURFACE_READERS, declaredWidgetSurfaces, enrolmentProblems } from './widget-surfaces.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = join('packages', 'framework', 'gtk-host', 'src');
const PROPS = join(HOST, 'generated', 'props.ts');
const WIDGETS = join(HOST, 'generated', 'widgets.ts');
const SURFACE_DATA = join(HOST, 'generated', 'surface-data.mts');

/**
 * The dialect modules, and the generated map each one must keep deriving from.
 *
 * Not `src/adapters/` — those are held by `check-adapter-import-direction.mjs`, which
 * reads the same rule from the other side (no widget knowledge in an adapter). These three
 * are the TYPE surfaces, they live one directory up, and nothing looked at them.
 */
const DIALECTS = [
    { name: 'jsx/solid', file: join(HOST, 'jsx-runtime.ts'), needs: ['WidgetPropsByTag', 'WidgetClassByTag'] },
    { name: 'react', file: join(HOST, 'react-jsx-runtime.ts'), needs: ['WidgetPropsByTag', 'WidgetClassByTag'] },
    { name: 'vue', file: join(HOST, 'vue-components.ts'), needs: ['WidgetPropsByGType', 'WidgetPropsVueAliases'] },
];

/** Named in every failure that asks for an edit to one of the tables below. */
const TABLE_SOURCE = 'WEB_ELEMENT_ALIGNMENT in scripts/check-vocabulary-alignment.mjs';
const NS_TABLE_SOURCE = 'NS_WIDGET_ALIGNMENT in scripts/check-vocabulary-alignment.mjs';
const RN_TABLE_SOURCE = 'RN_WIDGET_ALIGNMENT in scripts/check-vocabulary-alignment.mjs';
const NS_PROPERTY_TABLE_SOURCE = 'NS_PROPERTY_ALIGNMENT in scripts/check-vocabulary-alignment.mjs';
const NS_METHOD_TABLE_SOURCE = 'NS_METHOD_ALIGNMENT in scripts/check-vocabulary-alignment.mjs';

/** Where each surface's clause-2 namespace lives. Named in every namespace failure. */
const NAMESPACE_SOURCE = 'the Adw/Gtk namespace barrels in packages/web/adwaita-web/src/namespace/';
const NS_NAMESPACE_SOURCE = 'the Adw/Gtk namespace barrels in packages/nativescript-bridge/adwaita/src/namespace/';

/**
 * The floor a declared divergence has to clear, borrowed rather than invented:
 * `check-storybook-widget-coverage.mjs` and `check-nativescript-theme-classes.mjs` both
 * buy an exemption with a sentence and both set it here. It refuses a blank; it judges
 * nothing, and it cannot — see the header on which rules can go red.
 */
const MIN_REASON = 40;

/**
 * The four kinds a NativeScript entry may be, and the one shape a `gap` may point at.
 *
 * Order is the order they are offered in a failure message, weakest last: `gap` is the
 * only kind that records no verdict, so it reads as the last resort it is.
 */
const NS_KINDS = ['gir', 'composes', 'own', 'gap'];
const GAP_ISSUE = /^#\d+$/;

/**
 * The three kinds a PROPERTY entry may be — the widget union minus `composes`.
 *
 * A composition is something a WIDGET can be (one class assembled from several GTypes);
 * a property is a name, so the same case — `AdwSpinRow.min`/`max`/`step` against one
 * `Gtk.Adjustment` — is several `gir` entries pointing at one key. Weakest last, as
 * above: `gap` records no verdict and reads as the last resort it is.
 */
const PROPERTY_KINDS = ['gir', 'own', 'gap'];

/** The three kinds a METHOD entry may be — the property union, for the property reason. */
const METHOD_KINDS = ['gir', 'own', 'gap'];

/**
 * Every element whose spelling is NOT a GTK tag, and what it is instead.
 *
 * `gtk` — the same widget under a different name, so the vocabularies agree on the THING
 * and differ on the spelling. `webOnly` — no GIR name for it to converge ON, with the
 * reason, because "web-only" without one is indistinguishable from an oversight.
 *
 * THE `gtk` HALF IS EMPTY, and that is the measurement ADR 0034 § Amendment 5 records:
 * the nine elements that held it — `<adw-entry>` for `GtkEntry`, `<adw-icon>` for
 * `GtkImage`, and seven more — were RENAMED to the tag of the library that owns their
 * GType, so they share a spelling and the rule below deletes their entries as redundant.
 * The kind stays because the rule reads it: the next element written under a name that is
 * not its GType's declares here or fails here, which is the whole of clause 3.
 *
 * `webOnly` NOW COVERS TWO SHAPES, and the second one arrived with that rename. The
 * original is "no GTK widget behind it at all" (`<adw-card>` is a style class,
 * `<adw-alert-response>` is a method call). The second is a widget that HAS a GType and
 * cannot carry its name, because a sibling element already does: `<adw-radio>` is a
 * `GtkCheckButton` with its group set, and `<gtk-check-button>` is the tag. Both are the
 * same verdict — there is no GIR name left for this element to converge on — which is why
 * they are one kind and not two, and each entry says which shape it is.
 *
 * The GObject-but-not-GtkWidget group is the interesting one: `AdwToggle`,
 * `AdwTabPage`, `AdwViewStackPage`, `AdwSidebarItem` and `AdwSidebarSection` are real
 * libadwaita types that descend from `GObject.Object` and not from `GtkWidget`, so they
 * have no tag in a table of concrete widgets — measured against the Adw-1 GIR. On the web
 * they must be elements, because a declarative child is the only way to write them in
 * HTML.
 */
const WEB_ELEMENT_ALIGNMENT = {
    // The grouped check button. Its plain sibling took the GIR name; this one cannot.
    'adw-radio': {
        webOnly:
            'GTK4 has no radio TYPE. A radio is a GtkCheckButton with its group property set — "The check button whose group this widget belongs to", generated/props.ts on GtkCheckButtonProps.group — and <gtk-check-button> now carries that GType under its GIR name. One tag cannot name two constructors, so this is the grouped convenience form with no GType of its own to be named after, the same shape as <adw-card>. The exclusivity the browser gets free from <input type=radio name> is RadioGroupState in adwaita-core (checks.ts:10-14).',
    },
    // A libadwaita GObject that is not a GtkWidget, so it has no tag here.
    'adw-sidebar-item': { webOnly: 'AdwSidebarItem descends from GObject.Object, not GtkWidget' },
    'adw-sidebar-section': { webOnly: 'AdwSidebarSection descends from GObject.Object, not GtkWidget' },
    // The two halves of a shortcuts dialog, and the same shape as the two above: both are
    // `G_DEFINE_FINAL_TYPE…G_TYPE_OBJECT` (adw-shortcuts-item.c:39,
    // adw-shortcuts-section.c:44 — the section implementing GtkBuildable and
    // Gio.ListModel), and a GObject has no row in a table of concrete widgets. A tag
    // anyway, because `AdwShortcutsDialog`'s only method is `add(section)` and its
    // GtkBuildable form is "add it as a child", which is the only route a document has.
    'adw-shortcuts-item': {
        webOnly:
            'AdwShortcutsItem descends from GObject.Object, not GtkWidget (adw-shortcuts-item.c:39); it is one row of a section, drawn by AdwShortcutsDialog',
    },
    'adw-shortcuts-section': {
        webOnly:
            'AdwShortcutsSection descends from GObject.Object, not GtkWidget (adw-shortcuts-section.c:44); it is a group of shortcut rows added with AdwShortcutsDialog.add()',
    },
    'adw-tab-page': { webOnly: 'AdwTabPage descends from GObject.Object, not GtkWidget' },
    // `adw-toggle` USED to be here, with the same reason. It left when the generated
    // table stopped meaning "concrete GtkWidget descendant" (ADR 0028 § Amendment,
    // 2026-08-28): `AdwToggle` still descends from GObject.Object, but it declares
    // both halves of a one-child slot and is therefore a placement carrier, so it now
    // has a GTK tag and the two surfaces share the spelling.
    //
    // The four entries around it did NOT follow, and the reason is narrower than
    // "none of them holds a child" — which is what this comment said first and is
    // false for three of them. MEASURED against Adw-1: `AdwTabPage` and
    // `AdwViewStackPage` both have a `child: Gtk.Widget` and a `get_child()`, and
    // `AdwSidebarItem` holds a widget in `suffix`. What they do not have is a
    // SETTABLE slot named `child`: those two `child` properties are construct-only,
    // and `suffix` is spelled differently. Only `AdwSidebarSection` holds no widget
    // at all. So the discriminator is `set_child`, and the rule is keyed on GTK's
    // naming convention rather than on the shape.
    'adw-view-stack-page': { webOnly: 'AdwViewStackPage descends from GObject.Object, not GtkWidget' },
    'gtk-stack-page': { webOnly: 'GtkStackPage descends from GObject.Object, not GtkWidget' },
    // Declarative children with no GObject of their own: on GTK these are method calls.
    'adw-alert-response': { webOnly: 'a declarative form of Adw.AlertDialog.add_response()' },
    'adw-bottom-sheet-bottom-bar': { webOnly: 'a slot wrapper; on GTK the slot is set_bottom_bar()' },
    'adw-bottom-sheet-content': { webOnly: 'a slot wrapper; on GTK the slot is set_content()' },
    'adw-bottom-sheet-sheet': { webOnly: 'a slot wrapper; on GTK the slot is set_sheet()' },
    'adw-view-switcher-page': { webOnly: 'a declarative page of the bundled switcher+stack; GTK keeps them apart' },
    // No widget behind them at all.
    'adw-card': { webOnly: 'the .adw-card style class as an element; GTK styles a container instead' },
    'adw-data-grid': { webOnly: 'a presentational aligned grid; the GTK counterpart is a plain Gtk.Grid' },
    'gtk-source-view': {
        webOnly:
            'GtkSourceView lives in the GtkSource namespace, outside the Gtk+Adw table; this element is its web port over @gjsify/gtksource-core (ADR 0094)',
    },
    'adw-source-view': {
        webOnly:
            'GtkSourceView lives in the GtkSource namespace, outside the Gtk+Adw table; its NativeScript counterpart is @gjsify/gtksource-nativescript, a package this gate does not read',
    },
};

/**
 * Every NativeScript widget whose `adw-<name>` spelling is NOT a GTK tag, and what it is.
 *
 * KEYED ON THE FILE SPELLING (`gtk-entry`, the class `GtkEntry` in `gtk-entry.ts`) rather
 * than on the class, so the key lives in the same namespace as the tag set it is held
 * against and the "already shares a spelling" comparison is a lookup rather than a second
 * transformation. The class name is what a consumer imports, so every failure prints both.
 *
 * A DISCRIMINATED union, following `check-storybook-widget-coverage.mjs` rather than one
 * free-text field, because telling these apart is the entire value of the ledger — two of
 * the four widgets with no tag under either spelling ARE a GTK widget under another name
 * or another assembly and should converge, and two genuinely have no counterpart. ADR 0034
 * § 1 fixes the four kinds:
 *
 *   { gir: '<GType>', why }        the same widget under another spelling. It should
 *                                  converge; the `why` says what it is and why it has not.
 *   { composes: ['<GType>', …], why }
 *                                  the same UI, assembled differently because the platform
 *                                  forces it. Converges in NAME, never in shape.
 *   { own: '<reason>' }            no counterpart type at all. Declared and left.
 *   { gap: '#NNNN' }               nobody has decided. Not a reason — a pointer.
 *
 * `gir` and `composes` name a GTYPE and are held against the runtime table's GType keys,
 * not against a tag: `adw-image-button` composes `GtkButton` and `GtkImage`, whose tags are
 * `gtk-button` and `gtk-image`, and deriving one spelling from the other would be this file
 * inventing a mapping instead of reading one.
 *
 * A `gir` ENTRY IS NOT ITSELF A RENAME. It records that the port ships the widget under
 * another spelling and says why; converging is a separate decision, taken per widget with
 * the cost written down (ADR 0034 § Amendment 6). Four of them were converged and their
 * entries are gone, because an entry for a widget that already shares the spelling fails
 * as redundant. What this table gives the ones that stay is a number.
 */
const NS_WIDGET_ALIGNMENT = {
    // FIVE GTK widgets used to wear an Adw prefix here — `AdwButton`, `AdwDropDown`,
    // `AdwEntry`, `AdwMenuButton` and, since 2026-09-05, `AdwIcon`. They are
    // `gtk-button.ts` … `gtk-image.ts` now, so they share a spelling and have no entry: an
    // entry for a converged widget fails as redundant, which is what keeps this table from
    // outliving the work it records.
    //
    // `AdwIcon` was the one held back, and what held it was the OTHER gate: the storybook
    // coverage check joins the two renderers on the bare name, so renaming one surface
    // alone split one widget into two one-renderer rows. The browser element had already
    // taken the GIR name (§ Amendment 5), so converging this one closed the pair instead of
    // splitting it — one row on both renderers, and the `sameWidgetAs` bridge retired with
    // the entry.
    // No tag under either spelling — and that is three different situations, read from
    // the files rather than inferred from the names.
    'adw-image-button': {
        composes: ['GtkButton', 'GtkImage'],
        why: 'Upstream .image-button is a style CLASS on button (refs/libadwaita/src/stylesheet/widgets/_buttons.scss:66, pin 42f647ff), not a type, so on GTK this is a Gtk.Button holding a Gtk.Image. The NativeScript Button is text-only and cannot host a child view, so the port builds a tappable GridLayout around a centred Image instead (adw-image-button.ts:6-8). ADR 0034 § 1 says it "converges in NAME, never in shape", and the name it would converge to — gtk-button — is TAKEN: this port also ships the plain button, which is now GtkButton in gtk-button.ts. One GIR name cannot name two constructors, the same collision Gtk.CheckButton met on the web surface, so the plain form holds the name and this one keeps its own. It converges in neither, which is a third outcome § 1 does not have a word for.',
    },
    'adw-slider-row': {
        own: 'libadwaita declares no AdwSliderRow: `grep -ric sliderrow refs/libadwaita | grep -v :0 | wc -l` is 0 at pin 42f647ff, against 5 files for the AdwSpinRow control string — an empty grep and a grep that searched nothing look identical, hence the control. It is a composite the port assembles, a title-and-live-value header over a Slider, as the NS counterpart of the GTK storybook Gtk.Scale range card (adw-slider-row.ts:3-6). Nothing to converge towards; declared and left.',
    },
    'adw-data-grid': {
        own: 'An original @gjsify widget rather than a port, and the file says so: "the grid itself is a @gjsify/adwaita-* widget, not a port" (adw-data-grid.ts:51). The GTK counterpart would be a hand-assembled plain Gtk.Grid, which is an assembly and not a type to name. adwaita-web declares its own copy web-only with the same verdict in the table above.',
    },
};

/**
 * The React Native surface's divergences — empty, and that is a measurement.
 *
 * Every widget `@gjsify/adwaita-react-native` ships already
 * shares a spelling with a GTK tag, so there is nothing to declare. The table exists
 * anyway because the rules below run over it: the first widget added there under a name
 * that is not its GType's fails HERE, on the day it is added, which is the state the
 * NativeScript port never had. Same four kinds as `NS_WIDGET_ALIGNMENT`, same reasons.
 */
const RN_WIDGET_ALIGNMENT = {};

/**
 * Every settable property of a NativeScript widget that its GIR counterpart's props
 * interface has no key for, and what it is instead.
 *
 * THE WIDGET NAMES ARE HELD; THE PROPERTY NAMES WERE NOT. `NS_WIDGET_ALIGNMENT` above
 * makes a widget spelling countable and prints the distance. One level down, the same
 * surface hand-types a property name per accessor, against a generated interface nobody
 * compared it with — which is how `GtkEntry.placeholder` sits beside
 * `GtkEntry:placeholder-text` with every gate green.
 *
 * KEYED `<widget-tag>.<property>`, so a key names one row of the comparison and can be
 * held in both directions: an entry for a widget the port no longer ships fails, an entry
 * for a property the widget no longer sets fails, and an entry for a property that IS a
 * key fails as redundant.
 *
 * THE COMPARISON TARGET is `packages/framework/gtk-host/src/generated/props.ts`, resolved
 * through its `extends` chain — in-repo, GIR-derived, no install. **It is a second READER
 * of our own source, not a second source**, and ADR 0034 § *How large is the gap against
 * `@girs`* says so outright: that file imports `@girs/adw-1` and six siblings, so
 * ts-for-gir's derivation is already inside the surface being compared against and both
 * derivations read the same `.gir`. Agreement here is evidence about two hand-typed
 * vocabularies, never proof about GTK.
 *
 * THREE KINDS, the widget ledger's minus one:
 *
 *   { gir: '<key>', why }   the counterpart expresses this control, under `<key>`. It
 *                           SHOULD converge; the `why` says what differs — spelling,
 *                           value type, or shape — and why it has not. The count of these
 *                           is the printed property distance.
 *   { own: '<reason>' }     the counterpart's writable surface offers this port no name it
 *                           can take. Five situations, and the reason says which: GTK has
 *                           no such concept; GTK expresses it as a method; GTK exposes it
 *                           read-only (this file compares against writable slots only);
 *                           GTK expresses it on a DIFFERENT type; or the key exists and
 *                           its NAME is owned by `@nativescript/core`, which is the
 *                           platform's divergence and not a decision this port took.
 *                           Declared and left.
 *   { gap: '#NNNN' }        nobody has decided. Not a reason — a pointer.
 *
 * NO `composes` KIND, and the reason is not that the case does not arise. It does:
 * `AdwSpinRow.min`/`max`/`step` are one `Gtk.Adjustment` on GTK. A composition of GTYPES
 * is what a WIDGET can be; a property is a name, so the same case is three `gir` entries
 * pointing at one key — the many-to-one the web table already carries with `adw-checkbox`
 * and `adw-radio` both aliasing `gtk-check-button`. Inventing a fourth kind for it would
 * be a second way to say what the table can already say.
 *
 * AN UNDECLARED DISAGREEMENT IS UNDECIDED, AND UNDECIDED FAILS. That is the whole
 * mechanism: `gap` is the tracked deferral, absence is not.
 *
 * WHEN A `gir` ENTRY IS SUPPOSED TO BECOME A RENAME, and when it is not. A first pass
 * converged part of this table; what is left is not a backlog with the same shape, and the
 * rule that separated them is worth stating because the next pass will meet it again:
 * **a name converges when the two sides hold the same KIND of value and differ
 * only in spelling** — a string, a number, a boolean, whatever representation each
 * platform gives it. `placeholder` → `placeholderText`, `selectedIndex` → `selected`,
 * every `icon` → `iconName` (an SVG source where GTK has a theme name, but a string
 * either way) went that way, and so did `disabled` → `sensitive`, which is a rename AND an
 * inversion and was done rather than deferred because a `disabled` sitting beside GTK's
 * `sensitive` is the false friend the whole exercise exists to remove.
 *
 * Everything that did NOT converge is a SHAPE difference wearing a name: the GIR key holds a
 * value the port has no type for — a widget, a page object, a class list, or a name where the
 * port holds an index. Taking those names would put a GTK word on a value that is not the GTK
 * thing — the flattening this ADR undoes, one level down. Some are additionally structural:
 * `AdwHeaderBar`'s two strings collapse into ONE key, and one name cannot be two.
 *
 * AND THE `gir` COLUMN IS NOW EMPTY, which is a verdict and not a milestone. The six that
 * were left — four `styleClasses` and the header bar's `title`/`subtitle` — were filed as
 * "should converge" while each one's own `why` already said the target could not be taken:
 * `cssClasses` is a live `Set<string>` `@nativescript/core`'s `ViewBase` owns and rebuilds
 * (measured fatal, and `ns-core.d.ts` now answers TS2611 to anyone who reaches for it), and
 * `titleWidget` holds a WIDGET where these hold a string that belongs to `Adw.WindowTitle`,
 * the child type the port does ship. A `gir` entry whose reason ends in "declared and left"
 * is an `own` entry filed in the wrong column, and the cost of leaving it there is that the
 * printed distance counts work nobody can do — so the number stops meaning what it says.
 * They are `own` now, with the same measurements. What would move them back is a change on
 * the PORT side, not a rename: `ViewBase` giving up the name, or the bar taking a widget.
 *
 * WHICH KEYS THOSE ARE IS NOT WRITTEN HERE, only which KINDS — the entries are below, and a
 * list of them up here is a second copy that drifts. It did: this paragraph went on naming
 * `menuModel`, `model` and `adjustment` after #1528, #1566 and #1570 had each retired the
 * entries behind one of them. It drifted because a shape difference is not permanent — ADRs
 * 0042, 0046 and 0047 gave the port a portable form for those three kinds, and every entry
 * naming one converged. That is the live question for what is left: not whether a shape
 * difference is hard, but whether the port can be given the shape.
 *
 * `adw-bottom-sheet.openState` was the one entry the rule did NOT explain — both sides held
 * a boolean, so the rule said converge, and what stopped it was a collision inside JS with
 * the class's own `open()` method. It CONVERGED: the two conveniences that caused the
 * collision (`open()`/`close()`) have no libadwaita counterpart —
 * `adw_bottom_sheet_set_open()` is the setter of the property itself — so they went and the
 * property took the GIR name. Kept in this header because the shape recurs: a collision
 * with a port-owned method is not a reason a name cannot converge, it is a question about
 * the method.
 *
 * HOW MANY ARE IN EACH OF THOSE GROUPS IS NOT WRITTEN HERE. The distance is printed by the
 * summary at the bottom of this file, and a hand-kept breakdown beside a printed total is
 * the second number — it drifted once already, into an eleven-plus-three that came to
 * fifteen against a table of fourteen.
 *
 * ONE SURFACE, DELIBERATELY. `@gjsify/adwaita-web`'s attribute vocabulary and
 * `@gjsify/adwaita-react-native`'s prop types are two further corpora and are NOT in this
 * table; the summary line names the surface it measured for that reason. A distance
 * printed without its surface would be the "measurement narrower than the claim" this
 * file's header already refuses elsewhere.
 */
const NS_PROPERTY_ALIGNMENT = {
    'adw-toolbar-view.systemInsets': {
        own: 'Android draws edge-to-edge, so the host must tell the toolbar view which system-bar edges it pays for. `Adw.ToolbarView` has no such key because GTK windows never sit under system bars; the property has no GIR counterpart to converge to.',
    },
    // ── The counterpart names the control; the port cannot take that name. ────────────
    // No longer the printed distance — see the header. The measurement is in each reason.
    'gtk-button.styleClasses': {
        own: "`GtkWidget:css-classes` is the slot and `cssClasses` is the name, but on this surface that name is TAKEN and taking it is fatal: `@nativescript/core`'s `ViewBase` declares `readonly cssClasses: Set<string>` (ui/core/view-base/index.d.ts:366), assigns it in its constructor (index.js:226), and `classNameProperty.valueChanged` clears and repopulates that Set on every `className` write (index.js:1140-1154). A subclass accessor SHADOWS the constructor's assignment, so the Set never exists and the first `className` write — the one in the widget's own constructor — dies on `cssClasses.has is not a function`; measured against 9.1.0-alpha.11 by running those two bodies verbatim. `styleClasses` is libadwaita's own word for the same thing and is free in the whole of `@nativescript/core`. Declared and left: the divergence is the PLATFORM's, and `ns-core.d.ts` now declares the member so `gjsify tsc` answers TS2611 to anyone who reaches for the convergent spelling again.",
    },
    'gtk-stack.styleClasses': {
        own: 'The same slot, the same collision as `gtk-button.styleClasses` above: `GtkWidget:css-classes` is the key and `cssClasses` is a name `ViewBase` owns as a live `Set<string>` the CSS engine rebuilds on every `className` write. A Blueprint `css-classes: [...]` or `styles [...]` on a stack reaches this door; the five GIR verbs sit beside it.',
    },
    'gtk-flow-box.styleClasses': {
        own: 'The same slot and the same collision as `gtk-stack.styleClasses` above: `GtkWidget:css-classes` is the key and `cssClasses` is a name `ViewBase` owns as a live `Set<string>`, so the port spells it `styleClasses`.',
    },
    'gtk-text-view.text': {
        own: "`Gtk.TextView` edits a `Gtk.TextBuffer` (`buffer`, tags, iters, marks) and has no `text` key; the platform's `TextView` edits a string, so the whole text is the port's stand-in for the buffer. Converging means modelling `Gtk.TextBuffer` as a constructible value (`get_text` / `set_text` / `changed`), which this widget does not do — recorded in ADR 0034 § Amendment 23.",
    },
    'gtk-label.styleClasses': {
        own: 'The same slot, the same collision, the third instance — libadwaita puts every label look in a style class (`.title-1`, `.dimmed`, `_labels.scss`), so a label that cannot carry one from markup carries none. `add_css_class` beside it is the GIR spelling, and it is the one the gallery snippets use; this is the XML attribute door, which cannot be a method.',
    },
    'gtk-image.styleClasses': {
        own: 'The same slot and the same collision as `gtk-label.styleClasses` above: `GtkWidget:css-classes` is the key and `cssClasses` is a name `ViewBase` owns as a live `Set<string>`, so the port spells it `styleClasses`.',
    },
    'adw-header-bar.styleClasses': {
        own: 'The same slot on the same surface, for the same reason as `gtk-button.styleClasses` above: `Adw.HeaderBar:css-classes` is the key, and `cssClasses` is a name `ViewBase` already owns as a live `Set<string>` that the CSS engine rebuilds on every `className` write.',
    },
    'adw-button-row.styleClasses': {
        own: 'The same slot on the same surface, for the same reason as `gtk-button.styleClasses` above: `Adw.ButtonRow:css-classes` is the key, and `cssClasses` is a name `ViewBase` already owns as a live `Set<string>` that the CSS engine rebuilds on every `className` write. A Blueprint `styles ["suggested-action"]` on a button row reaches this door.',
    },
    'adw-preferences-page.styleClasses': {
        own: 'The same slot on the same surface, for the same reason as `gtk-button.styleClasses` above: `Adw.PreferencesPage:css-classes` is the key, and `cssClasses` is a name `ViewBase` already owns as a live `Set<string>` that the CSS engine rebuilds on every `className` write. A Blueprint `css-classes: ["appearance-page"]` on a page reaches this door.',
    },
    'adw-preferences-group.styleClasses': {
        own: 'The same slot on the same surface, for the same reason as `gtk-button.styleClasses` above: `Adw.PreferencesGroup:css-classes` is the key, and `cssClasses` is a name `ViewBase` already owns as a live `Set<string>` that the CSS engine rebuilds on every `className` write. A Blueprint `css-classes: ["custom-color-group"]` on a group reaches this door.',
    },
    'adw-status-page.styleClasses': {
        own: 'The same slot on the same surface, for the same reason as `gtk-button.styleClasses` above: `Adw.StatusPage:css-classes` is the key, and `cssClasses` is a name `ViewBase` already owns as a live `Set<string>` that the CSS engine rebuilds on every `className` write. A Blueprint `styles ["compact"]` on a status page reaches this door.',
    },
    'gtk-menu-button.styleClasses': {
        own: 'The same slot on the same surface, for the same reason as `gtk-button.styleClasses` above: `Gtk.MenuButton:css-classes` is the key, and `cssClasses` is a name `ViewBase` already owns as a live `Set<string>` that the CSS engine rebuilds on every `className` write. A Blueprint `styles ["flat"]` on a menu button reaches this door.',
    },
    'adw-header-bar.title': {
        own: 'GTK puts no string on the header bar: `Adw.HeaderBar:title-widget` holds a widget, conventionally an `Adw.WindowTitle`, whose own `title` carries the text. The port forwards to exactly that default (adw-header-bar.ts:81-85), so the slot is `title-widget` and the string is the shortcut into it.',
    },
    'adw-header-bar.subtitle': {
        own: "The second half of the same slot: `Adw.WindowTitle:subtitle` inside the header bar's `title-widget`, which the port forwards to (adw-header-bar.ts:92-96). Two NativeScript names reaching one GIR key is the many-to-one the web table already carries for `adw-checkbox`/`adw-radio`.",
    },

    // ── The counterpart's writable surface has no key for it. Declared and left. ──────
    'gtk-menu-button.actions': {
        own: "`AdwMenuActions` is the portable stand-in for a `GActionGroup` (ADR 0042 § 2): the map a surface with no action group consults for a menu item's enabled and checked state, which `GMenuModel` does not carry — measured in gtkmenutrackeritem.c, where `sensitive` is the action's `enabled` (c:332) and `role`/`toggled` come from its STATE (c:336-346). GTK needs no counterpart property: a `GtkWidget` reaches its action group through the widget hierarchy (`gtk_widget_insert_action_group` on an ancestor, `gtk_widget_get_action_group`), so there is no GIR key to converge on. Declared and left.",
    },
    'adw-overlay-split-view.show_sidebar': {
        own: 'The GIR snake_case spelling of `showSidebar`, the key the counterpart already carries: the property accessor a `GObject` exposes next to `get_show_sidebar()` / `set_show_sidebar()`. A thin delegate, kept beside the camelCase name Learn6502 still writes; the spelling is a second door onto the same state, not a second property.',
    },
    'gtk-popover-menu.actions': {
        own: 'The same map as `GtkMenuButton.actions` above, on the standalone popover menu: a PopupMenu anchored at its parent reads the registry above the parent unless the application writes this map itself (ADR 0097 § 2).',
    },
    'gtk-popover-menu.parent': {
        own: 'GTK sets the parent with `gtk_widget_set_parent` on the popover, a widget-level method; this port keeps a value object, so the anchor view is a plain property beside `set_parent()` (ADR 0097 § 2).',
    },
    'adw-split-button.actions': {
        own: 'The same map as `GtkMenuButton.actions` above, on the widget whose dropdown half IS a `GtkMenuButton` — `adw_split_button_set_menu_model` passes straight through to one (adw-split-button.c:376-378). `Adw.SplitButton` declares no action-group property either, for the same reason: on GTK the group is INHERITED through the hierarchy, never assigned per widget (ADR 0042 § 2). Declared and left.',
    },
    'adw-about-dialog.open': {
        own: 'GTK presents and dismisses a dialog with METHODS — `adw_dialog_present()` / `adw_dialog_close()` — and AdwAboutDialogProps carries no `open`. The port keeps both methods and adds this boolean on top of them (adw-about-dialog.ts:222-226) because an XML builder assigns attributes and calls nothing.',
    },
    'adw-preferences-dialog.open': {
        own: 'The same method-versus-property split as `adw-about-dialog.open`: presentation is `adw_dialog_present()` on GTK, and AdwPreferencesDialogProps has no `open` key. The boolean exists so the dialog is reachable from an XML attribute (adw-preferences-dialog.ts:169-173).',
    },
    'adw-button-content.hostButton': {
        own: 'On GTK the button ancestor is FOUND, not set: `adw_button_content_root()` walks up the widget tree, which is why AdwButtonContentProps has no such key. NativeScript gives a view no equivalent root hook, so the port takes an explicit back-reference and applies `image-text-button` through it (adw-button-content.ts:84-88).',
    },
    'adw-button-content.iconColor': {
        own: 'GTK recolours a symbolic icon through the stylesheet — the icon node inherits `color` — so no GIR type carries an icon-colour property at all. The port pre-colours the bitmap and therefore has to expose the colour (adw-button-content.ts:119-123); its own doc records that CSS cannot recolour it afterwards.',
    },
    'adw-button-row.startIconColor': {
        own: 'The same stylesheet-versus-bitmap split as `adw-button-content.iconColor`, and the port states it in place: "the icon bitmap is pre-coloured, so CSS cannot recolour it" (adw-button-row.ts:156). GTK has no icon-colour property to converge towards on any type.',
    },
    'gtk-image.iconColor': {
        own: 'No GIR type has an icon-colour property; on GTK a symbolic icon takes its colour from the CSS `color` of its node. The port pins a hex value into the rendered SVG so a context colour survives both schemes (gtk-image.ts:81-85).',
    },
    'adw-image-button.iconColor': {
        own: 'Same as the other three icon colours on this surface: a stylesheet concern on GTK, with no writable key on `Gtk.Image` or `Gtk.Button` to name. The port pins it because the SVG is rendered rather than themed (adw-image-button.ts:105-109).',
    },
    'adw-status-page.iconColor': {
        own: 'The fourth instance of the same fact, on `Adw.StatusPage`: GTK colours the symbolic through CSS, AdwStatusPageProps has no icon-colour key, and the port has to expose the value it bakes into the SVG (adw-status-page.ts:137-141).',
    },
    'adw-carousel.position': {
        own: '`Adw.Carousel:position` exists in the GIR and is READ-ONLY, so it is not a writable slot and not a key here — generated/props.ts emits writable properties only. GTK moves the carousel with `adw_carousel_scroll_to()`, a method; the port drives its own scroll offsets and therefore sets the number (adw-carousel.ts:246-258).',
    },
    'adw-carousel.n-pages': {
        own: "`Adw.Carousel:n-pages` is readable and not writable upstream, so generated/props.ts emits no key for it under any spelling — the same read-only-counterpart shape as `adw-carousel.position` above. Route D's seam has no read-only flag, so this port spells it BY DERIVATION, as `adw-entry-row.text-length` does: the declared property's `normalize` ignores whatever was written and returns `CarouselState`'s own page count, so a write settles to the value already held and is dropped as an equal write (adw-carousel.ts, the `n-pages` block). GTK refuses the write, this port absorbs it.",
    },
    'adw-carousel.nPages': {
        own: 'The camel spelling of the derived property above, installed by the same seam for the same declaration: `Adw.Carousel:n-pages` is read-only upstream, AdwCarouselProps therefore has no key under either name, and the value is read off `CarouselState` on every write instead of stored.',
    },
    'adw-carousel.pageWidth': {
        own: 'GTK sizes carousel pages from the allocation, so there is no page-width property on `Adw.Carousel` to converge towards. The port needs an explicit DIP number because its scroll arithmetic is its own — "Set this to the carousel\'s on-screen width so `scrollToPage` lands cleanly" (adw-carousel.ts:285-289).',
    },
    'adw-breakpoint-bin.current-breakpoint': {
        own: "`Adw.BreakpointBin:current-breakpoint` is READ-ONLY in the GIR (`G_PARAM_READABLE`), so generated/props.ts, which emits writable properties only, has no key for it. It appears on this side because the property is DECLARED at the seam (ADR 0122 § 4) and every declared name is reachable; the declaration refuses a write in `normalize`, resolving to the breakpoint the tree builder last reported through `_applyBreakpoint`. The port keeps GTK's spelling, and GTK's read-only-ness with it.",
    },
    'adw-breakpoint-bin.currentBreakpoint': {
        own: 'The camelCase half of `adw-breakpoint-bin.current-breakpoint` above: the seam installs every declared property under both spellings, so both are reachable and both are refused the same way. One GObject key, two names, and no writable counterpart to converge towards.',
    },
    'adw-combo-row.selected-item': {
        own: "`Adw.ComboRow:selected-item` is READ-ONLY in the GIR — measured on libadwaita 1.9.4, where its pspec carries READABLE alone — so generated/props.ts, which emits writable properties only, has no key for it. It appears on this side because the property is DECLARED at the seam (ADR 0122 § 4) and every declared name is reachable; the declaration refuses a write in `normalize`, resolving to the state's own `selectedItem`. The port keeps GTK's spelling, and GTK's read-only-ness with it.",
    },
    'adw-combo-row.selectedItem': {
        own: 'The camelCase half of `adw-combo-row.selected-item` above: the seam installs every declared property under both spellings, so both are reachable and both are refused the same way. One GObject key, two names, and no writable counterpart to converge towards.',
    },
    'gtk-drop-down.selected-item': {
        own: '`Gtk.DropDown:selected-item` is READ-ONLY in the GIR, exactly as `Adw.ComboRow:selected-item` is above — the two classes carry the same three properties and this port declares them verbatim. generated/props.ts emits writable properties only, so there is no key here either.',
    },
    'gtk-drop-down.selectedItem': {
        own: 'The camelCase half of `gtk-drop-down.selected-item` above, installed by the same seam under the same rule.',
    },
    'adw-combo-row.selectedValue': {
        own: "GTK exposes the selected ITEM as `Adw.ComboRow:selected-item`, which is read-only and therefore not a writable key. The port returns the selected option's `value`, or `''` when out of range (adw-combo-row.ts:156-160) — a convenience over the index, with nothing settable on the GTK side to name it after.",
    },
    'gtk-drop-down.selectedValue': {
        own: 'The same read-only counterpart as `adw-combo-row.selectedValue`: `Gtk.DropDown:selected-item` is not writable, so GtkDropDownProps has no key for it. The port derives the string from its own options array (gtk-drop-down.ts:145-147).',
    },
    'adw-entry-row.text-length': {
        own: "`Adw.EntryRow:text-length` is readable and not writable upstream, so generated/props.ts emits no key for it under any spelling — the same read-only-counterpart shape as `adw-carousel.position` above. The difference is where the read-only-ness lives: route D's seam has no read-only flag, so this port spells it BY DERIVATION. The declared property's `normalize` ignores whatever was written and recomputes `entryTextLength(self.text)`, so a write settles to the value the row already holds and is dropped as an equal write (adw-entry-row.ts, the `text-length` block). Declared and left, with the asymmetry stated rather than hidden: GTK REFUSES the write, this port absorbs it. Both spellings appear because the seam installs every declared property under all three.",
    },
    'adw-entry-row.textLength': {
        own: 'The camel spelling of the derived property above, installed by the same seam for the same declaration: `Adw.EntryRow:text-length` is read-only upstream, AdwEntryRowProps therefore has no key under either name, and the value here is recomputed from the sibling `text` on every write instead of stored.',
    },
    'gtk-entry.text-length': {
        own: "The bare entry's half of `adw-entry-row.text-length` above, and for the same reason: `Gtk.Entry:text-length` carries `G_PARAM_READABLE` alone (measured — flags `225` against `1073742051` on its writable siblings), so generated/props.ts emits no key for it under any spelling. Route D's seam has no read-only flag either, so this port spells it BY DERIVATION too — `normalize` ignores the written value and recomputes `entryTextLength(self.text)`, which settles a write to the value already held and lets the equal-write rule drop it (gtk-entry.ts, the `text-length` block). Declared and left, with the asymmetry stated rather than hidden: GTK refuses the write, this port absorbs it.",
    },
    'gtk-entry.textLength': {
        own: 'The camel spelling of the derived property above, installed by the same seam for the same declaration: `Gtk.Entry:text-length` is read-only upstream, GtkEntryProps therefore has no key under either name, and the value here is recomputed from the sibling `text` on every write instead of stored.',
    },
    'gtk-drop-down.chooserTitle': {
        own: 'A declared SUBSTITUTION rather than a port: the file says so itself — "GTK\'s popover has no title, but a bare native sheet gives no clue what is being chosen" (gtk-drop-down.ts:163). There is no popover-title property anywhere in GtkDropDownProps to converge towards.',
    },
    'gtk-menu-button.menuTitle': {
        own: 'The sibling of `gtk-drop-down.chooserTitle` and the same substitution: a native action sheet needs a heading where a `Gtk.Popover` needs none, and `Gtk.MenuButton` has no title property (gtk-menu-button.ts:75-81).',
    },
    'adw-navigation-split-view.sidebarTag': {
        own: "`tag` is a property of `Adw.NavigationPage`, the CHILD, not of the split view — AdwNavigationSplitViewProps holds `sidebar` (a page) and no tag. The port ships no navigation-page type, so it flattens the child's tag onto the parent (adw-navigation-split-view.ts:169-173).",
    },
    'adw-navigation-split-view.contentTag': {
        own: 'The content half of the same flattening: `Adw.NavigationPage:tag` lives on the page GTK puts in `content`, and the port has no page type to put it on (adw-navigation-split-view.ts:178-182).',
    },
    'adw-password-entry-row.revealed': {
        own: 'AdwPasswordEntryRowProps is EMPTY in generated/props.ts — the row adds no writable property of its own. Clear text is `Gtk.Text:visibility` on the inner text widget, a different type, which the port cites in place (adw-password-entry-row.ts:88-92).',
    },
    'adw-password-entry-row.peeking': {
        own: 'An explicitly legacy spelling of `revealed`, and the file says neither name is in the C: "The web port called it `revealed`, this one called it `peeking` … kept so existing NativeScript callers keep working while `revealed` is the shared name" (adw-password-entry-row.ts:101). The published alias is the reason it is declared rather than deleted.',
    },
    'adw-sidebar.items': {
        own: 'Items are ADDED on GTK — `adw_sidebar_append()` — and AdwSidebarProps carries no item list (its writable keys are `dropPreload`, `filter`, `menuModel`, `mode`, `placeholder`, `selected`). The port takes the labels as a flat array because its list view is index-driven (adw-sidebar.ts:165-169).',
    },
    'adw-sidebar.sections': {
        own: 'The same method-shaped construction one level up: sections are `Adw.SidebarSection` objects appended on GTK, with no writable key on the sidebar. `AdwSidebarSection` is also one of the types the web table declares web-only for descending from `GObject.Object` (adw-sidebar.ts:174-178).',
    },
    'adw-spinner.spinning': {
        own: 'MEASURED: AdwSpinnerProps is empty — `Adw.Spinner` declares no writable property at all and animates while it is mapped. `Gtk.Spinner:spinning` belongs to a different type, and this widget is not one. The port gates its own animation and must expose the gate (adw-spinner.ts:94-98).',
    },
    'adw-spinner.size': {
        own: 'GTK sizes a spinner with `width-request`/`height-request`, which are MINIMA; this is an exact box size floored at 16 and not capped (adw-spinner.ts:112-116). ADR 0034 measured that non-equivalence — "`View.width` is an *exact* size where GTK\'s `width-request` is a *minimum*" — so naming this `widthRequest` would claim an equivalence that was checked and refused.',
    },
    'adw-status-page.iconText': {
        own: 'A glyph fallback with no GIR counterpart: `Adw.StatusPage` takes `icon-name` or a `paintable`, never a text glyph. The port keeps it for callers that have no symbolic SVG and declares it mutually exclusive with `icon` (adw-status-page.ts:125-129).',
    },
    'adw-tab-view.autohide': {
        own: '`autohide` is `Adw.TabBar:autohide` — a property of the tab BAR, a separate GType the port merges into this widget, which the file cites at adw-tab-bar.c:142-164. AdwTabViewProps has no such key, so there is nothing on this counterpart to converge towards (adw-tab-view.ts:329-333).',
    },
    'adw-tab-view.views': {
        own: 'Pages are appended on GTK (`adw_tab_view_append()`, returning an `Adw.TabPage`), and `Adw.TabView:pages` is a read-only selection model, so neither is a writable key. The port takes the pages as a plain list because it has no tab-page type (adw-tab-view.ts:375-383).',
    },
    'adw-tab-view.tabs': {
        own: 'A second name for `views` on the same surface — "Alias of {@link views}, matching the widget\'s own vocabulary" (adw-tab-view.ts:388). It inherits `views`\' answer: there is no writable page-list key on `Adw.TabView` for either spelling to converge towards.',
    },
    'adw-toggle-group.options': {
        own: 'Toggles are `Adw.Toggle` objects added with `adw_toggle_group_add()`; AdwToggleGroupProps has no list key (`active`, `activeName`, `canShrink`, `homogeneous` are the writable ones). The port rebuilds the group from a label array instead (adw-toggle-group.ts:82-86).',
    },
    'gtk-window.focus_widget': {
        gir: 'focusWidget',
        why: '`Gtk.WindowCommon` (ADR 0098 Amendment 4) needs the GJS snake_case accessor `@girs/gtk-4.0` declares beside `focusWidget`; both read the same live focus, and writing it is `set_focus`.',
    },
};

/**
 * The reasons a FAMILY of method entries share, written once. Each names what the port
 * holds, what GTK holds, and where the difference lives.
 */
const TAB_PAGE_PROPERTY =
    'A property of `Adw.TabPage` — `title`, `icon`, `loading`, `needs-attention` — which is a GObject the port does not have; it keeps the page as a headless record (tab-view-state.ts) and sets the field through the view, keyed on the page id.';
const NAVIGATION_PAGE_PROPERTY =
    "A property of `Adw.NavigationPage` — `tag`, `title`, `can-pop` — the CHILD type the port ships no widget for; it flattens the page's properties onto the view, the same flattening the property ledger records for `adw-navigation-split-view.sidebarTag`.";
const VIEW_PAGE_VISIBLE =
    '`Adw.ViewStackPage:visible` on the page object of the stack this switcher wraps. The port bundles switcher and stack (adwaita-web declares the same bundling web-only) and keeps pages as headless records, so the flag is set through the switcher by name.';
const LIST_BUILT_PER_ITEM = (verb) =>
    `GTK builds this list with per-item ${verb} and has no method taking a collection; the port replaces the whole list from a plain array. Whether it grows the per-item verb is the open-todo entry "The list widgets GTK builds with a METHOD have no portable collection, and a model type is the wrong fix" (status/open-todos/README.md) — a curated ChildPolicy per widget, not a rename.`;
const SIDEBAR_PANE =
    'On GTK the pane is shown and hidden through a PROPERTY — `set_show_sidebar(bool)` on the overlay split view, `set_show_content(bool)` on the navigation one — which the port also has. This is the parameterless convenience the storybook drives from its back button (split-view-base.ts); no GIR method takes no argument.';
const PREFERENCES_SEARCH =
    "The preferences search is INTERNAL to `Adw.PreferencesDialog` (`search-enabled`, its own entry, a `GtkListBox` filter over every row); no type in the chain exposes the walk. The port's rows are plain views with no filter model, so each level exposes what it contributes (preferences-search.ts).";

/**
 * Every public method of a NativeScript widget that its GIR counterpart's chain has no
 * method of the same spelling for, and what it is instead.
 *
 * KEYED `<widget-tag>.<method>`, as the property ledger is, and read the same way in
 * both directions. THE PORT SIDE RESOLVES THE PORT'S OWN CHAIN one step further than the
 * property reader does: a method declared on an abstract base of this package
 * (`AdwSplitViewBase.set_content`) is measured on the row of every concrete widget that
 * extends it, because the counterpart differs per widget and the base has none. A method
 * a widget inherits from a port class that IS a widget is held on that widget's row and
 * not repeated — `adw-switch-row` does not list `adw-action-row`'s `add_prefix`.
 *
 * THE COMPARISON TARGET is `generated/methods.mts` — every instance method the installed
 * typelib declares on the counterpart and on everything the counterpart inherits from or
 * implements, PLUS the nine names GJS installs on every GObject beyond the typelib
 * (`connect`, `disconnect`, `emit`, …). Spelled as GJS installs them: snake_case.
 *
 * THE RULE THAT SPLITS A RENAME FROM AN ENTRY is the property ledger's, one level over:
 * a method converges when both sides take the same KIND of argument and differ only in
 * spelling. `addTopBar(view)` beside `add_top_bar(child)` is a rename and was renamed —
 * forty-odd of them were, in the change that introduced this table, so the entries left
 * are not a backlog with that shape.
 *
 * THE TWENTY `gir` ENTRIES ARE GONE AND THE COLUMN IS EMPTY. They were the ones the rule
 * said to defer: eighteen `Adw.TabView` page verbs taking the port's page-id STRING where
 * the GIR verb takes an `Adw.TabPage`, plus `scrollToPage` taking an index where
 * `adw_carousel_scroll_to` takes the page and `removePage` taking a name where
 * `adw_view_stack_remove` takes the child. The argument kind was the whole objection, and
 * the port already had the answer in `set_selected_page`, which takes EITHER spelling and
 * narrows: so each verb took the GIR name and the widening with it — `close_page(page)`
 * resolves an `AdwTabPage` down to the id its model keys on, `scroll_to(view)` through the
 * same `_idOf` its `remove` and `reorder` siblings already used, `remove(child)` through
 * the page list it already walks. The ordinal doors that survived are PRIVATE (the
 * carousel's `_scrollToIndex`, which its dots and its `position` setter call), because a
 * public ordinal beside a GIR verb is the false friend the exercise removes. What that
 * leaves is:
 *
 *   { gir: '<method>', why }  the counterpart has the method; the port's takes a different
 *                            KIND — a page id where GTK passes the `Adw.TabPage`, an index
 *                            where GTK passes the widget. It should converge, and the
 *                            `why` says what would have to change. The count of these is
 *                            the printed method distance, and it is zero: the kind stays
 *                            because the next verb added under a port spelling lands in it
 *                            on the day it is added, which is the whole point of a ledger
 *                            that can be empty.
 *   { own: '<reason>' }       the counterpart has no such method. The reason says which of
 *                            the shapes it is: a PROPERTY of a type the port flattens (the
 *                            page's `title`); an ACTION rather than a method
 *                            (`navigation.push`); a SIGNAL (`apply`); PRIVATE C API the
 *                            port has to expose (`set_show_indicator`); a collection where
 *                            GTK adds per item; or an override of a `@nativescript/core`
 *                            member the port cannot not have (`addChild`).
 *   { gap: '#NNNN' }          nobody has decided. Not a reason — a pointer.
 *
 * WHAT A NAME AGREEMENT DOES NOT SAY, stated because the same limit is recorded for
 * properties in `status/open-todos/README.md`: `add_prefix` agrees on this surface and holds ONE
 * widget where libadwaita holds a box, and `present()` on the alert dialog returns a
 * Promise where GJS returns nothing and hands the answer to `choose()`. Both are declared
 * in the widget file. And the host's `set` is in the agreeing set because GJS installs it
 * — `widget.set({ label })` — while NativeScript's `Observable.set(name, value)` is a
 * different contract under the same name; no port widget declares one, so it never
 * reaches this table, and the sentence is here so the next reader does not put it there.
 *
 * ONE SURFACE, DELIBERATELY, for the reason the property ledger gives.
 */
/**
 * `LayoutBase`'s three child doors, which a multi-child container overrides so every path a
 * child can arrive by (`append`, the XML builder, a direct NativeScript call) ends in one place.
 * The GIR verb is offered beside them in each class.
 */
const CHILD_DOOR_ADD =
    "`addChild` is `LayoutBase`'s, NativeScript's own entry point for a child — the XML builder calls it, and so does any NativeScript caller. The container overrides it so every path a child can arrive by ends in one place and the tracks, numbering or gaps are derived there; the GIR verb (`attach`, `append`) is offered beside it. A name the platform owns and the port cannot not have.";
const CHILD_DOOR_INSERT =
    "`insertChild` is `LayoutBase`'s positional sibling of `addChild`, and a child can arrive by it as well; the container overrides it for the same reason, so the derived tracks cannot be skipped. The GIR spelling (`prepend`, `insert`, `insert_child_after`) is offered beside it.";
const CHILD_DOOR_REMOVE =
    "`removeChild` is `LayoutBase`'s way out, and the GIR `remove` is offered beside it. The container overrides it so a removed child gives back what it was handed (a gap, a listener, a selection) and the tracks are re-derived.";

const CREATE_NATIVE_VIEW =
    "`View.createNativeView` is where NativeScript asks a widget for its platform view. GTK has no counterpart: a GtkWidget measures and allocates through its layout manager. The override answers with a view that lays its children out by GTK's rules where the platform's own cannot (box-view.ts, flex-view.ts, viewport-view.ts), and the platform's view elsewhere.";
const ON_LOADED =
    "`onLoaded` is NativeScript's view lifecycle hook, called once the native view is attached; GTK has no such method, and the port uses it to read what is only settled by then (a single-child container's alignment).";

const ON_UNLOADED =
    "`onUnloaded` is NativeScript's view lifecycle hook, called when the view leaves the visual tree; GTK has no such method, and the window uses it to stop watching the application's foreground state (`is-active`).";

const ON_UNLOADED_SINGLE_CHILD =
    "`onUnloaded` is NativeScript's view lifecycle hook, called when the view leaves the visual tree; GTK has no such method, and a single-child container uses it to drop the `widthChange` subscription it took on its own style in `onLoaded` — the one that tells it a clamp has settled a definite width on it.";

const NS_METHOD_ALIGNMENT = {
    // ── A property of a type the port flattens. ───────────────────────────────────────
    'adw-tab-view.setPageTitle': { own: TAB_PAGE_PROPERTY },
    'adw-tab-view.setPageIcon': { own: TAB_PAGE_PROPERTY },
    'adw-tab-view.setPageLoading': { own: TAB_PAGE_PROPERTY },
    'adw-tab-view.setPageNeedsAttention': { own: TAB_PAGE_PROPERTY },
    'adw-navigation-view.setPageTag': { own: NAVIGATION_PAGE_PROPERTY },
    'adw-navigation-view.setPageTitle': { own: NAVIGATION_PAGE_PROPERTY },
    'adw-navigation-view.setPageCanPop': { own: NAVIGATION_PAGE_PROPERTY },
    'adw-view-stack.setPageVisible': {
        own: '`visible` is `Adw.ViewStackPage:visible`, a property of the PAGE object `adw_view_stack_add` returns. The port keeps the page as a headless record keyed on its name (view-stack-state.ts) and has no page GObject to put a setter on, so the stack takes the name and the flag.',
    },
    'gtk-stack.setPageVisible': {
        own: '`visible` is `Gtk.StackPage:visible`, a property of the PAGE object `gtk_stack_get_page` returns. The port keeps the page as a headless record keyed on its name (view-stack-state.ts) and has no page GObject to put a setter on once a stack has adopted it, so the stack takes the name and the flag — the same answer as `adw-view-stack.setPageVisible` above.',
    },
    'adw-view-stack.pageIcons': {
        own: "libadwaita reads a page's `icon-name` off the `AdwViewStackPage` object a switcher holds. The port's page is a headless record whose icon the core normalises to a GTK NAME (an SVG document becomes `''`), so the stack keeps the SVG sources it was handed and offers them, in page order, to the bound switchers — the one thing the record cannot carry.",
    },
    'adw-view-switcher.setPageVisible': { own: VIEW_PAGE_VISIBLE },
    'adw-inline-view-switcher.setPageVisible': { own: VIEW_PAGE_VISIBLE },

    // ── A NativeScript lifecycle hook. ────────────────────────────────────────────────
    'gtk-button.onMeasure': {
        own: "`View.onMeasure` is NativeScript's measure pass, which GTK has no method for — a GtkWidget measures through the `measure` vfunc its class table carries, not through a public method a consumer calls. The override measures twice, so the button's single `star` cell is as big as the button itself and the content's centre alignment has something to centre in (widgets/star-cell.ts).",
    },
    'gtk-action-bar.createNativeView': { own: CREATE_NATIVE_VIEW },
    'gtk-box.createNativeView': { own: CREATE_NATIVE_VIEW },
    'gtk-entry.createNativeView': { own: CREATE_NATIVE_VIEW },
    'gtk-flow-box.createNativeView': { own: CREATE_NATIVE_VIEW },
    'adw-action-row.createNativeView': { own: CREATE_NATIVE_VIEW },
    'gtk-viewport.createNativeView': { own: CREATE_NATIVE_VIEW },
    'adw-wrap-box.createNativeView': { own: CREATE_NATIVE_VIEW },
    'adw-bin.onLoaded': { own: ON_LOADED },
    'adw-bin.onUnloaded': { own: ON_UNLOADED_SINGLE_CHILD },
    'adw-dialog.onLoaded': { own: ON_LOADED },
    'gtk-popover.close': {
        own: "A popover is closed with `gtk_popover_popdown()`, which this port keeps; `close()` is the name the window's Back handling calls on the topmost open overlay (`window-base.ts`), so a popover answers it the way a dialog does and the Back button dismisses it for free.",
    },
    'gtk-list-box-row.onLoaded': { own: ON_LOADED },
    'gtk-list-box-row.onUnloaded': { own: ON_UNLOADED_SINGLE_CHILD },
    'gtk-popover.onLoaded': { own: ON_LOADED },
    'gtk-popover.onUnloaded': { own: ON_UNLOADED_SINGLE_CHILD },
    'adw-dialog.onUnloaded': { own: ON_UNLOADED_SINGLE_CHILD },
    'gtk-overlay.onLoaded': { own: ON_LOADED },
    'gtk-overlay.onUnloaded': { own: ON_UNLOADED_SINGLE_CHILD },
    'gtk-window.onLoaded': { own: ON_LOADED },
    'gtk-window.onUnloaded': { own: ON_UNLOADED },
    'gtk-revealer.onLoaded': { own: ON_LOADED },
    'gtk-revealer.onUnloaded': { own: ON_UNLOADED_SINGLE_CHILD },
    'gtk-scrolled-window.onLoaded': { own: ON_LOADED },
    'gtk-scrolled-window.onUnloaded': { own: ON_UNLOADED_SINGLE_CHILD },

    // ── A collection where GTK adds per item. ─────────────────────────────────────────
    'adw-tab-view.setViews': { own: LIST_BUILT_PER_ITEM('adw_tab_view_append()') },
    'adw-view-switcher.setViews': { own: LIST_BUILT_PER_ITEM('adw_view_stack_add_titled()') },
    'adw-inline-view-switcher.setViews': { own: LIST_BUILT_PER_ITEM('adw_view_stack_add_titled()') },
    'adw-sidebar.setItems': { own: LIST_BUILT_PER_ITEM('adw_sidebar_append()') },
    'adw-sidebar.setSections': { own: LIST_BUILT_PER_ITEM('adw_sidebar_append()') },
    'adw-toggle-group.setToggles': { own: LIST_BUILT_PER_ITEM('adw_toggle_group_add()') },

    // ── An action, a signal, or an internal GTK does not expose as a method. ──────────
    'adw-navigation-split-view.push': {
        own: 'On GTK a split view is navigated by the `navigation.push` ACTION, activated from a widget inside it (adw-navigation-split-view.c, `navigation_push_cb`) — `Adw.NavigationSplitView` declares no push method. The port has no action group and exposes the transition as a method (adw-navigation-split-view.ts).',
    },
    'adw-navigation-split-view.pop': {
        own: "The `navigation.pop` ACTION's counterpart, for the reason `push` gives: `Adw.NavigationSplitView` declares no pop method, and the port exposes the transition because it has no action group to activate.",
    },
    'adw-navigation-split-view.showSidebarPane': { own: SIDEBAR_PANE },
    'adw-navigation-split-view.hideSidebarPane': { own: SIDEBAR_PANE },
    'adw-overlay-split-view.showSidebarPane': { own: SIDEBAR_PANE },
    'adw-overlay-split-view.hideSidebarPane': { own: SIDEBAR_PANE },
    'adw-navigation-view.canGoBack': {
        own: 'GTK answers this through the enabled state of its `navigation.pop` action and its own back button; there is no query method on `Adw.NavigationView`. The port exposes the answer because its host draws the back affordance (adw-navigation-view.ts).',
    },
    'adw-navigation-view.backButtonTooltip': {
        own: "`Adw.NavigationView` computes its back button's tooltip internally from the previous page's title (adw-navigation-view.c) and offers no method for it. The port has to hand the string to a host-drawn button.",
    },
    'adw-navigation-split-view.popFromShortcut': {
        own: 'Collapsed, libadwaita puts the two panes into a private `AdwNavigationView`, whose shortcut pops from the content to the sidebar. The port switches the panes itself, so the split view answers the header bar and the back key under the name `adw-navigation-view.popFromShortcut` has.',
    },
    'adw-navigation-split-view.get_previous_page': {
        own: 'The same private `AdwNavigationView`: its `get_previous_page` is what tells the header bar of the content that the sidebar lies behind it.',
    },
    'gtk-image.syncColor': {
        own: 'A GTK icon inherits `color` from its parent through CSS. Here it is a bitmap already drawn in its colour, so a row that changes its style classes tells the icons in it to draw again (image-style-classes.ts).',
    },
    'adw-navigation-view.popFromShortcut': {
        own: 'Alt+Left and the mouse back button are handled INSIDE `Adw.NavigationView` by a shortcut controller; no method. The port has no key events of its own and exposes the entry point for a host that receives them (adw-navigation-view.ts).',
    },
    'adw-navigation-view.popFromEscape': {
        own: 'Escape is `Adw.NavigationView:pop-on-escape`, handled internally by a shortcut controller. The port exposes the entry point for the same reason as `popFromShortcut`: it receives no key events itself.',
    },
    'adw-entry-row.apply': {
        own: "`apply` is a SIGNAL of `Adw.EntryRow`, not a method — a GJS caller writes `row.emit('apply')`. The port exposes the emitter as a method because its own apply button and its host both have to fire it (adw-entry-row.ts).",
    },
    'adw-entry-row.setShowIndicator': {
        own: "`adw_entry_row_set_show_indicator` is PRIVATE upstream (adw-entry-row-private.h) and therefore in no typelib. Public here because `AdwPasswordEntryRow` composes rather than reaching into a private header, as the method's own doc says.",
    },
    'adw-entry-row.setIndicatorIcon': {
        own: '`adw_entry_row_set_indicator_icon_name` is private upstream, in no typelib, for the same reason `setShowIndicator` is exposed here: the password row drives the indicator from outside.',
    },
    'adw-password-entry-row.togglePeek': {
        own: 'On GTK the peek toggle is an internal `GtkToggleButton` flipping the inner `Gtk.Text:visibility`; `Adw.PasswordEntryRow` declares no method at all. The port exposes the toggle because its own suffix button calls it (adw-password-entry-row.ts).',
    },
    'adw-password-entry-row.setCapsLockOn': {
        own: 'GDK reads the Caps Lock state off the keyboard for the warning icon; NativeScript exposes no keyboard modifier state, so the port has to be TOLD, and the method is that input (adw-password-entry-row.ts, COMPROMISE).',
    },
    'adw-bottom-sheet.applyBottomInset': {
        own: 'GTK has no window insets at all — a GNOME sheet reaches the window edge and nothing is drawn over it. On Android the sheet is the one widget always on the gesture area, in two shapes that need the inset in two different forms, so it is handed the reading and splits it itself (bottom-sheet-insets.ts).',
    },
    'adw-bottom-sheet.requestClose': {
        own: 'GTK gates dismissal with `Adw.BottomSheet:can-close` and the `close-attempt` signal, with no method. The port routes every dismissal affordance — scrim tap, drag, back — through one gate and exposes it so a host can add its own (adw-bottom-sheet.ts).',
    },
    'adw-bottom-sheet.requestOpen': {
        own: 'GTK opens a sheet from a click on its bottom bar and from a swipe off it, both inside private handlers, with no method. The port routes every open affordance through one gate and exposes it so a host with a gesture of its own can use the same verdict (adw-bottom-sheet.ts).',
    },
    'adw-carousel.navigate': {
        own: "GTK moves a carousel through its swipe tracker and the indicator widgets, both of which call `scroll_to`; there is no navigate method. The port's keyboard and back-navigation helper over the headless state (adw-carousel.ts).",
    },
    'adw-action-row.syncActivatableWidgetSensitivity': {
        own: "GTK binds `activatable-widget`'s `sensitive` into the row through a property binding. NativeScript has no property-change notification a plain `View` write goes through, so the port needs a call to re-read it (adw-action-row.ts).",
    },
    'adw-tab-view.isClosing': {
        own: 'The state between `close_page` and `close_page_finish` is internal to `Adw.TabView` and observable only through the `close-page` signal. The port exposes it because its own tab strip draws the pending close (adw-tab-view.ts).',
    },
    'adw-view-stack.selectNthPage': {
        own: "GJS writes `stack.set_visible_child(stack.get_pages().get_item(n).child)`; `Adw.ViewStack` has no method taking a position. The port's pages are a headless list keyed on name and index alike (view-stack-state.ts), so the index is one call.",
    },
    'adw-tab-view.selectNthPage': {
        own: "GJS writes `view.set_selected_page(view.get_nth_page(n))`; there is no single method. The port's pages are a headless list, so the index is the natural handle and the composition is one call.",
    },
    'adw-tab-view.selectFirstPage': {
        own: "`adw_tab_view_select_first_page` is PRIVATE upstream (adw-tab-view-private.h) — the typelib carries `select_next_page` and `select_previous_page` only. Public here for the port's keyboard handling.",
    },
    'adw-tab-view.selectLastPage': {
        own: '`adw_tab_view_select_last_page` is private upstream, in no typelib, for the same reason as `selectFirstPage`.',
    },
    'adw-tab-view.cycleNextPage': {
        own: "`adw_tab_view_select_next_page` returns FALSE at the last page and does not wrap. The wrapping variant is the port's own, for Ctrl+Tab-style cycling (adw-tab-view.ts); GTK has no method for it.",
    },
    'adw-tab-view.cyclePreviousPage': {
        own: "The wrapping counterpart of `cycleNextPage`, for the same reason: `select_previous_page` stops at the first page and the port's cycling helper does not.",
    },
    'adw-tab-view.detachPage': {
        own: '`adw_tab_view_transfer_page(page, other_view, position)` moves a page between two views in one call; the port detaches and hands the page record back to the caller instead, because it has no second view to address and no `Adw.TabPage` to move (adw-tab-view.ts).',
    },
    'adw-preferences-dialog.search': {
        own: PREFERENCES_SEARCH,
    },
    'adw-preferences-group.searchRows': { own: PREFERENCES_SEARCH },
    'adw-preferences-page.searchGroups': { own: PREFERENCES_SEARCH },
    'adw-view-switcher-bar.refresh': {
        own: "GTK rebuilds the bar from the stack's `pages` selection model, whose `items-changed` it subscribes to; no method. The port has no list model on the stack and needs a nudge after pages change (adw-view-switcher-bar.ts).",
    },
    'adw-alert-dialog.addResponses': {
        own: '`adw_alert_dialog_add_responses` is VARARGS in C, which introspection skips, so no GJS caller has a spelling of it to converge on; `add_response`, one at a time, is the introspectable verb and this port has it.',
    },
    'gtk-box.addChild': {
        own: "`addChild` is `LayoutBase`'s, NativeScript's own entry point for a child — the XML builder calls it, and so does any NativeScript caller. The box overrides it so that every path a child can arrive by ends in one place and the tracks are re-planned there (gtk-box.ts), which is the incident `adw-wrap-box.addChild` below records. `append` is the GIR verb, offered beside it.",
    },
    'gtk-box.insertChild': {
        own: CHILD_DOOR_INSERT,
    },
    'gtk-box.removeChild': {
        own: CHILD_DOOR_REMOVE,
    },
    'gtk-grid.addChild': {
        own: CHILD_DOOR_ADD,
    },
    'gtk-grid.insertChild': {
        own: CHILD_DOOR_INSERT,
    },
    'gtk-grid.removeChild': {
        own: CHILD_DOOR_REMOVE,
    },
    'gtk-flow-box.addChild': {
        own: CHILD_DOOR_ADD,
    },
    'gtk-flow-box.insertChild': {
        own: CHILD_DOOR_INSERT,
    },
    'gtk-flow-box.removeChild': {
        own: CHILD_DOOR_REMOVE,
    },
    'gtk-list-box.addChild': {
        own: CHILD_DOOR_ADD,
    },
    'gtk-list-box.insertChild': {
        own: CHILD_DOOR_INSERT,
    },
    'gtk-list-box.removeChild': {
        own: CHILD_DOOR_REMOVE,
    },
    'adw-wrap-box.addChild': {
        own: "`addChild` is `LayoutBase`'s, NativeScript's own entry point for a child — the builder calls it, and so does any NativeScript caller. The port overrides it so every path lands in the flex row (adw-wrap-box.ts) and offers `append`, the GIR verb, beside it. A name the platform owns and the port cannot not have.",
    },
};

/**
 * Which alignment table each declared RENDERER's widget names are held against.
 *
 * Keyed on the package name, so it joins to `WIDGET_SURFACE_READERS` and therefore to the
 * per-package declaration: a surface that enrols and gets a reader but no table would be
 * READ and never COMPARED, which is the same hole enrolment closes one level up wearing a
 * different hat. `alignmentProblems` fails on a declared renderer missing from here.
 *
 * `@gjsify/adwaita-web` is deliberately absent and is held by its own half above:
 * `WEB_ELEMENT_ALIGNMENT` predates the four-kind union and spells its kinds `gtk`/
 * `webOnly`. Converging the two tables is a rename of a declaration vocabulary and is a
 * separate decision — this file's rule is that nothing is renamed to make a check tidier.
 */
const RENDERER_TABLES = {
    '@gjsify/adwaita-nativescript': {
        table: NS_WIDGET_ALIGNMENT,
        source: NS_TABLE_SOURCE,
        // Clause 2 is held HERE for this surface: both its sides — the GIR tag table and
        // the ledger above — are in this file. A renderer without this key is one whose
        // namespace another check holds, or one that has not adopted the clause.
        namespaceSource: NS_NAMESPACE_SOURCE,
    },
    '@gjsify/adwaita-react-native': { table: RN_WIDGET_ALIGNMENT, source: RN_TABLE_SOURCE },
};

/** The surface the web half above holds, named once so the coverage rule can see it. */
const WEB_SURFACE = '@gjsify/adwaita-web';

/** The renderer the property, method and caller-write halves hold, named for the same reason. */
const NS_SURFACE = '@gjsify/adwaita-nativescript';

/**
 * Where each clause-2 surface LIVES, so a caller of it can be told from a file inside it.
 *
 * Keyed on the published package name because that is what a caller writes. The `src` is
 * what {@link rootValueExports} reads; the directory is what excludes the package's own
 * modules, where the classes still exist under the names clause 1 gives them.
 */
const NAMESPACE_PACKAGES = {
    [WEB_SURFACE]: { dir: 'packages/web/adwaita-web', src: 'packages/web/adwaita-web/src' },
    '@gjsify/adwaita-nativescript': {
        dir: 'packages/nativescript-bridge/adwaita',
        src: 'packages/nativescript-bridge/adwaita/src',
    },
};

// ------------------------------------------------------------------ readers

/** The body of `export interface <name> { … }`, or null. */
function interfaceBody(text, name) {
    const start = text.indexOf(`export interface ${name} {`);
    if (start < 0) return null;
    const open = text.indexOf('{', start);
    const close = text.indexOf('\n}', open);
    if (close < 0) return null;
    return text.slice(open + 1, close);
}

/** `'adw-box': AdwBoxProps;` and `AdwBox: AdwBoxProps;` alike -> Map(key, value). */
function readMembers(text, name) {
    const body = interfaceBody(text, name);
    if (body === null) return null;
    const out = new Map();
    for (const [, quoted, bare, value] of body.matchAll(/^\s*(?:'([^']+)'|([A-Za-z_$][\w$]*)):\s*([^;]+);/gm)) {
        out.set(quoted ?? bare, value.trim());
    }
    return out;
}

/**
 * Every `export interface <Name>Props … { … }` in the generated props file, as
 * `name → { bases, own }`.
 *
 * BRACE-MATCHED, not `indexOf('\n}')` like {@link interfaceBody} above, and the
 * difference is not stylistic: `export interface AdwSpinnerProps extends … {}` closes on
 * its own line, so the cheaper reader ran past it and swallowed the NEXT interface's
 * body. `AdwSpinner` then appeared to declare `Adw.SplitButton`'s nine properties, and
 * `AdwPasswordEntryRow` `Adw.PreferencesDialog`'s three. Both are widgets this file
 * compares against; the wrong key set makes a real divergence read as agreement, silently.
 * Measured on the real file while writing the property half — two of 198 interfaces.
 *
 * Comments are stripped first so a `{` inside a doc block cannot open a body.
 */
function readInterfaces(text) {
    const code = stripComments(text);
    /** @type {Map<string, {bases: string[], own: Set<string>}>} */
    const interfaces = new Map();
    const declaration = /^export interface (\w+)((?:[^{])*)\{/gm;
    let match;
    while ((match = declaration.exec(code)) !== null) {
        const open = declaration.lastIndex - 1;
        let depth = 0;
        let close = -1;
        for (let i = open; i < code.length; i++) {
            if (code[i] === '{') depth++;
            else if (code[i] === '}' && --depth === 0) {
                close = i;
                break;
            }
        }
        if (close < 0) break;
        const own = new Set();
        for (const [, quoted, bare] of code
            .slice(open + 1, close)
            .matchAll(/^\s*(?:'([^']+)'|([A-Za-z_$][\w$]*))\??:/gm)) {
            own.add(quoted ?? bare);
        }
        interfaces.set(match[1], {
            bases: [...match[2].matchAll(/\b(\w+Props)\b/g)].map(([, base]) => base),
            own,
        });
        declaration.lastIndex = close;
    }
    return interfaces;
}

/**
 * Every key an interface offers, its `extends` chain resolved.
 *
 * GIR's own inheritance is what the generated file mirrors, so `GtkEntryProps` alone
 * carries 37 of its 228 keys and `text`/`editable` come from `GtkEditableProps` four
 * levels away. Comparing against the OWN members only would report a widget's inherited
 * properties as divergences, which is a false red — the more expensive kind, because the
 * fix that makes it green is deleting the rule.
 *
 * Cycle-guarded: a `Props` chain is a DAG in the generated file today, and a guard that
 * only holds while that stays true is the kind of assumption this file writes down.
 */
function interfaceKeys(interfaces, name, seen = new Set()) {
    if (seen.has(name)) return new Set();
    seen.add(name);
    const record = interfaces.get(name);
    if (record === undefined) return new Set();
    const keys = new Set(record.own);
    for (const base of record.bases) for (const key of interfaceKeys(interfaces, base, seen)) keys.add(key);
    return keys;
}

/** `placeholderText` → `placeholder-text`: the second spelling the generated file emits. */
const kebab = (name) => name.replace(/[A-Z]/g, (upper) => `-${upper.toLowerCase()}`);

/** The runtime table: GType -> tag, from the emitted rows. */
function readRuntimeTable(text) {
    const out = new Map();
    for (const [, gtype, tag] of text.matchAll(/\{\s*gtype:\s*'([^']+)',\s*tag:\s*'([^']+)'/g)) out.set(gtype, tag);
    return out;
}

/** `export const TAGS … = { AdwBox: 'adw-box', … }` from the test-only surface data. */
function readTagsConst(text) {
    const start = text.indexOf('export const TAGS');
    if (start < 0) return null;
    const close = text.indexOf('\n}', start);
    if (close < 0) return null;
    const out = new Map();
    for (const [, gtype, tag] of text.slice(start, close).matchAll(/^\s*([A-Za-z_$][\w$]*):\s*'([^']+)',/gm)) {
        out.set(gtype, tag);
    }
    return out;
}

/**
 * Which generated maps a dialect module imports, and any widget name it spells itself.
 *
 * Both `import type { X }` and `import { type X }` count, and so does a plain value
 * import. They are the same import, and a reader that recognised only the first shape
 * made a REQUIRED job go red on a change that was correct — with a message saying the
 * module "no longer imports WidgetPropsByTag" while the import sat two lines above it.
 * A guard whose failure text is false is worse than no guard: it teaches the next
 * person to switch it off. Measured before the fix, on the real `jsx-runtime.ts`.
 */
function readDialect(source) {
    const code = stripComments(source);
    const imported = new Set();
    for (const [, names] of code.matchAll(
        /import\s+(?:type\s+)?\{([^}]+)\}\s*from\s*'\.\/generated\/props\.(?:js|ts|mjs|mts)'/g,
    )) {
        for (const name of names.split(',')) {
            // Trailing comma in a wrapped import list: `.split(',')` yields an empty tail.
            const bare = name.trim().replace(/^type\s+/, '');
            if (bare !== '') imported.add(bare);
        }
    }
    // A tag or GType literal in a dialect module is the start of a per-framework table.
    // Type ANNOTATIONS are not matched: every module writes `Gtk.Widget`, so a bare
    // `Gtk\.[A-Z]` would flag all three and be switched off within a day.
    const literals = [...code.matchAll(/'(?:gtk|adw)-[a-z0-9-]+'/g), ...code.matchAll(/'(?:Gtk|Adw)[A-Z]\w*'/g)].map(
        ([literal]) => literal,
    );
    return { imported, literals };
}

// ------------------------------------------------------------------ rules

/**
 * A declared divergence has to say WHY, in a sentence rather than a word.
 *
 * ONE helper for both tables and every kind, so an alias cannot be held to a weaker
 * standard than a `webOnly`. That asymmetry is what ADR 0034 § 1 found: the `gtk:` entries
 * carried no reason at all, so a divergence and a decision had the same shape in the data
 * and an alias satisfied the check permanently, silently, for as long as nobody read it.
 *
 * This rule can only fail on an edit to a table in this file — see the header on which
 * half can go red. It refuses a shortcut; it measures nothing.
 *
 * @param {string} subject what the failure is about, already phrased
 * @param {string|undefined} reason the field as written
 * @param {string} field how to spell the field in the fix
 * @param {string} source the table to edit
 * @returns {string[]}
 */
function reasonProblems(subject, reason, field, source) {
    const written = typeof reason === 'string' ? reason.trim() : '';
    if (written === '') {
        return [
            `${subject} with no reason. Add ${field} to ${source} saying what the widget IS and where ` +
                'that was read — a divergence with no reason is indistinguishable from a decision nobody made.',
        ];
    }
    if (written.length < MIN_REASON) {
        return [
            `${subject} with a ${written.length}-character reason, under the ${MIN_REASON}-character floor ` +
                `the sibling ledgers set: "${written}". Say what it is and cite where, in ${source}.`,
        ];
    }
    return [];
}

/**
 * One renderer surface's widget names, held against the GIR tag set in both directions.
 *
 * Lifted out of `alignmentProblems` when the React Native surface was enrolled, rather
 * than copied: the NativeScript block had already grown four rules the web block above it
 * does not have, and a third hand-written copy is how those sets drift apart. Every
 * failure names the CLASS, because that is what a consumer imports and what a `.mdx`
 * fence or an XML element spells.
 *
 * @param {{
 *   package: string, widgets: string[], table: Record<string, object>, tableSource: string,
 *   runtimeTags: Set<string>, runtimeGTypes: Set<string>,
 * }} surface
 * @returns {string[]}
 */
function rendererWidgetProblems(surface) {
    const { widgets, table, tableSource, runtimeTags, runtimeGTypes } = surface;
    const problems = [];
    const declared = new Set(Object.keys(table));
    // The keys are read back through `tagClass`, which assumes the library-prefix
    // rule the reader enforces. A key that does not follow it throws inside THAT module,
    // naming a file the author never edited — a failure attributed to the wrong place
    // teaches the next person to distrust the reader, so it is refused here by name.
    const wellFormed = /^(?:adw|gtk)-[a-z0-9]+(?:-[a-z0-9]+)*$/;
    const malformed = [...declared].filter((widget) => !wellFormed.test(widget));
    if (malformed.length > 0) {
        return [
            'the alignment table is keyed on the widget file spelling (adw-switch-row, gtk-entry), and ' +
                `${malformed.join(', ')} is not one — fix the key in ${tableSource}`,
        ];
    }
    for (const widget of widgets) {
        const klass = tagClass(widget);
        const entry = table[widget];
        if (runtimeTags.has(widget)) {
            if (entry) {
                problems.push(
                    `${klass} already shares its spelling with the GTK tag '${widget}', so its alignment ` +
                        `entry is redundant — delete it from ${tableSource} rather than leaving two answers`,
                );
            }
            continue;
        }
        if (!entry) {
            problems.push(
                `${klass} (${widget}) has no GTK tag of the same name and no alignment entry. Add one to ` +
                    `${tableSource}: 'gir' if it is the same widget under another spelling, 'composes' ` +
                    "if the platform forces a different assembly, 'own' if there is no counterpart type at " +
                    "all, or 'gap' with an issue number if nobody has decided yet.",
            );
            continue;
        }
        const kinds = NS_KINDS.filter((kind) => entry[kind] !== undefined);
        if (kinds.length !== 1) {
            problems.push(
                `${klass} has an alignment entry declaring ${kinds.length === 0 ? 'no kind at all' : kinds.join(' and ')} — ` +
                    `exactly one of ${NS_KINDS.map((kind) => `'${kind}'`).join(', ')} says what the widget is, ` +
                    'and two answers is none',
            );
            continue;
        }
        if (entry.gir !== undefined) {
            if (!runtimeGTypes.has(entry.gir)) {
                problems.push(`${klass} is declared to be '${entry.gir}', which is not a GType in the widget table`);
            } else {
                problems.push(
                    ...reasonProblems(`${klass} is declared to be '${entry.gir}'`, entry.why, "a 'why'", tableSource),
                );
            }
        } else if (entry.composes !== undefined) {
            const missing = entry.composes.filter((gtype) => !runtimeGTypes.has(gtype));
            if (entry.composes.length < 2) {
                problems.push(
                    `${klass} composes ${entry.composes.length} GType(s), and a composition is at least ` +
                        "two — one GType under another spelling is a 'gir' alias, which is the entry that " +
                        'says it should converge',
                );
            } else if (missing.length > 0) {
                problems.push(`${klass} composes ${missing.join(', ')}, not a GType in the widget table`);
            } else {
                problems.push(
                    ...reasonProblems(
                        `${klass} composes ${entry.composes.join(' + ')}`,
                        entry.why,
                        "a 'why'",
                        tableSource,
                    ),
                );
            }
        } else if (entry.own !== undefined) {
            problems.push(
                ...reasonProblems(
                    `${klass} is declared to have no GIR counterpart`,
                    entry.own,
                    "an 'own' reason",
                    tableSource,
                ),
            );
        } else if (!GAP_ISSUE.test(entry.gap)) {
            problems.push(
                `${klass} points its gap at '${entry.gap}', which is not an issue number. A gap is a ` +
                    'POINTER at tracked work and never a reason: the moment "it would be work" is allowed ' +
                    'to sit in a reason field, every gap can be spelled as one and nothing is recorded.',
            );
        }
    }
    const present = new Set(widgets);
    for (const widget of declared) {
        if (!present.has(widget)) {
            problems.push(
                `the alignment table declares ${tagClass(widget)}, which ` +
                    `${surface.package} no longer ships — drop the entry from ${tableSource}`,
            );
        }
    }
    return problems;
}

/** The tag prefixes that name a library, and the namespace object each one becomes. */
const NAMESPACE_PREFIXES = ['adw', 'gtk'];

/**
 * `gtk-check-button` → `{ namespace: 'Gtk', member: 'CheckButton' }`, or null.
 *
 * The prefix of a tag in the generated table IS the library that owns the GType — the
 * generator derives it from there — so clause 1 is a string split here rather than a
 * mapping this file would otherwise have to invent and then keep.
 *
 * THE MEMBER IS `tagClass(tag)` WITH THE NAMESPACE CUT OFF, not a second derivation of the
 * same tail. `gtk-gl-area` is why: the GIR spells the class `GtkGLArea`, the naive split of
 * the tag spells it `GlArea`, and the two answers disagree about a name a reader types.
 * `tagClass` carries that exception with its reason; deriving the member here would be a
 * second copy of the same list, and a second copy is what this gate exists to prevent.
 */
function namespacePlace(tag) {
    const [prefix, ...rest] = tag.split('-');
    if (!NAMESPACE_PREFIXES.includes(prefix) || rest.length === 0) return null;
    const namespace = prefix[0].toUpperCase() + prefix.slice(1);
    const klass = tagClass(tag);
    return {
        namespace,
        member: klass.startsWith(namespace)
            ? klass.slice(namespace.length)
            : rest.map((part) => part[0].toUpperCase() + part.slice(1)).join(''),
    };
}

/**
 * The namespace half — ADR 0034 clause 2, held in both directions, for ONE surface.
 *
 * WHAT IS DERIVED AND FROM WHAT. Nothing here is chosen: a widget's namespace member is
 * read off the GIR tag it already answers to, and `tagOf` is the only per-surface part of
 * that. `@gjsify/adwaita-web`'s alias table names a TAG (`<adw-entry>` is `gtk-entry`), so
 * placing one of its elements is a prefix split; `@gjsify/adwaita-nativescript`'s ledger is
 * keyed on GTYPES (`adw-entry` is `GtkEntry`), so placing one of its widgets is a lookup
 * through the generated table first — ADR 0034 § 3 names exactly that difference, and it
 * is the whole reason this takes a resolver rather than a table. Either way a widget with
 * no counterpart in the reference vocabulary — `webOnly`, `own`, `composes`, `gap` —
 * resolves to no tag and gets no member, and that absence IS its declaration. A member
 * invented for one could only be held against this file's prose.
 *
 * WHY IT LIVES IN THIS GATE AND NOT IN A TEST INSIDE THE PACKAGE. Both sides of the
 * derivation are here: the GIR-derived tag table this file already reads, and the surface's
 * alignment table. A package-owned test would have to reach across into
 * `gtk-host/src/generated/widgets.ts` — a package neither renderer depends on — and become
 * a second reader of it, which is the copy that drifts `WIDGET_SURFACE_READERS` refuses for
 * the same file one level up. A test in the package could assert `Gtk.Entry ===
 * customElements.get('adw-entry')`, which is stronger about IDENTITY and blind about
 * MEMBERSHIP: it cannot enumerate what is missing.
 *
 * CAN GO RED. The members are hand-written in each `namespace.ts`; the widget set is
 * hand-written in `customElements.define(…)` calls and in `adw-<name>.ts` filenames, which
 * the generator that emits the tag table never reads. A widget with no member fails, a
 * member with no widget fails, and a member bound to a class that is not that widget's
 * fails.
 *
 * WHAT IT DOES NOT HOLD, said rather than assumed: it compares IDENTIFIERS, so a member
 * bound to a correctly-named import of the wrong module would pass. React Native's
 * namespace is held by rule 8 of `check-adwaita-rn-platform-split.mjs` instead, where the
 * three-barrel platform split makes the question a different one — a renderer this file is
 * handed no `namespace` for is held there, and the summary line at the bottom is what keeps
 * an unadopted surface visible rather than a table in an ADR.
 *
 * @param {{
 *   package: string,
 *   source: string,
 *   widgets: string[],
 *   namespace: Map<string, Map<string, string>> | null,
 *   tagOf: (widget: string) => string | undefined,
 *   classOf: (widget: string) => string,
 *   describe: (widget: string) => string,
 *   values: { member: string, gir: string, why: string }[],
 *   enums?: ReadonlySet<string>,
 * }} surface
 * @returns {string[]}
 */
function namespaceProblems(surface) {
    const { package: pkg, source, widgets, namespace, tagOf, classOf, describe, flatExports, values, enums } = surface;
    const problems = [];
    if (namespace === null) {
        return [
            `${pkg} exports no \`Adw\`/\`Gtk\` namespace — ADR 0034 clause 2 is unheld on a surface ` +
                `that adopted it. Restore ${source} and the re-export of it from src/index.ts, or ` +
                'amend the ADR: an export that quietly disappears is the surface leaving the convergence ' +
                'without saying so.',
        ];
    }

    /** namespace → member → the widgets that may legitimately be bound to it. */
    const expected = new Map();
    for (const widget of widgets) {
        const tag = tagOf(widget);
        // No counterpart, or an undeclared divergence the rules above have already failed
        // on — reporting the second case twice would ask for two fixes for one edit.
        if (tag === undefined) continue;
        const place = namespacePlace(tag);
        if (place === null) {
            problems.push(
                `'${tag}' has no namespace prefix this rule can place (${NAMESPACE_PREFIXES.join(', ')}), so ` +
                    `${describe(widget)} cannot be given a namespace member. Teach namespacePlace the new library.`,
            );
            continue;
        }
        if (!expected.has(place.namespace)) expected.set(place.namespace, new Map());
        const members = expected.get(place.namespace);
        if (!members.has(place.member)) members.set(place.member, []);
        members.get(place.member).push(widget);
    }

    for (const [name, members] of expected) {
        const actual = namespace.get(name);
        if (actual === undefined) {
            problems.push(
                `${source} exports no \`${name}\`, so ${members.size} widget(s) with a ` +
                    `${name} GType are reachable only under their Adw-prefixed class name`,
            );
            continue;
        }
        for (const [member, owners] of members) {
            const classes = owners.map(classOf);
            const binding = actual.get(member);
            if (binding === undefined) {
                problems.push(
                    `\`${name}.${member}\` is missing from ${source}, so ${describe(owners[0])} is ` +
                        'shipped and has no name in the shared vocabulary — the namespace is a second list ' +
                        'the moment one of them is short',
                );
            } else if (!classes.includes(binding)) {
                problems.push(
                    `\`${name}.${member}\` is bound to ${binding}, and the widget(s) that name says are ` +
                        `${classes.join(' or ')} (${owners.map(describe).join(', ')}). A member pointing at ` +
                        'another widget is a vocabulary that disagrees with itself',
                );
            }
        }
    }

    // AND NOT BESIDE ITS FLAT NAME. § Amendments 6 and 9 removed the prefixed widget
    // classes from these two package roots, and until this rule existed the removal was
    // prose: one `export { AdwStatusPage } from './widgets/index.js'` line puts the second
    // vocabulary back, with every other rule here still green — the member is present, the
    // widget is present, and they agree. A widget with a member has ONE name.
    for (const [name, actual] of namespace) {
        for (const [member, binding] of actual) {
            if (!flatExports.has(binding)) continue;
            problems.push(
                `${pkg} exports \`${binding}\` flat from src/index.ts AND as \`${name}.${member}\`. Two ` +
                    'spellings of one widget is what clause 2 removes; drop the flat export (ADR 0034 ' +
                    '§ Amendment 6 for the web surface, § Amendment 9 for NativeScript).',
            );
        }
    }

    // The other direction, and the one that matters: a member outlives the widget it
    // named, and reads as coverage that is gone.
    for (const [name, actual] of namespace) {
        const members = expected.get(name);
        for (const member of actual.keys()) {
            const declaredValue = values.some((entry) => entry.member === `${name}.${member}`);
            if (members?.has(member)) {
                // The stale-entry direction: a member the ports ship as a WIDGET may not sit
                // in the value ledger, or the ledger becomes the second place a widget is
                // declared and the rule above stops meaning anything. Held here AND against
                // the GIR in `constructibleValueProblems`, because the two answer different
                // questions — this one catches a widget this surface ships under a name the
                // GIR gives something else.
                if (declaredValue) {
                    problems.push(
                        `\`${name}.${member}\` is declared a constructible value and ${pkg} ships it as a ` +
                            'WIDGET. Drop the entry from CONSTRUCTIBLE_VALUES — the rule above already covers it.',
                    );
                }
                continue;
            }
            // A ledger entry is held against the GIR ONCE, in `constructibleValueProblems`:
            // the ledger is one list and the surfaces are several, so failing here too would
            // ask for one fix as many times as there are surfaces carrying the member.
            if (declaredValue) continue;
            // A GIR ENUM (`Gtk.PolicyType`) is neither a widget nor a constructible value: an
            // app reads its constants off the namespace, as it does under GJS. The committed
            // `enum-values.mts` is the oracle, so a member cannot be excused by naming an enum
            // the GIR does not have.
            if (enums?.has(`${name}${member}`)) continue;
            // The abstract base code names (`instanceof Gtk.Widget`): no widget a port ships
            // and no value, since the GIR calls it a widget and nothing constructs it.
            if (`${name}.${member}` === 'Gtk.Widget') continue;
            problems.push(
                `${source} names \`${name}.${member}\`, which no ${pkg} widget corresponds to — drop it, ` +
                    'ship the widget it promises, or declare it a constructible value in ' +
                    `CONSTRUCTIBLE_VALUES (scripts/value-types.mjs) and regenerate ${VALUE_TYPES_FILE} ` +
                    '(ADR 0034 § Amendment 19)',
            );
        }
    }

    return problems;
}

/**
 * The value ledger itself, held against the GIR — once for the repository, not per surface.
 *
 * WHY IT IS NOT IN THE LOOP ABOVE. `CONSTRUCTIBLE_VALUES` is ONE list and the surfaces
 * carrying its members are several, so a ledger entry checked per surface reports one
 * mistake once per port. It is also a claim about the GIR rather than about any surface,
 * and the two directions it can be wrong in are both GIR facts.
 *
 * WHERE THE GIR ANSWER COMES FROM, and the incident that decided it. The first version of
 * this rule read `node_modules/@girs/<pkg>/<pkg>.d.ts` directly. This check runs in
 * `audit-runtimes.yml`, a job that deliberately performs NO install — so the read always
 * failed, and the gate exited 1 on every push. The answer is the one `generated/methods.mts`
 * already states in its own header: a committed artifact, written under GJS where the
 * typelib is, read here with no install. `scripts/generate-value-types.mjs` writes it.
 *
 * THREE DIRECTIONS, each able to fail alone:
 *   · the artifact has no row for a ledger entry — someone added an exemption and did not
 *     regenerate, so nothing ever held it against anything;
 *   · the row says the namespace declares no such GObject — the exemption names a ghost;
 *   · the row says the type IS a `GtkWidget` subclass — a widget hiding in the table whose
 *     whole job is to excuse things that are not widgets.
 * …plus the reverse of the first: a row the ledger no longer names, which is the same
 * staleness seen from the artifact's side.
 *
 * @param {{ valueLedger: { member: string, gir: string, why: string }[], valueTypes: {
 *   provenance: string,
 *   declared: Map<string, { gtype: string, widget: boolean }>,
 *   undeclared: Map<string, string>,
 * } }} world
 * @returns {string[]}
 */
function constructibleValueProblems(world) {
    const { valueLedger, valueTypes } = world;
    const problems = [];
    for (const entry of valueLedger) {
        problems.push(
            ...reasonProblems(
                `\`${entry.member}\` is declared a constructible value`,
                entry.why,
                "a 'why'",
                'CONSTRUCTIBLE_VALUES in scripts/value-types.mjs',
            ),
        );
        const row = valueTypes.declared.get(entry.member);
        const undeclared = valueTypes.undeclared.get(entry.member);
        if (row === undefined && undeclared === undefined) {
            problems.push(
                `\`${entry.member}\` is declared a constructible value and ${VALUE_TYPES_FILE} has no row for ` +
                    'it, so nothing has held it against the GIR. Regenerate the artifact with ' +
                    '`gjs -m scripts/generate-value-types.mjs` — an exemption no oracle answered excuses ' +
                    'whatever it names.',
            );
            continue;
        }
        if (undeclared !== undefined) {
            problems.push(
                `\`${entry.member}\` is declared a constructible value and the typelib \`${undeclared}\` ` +
                    `declares no GObject \`${entry.gir}\`. Fix the name in CONSTRUCTIBLE_VALUES, or drop the ` +
                    'entry: the member is then a name with nothing behind it on any surface.',
            );
            continue;
        }
        if (row.widget) {
            problems.push(
                `\`${entry.member}\` is declared a constructible value and \`${row.gtype}\` is a GtkWidget ` +
                    'subclass in the GIR. Drop the entry and ship the widget — the value ledger exists to ' +
                    'excuse members that are NOT widgets, and a widget inside it is the second place a widget ' +
                    'is declared.',
            );
        }
    }
    const named = new Set(valueLedger.map((entry) => entry.member));
    for (const member of [...valueTypes.declared.keys(), ...valueTypes.undeclared.keys()]) {
        if (named.has(member)) continue;
        problems.push(
            `${VALUE_TYPES_FILE} carries a row for \`${member}\`, which CONSTRUCTIBLE_VALUES does not name — ` +
                'the artifact is stale. Regenerate it with `gjs -m scripts/generate-value-types.mjs`.',
        );
    }
    return problems;
}

/**
 * Clause 2 at the CALLER — nothing else in this repository reads how a consumer spells the
 * vocabulary, which is why the examples never had to change.
 *
 * WHAT IT HOLDS. A file outside a surface's own package may not import a widget class the
 * surface no longer exports flat. The retired set is DERIVED, not listed: it is exactly
 * the bindings behind the namespace members, and the rule above guarantees none of them is
 * also a flat export — so a caller naming one is naming an export that does not exist.
 *
 * WHY A GATE AND NOT THE COMPILER. Removing an export is a build error for every consumer
 * that is BUILT, and the ones that teach the vocabulary are not: `showcases/dom/*` are
 * excluded from the workspace globs and have no `check` script, the `.mdx` fences are
 * published prose with no compiler anywhere, and the NativeScript XML dialect has no type
 * checker at all. Measured on this very migration — the 41 story files and 40 fences would
 * have gone in wrong at exit 0 (ADR 0034 § Amendment 7 records the same class of miss one
 * rename earlier, four story files and one fence writing a property name that had moved).
 *
 * CAN GO RED. Both sides are hand-written and neither reads the other: the caller's import
 * clause, and the namespace barrel. It also fails VACUOUSLY-SAFE — a surface whose callers
 * cannot be found at all is reported, because a reader that finds nothing would clear
 * every caller in the repository at once.
 *
 * @param {{
 *   callers: {file: string, package: string, names: string[]}[],
 *   webNamespace: Map<string, Map<string, string>> | null,
 *   renderers: {package: string, namespace?: Map<string, Map<string, string>> | null}[],
 * }} world
 * @returns {string[]}
 */
function callerProblems({ callers, webNamespace, renderers }) {
    const problems = [];
    // The SAME namespace objects the two halves above were held against, never a second
    // read of the same files: a caller rule that read its own copy could report a name as
    // retired while the rule that decides what is retired said it is not.
    const namespaces = [
        [WEB_SURFACE, webNamespace],
        ...renderers.filter((surface) => surface.namespace !== undefined).map((s) => [s.package, s.namespace]),
    ];
    /** package -> retired binding -> the one spelling that is left. */
    const retired = new Map();
    for (const [pkg, namespace] of namespaces) {
        const names = new Map();
        for (const [name, members] of namespace ?? []) {
            for (const [member, binding] of members) names.set(binding, `${name}.${member}`);
        }
        retired.set(pkg, names);
    }

    for (const [pkg, names] of retired) {
        if (names.size === 0) continue;
        if (!callers.some((caller) => caller.package === pkg)) {
            problems.push(
                `no file outside ${pkg} imports it, across ${VOCABULARY_CALLER_DIRS.join(', ')}. A caller scan ` +
                    'that finds nothing passes every caller at once, so this is a failure and not a pass — ' +
                    'either the reader broke or the corpus list is short.',
            );
        }
    }

    for (const caller of callers) {
        const names = retired.get(caller.package);
        if (names === undefined) continue;
        for (const name of caller.names) {
            const spelling = names.get(name);
            if (spelling === undefined) continue;
            problems.push(
                `${caller.file} imports \`${name}\` from ${caller.package}, which exports no such name — ` +
                    `it is \`${spelling}\` (ADR 0034 clause 2). Import the namespace and write that.`,
            );
        }
    }
    return problems;
}

/**
 * The PROPERTY at the caller — the other half of {@link callerProblems}, and the half
 * whose absence cost sixteen empty buttons on a device.
 *
 * WHAT IT HOLDS. Every property a caller WRITES on a widget of
 * `@gjsify/adwaita-nativescript` is a member that widget's class declares, or that its
 * `@nativescript/core` base chain declares. Nothing else — no ledger, no exemption: a
 * write to a name the widget does not have cannot be a decision, because it does not
 * reach the widget at all.
 *
 * THE INCIDENT. `Gtk.Button` was a `@nativescript/core` `Button` and carried that class's
 * inherited `text`. ADR 0034 clause 1 made it a tappable `GridLayout` with `label`, the
 * GIR name, and `gtk-button.ts` wrote down that "`text` IS GONE. It was NativeScript's
 * name for the label, INHERITED rather than declared, so no gate could see it diverging."
 * The port half was right. Sixteen `button.text = 'Save'` in twelve NativeScript
 * storybook stories were not, and every one of them survived: the assignment is legal
 * JavaScript, it lands as a dead own-property on the instance, and the button renders as
 * an empty pill. Found on an Android emulator while verifying #1731, by looking.
 *
 * WHY NOTHING SAW IT. `callerProblems` above reads the IMPORT CLAUSE, which was correct
 * in all sixteen; the storybook suite asserts conformance vectors, not rendered labels;
 * `showcases/dom/*` are outside the workspace globs and no CI job type-checks them; and
 * `check-nativescript-widget-coverage.mjs` asks the opposite question — whether the
 * widget declares the properties GIR has — which a caller's spelling cannot answer.
 *
 * SCOPED TO THE ONE SURFACE whose declared members this repository can read. The web
 * elements answer "which properties" with `observedAttributes` plus whatever `HTMLElement`
 * brings, and React Native's with props a component destructures; neither has a reader
 * here, so a rule over them would pass vacuously. The reader is surface-agnostic and
 * reports which package each write is against, so the day one of those grows a member
 * reader this rule grows a branch rather than a sibling.
 *
 * @param {{
 *   callerWrites: {file: string, package: string, receiver: string, spellings: string[], property: string, line: number}[],
 *   nsSurfaces: Map<string, {members: Set<string>, base: string | null}>,
 *   nsSpellings: Map<string, string>,
 * }} world
 * @returns {string[]}
 */
function callerWriteProblems({ callerWrites, nsSurfaces, nsSpellings }) {
    const problems = [];
    const held = callerWrites.filter((write) => write.package === NS_SURFACE);
    // A reader that finds no write clears every caller at once, which is the vacuous pass
    // this file refuses everywhere else. The storybook alone constructs widgets in forty
    // files, so zero means the reader broke and not that the tree got tidy.
    if (held.length === 0) {
        problems.push(
            `no file outside ${NS_SURFACE} writes a property on one of its widgets, across ` +
                `${VOCABULARY_CALLER_DIRS.join(', ')}. A caller scan that finds nothing passes every caller, ` +
                'so this is a failure and not a pass — either the reader broke or the corpus list is short.',
        );
    }
    if (nsSurfaces.size === 0) {
        problems.push(
            `no widget class of ${NS_SURFACE} has a readable member set, so every caller write below would be ` +
                'held against an empty surface and reported. The reader of the widget sources broke.',
        );
    }
    if (problems.length > 0) return problems;

    for (const write of held) {
        const classes = write.spellings
            .map((spelling) => widgetClassOf(spelling, nsSpellings))
            .filter((klass) => klass !== null && nsSurfaces.has(klass));
        // A spelling that resolves to no class is a name this package does not export, and
        // that is `callerProblems`' finding, not this one's — reporting it here too would
        // print one mistake twice under two different explanations.
        if (classes.length === 0) continue;
        if (classes.some((klass) => nsSurfaces.get(klass).members.has(write.property))) continue;
        const { base, own } = nsSurfaces.get(classes[0]);
        problems.push(
            `${write.file}:${write.line} writes \`${write.receiver}.${write.property}\` on ` +
                `${write.spellings.join(' / ')}, which declares no \`${write.property}\` — not on ` +
                `${classes.join('/')} and not on its ${base ?? 'unreadable'} base chain. The assignment is legal ` +
                'JavaScript and lands as a dead own-property, so the widget renders as if the line were not ' +
                `there. ${classes[0]} declares: ${own.join(', ')}.`,
        );
    }
    return problems;
}

/**
 * The web surface's two clause-2 sides, as one descriptor.
 *
 * Its alias target is a TAG, so placing an element needs no lookup — the prefix split in
 * {@link namespacePlace} is the whole derivation.
 */
const webNamespaceSurface = (world, runtimeTags) => ({
    package: WEB_SURFACE,
    source: NAMESPACE_SOURCE,
    widgets: world.webElements,
    namespace: world.webNamespace,
    values: world.valueLedger,
    enums: world.enumTypes,
    flatExports: world.flatExports.get(WEB_SURFACE) ?? new Set(),
    tagOf: (element) => {
        if (runtimeTags.has(element)) return element;
        const alias = world.table[element]?.gtk;
        return runtimeTags.has(alias) ? alias : undefined;
    },
    classOf: tagClass,
    describe: (element) => `<${element}>`,
});

/**
 * A renderer surface's two clause-2 sides.
 *
 * Its ledger is keyed on GTYPES rather than tags, so the `gir` target goes through the
 * generated table to become a tag the prefix split can place. A `gir` naming a GType the
 * table does not carry resolves to nothing here: `rendererWidgetProblems` has already
 * failed on it, and a second failure would ask for two fixes for one edit.
 */
const rendererNamespaceSurface = (surface, runtime, runtimeTags, flatExports, values, enums) => ({
    package: surface.package,
    source: surface.namespaceSource,
    widgets: surface.widgets,
    namespace: surface.namespace,
    values,
    enums,
    flatExports: flatExports.get(surface.package) ?? new Set(),
    tagOf: (widget) => {
        if (runtimeTags.has(widget)) return widget;
        const gir = surface.table[widget]?.gir;
        return gir === undefined ? undefined : runtime.get(gir);
    },
    classOf: tagClass,
    // The widget FILE spelling, because that is what a reader of a renderer failure has to
    // go and find; the class it exports is already named beside it in every message.
    describe: (widget) => widget,
});

/**
 * Which GIR type(s) a renderer widget is measured against, from the widget ledger.
 *
 * A widget whose spelling already IS a tag answers for itself; a `gir` entry names one
 * GType; a `composes` entry names several and the key sets are unioned, because the UI is
 * assembled from all of them. `own` and `gap` return null: there is nothing to compare
 * against, and comparing against nothing is how a blind side passes.
 */
function counterpartsOf(widget, table, tagToGType) {
    if (tagToGType.has(widget)) return [tagToGType.get(widget)];
    const entry = table[widget];
    if (entry?.gir !== undefined) return [entry.gir];
    if (entry?.composes !== undefined) return entry.composes;
    return null;
}

/**
 * What the property comparison actually found, counted rather than inferred.
 *
 * The summary used to be able to say "agree" as `settable - declared`, which is only true
 * while every rule above holds — i.e. it would report the right number exactly when
 * nothing was wrong, and an arbitrary one otherwise. A count that is a consequence of the
 * check passing is not a measurement. This walks the same two sides and counts.
 *
 * @param {object} world
 * @returns {{widgets: number, settable: number, shared: number, diverging: number}}
 */
function propertyCensus(world) {
    const { interfaces, byGType, runtime, nsWidgets, nsTable, nsProperties } = world;
    const tagToGType = new Map([...runtime].map(([gtype, tag]) => [tag, gtype]));
    let widgets = 0;
    let settable = 0;
    let shared = 0;
    for (const widget of nsWidgets) {
        const counterparts = counterpartsOf(widget, nsTable, tagToGType);
        if (counterparts === null) continue;
        widgets++;
        const keys = new Set();
        for (const gtype of counterparts) {
            for (const key of interfaceKeys(interfaces, byGType.get(gtype) ?? '')) keys.add(key);
        }
        for (const property of nsProperties.get(widget) ?? []) {
            settable++;
            if (keys.has(property) || keys.has(kebab(property))) shared++;
        }
    }
    return { widgets, settable, shared, diverging: settable - shared };
}

/**
 * The property half: every settable property of a NativeScript widget WITH a counterpart
 * is a key of that counterpart's props interface, or it is declared.
 *
 * @param {object} world the same world `alignmentProblems` reads
 * @returns {string[]}
 */
function propertyProblems(world) {
    const { interfaces, byGType, runtime, nsWidgets, nsTable, nsProperties, propertyTable } = world;
    const tagToGType = new Map([...runtime].map(([gtype, tag]) => [tag, gtype]));
    const problems = [];

    // The controls. A comparison is blind wherever one side has no entry, and each of
    // these three would make the whole half pass while measuring nothing.
    if (interfaces.size === 0) {
        problems.push('no interfaces read from generated/props.ts — the property half has no comparison target');
    }
    const measured = nsWidgets.filter((widget) => counterpartsOf(widget, nsTable, tagToGType) !== null);
    if (measured.length === 0) {
        problems.push('no NativeScript widget has a GIR counterpart — the property half has nothing to measure');
    }
    if (measured.some((widget) => nsProperties.get(widget) === null)) {
        const unreadable = measured.filter((widget) => nsProperties.get(widget) === null);
        problems.push(
            `the settable-property reader found no class for ${unreadable.join(', ')} — a widget whose ` +
                'accessors cannot be read drops out of the comparison as an aligned one',
        );
    }
    if (problems.length > 0) return problems;

    const settableTotal = measured.reduce((sum, widget) => sum + nsProperties.get(widget).length, 0);
    if (settableTotal === 0) {
        problems.push(
            'no settable property found on any counterpart-bearing NativeScript widget — the reader or the ' +
                'accessor convention moved, and an empty side agrees with everything',
        );
        return problems;
    }

    const declared = new Set(Object.keys(propertyTable));
    const seen = new Set();
    for (const widget of measured) {
        const counterparts = counterpartsOf(widget, nsTable, tagToGType);
        const keys = new Set();
        for (const gtype of counterparts) {
            for (const key of interfaceKeys(interfaces, byGType.get(gtype) ?? '')) keys.add(key);
        }
        const klass = tagClass(widget);
        const against = counterparts.join(' + ');
        for (const property of nsProperties.get(widget)) {
            const key = `${widget}.${property}`;
            seen.add(key);
            const entry = propertyTable[key];
            if (keys.has(property) || keys.has(kebab(property))) {
                if (entry) {
                    problems.push(
                        `${klass}.${property} is already a key of ${against}, so its property entry is ` +
                            `redundant — delete '${key}' from ${NS_PROPERTY_TABLE_SOURCE} rather than leaving ` +
                            'two answers',
                    );
                }
                continue;
            }
            if (!entry) {
                problems.push(
                    `${klass}.${property} is settable and is not a key of ${against}, and nothing declares ` +
                        `what it is. Add '${key}' to ${NS_PROPERTY_TABLE_SOURCE}: 'gir' with the key it ` +
                        "should converge to, 'own' with the reason the counterpart has no key for it, or " +
                        "'gap' with an issue number. An undeclared divergence is an undecided one, and " +
                        'undecided is what fails here.',
                );
                continue;
            }
            const kinds = PROPERTY_KINDS.filter((kind) => entry[kind] !== undefined);
            if (kinds.length !== 1) {
                problems.push(
                    `${klass}.${property} has a property entry declaring ${kinds.length === 0 ? 'no kind at all' : kinds.join(' and ')} — ` +
                        `exactly one of ${PROPERTY_KINDS.map((kind) => `'${kind}'`).join(', ')} says what the ` +
                        'property is, and two answers is none',
                );
                continue;
            }
            if (entry.gir !== undefined) {
                if (entry.gir === property) {
                    problems.push(
                        `${klass}.${property} declares it should converge to '${entry.gir}', which is its own ` +
                            'name. A convergence target that is the property itself records no decision — if ' +
                            `the key exists the entry is redundant, and if it does not the target is wrong.`,
                    );
                } else if (!keys.has(entry.gir) && !keys.has(kebab(entry.gir))) {
                    problems.push(
                        `${klass}.${property} declares it should converge to '${entry.gir}', which is not a ` +
                            `key of ${against} in generated/props.ts. A convergence target nothing offers is ` +
                            'not a target.',
                    );
                } else {
                    problems.push(
                        ...reasonProblems(
                            `${klass}.${property} should converge to '${entry.gir}'`,
                            entry.why,
                            "a 'why'",
                            NS_PROPERTY_TABLE_SOURCE,
                        ),
                    );
                }
            } else if (entry.own !== undefined) {
                problems.push(
                    ...reasonProblems(
                        `${klass}.${property} is declared to have no counterpart key`,
                        entry.own,
                        "an 'own' reason",
                        NS_PROPERTY_TABLE_SOURCE,
                    ),
                );
            } else if (!GAP_ISSUE.test(entry.gap)) {
                problems.push(
                    `${klass}.${property} points its gap at '${entry.gap}', which is not an issue number. A ` +
                        'gap is a POINTER at tracked work and never a reason — the same rule the widget ' +
                        'ledger sets, for the same reason.',
                );
            }
        }
    }
    for (const key of declared) {
        if (seen.has(key)) continue;
        problems.push(
            `the property ledger declares '${key}', which no counterpart-bearing NativeScript widget sets ` +
                `any more — drop the entry from ${NS_PROPERTY_TABLE_SOURCE}. A ledger describing a property ` +
                'that does not exist tells the next reader something false.',
        );
    }
    return problems;
}

/**
 * The GIR side of one widget's method comparison: every method a GJS caller can invoke
 * on its counterpart(s), or `null` when the table covers none of them.
 */
function counterpartMethods(world, widget, counterparts) {
    const out = new Set();
    let covered = 0;
    for (const gtype of counterparts) {
        const methods = methodsOf(world.methodTable, gtype);
        if (methods === null) continue;
        covered++;
        for (const name of methods) out.add(name);
    }
    return covered === 0 ? null : out;
}

/**
 * What the method comparison found, counted rather than inferred — the method half of
 * {@link propertyCensus}, for its reason.
 *
 * @param {object} world
 * @returns {{widgets: number, methods: number, shared: number, diverging: number, unmeasured: string[]}}
 */
function methodCensus(world) {
    const { runtime, nsWidgets, nsTable, nsMethods } = world;
    const tagToGType = new Map([...runtime].map(([gtype, tag]) => [tag, gtype]));
    let widgets = 0;
    let methods = 0;
    let shared = 0;
    const unmeasured = [];
    for (const widget of nsWidgets) {
        const counterparts = counterpartsOf(widget, nsTable, tagToGType);
        if (counterparts === null) continue;
        const gir = counterpartMethods(world, widget, counterparts);
        if (gir === null) {
            unmeasured.push(widget);
            continue;
        }
        widgets++;
        for (const method of nsMethods.get(widget) ?? []) {
            methods++;
            if (gir.has(method)) shared++;
        }
    }
    return { widgets, methods, shared, diverging: methods - shared, unmeasured };
}

/**
 * The method half: every public method of a NativeScript widget WITH a counterpart is a
 * method of that counterpart's chain, spelled as GJS installs it, or it is declared.
 *
 * @param {object} world the same world `alignmentProblems` reads
 * @returns {string[]}
 */
function methodProblems(world) {
    const { methodTable, runtime, nsWidgets, nsTable, nsMethods, methodLedger } = world;
    const tagToGType = new Map([...runtime].map(([gtype, tag]) => [tag, gtype]));
    const problems = [];

    // The controls. The table is a committed artifact, so its SHAPE is held here — the
    // no-install half of the arrangement `generated/enum-values.mts` set — and each of
    // these would otherwise let the whole half pass while measuring nothing.
    if (methodTable === null || methodTable === undefined) {
        problems.push('no method table read from generated/methods.mts — the method half has no comparison target');
        return problems;
    }
    for (const gtype of runtime.keys()) {
        if (methodTable.ancestry.has(gtype) || methodTable.unavailable.has(gtype)) continue;
        problems.push(
            `${gtype} is in the runtime widget table and has no ANCESTRY row in generated/methods.mts and is not ` +
                'declared unavailable — the artifact is behind widgets.ts. Regenerate it: ' +
                '`gjs -m scripts/generate-widget-methods.mjs`.',
        );
    }
    for (const verb of ['connect', 'disconnect']) {
        if (!methodTable.host.includes(verb)) {
            problems.push(
                `GJS_OBJECT_METHODS in generated/methods.mts no longer carries '${verb}' — the host table lost the ` +
                    'connect/disconnect the port converges on (widgets/signals.ts), so every widget would read as ' +
                    'diverging on the one verb every GJS snippet writes.',
            );
        }
    }
    const measured = nsWidgets.filter((widget) => {
        const counterparts = counterpartsOf(widget, nsTable, tagToGType);
        return counterparts !== null && counterpartMethods(world, widget, counterparts) !== null;
    });
    if (measured.length === 0) {
        problems.push(
            'no NativeScript widget has a counterpart the method table covers — the method half has nothing to measure',
        );
    }
    const unreadable = measured.filter(
        (widget) => nsMethods.get(widget) === null || nsMethods.get(widget) === undefined,
    );
    if (unreadable.length > 0) {
        problems.push(
            `the method reader found no class for ${unreadable.join(', ')} — a widget whose methods cannot be ` +
                'read drops out of the comparison as an aligned one',
        );
    }
    if (problems.length > 0) return problems;

    const methodTotal = measured.reduce((sum, widget) => sum + nsMethods.get(widget).length, 0);
    if (methodTotal === 0) {
        problems.push(
            'no public method found on any counterpart-bearing NativeScript widget — the reader or the ' +
                'declaration convention moved, and an empty side agrees with everything',
        );
        return problems;
    }

    const declared = new Set(Object.keys(methodLedger));
    const seen = new Set();
    for (const widget of measured) {
        const counterparts = counterpartsOf(widget, nsTable, tagToGType);
        const gir = counterpartMethods(world, widget, counterparts);
        const klass = tagClass(widget);
        const against = counterparts.join(' + ');
        for (const method of nsMethods.get(widget)) {
            const key = `${widget}.${method}`;
            seen.add(key);
            const entry = methodLedger[key];
            if (gir.has(method)) {
                if (entry) {
                    problems.push(
                        `${klass}.${method} is already a method of ${against}, so its method entry is ` +
                            `redundant — delete '${key}' from ${NS_METHOD_TABLE_SOURCE} rather than leaving two answers`,
                    );
                }
                continue;
            }
            if (!entry) {
                const twin = snakeOf(method);
                const hint =
                    twin !== method && gir.has(twin)
                        ? ` \`${twin}\` IS one — the spelling GJS installs, since a method gets no camelCase twin ` +
                          "there — so the fix is a rename, or a 'gir' entry saying why not."
                        : '';
                problems.push(
                    `${klass}.${method} is a public method and is not a method of ${against} in generated/methods.mts, ` +
                        `and nothing declares what it is.${hint} Add '${key}' to ${NS_METHOD_TABLE_SOURCE}: 'gir' with ` +
                        "the method it should converge to, 'own' with the reason the counterpart has no method for it, " +
                        "or 'gap' with an issue number. An undeclared divergence is an undecided one, and undecided is " +
                        'what fails here.',
                );
                continue;
            }
            const kinds = METHOD_KINDS.filter((kind) => entry[kind] !== undefined);
            if (kinds.length !== 1) {
                problems.push(
                    `${klass}.${method} has a method entry declaring ${kinds.length === 0 ? 'no kind at all' : kinds.join(' and ')} — ` +
                        `exactly one of ${METHOD_KINDS.map((kind) => `'${kind}'`).join(', ')} says what the method is, ` +
                        'and two answers is none',
                );
                continue;
            }
            if (entry.gir !== undefined) {
                if (entry.gir === method) {
                    problems.push(
                        `${klass}.${method} declares it should converge to '${entry.gir}', which is its own name. A ` +
                            'convergence target that is the method itself records no decision.',
                    );
                } else if (!gir.has(entry.gir)) {
                    problems.push(
                        `${klass}.${method} declares it should converge to '${entry.gir}', which is not a method of ` +
                            `${against} in generated/methods.mts. A convergence target nothing offers is not a target.`,
                    );
                } else {
                    problems.push(
                        ...reasonProblems(
                            `${klass}.${method} should converge to '${entry.gir}'`,
                            entry.why,
                            "a 'why'",
                            NS_METHOD_TABLE_SOURCE,
                        ),
                    );
                }
            } else if (entry.own !== undefined) {
                problems.push(
                    ...reasonProblems(
                        `${klass}.${method} is declared to have no counterpart method`,
                        entry.own,
                        "an 'own' reason",
                        NS_METHOD_TABLE_SOURCE,
                    ),
                );
            } else if (!GAP_ISSUE.test(entry.gap)) {
                problems.push(
                    `${klass}.${method} points its gap at '${entry.gap}', which is not an issue number. A gap is a ` +
                        'POINTER at tracked work and never a reason.',
                );
            }
        }
    }
    for (const key of declared) {
        if (seen.has(key)) continue;
        problems.push(
            `the method ledger declares '${key}', which no counterpart-bearing NativeScript widget declares any ` +
                `more — drop the entry from ${NS_METHOD_TABLE_SOURCE}. A ledger describing a method that does not ` +
                'exist tells the next reader something false.',
        );
    }
    return problems;
}

/**
 * Every rule, as one pure function over plain data.
 *
 * Pure so the self-test can hand it a broken world without materialising files, and so a
 * rule that cannot fail is visible as a rule with no failing vector.
 *
 * @param {{
 *   runtime: Map<string,string>, tags: Map<string,string>|null,
 *   byTag: Map<string,string>|null, byGType: Map<string,string>|null,
 *   classByTag: Map<string,string>|null, vueAliases: Map<string,string>|null,
 *   dialects: {name: string, needs: string[], imported: Set<string>, literals: string[]}[],
 *   webElements: string[], table: Record<string, {gtk?: string, webOnly?: string, why?: string}>,
 *   nsWidgets: string[],
 *   nsTable: Record<string, {gir?: string, composes?: string[], own?: string, gap?: string, why?: string}>,
 * }} world
 * @returns {string[]} problems, empty when aligned
 */
export function alignmentProblems(world) {
    const problems = [];
    const { runtime, tags, byTag, byGType, classByTag, vueAliases, dialects, webElements, table } = world;
    const { renderers, surfaces, held } = world;

    // ENROLMENT FIRST. Every rule below reads a surface, and which surfaces exist is now a
    // per-package DECLARATION rather than a list in this file (ADR 0034 § 5). A declared
    // surface with no reader means the sets below are incomplete in a way no other rule
    // can see, so this half runs before anything is compared and stops the run.
    problems.push(...enrolmentProblems(surfaces));
    // …and being READ is not being COMPARED. A renderer with a reader but no alignment
    // table would contribute its widget names to the summary and be held against nothing.
    for (const { name, declaration } of surfaces.declared) {
        if (declaration?.role !== 'renderer' || held.includes(name)) continue;
        problems.push(
            `${name} is a declared widget-vocabulary renderer and no half of this check compares its ` +
                'widget names against the GIR tag table — it is read and never held. Add it to ' +
                'RENDERER_TABLES in scripts/check-vocabulary-alignment.mjs with an alignment table of its own.',
        );
    }
    if (problems.length > 0) return problems;

    // A reader that found nothing makes every set difference empty, so the whole check
    // passes vacuously. That is the one failure this file exists to avoid.
    if (runtime.size === 0) problems.push('the runtime widget table is empty — the reader or the file moved');
    for (const [name, map] of [
        ['WidgetPropsByTag', byTag],
        ['WidgetPropsByGType', byGType],
        ['WidgetClassByTag', classByTag],
        ['WidgetPropsVueAliases', vueAliases],
        ['TAGS', tags],
    ]) {
        if (map === null) problems.push(`${name} not found — the generated shape changed and this reader did not`);
    }
    if (webElements.length === 0) {
        problems.push('no adw-*/gtk-* web elements found — the independent half is not being read');
    }
    for (const surface of renderers) {
        if (surface.widgets.length === 0) {
            problems.push(`no Adw* widgets found for ${surface.package} — that surface is not being read`);
        }
    }
    if (problems.length > 0) return problems;

    const runtimeTags = new Set(runtime.values());
    const runtimeGTypes = new Set(runtime.keys());

    const compare = (label, actual, expected) => {
        const missing = [...expected].filter((key) => !actual.has(key));
        const extra = [...actual].filter((key) => !expected.has(key));
        if (missing.length > 0)
            problems.push(`${label} is missing ${missing.length}: ${missing.slice(0, 8).join(', ')}`);
        if (extra.length > 0)
            problems.push(`${label} has ${extra.length} nothing else knows: ${extra.slice(0, 8).join(', ')}`);
    };

    compare('WidgetPropsByTag', new Set(byTag.keys()), runtimeTags);
    compare('WidgetClassByTag', new Set(classByTag.keys()), runtimeTags);
    compare('WidgetPropsByGType', new Set(byGType.keys()), runtimeGTypes);
    compare('surface-data TAGS', new Set(tags.keys()), runtimeGTypes);

    // The join: for one GType the tag map, the props maps and the class map must all be
    // talking about the same widget. A tag/GType pair that drifts apart would let the JSX
    // and Vue dialects accept different sets while every key set still matched.
    for (const [gtype, tag] of runtime) {
        if (tags.get(gtype) !== tag) {
            problems.push(
                `surface-data TAGS maps ${gtype} to ${tags.get(gtype) ?? '(nothing)'}, the table says ${tag}`,
            );
        }
        const byTagIface = byTag.get(tag);
        const byGTypeIface = byGType.get(gtype);
        if (byTagIface !== undefined && byGTypeIface !== undefined && byTagIface !== byGTypeIface) {
            problems.push(`${tag} offers ${byTagIface} to JSX and ${byGTypeIface} to Vue`);
        }
    }

    // The Vue aliases exist only to reach widgets Volar's camelize cannot; each must still
    // be a real tag offering the same interface its GType does.
    for (const [tag, iface] of vueAliases) {
        if (!runtimeTags.has(tag)) problems.push(`Vue alias '${tag}' is not a tag in the widget table`);
        else if (byTag.get(tag) !== iface) {
            problems.push(`Vue alias '${tag}' offers ${iface}, JSX offers ${byTag.get(tag)}`);
        }
    }

    // Each dialect still derives its element list from the generated maps, and spells no
    // widget of its own.
    for (const dialect of dialects) {
        for (const need of dialect.needs) {
            if (!dialect.imported.has(need)) {
                problems.push(
                    `the ${dialect.name} surface no longer imports ${need} from generated/props.js — ` +
                        'a dialect with its own element list is the hand-maintained per-framework table ' +
                        'ADR 0027 § 7 refuses',
                );
            }
        }
        for (const literal of dialect.literals) {
            problems.push(`the ${dialect.name} surface spells a widget itself: ${literal}`);
        }
    }

    // The independent half.
    const declared = new Set(Object.keys(table));
    for (const element of webElements) {
        const entry = table[element];
        if (runtimeTags.has(element)) {
            if (entry) {
                problems.push(
                    `<${element}> already shares its spelling with a GTK tag, so its alignment entry is ` +
                        `redundant — delete it from ${TABLE_SOURCE} rather than leaving two answers`,
                );
            }
            continue;
        }
        if (!entry) {
            problems.push(
                `<${element}> has no GTK tag of the same name and no alignment entry. Add one to ` +
                    `${TABLE_SOURCE}: a 'gtk' target if it is the same widget under another ` +
                    "spelling, or a 'webOnly' reason if there is no GTK widget behind it.",
            );
            continue;
        }
        if (entry.gtk && entry.webOnly) problems.push(`<${element}> is declared both an alias and web-only`);
        else if (entry.gtk && !runtimeTags.has(entry.gtk)) {
            problems.push(`<${element}> aliases '${entry.gtk}', which is not a tag in the widget table`);
        } else if (!entry.gtk && !entry.webOnly) {
            problems.push(`<${element}> has an alignment entry with neither a 'gtk' target nor a 'webOnly' reason`);
        } else if (entry.gtk) {
            problems.push(...reasonProblems(`<${element}> aliases '${entry.gtk}'`, entry.why, "a 'why'", TABLE_SOURCE));
        } else {
            problems.push(
                ...reasonProblems(
                    `<${element}> is declared web-only`,
                    entry.webOnly,
                    "a 'webOnly' reason",
                    TABLE_SOURCE,
                ),
            );
        }
    }
    const present = new Set(webElements);
    for (const element of declared) {
        if (!present.has(element)) {
            problems.push(
                `the alignment table declares <${element}>, which adwaita-web no longer registers — ` +
                    `drop the entry from ${TABLE_SOURCE}`,
            );
        }
    }

    // The NAMESPACE half of the web surface: the same element set again, this time as the
    // second spelling clause 2 requires. It runs after the rules above because it reuses
    // their verdicts — an element the table declares web-only is one this rule expects no
    // member for.
    // The LEDGER behind that half, held against the GIR before any surface is read: a
    // ledger entry that excuses a ghost, or a widget, excuses it on every surface at once.
    problems.push(...constructibleValueProblems(world));

    problems.push(...namespaceProblems(webNamespaceSurface(world, runtimeTags)));

    // The RENDERER halves. The same shape over a second independent source per surface:
    // these names are a widget FILENAME plus the class it exports (NativeScript) or a
    // barrel export line (React Native), all hand-typed, and the generator that emits the
    // tag table reads none of them. ONE function over both, because a third copy of this
    // loop is how the second surface came to differ from the first in the details.
    for (const surface of renderers) {
        problems.push(...rendererWidgetProblems({ ...surface, runtimeTags, runtimeGTypes }));
        // …and clause 2 for the renderers whose BOTH sides live here. A surface with no
        // `namespace` is one this file does not hold: React Native's is rule 8 of
        // `check-adwaita-rn-platform-split.mjs`, where the three barrels make the question
        // different. Held after the widget names, because it reuses their verdicts.
        if (surface.namespace !== undefined) {
            problems.push(
                ...namespaceProblems(
                    rendererNamespaceSurface(
                        surface,
                        runtime,
                        runtimeTags,
                        world.flatExports,
                        world.valueLedger,
                        world.enumTypes,
                    ),
                ),
            );
        }
    }

    // Clause 2 at the CALLER, after both halves above: the retired set is the namespace
    // members, so a surface whose namespace is wrong is reported there and not twice here.
    problems.push(...callerProblems(world));

    // …and clause 1 at the caller: the PROPERTY it writes, not just the class it imports.
    problems.push(...callerWriteProblems(world));

    // The PROPERTY half — one level down, on the surface where it was measured.
    problems.push(...propertyProblems(world));

    // The METHOD half — the third axis, on the same surface, against the typelib-read table.
    problems.push(...methodProblems(world));

    return problems;
}

// ------------------------------------------------------------------ self-test

/**
 * A reason long enough to clear {@link MIN_REASON}, so the fixtures test the rule the
 * vectors are about rather than accidentally tripping the reason floor first.
 */
const FIXTURE_REASON = 'a fixture reason, written long enough to clear the floor this file sets';

/**
 * `AdwBin` is in the fixture on purpose: without a widget whose spelling ALREADY matches
 * a tag there is nothing for the redundancy rules to be redundant about, on either
 * surface, and both would be vectorless.
 */
const FIXTURE_NS_WIDGETS = ['adw-bin', 'adw-button', 'adw-icon-button', 'adw-grid'];
const FIXTURE_NS_TABLE = {
    'adw-button': { gir: 'GtkButton', why: FIXTURE_REASON },
    'adw-icon-button': { composes: ['GtkButton', 'GtkBox'], why: FIXTURE_REASON },
    'adw-grid': { own: FIXTURE_REASON },
};

const WORLD = () => ({
    runtime: new Map([
        ['AdwBin', 'adw-bin'],
        ['GtkBox', 'gtk-box'],
        ['GtkButton', 'gtk-button'],
    ]),
    tags: new Map([
        ['AdwBin', 'adw-bin'],
        ['GtkBox', 'gtk-box'],
        ['GtkButton', 'gtk-button'],
    ]),
    byTag: new Map([
        ['adw-bin', 'AdwBinProps'],
        ['gtk-box', 'GtkBoxProps'],
        ['gtk-button', 'GtkButtonProps'],
    ]),
    byGType: new Map([
        ['AdwBin', 'AdwBinProps'],
        ['GtkBox', 'GtkBoxProps'],
        ['GtkButton', 'GtkButtonProps'],
    ]),
    classByTag: new Map([
        ['adw-bin', 'Adw.Bin'],
        ['gtk-box', 'Gtk.Box'],
        ['gtk-button', 'Gtk.Button'],
    ]),
    vueAliases: new Map(),
    dialects: [
        { name: 'jsx/solid', needs: ['WidgetPropsByTag'], imported: new Set(['WidgetPropsByTag']), literals: [] },
    ],
    webElements: ['adw-bin', 'adw-box', 'adw-button'],
    table: {
        'adw-box': { webOnly: FIXTURE_REASON },
        'adw-button': { gtk: 'gtk-button', why: FIXTURE_REASON },
    },
    // The clause-2 namespace the fixture surface exports: `adw-bin` shares its spelling, so
    // it is `Adw.Bin`; `adw-button` is declared an alias of `gtk-button`, so it is
    // `Gtk.Button`; `adw-box` is web-only and has no member, which is what makes the
    // no-member case a state the vectors run over rather than one only the real tree has.
    webNamespace: new Map([
        ['Adw', new Map([['Bin', 'AdwBin']])],
        ['Gtk', new Map([['Button', 'AdwButton']])],
        // A namespace with no widget at all, which is the shape ADR 0034 § Amendment 19
        // made legal. Without it the baseline never runs the value branch and every vector
        // below would be measuring a path the real tree has and the fixture does not.
        ['Gio', new Map([['Menu', 'Menu']])],
    ]),
    // The three flat exports the fixture surfaces keep: two widgets with no member (a
    // `composes` and an `own`) and one helper. None of them may be reported, which is what
    // makes the flat-export rule a rule rather than "every export is a failure".
    flatExports: new Map([
        [WEB_SURFACE, new Set(['AdwBox', 'createGtkImage'])],
        ['@gjsify/adwaita-nativescript', new Set(['AdwIconButton', 'AdwGrid'])],
    ]),
    // One caller per surface, so the vacuity arm is satisfied and the naming arm has
    // something to be right about.
    callers: [
        { file: 'showcases/dom/example/app.ts', package: WEB_SURFACE, names: ['Adw'] },
        {
            file: 'showcases/dom/example/story.ns.ts',
            package: '@gjsify/adwaita-nativescript',
            names: ['Adw', 'Gtk', 'AdwGrid'],
        },
    ],
    // What that caller then WRITES. `nsSurfaces` arrives already resolved — the widget's
    // own members and its ambient base chain's in one set, which is the shape
    // `writeSurfaces` hands over — so the vectors are about the RULE and the chain walk
    // is proven where it lives. The third write is the shape that matters most here: a
    // receiver bound to TWO classes, where only one has the member. That is the union
    // case, and it is what stopped `child.active` in `overview/widgets.ns.ts` — a real
    // property of the switch row in one branch — being reported as a write into nothing.
    callerWrites: [
        {
            file: 'showcases/dom/example/story.ns.ts',
            package: NS_SURFACE,
            receiver: 'button',
            spellings: ['Gtk.Button'],
            property: 'label',
            line: 12,
        },
        {
            file: 'showcases/dom/example/story.ns.ts',
            package: NS_SURFACE,
            receiver: 'button',
            spellings: ['Gtk.Button'],
            property: 'className',
            line: 13,
        },
        {
            file: 'showcases/dom/example/story.ns.ts',
            package: NS_SURFACE,
            receiver: 'child',
            spellings: ['Adw.Bin', 'Gtk.Button'],
            property: 'label',
            line: 20,
        },
        // A write against a surface with no member reader: read, reported by package, and
        // held by nothing — which is what keeps the rule from passing vacuously over it.
        {
            file: 'showcases/dom/example/app.ts',
            package: WEB_SURFACE,
            receiver: 'dialog',
            spellings: ['Adw.Dialog'],
            property: 'innerHTML',
            line: 4,
        },
    ],
    nsSurfaces: new Map([
        [
            'GtkButton',
            { members: new Set(['label', 'iconName', 'className']), own: ['iconName', 'label'], base: 'GridLayout' },
        ],
        ['AdwBin', { members: new Set(['child', 'className']), own: ['child'], base: 'GridLayout' }],
    ]),
    nsSpellings: new Map([
        ['Gtk.Button', 'GtkButton'],
        ['Adw.Bin', 'AdwBin'],
    ]),
    nsWidgets: FIXTURE_NS_WIDGETS,
    nsTable: FIXTURE_NS_TABLE,
    // The value ledger and the typelib's committed answer about it, as the real world
    // carries them: one member that is a GObject and is not a widget, which is the only
    // state that may pass.
    valueLedger: [{ member: 'Gio.Menu', gir: 'Menu', why: FIXTURE_REASON }],
    valueTypes: {
        provenance: 'Gio-2.0 Gtk-4.0/4.22.5',
        declared: new Map([['Gio.Menu', { gtype: 'GMenu', widget: false }]]),
        undeclared: new Map(),
    },
    // The renderer's clause-2 namespace, which is where the two derivations differ: the
    // fixture ledger says `adw-button` IS `GtkButton`, a GTYPE, so placing it needs the
    // runtime table above. `adw-icon-button` composes two and `adw-grid` is `own`, so
    // neither gets a member — the two no-member shapes the web fixture cannot show.
    nsNamespace: new Map([
        ['Adw', new Map([['Bin', 'AdwBin']])],
        [
            'Gtk',
            new Map([
                ['Button', 'AdwButton'],
                ['PolicyType', 'PolicyType'],
            ]),
        ],
    ]),
    // The GIR enums the committed `enum-values.mts` carries; `Gtk.PolicyType` above is one.
    enumTypes: new Set(['GtkPolicyType']),
    surfaces: {
        declared: [
            { name: '@gjsify/fixture-host', rel: 'packages/fixture-host', declaration: { role: 'reference' } },
            {
                name: '@gjsify/adwaita-nativescript',
                rel: 'packages/fixture-ns',
                declaration: { role: 'renderer' },
            },
        ],
        readers: {
            '@gjsify/fixture-host': { role: 'reference' },
            '@gjsify/adwaita-nativescript': { role: 'renderer' },
        },
    },
    held: ['@gjsify/adwaita-nativescript', '@gjsify/adwaita-react-native'],
    renderers: [
        {
            package: '@gjsify/adwaita-nativescript',
            widgets: FIXTURE_NS_WIDGETS,
            table: FIXTURE_NS_TABLE,
            tableSource: NS_TABLE_SOURCE,
            namespaceSource: NS_NAMESPACE_SOURCE,
            namespace: new Map([
                ['Adw', new Map([['Bin', 'AdwBin']])],
                [
                    'Gtk',
                    new Map([
                        ['Button', 'AdwButton'],
                        ['PolicyType', 'PolicyType'],
                    ]),
                ],
            ]),
        },
        // A second renderer with an EMPTY table, so the shape a newly enrolled surface
        // has — every widget already sharing a spelling, nothing to declare — is a state
        // the rules are exercised over rather than one they meet first in the real tree.
        {
            package: '@gjsify/adwaita-react-native',
            widgets: ['adw-bin'],
            table: {},
            tableSource: RN_TABLE_SOURCE,
        },
    ],
    // The property half. `GtkButtonProps` extends `GtkWidgetProps`, so `sensitive` is only
    // reachable through the chain — without an inherited key in the fixture, a reader that
    // ignored `extends` would pass every vector and report a widget's inherited properties
    // as divergences against the real tree.
    interfaces: new Map([
        ['AdwBinProps', { bases: [], own: new Set(['child', 'margin-top']) }],
        ['GtkBoxProps', { bases: [], own: new Set(['spacing']) }],
        ['GtkWidgetProps', { bases: [], own: new Set(['sensitive']) }],
        ['GtkButtonProps', { bases: ['GtkWidgetProps'], own: new Set(['label', 'iconName']) }],
    ]),
    nsProperties: new Map([
        // `marginTop` is a key only in its kebab spelling, which is the join the generated
        // file forces and the one a camelCase-only comparison would report as a divergence.
        ['adw-bin', ['child', 'marginTop']],
        ['adw-button', ['label', 'sensitive', 'variant']],
        ['adw-icon-button', ['spacing', 'icon']],
        // No counterpart, so never measured — a widget the property half must SKIP rather
        // than report as 100 % divergent.
        ['adw-grid', ['rows']],
    ]),
    propertyTable: {
        'adw-icon-button.icon': { gir: 'iconName', why: FIXTURE_REASON },
        'adw-button.variant': { own: FIXTURE_REASON },
    },
    // The method half's GIR side, in the artifact's own shape: own methods per type, a
    // chain per widget, the host's verbs, and an empty remainder. `add_css_class` is only
    // reachable through the chain and `connect` only through the host list, so a reader
    // that resolved neither would report both as divergences against the real tree.
    methodTable: {
        provenance: 'Fixture-1/1.0.0',
        own: new Map([
            ['GObject', ['notify']],
            ['GtkWidget', ['add_css_class']],
            ['AdwBin', ['set_child']],
            ['GtkBox', ['append']],
            ['GtkButton', ['set_label']],
        ]),
        ancestry: new Map([
            ['AdwBin', ['GtkWidget', 'GObject']],
            ['GtkBox', ['GtkWidget', 'GObject']],
            ['GtkButton', ['GtkWidget', 'GObject']],
        ]),
        host: ['connect', 'disconnect'],
        unavailable: new Map(),
    },
    nsMethods: new Map([
        ['adw-bin', ['set_child', 'add_css_class']],
        ['adw-button', ['set_label', 'connect', 'grabFocusLater']],
        ['adw-icon-button', ['append', 'setIcon']],
        // No counterpart, so never measured — the widget the method half must SKIP.
        ['adw-grid', ['addRow']],
    ]),
    methodLedger: {
        'adw-button.grabFocusLater': { own: FIXTURE_REASON },
        'adw-icon-button.setIcon': { gir: 'set_label', why: FIXTURE_REASON },
    },
});

/**
 * The NativeScript surface lives in the world TWICE — as `nsWidgets`/`nsTable` for the
 * property half and inside `renderers` for the widget half — so a vector that changes one
 * and not the other tests a world that cannot exist. This is the only way to change it.
 */
const withNs = (world, changes) => {
    const nsWidgets = changes.nsWidgets ?? world.nsWidgets;
    const nsTable = changes.nsTable ?? world.nsTable;
    const nsNamespace = changes.nsNamespace === undefined ? world.nsNamespace : changes.nsNamespace;
    return {
        ...world,
        nsWidgets,
        nsTable,
        nsNamespace,
        renderers: [
            { ...world.renderers[0], widgets: nsWidgets, table: nsTable, namespace: nsNamespace },
            ...world.renderers.slice(1),
        ],
    };
};

/** Each vector breaks exactly one rule, and names the substring its failure must contain. */
const VECTORS = [
    ['the aligned baseline', (w) => w, null],
    ['an empty runtime table', (w) => ({ ...w, runtime: new Map() }), 'runtime widget table is empty'],
    ['a generated map the reader cannot find', (w) => ({ ...w, byTag: null }), 'WidgetPropsByTag not found'],
    ['no web elements at all', (w) => ({ ...w, webElements: [] }), 'independent half is not being read'],
    [
        'a tag in the props map with no runtime row',
        (w) => ({ ...w, byTag: new Map([...w.byTag, ['gtk-ghost', 'GtkGhostProps']]) }),
        'nothing else knows',
    ],
    [
        'a runtime row the props map lost',
        (w) => ({ ...w, byTag: new Map([...w.byTag].filter(([tag]) => tag !== 'gtk-button')) }),
        'WidgetPropsByTag is missing 1',
    ],
    [
        'TAGS disagreeing with the table',
        (w) => ({ ...w, tags: new Map([...w.tags, ['GtkButton', 'gtk-btn']]) }),
        'the table says gtk-button',
    ],
    [
        'JSX and Vue offered different interfaces for one widget',
        (w) => ({ ...w, byGType: new Map([...w.byGType, ['GtkButton', 'GtkOtherProps']]) }),
        'to JSX and GtkOtherProps to Vue',
    ],
    [
        'a Vue alias for a tag that does not exist',
        (w) => ({ ...w, vueAliases: new Map([['gtk-ghost', 'GtkGhostProps']]) }),
        "Vue alias 'gtk-ghost' is not a tag",
    ],
    [
        'a dialect that stopped importing the generated map',
        (w) => ({ ...w, dialects: [{ ...w.dialects[0], imported: new Set() }] }),
        'no longer imports WidgetPropsByTag',
    ],
    [
        'a dialect spelling a widget itself',
        (w) => ({ ...w, dialects: [{ ...w.dialects[0], literals: ["'gtk-box'"] }] }),
        'spells a widget itself',
    ],
    ['an undeclared web element', (w) => ({ ...w, table: {} }), 'no alignment entry'],
    [
        'a web element aliasing a tag that does not exist',
        (w) => ({ ...w, table: { ...w.table, 'adw-button': { gtk: 'gtk-ghost' } } }),
        "aliases 'gtk-ghost'",
    ],
    [
        'a redundant entry for an element that already matches',
        (w) => ({
            ...w,
            webElements: [...w.webElements, 'gtk-box'],
            table: { ...w.table, 'gtk-box': { webOnly: 'redundant' } },
        }),
        'alignment entry is redundant',
    ],
    [
        'a stale entry for an element that is gone',
        (w) => ({ ...w, table: { ...w.table, 'adw-vanished': { webOnly: 'gone' } } }),
        'no longer registers',
    ],
    [
        'an entry that is both an alias and web-only',
        (w) => ({ ...w, table: { ...w.table, 'adw-button': { gtk: 'gtk-button', webOnly: 'both' } } }),
        'both an alias and web-only',
    ],
    // ADR 0034 § 1: the reason is required on the alias kind too. Before this, an alias
    // satisfied the check permanently and a divergence looked exactly like a decision.
    [
        'an alias with no reason at all',
        (w) => ({ ...w, table: { ...w.table, 'adw-button': { gtk: 'gtk-button' } } }),
        "<adw-button> aliases 'gtk-button' with no reason",
    ],
    [
        'an alias whose reason is one word',
        (w) => ({ ...w, table: { ...w.table, 'adw-button': { gtk: 'gtk-button', why: 'legacy' } } }),
        "<adw-button> aliases 'gtk-button' with a 6-character reason",
    ],
    [
        'a web-only reason under the floor',
        (w) => ({ ...w, table: { ...w.table, 'adw-box': { webOnly: 'because' } } }),
        '<adw-box> is declared web-only with a 7-character reason',
    ],
    // ADR 0034 clause 2. The namespace is a SECOND spelling of the same set, so both
    // directions have to fail: a member that never arrived, and a member that outlived its
    // element. The binding vector is the one a member-name-only rule would miss.
    [
        'a surface that exports no namespace at all',
        (w) => ({ ...w, webNamespace: null }),
        'exports no `Adw`/`Gtk` namespace',
    ],
    // ADR 0034 § Amendment 19. The value ledger is an EXEMPTION table, so every way it can
    // excuse something it must not has to be a vector: an entry nothing answered, an entry
    // naming a type the GIR does not have, an entry on a real widget, and an answer the
    // ledger no longer asks for. The first version of this rule read `node_modules/@girs`
    // in a job that installs nothing and could only ever fail; these run over the artifact
    // the gate really reads.
    [
        'a value ledger entry the committed artifact never answered',
        (w) => ({ ...w, valueTypes: { ...w.valueTypes, declared: new Map() } }),
        'has no row for it',
    ],
    [
        'a value ledger entry naming a type the GIR does not declare',
        (w) => ({
            ...w,
            valueTypes: { ...w.valueTypes, declared: new Map(), undeclared: new Map([['Gio.Menu', 'Gio-2.0']]) },
        }),
        'declares no GObject `Menu`',
    ],
    [
        'a widget excused as a constructible value',
        (w) => ({
            ...w,
            valueTypes: { ...w.valueTypes, declared: new Map([['Gio.Menu', { gtype: 'GMenu', widget: true }]]) },
        }),
        'is a GtkWidget subclass in the GIR',
    ],
    [
        'an artifact row the ledger no longer names',
        (w) => ({
            ...w,
            valueTypes: {
                ...w.valueTypes,
                declared: new Map([...w.valueTypes.declared, ['Gio.Ghost', { gtype: 'GGhost', widget: false }]]),
            },
        }),
        'the artifact is stale',
    ],
    [
        'a value ledger entry with a reason under the floor',
        (w) => ({ ...w, valueLedger: [{ ...w.valueLedger[0], why: 'a value' }] }),
        '`Gio.Menu` is declared a constructible value with a 7-character reason',
    ],
    [
        'a widget the ports ship AND excuse as a value',
        (w) => ({
            ...w,
            valueLedger: [...w.valueLedger, { member: 'Adw.Bin', gir: 'Bin', why: FIXTURE_REASON }],
        }),
        '`Adw.Bin` is declared a constructible value and @gjsify/adwaita-web ships it as a WIDGET',
    ],
    [
        'a registered element with no namespace member',
        (w) => ({ ...w, webNamespace: new Map([...w.webNamespace, ['Adw', new Map()]]) }),
        '`Adw.Bin` is missing from',
    ],
    [
        'a namespace member no element corresponds to',
        (w) => ({
            ...w,
            webNamespace: new Map([
                ...w.webNamespace,
                [
                    'Adw',
                    new Map([
                        ['Bin', 'AdwBin'],
                        ['Ghost', 'AdwGhost'],
                    ]),
                ],
            ]),
        }),
        'names `Adw.Ghost`, which no @gjsify/adwaita-web widget corresponds to',
    ],
    [
        'a namespace member bound to another widget',
        (w) => ({ ...w, webNamespace: new Map([...w.webNamespace, ['Gtk', new Map([['Button', 'AdwBin']])]]) }),
        '`Gtk.Button` is bound to AdwBin',
    ],
    [
        'a whole namespace the surface stopped exporting',
        (w) => ({ ...w, webNamespace: new Map([...w.webNamespace].filter(([ns]) => ns !== 'Gtk')) }),
        'exports no `Gtk`',
    ],
    // The renderer's clause-2 namespace. The SAME five directions as the web block above,
    // over the derivation that differs: this ledger names a GTYPE, so a `gir` target has to
    // travel through the runtime table before the prefix split can place it. The last
    // vector is that lookup — retarget the ledger and the member must move with it.
    [
        'a renderer that exports no namespace at all',
        (w) => withNs(w, { nsNamespace: null }),
        '@gjsify/adwaita-nativescript exports no `Adw`/`Gtk` namespace',
    ],
    [
        'a NativeScript widget with no namespace member',
        (w) => withNs(w, { nsNamespace: new Map([...w.nsNamespace, ['Adw', new Map()]]) }),
        '`Adw.Bin` is missing from the Adw/Gtk namespace barrels in packages/nativescript-bridge',
    ],
    [
        'a namespace member no NativeScript widget corresponds to',
        (w) =>
            withNs(w, {
                nsNamespace: new Map([
                    ...w.nsNamespace,
                    ['Adw', new Map([...w.nsNamespace.get('Adw'), ['Ghost', 'AdwGhost']])],
                ]),
            }),
        'names `Adw.Ghost`, which no @gjsify/adwaita-nativescript widget corresponds to',
    ],
    [
        'a namespace enum the committed GIR enum values do not carry',
        (w) => ({ ...w, enumTypes: new Set() }),
        'names `Gtk.PolicyType`, which no @gjsify/adwaita-nativescript widget corresponds to',
    ],
    [
        'a NativeScript namespace member bound to another widget',
        (w) => withNs(w, { nsNamespace: new Map([...w.nsNamespace, ['Gtk', new Map([['Button', 'AdwGrid']])]]) }),
        '`Gtk.Button` is bound to AdwGrid',
    ],
    [
        'a `gir` alias placed under the wrong namespace',
        (w) =>
            withNs(w, {
                nsNamespace: new Map([
                    [
                        'Adw',
                        new Map([
                            ['Bin', 'AdwBin'],
                            ['Button', 'AdwButton'],
                        ]),
                    ],
                    ['Gtk', new Map()],
                ]),
            }),
        '`Gtk.Button` is missing from the Adw/Gtk namespace barrels in packages/nativescript-bridge',
    ],
    [
        'an `own` widget re-declared as a `gir` alias, which must demand a member',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-grid': { gir: 'GtkBox', why: FIXTURE_REASON } } }),
        '`Gtk.Box` is missing from the Adw/Gtk namespace barrels in packages/nativescript-bridge',
    ],
    // Clause 2's third side: the flat name is GONE, and no caller writes it.
    [
        'a widget exported flat beside its namespace member',
        (w) => ({
            ...w,
            flatExports: new Map([...w.flatExports, [WEB_SURFACE, new Set(['AdwBox', 'AdwBin'])]]),
        }),
        'exports `AdwBin` flat from src/index.ts AND as `Adw.Bin`',
    ],
    [
        'a caller importing a retired flat spelling',
        (w) => ({
            ...w,
            callers: [
                ...w.callers,
                {
                    file: 'website/src/content/docs/adwaita/layout.mdx',
                    package: '@gjsify/adwaita-nativescript',
                    names: ['AdwBin'],
                },
            ],
        }),
        'imports `AdwBin` from @gjsify/adwaita-nativescript, which exports no such name',
    ],
    [
        'a caller scan that found nothing',
        (w) => ({ ...w, callers: [] }),
        'A caller scan that finds nothing passes every caller at once',
    ],
    // The caller's PROPERTY, which is what the import clause above cannot see. The first
    // vector is the defect itself, in the spelling twelve story files had.
    [
        'a caller writing the retired property name',
        (w) => ({
            ...w,
            callerWrites: [
                ...w.callerWrites,
                {
                    file: 'showcases/dom/adwaita-storybook-nativescript/src/feedback/toast.ns.ts',
                    package: NS_SURFACE,
                    receiver: 'button',
                    spellings: ['Gtk.Button'],
                    property: 'text',
                    line: 23,
                },
            ],
        }),
        'writes `button.text` on Gtk.Button, which declares no `text`',
    ],
    [
        'a caller writing a property no widget ever had',
        (w) => ({
            ...w,
            callerWrites: [
                ...w.callerWrites,
                {
                    file: 'showcases/dom/example/story.ns.ts',
                    package: NS_SURFACE,
                    receiver: 'button',
                    spellings: ['Gtk.Button'],
                    property: 'captionText',
                    line: 31,
                },
            ],
        }),
        'declares no `captionText`',
    ],
    [
        'a receiver whose every binding lacks the property',
        (w) => ({
            ...w,
            callerWrites: w.callerWrites.map((write) =>
                write.receiver === 'child' ? { ...write, property: 'subtitle' } : write,
            ),
        }),
        'writes `child.subtitle` on Adw.Bin / Gtk.Button',
    ],
    [
        'a caller-write scan that found nothing',
        (w) => ({ ...w, callerWrites: [] }),
        'writes a property on one of its widgets',
    ],
    ['a widget member reader that read nothing', (w) => ({ ...w, nsSurfaces: new Map() }), 'has a readable member set'],
    // The NativeScript half.
    [
        'no NativeScript widgets at all',
        (w) => withNs(w, { nsWidgets: [] }),
        'no Adw* widgets found for @gjsify/adwaita-nativescript',
    ],
    [
        'an undeclared NativeScript widget',
        (w) => withNs(w, { nsTable: {} }),
        'AdwButton (adw-button) has no GTK tag of the same name and no alignment entry',
    ],
    [
        'a gir target that is not a GType in the table',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-button': { gir: 'GtkGhost', why: FIXTURE_REASON } } }),
        "AdwButton is declared to be 'GtkGhost', which is not a GType",
    ],
    [
        'a gir alias with no reason',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-button': { gir: 'GtkButton' } } }),
        "AdwButton is declared to be 'GtkButton' with no reason",
    ],
    [
        'a composes member that is not a GType',
        (w) =>
            withNs(w, {
                nsTable: {
                    ...w.nsTable,
                    'adw-icon-button': { composes: ['GtkButton', 'GtkGhost'], why: FIXTURE_REASON },
                },
            }),
        'AdwIconButton composes GtkGhost, not a GType',
    ],
    [
        'a composition of one',
        (w) =>
            withNs(w, {
                nsTable: { ...w.nsTable, 'adw-icon-button': { composes: ['GtkButton'], why: FIXTURE_REASON } },
            }),
        'a composition is at least',
    ],
    [
        'a composition with no reason',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-icon-button': { composes: ['GtkButton', 'GtkBox'] } } }),
        'AdwIconButton composes GtkButton + GtkBox with no reason',
    ],
    [
        'an own entry whose reason is a word',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-grid': { own: 'none' } } }),
        'AdwGrid is declared to have no GIR counterpart with a 4-character reason',
    ],
    [
        'a NativeScript entry answering twice',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-grid': { gir: 'GtkBox', own: FIXTURE_REASON } } }),
        'declaring gir and own',
    ],
    [
        'a NativeScript entry answering not at all',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-grid': { why: FIXTURE_REASON } } }),
        'declaring no kind at all',
    ],
    [
        'a gap pointing at prose instead of tracked work',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-grid': { gap: 'someone should look at this' } } }),
        'not an issue number',
    ],
    [
        'a redundant entry for a widget that already matches',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-bin': { own: FIXTURE_REASON } } }),
        "AdwBin already shares its spelling with the GTK tag 'adw-bin'",
    ],
    [
        'a stale entry for a widget that is gone',
        (w) => withNs(w, { nsTable: { ...w.nsTable, 'adw-vanished': { own: FIXTURE_REASON } } }),
        'AdwVanished, which @gjsify/adwaita-nativescript no longer ships',
    ],
    [
        'a key outside the adw- spelling the readers assume',
        (w) => withNs(w, { nsTable: { ...w.nsTable, AdwButton: { own: FIXTURE_REASON } } }),
        'AdwButton is not one',
    ],
    // A SECOND renderer, enrolled by declaration rather than by being named here. Its
    // table is empty, which is the shape every new surface starts in.
    [
        'a second renderer with no widgets read',
        (w) => ({ ...w, renderers: [w.renderers[0], { ...w.renderers[1], widgets: [] }] }),
        'no Adw* widgets found for @gjsify/adwaita-react-native',
    ],
    [
        'a widget on the second renderer under a name that is not a tag',
        (w) => ({ ...w, renderers: [w.renderers[0], { ...w.renderers[1], widgets: ['adw-novel'] }] }),
        'AdwNovel (adw-novel) has no GTK tag of the same name and no alignment entry',
    ],
    // ── The property half (ADR 0034 stage 6). ────────────────────────────────────────
    [
        'no interfaces read from the generated props file',
        (w) => ({ ...w, interfaces: new Map() }),
        'no interfaces read from generated/props.ts',
    ],
    [
        'no NativeScript widget with a counterpart',
        (w) => withNs(w, { nsWidgets: ['adw-grid'] }),
        'the property half has nothing to measure',
    ],
    [
        'a widget class the settable-property reader could not find',
        (w) => ({ ...w, nsProperties: new Map([...w.nsProperties, ['adw-button', null]]) }),
        'the settable-property reader found no class for adw-button',
    ],
    [
        'no settable property anywhere on the surface',
        (w) => ({ ...w, nsProperties: new Map([...w.nsProperties].map(([tag]) => [tag, []])) }),
        'no settable property found on any counterpart-bearing NativeScript widget',
    ],
    [
        'an undeclared settable property',
        (w) => ({ ...w, propertyTable: {} }),
        'AdwButton.variant is settable and is not a key of GtkButton, and nothing declares what it is',
    ],
    [
        'a property entry for a property that is already a key',
        (w) => ({ ...w, propertyTable: { ...w.propertyTable, 'adw-button.label': { own: FIXTURE_REASON } } }),
        'AdwButton.label is already a key of GtkButton, so its property entry is redundant',
    ],
    [
        'a property entry only reachable through the extends chain',
        (w) => ({ ...w, propertyTable: { ...w.propertyTable, 'adw-button.sensitive': { own: FIXTURE_REASON } } }),
        'AdwButton.sensitive is already a key of GtkButton',
    ],
    [
        'a stale property entry',
        (w) => ({ ...w, propertyTable: { ...w.propertyTable, 'adw-button.vanished': { own: FIXTURE_REASON } } }),
        "the property ledger declares 'adw-button.vanished'",
    ],
    [
        'a convergence target that is not a key of the counterpart',
        (w) => ({
            ...w,
            propertyTable: { ...w.propertyTable, 'adw-icon-button.icon': { gir: 'ghost', why: FIXTURE_REASON } },
        }),
        "should converge to 'ghost', which is not a key of GtkButton + GtkBox",
    ],
    [
        'a convergence target that is the property itself',
        (w) => ({
            ...w,
            propertyTable: { ...w.propertyTable, 'adw-icon-button.icon': { gir: 'icon', why: FIXTURE_REASON } },
        }),
        'which is its own name',
    ],
    [
        'a convergence entry with no reason',
        (w) => ({ ...w, propertyTable: { ...w.propertyTable, 'adw-icon-button.icon': { gir: 'iconName' } } }),
        "AdwIconButton.icon should converge to 'iconName' with no reason",
    ],
    [
        'an own property reason under the floor',
        (w) => ({ ...w, propertyTable: { ...w.propertyTable, 'adw-button.variant': { own: 'none' } } }),
        'AdwButton.variant is declared to have no counterpart key with a 4-character reason',
    ],
    [
        'a property entry answering twice',
        (w) => ({
            ...w,
            propertyTable: { ...w.propertyTable, 'adw-button.variant': { gir: 'label', own: FIXTURE_REASON } },
        }),
        'AdwButton.variant has a property entry declaring gir and own',
    ],
    [
        'a property entry answering not at all',
        (w) => ({ ...w, propertyTable: { ...w.propertyTable, 'adw-button.variant': { why: FIXTURE_REASON } } }),
        'AdwButton.variant has a property entry declaring no kind at all',
    ],
    [
        'a property gap pointing at prose instead of tracked work',
        (w) => ({ ...w, propertyTable: { ...w.propertyTable, 'adw-button.variant': { gap: 'later maybe' } } }),
        "AdwButton.variant points its gap at 'later maybe', which is not an issue number",
    ],
    // ── The method half (ADR 0034 § Amendment 15). ───────────────────────────────────
    ['no method table at all', (w) => ({ ...w, methodTable: null }), 'no method table read'],
    [
        'a runtime widget whose chain the method table lost',
        (w) => ({
            ...w,
            methodTable: {
                ...w.methodTable,
                ancestry: new Map([...w.methodTable.ancestry].filter(([g]) => g !== 'GtkBox')),
            },
        }),
        'GtkBox is in the runtime widget table and has no ANCESTRY row',
    ],
    [
        'a host table that lost connect',
        (w) => ({ ...w, methodTable: { ...w.methodTable, host: ['emit'] } }),
        "no longer carries 'connect'",
    ],
    [
        'a widget class the method reader could not find',
        (w) => ({ ...w, nsMethods: new Map([...w.nsMethods, ['adw-button', null]]) }),
        'the method reader found no class for adw-button',
    ],
    [
        'no public method anywhere on the surface',
        (w) => ({ ...w, nsMethods: new Map([...w.nsMethods].map(([tag]) => [tag, []])) }),
        'no public method found on any counterpart-bearing NativeScript widget',
    ],
    [
        'an undeclared method',
        (w) => ({ ...w, methodLedger: {} }),
        'AdwButton.grabFocusLater is a public method and is not a method of GtkButton',
    ],
    [
        'an undeclared method whose snake_case twin the counterpart has',
        (w) => ({ ...w, nsMethods: new Map([...w.nsMethods, ['adw-button', ['setLabel']]]) }),
        '`set_label` IS one',
    ],
    [
        'a method entry for a method the counterpart already has',
        (w) => ({ ...w, methodLedger: { ...w.methodLedger, 'adw-bin.set_child': { own: FIXTURE_REASON } } }),
        'AdwBin.set_child is already a method of AdwBin, so its method entry is redundant',
    ],
    [
        'a method entry only reachable through the chain or the host',
        (w) => ({ ...w, methodLedger: { ...w.methodLedger, 'adw-button.connect': { own: FIXTURE_REASON } } }),
        'AdwButton.connect is already a method of GtkButton',
    ],
    [
        'a stale method entry',
        (w) => ({ ...w, methodLedger: { ...w.methodLedger, 'adw-button.vanished': { own: FIXTURE_REASON } } }),
        "the method ledger declares 'adw-button.vanished'",
    ],
    [
        'a method convergence target that is not a method of the counterpart',
        (w) => ({
            ...w,
            methodLedger: { ...w.methodLedger, 'adw-icon-button.setIcon': { gir: 'ghost', why: FIXTURE_REASON } },
        }),
        "should converge to 'ghost', which is not a method of GtkButton + GtkBox",
    ],
    [
        'a method convergence target that is the method itself',
        (w) => ({
            ...w,
            methodLedger: { ...w.methodLedger, 'adw-icon-button.setIcon': { gir: 'setIcon', why: FIXTURE_REASON } },
        }),
        'which is its own name',
    ],
    [
        'a method convergence entry with no reason',
        (w) => ({ ...w, methodLedger: { ...w.methodLedger, 'adw-icon-button.setIcon': { gir: 'set_label' } } }),
        "AdwIconButton.setIcon should converge to 'set_label' with no reason",
    ],
    [
        'an own method reason under the floor',
        (w) => ({ ...w, methodLedger: { ...w.methodLedger, 'adw-button.grabFocusLater': { own: 'none' } } }),
        'AdwButton.grabFocusLater is declared to have no counterpart method with a 4-character reason',
    ],
    [
        'a method entry answering twice',
        (w) => ({
            ...w,
            methodLedger: { ...w.methodLedger, 'adw-button.grabFocusLater': { gir: 'set_label', own: FIXTURE_REASON } },
        }),
        'AdwButton.grabFocusLater has a method entry declaring gir and own',
    ],
    [
        'a method entry answering not at all',
        (w) => ({ ...w, methodLedger: { ...w.methodLedger, 'adw-button.grabFocusLater': { why: FIXTURE_REASON } } }),
        'AdwButton.grabFocusLater has a method entry declaring no kind at all',
    ],
    [
        'a method gap pointing at prose instead of tracked work',
        (w) => ({ ...w, methodLedger: { ...w.methodLedger, 'adw-button.grabFocusLater': { gap: 'later maybe' } } }),
        "AdwButton.grabFocusLater points its gap at 'later maybe', which is not an issue number",
    ],
    // ── Enrolment (ADR 0034 stage 4). These run FIRST and stop the run. ──────────────
    [
        'a declared renderer no half of the check compares',
        (w) => ({
            ...w,
            surfaces: {
                declared: [
                    ...w.surfaces.declared,
                    { name: '@gjsify/fixture-rn', rel: 'packages/fixture-rn', declaration: { role: 'renderer' } },
                ],
                readers: { ...w.surfaces.readers, '@gjsify/fixture-rn': { role: 'renderer' } },
            },
        }),
        '@gjsify/fixture-rn is a declared widget-vocabulary renderer and no half of this check compares',
    ],
    [
        'a surface that declares itself and has no reader',
        (w) => ({
            ...w,
            surfaces: {
                ...w.surfaces,
                declared: [
                    ...w.surfaces.declared,
                    { name: '@gjsify/fixture-next', rel: 'packages/fixture-next', declaration: { role: 'renderer' } },
                ],
            },
        }),
        '@gjsify/fixture-next declares `gjsify.widgetVocabulary` and NO reader covers it',
    ],
    [
        'a reader whose package stopped declaring itself',
        (w) => ({
            ...w,
            surfaces: { ...w.surfaces, readers: { ...w.surfaces.readers, '@gjsify/ghost': { role: 'renderer' } } },
        }),
        'reads @gjsify/ghost, which declares no `gjsify.widgetVocabulary`',
    ],
    [
        'a declaration that is not an object',
        (w) => ({
            ...w,
            surfaces: {
                ...w.surfaces,
                declared: [w.surfaces.declared[0], { ...w.surfaces.declared[1], declaration: true }],
            },
        }),
        'must be an object with a `role`',
    ],
    [
        'a surface declaring an unknown role',
        (w) => ({
            ...w,
            surfaces: {
                ...w.surfaces,
                declared: [w.surfaces.declared[0], { ...w.surfaces.declared[1], declaration: { role: 'both' } }],
            },
        }),
        'expected one of',
    ],
    [
        'a role the reader disagrees with',
        (w) => ({
            ...w,
            surfaces: {
                ...w.surfaces,
                readers: { ...w.surfaces.readers, '@gjsify/adwaita-nativescript': { role: 'reference' } },
            },
        }),
        "declares role 'renderer' and",
    ],
    [
        'two packages declaring themselves the reference',
        (w) => ({
            ...w,
            surfaces: {
                ...w.surfaces,
                declared: [w.surfaces.declared[0], { ...w.surfaces.declared[1], declaration: { role: 'reference' } }],
                readers: { ...w.surfaces.readers, '@gjsify/adwaita-nativescript': { role: 'reference' } },
            },
        }),
        "2 package(s) declare role 'reference'",
    ],
    [
        'no package declaring itself a renderer',
        (w) => ({
            ...w,
            surfaces: {
                declared: [w.surfaces.declared[0]],
                readers: { '@gjsify/fixture-host': { role: 'reference' } },
            },
        }),
        "no package declares role 'renderer'",
    ],
];

/**
 * The READERS get their own vectors, because the rules cannot cover them.
 *
 * `alignmentProblems` takes plain data, so every vector above proves a rule and none of
 * them proves that the thing which BUILT the data read the file correctly. That gap is
 * not hypothetical: `readDialect` recognised `import type { X }` and not `import { type
 * X }`, so a correct, semantically identical edit turned this required job red with a
 * message asserting the opposite of the file it had just read. A reader that under-reads
 * does not fail quietly here — it fails LOUDLY and wrongly, which is the more expensive
 * shape, because the fix that makes CI green is deleting the check.
 *
 * Each vector is a source fragment plus what the reader must find in it.
 */
const READER_VECTORS = [
    ["import type { A, B } from './generated/props.js';", ['A', 'B'], []],
    ["import { type A, type B } from './generated/props.js';", ['A', 'B'], []],
    ["import { A } from './generated/props.js';", ['A'], []],
    ["import type {\n    A,\n    B,\n} from './generated/props.js';", ['A', 'B'], []],
    ["import type { A } from './generated/props.ts';", ['A'], []],
    // Not this module's map, so not an answer to "does it still derive from ours".
    ["import type { A } from './other.js';", [], []],
    // The literal half: a tag or GType spelled in the module, and the shapes that are not.
    ["const t = 'gtk-box';", [], ["'gtk-box'"]],
    ["const g = 'AdwToolbarView';", [], ["'AdwToolbarView'"]],
    ["throw new Error('GtkWidget expected here');", [], []],
    ["// 'gtk-box' in a comment is prose, not a table\nconst x = 1;", [], []],
    ['let w: Gtk.Widget | null = null;', [], []],
    // A LINE COMMENT CONTAINING `/*` MUST NOT OPEN A BLOCK COMMENT. `@girs/*`,
    // `packages/*` and `src/*` all end a line comment with those two characters, and a
    // stripper that removes block comments FIRST then pairs that `/*` with the next `*/`
    // anywhere below — usually the opening of the next JSDoc, often hundreds of lines
    // down. Everything between goes invisible, and a reader that sees nothing reports
    // nothing, which is indistinguishable from a file that contains nothing.
    //
    // Measured repo-wide: that ordering hid 7780 code lines across 226 of 3642 tracked
    // JS/TS sources, for every check that shared the idiom. In THIS reader's own corpus
    // the numbers did not move — which is why it needs a vector rather than a diff, since
    // nothing in the real tree makes it go red.
    // The `*/` that closes the fake block comment is part of the vector, not decoration:
    // without a later `*/` the lazy block regex simply finds no match and the bug does not
    // reproduce. A first draft of these two omitted it and passed under BOTH orderings —
    // an assertion that cannot go red, which is the thing the rest of this file exists to
    // prevent. Here the next JSDoc supplies it, exactly as a real source file does.
    ["// types through `@girs/*`\nimport type { A } from './generated/props.js';\n/** doc */\nconst x = 1;", ['A'], []],
    ["// see `packages/*` for the rest\nconst t = 'gtk-box';\n/** doc */\nconst y = 2;", [], ["'gtk-box'"]],
];

/**
 * The namespace-BARREL reader gets its own, for the same reason and one sharper.
 *
 * `namespaceExport` has two shapes to read now — an object literal and a module
 * (`export * as Adw from './namespace/adw.js'`, ADR 0034 § Amendment 6) — and the second
 * one's under-read is the expensive kind: a member line the parser fails to see is
 * reported as `Adw.Clamp is missing from the namespace barrels`, about a file that has
 * the line. That is `readDialect`'s incident in a new place, so it gets the same answer.
 *
 * Each vector is a barrel fragment plus the `member:binding` pairs the reader must find.
 */
const NAMESPACE_BARREL_VECTORS = [
    ["export { AdwClamp as Clamp } from '../elements/adw-clamp.js';", ['Clamp:AdwClamp']],
    // Several members on one line, and one bound to its own name.
    [
        "export { AdwToggle as Toggle, AdwToggleGroup } from '../elements/adw-toggle-group.js';",
        ['Toggle:AdwToggle', 'AdwToggleGroup:AdwToggleGroup'],
    ],
    // Whitespace and a wrapped list — oxfmt writes both shapes.
    ["export {\n    AdwBanner as Banner,\n} from '../elements/adw-banner.js';", ['Banner:AdwBanner']],
    // A TYPE re-export is not a member: the namespace's job is the constructors.
    ["export type { AdwMenuItem as MenuItem } from '../elements/gtk-menu-button.js';", []],
    [
        "export { type AdwMenuItem as MenuItem, GtkMenuButton as MenuButton } from '../elements/gtk-menu-button.js';",
        ['MenuButton:GtkMenuButton'],
    ],
    // A local declaration is not a re-export, so it is not a member either.
    ['export const Clamp = 1;', []],
];

/**
 * The React Native barrel reader gets vectors too, and it needs them MORE than the two
 * above.
 *
 * `adwaitaReactNativeWidgets` used to read a flat `export { AdwClamp } from
 * './widgets/clamp.js'` line that sat beside an import of the same widget; ADR 0034
 * § Amendment 8 removed the export, so one line now carries the whole coupling. An
 * under-reading regex here is the QUIET failure, not the loud one: it hands every
 * consumer a shorter widget set, and `RN_WIDGET_ALIGNMENT` compared against a shorter set
 * agrees with it. Nothing counts what was skipped, which is § Amendment 6's "scan that is
 * merely narrower than it reads" arriving on this surface.
 *
 * Each vector is a barrel fragment plus the widget modules the reader must find; `[]`
 * wants the throw, which is what an empty read and a refused line both do.
 */
const RN_BARREL_VECTORS = [
    ["import { AdwClamp as Clamp } from './widgets/clamp.js';", ['clamp']],
    // The multi-word case, where the class, the member and the module all differ in shape.
    ["import { AdwSpinRow as SpinRow } from './widgets/spin-row.js';", ['spin-row']],
    // Wrapped — oxfmt writes this shape once a line passes the width.
    [
        "import {\n    AdwNavigationSplitView as NavigationSplitView,\n} from './widgets/navigation-split-view.js';",
        ['navigation-split-view'],
    ],
    // THE FLAT SPELLING IS NOT A MEMBER. This is the vector that pins the removal: a
    // reader loosened back to the export form would let the second vocabulary return with
    // nothing going red.
    ["export { AdwClamp } from './widgets/clamp.js';", []],
    // A type-only import ships no widget, and `import type {` is not `import {`.
    ["import type { AdwClamp as Clamp } from './widgets/clamp.js';", []],
    // The base barrel names BASE modules; a platform specifier is a different file and
    // rule 3 of `check-adwaita-rn-platform-split.mjs` is what refuses it there.
    ["import { AdwClamp as Clamp } from './widgets/clamp.gtk.js';", []],
    // Both halves of the line are held against the module name, each on its own.
    ["import { AdwClamp as Clamp } from './widgets/bin.js';", []],
    ["import { AdwBin as Clamp } from './widgets/bin.js';", []],
];

function reactNativeBarrelSelfTest() {
    const failures = [];
    for (const [source, want] of RN_BARREL_VECTORS) {
        let got;
        try {
            got = reactNativeBarrelWidgets(source, 'vector');
        } catch {
            // An empty read and a refused line both THROW; a vector that wants nothing
            // wants that throw, so a silent [] would be a different answer.
            got = [];
        }
        if (got.join(',') !== [...want].join(',')) {
            failures.push(`reactNativeBarrelWidgets(${JSON.stringify(source)}) found [${got}], wanted [${want}]`);
        }
    }
    return failures;
}

function namespaceBarrelSelfTest() {
    const failures = [];
    for (const [source, want] of NAMESPACE_BARREL_VECTORS) {
        let got;
        try {
            got = [...namespaceBarrelMembers(source, 'vector')].map(([m, b]) => `${m}:${b}`);
        } catch {
            // An empty read THROWS by design; a vector that wants nothing wants the throw.
            got = [];
        }
        if (got.sort().join(',') !== [...want].sort().join(',')) {
            failures.push(`namespaceBarrelMembers(${JSON.stringify(source)}) found [${got}], wanted [${want}]`);
        }
    }
    return failures;
}

function readerSelfTest() {
    const failures = [...namespaceBarrelSelfTest(), ...reactNativeBarrelSelfTest()];
    for (const [source, wantImports, wantLiterals] of READER_VECTORS) {
        const { imported, literals } = readDialect(source);
        const got = [...imported].sort().join(',');
        if (got !== [...wantImports].sort().join(',')) {
            failures.push(`readDialect(${JSON.stringify(source)}) imported [${got}], wanted [${wantImports}]`);
        }
        if (literals.sort().join(',') !== [...wantLiterals].sort().join(',')) {
            failures.push(
                `readDialect(${JSON.stringify(source)}) found literals [${literals}], wanted [${wantLiterals}]`,
            );
        }
    }
    return failures;
}

function selfTest() {
    const failures = [];
    // The baseline has to be GREEN, or every vector below "fails" for the wrong reason and
    // the suite reports a working check over a world that was already broken.
    for (const [label, mutate, expected] of VECTORS) {
        const problems = alignmentProblems(mutate(WORLD()));
        if (expected === null) {
            if (problems.length > 0) failures.push(`${label} should be clean, got: ${problems.join(' | ')}`);
            continue;
        }
        if (problems.length === 0) failures.push(`${label} produced NO problem — that rule is not holding`);
        else if (!problems.some((problem) => problem.includes(expected))) {
            failures.push(`${label} failed for the wrong reason (wanted "${expected}"): ${problems.join(' | ')}`);
        }
    }
    return failures;
}

// ------------------------------------------------------------------ run

const selfTestFailures = [...readerSelfTest(), ...selfTest()];
if (selfTestFailures.length > 0) {
    console.error('check-vocabulary-alignment: SELF-TEST failed — the check itself is broken:');
    for (const failure of selfTestFailures) console.error(`  - ${failure}`);
    process.exit(1);
}

const read = (relativePath) => readFileSync(join(ROOT, relativePath), 'utf8');

/** Package -> its own directory, so a file INSIDE a surface is not read as a caller of it. */
const callerOwners = new Map(Object.entries(NAMESPACE_PACKAGES).map(([pkg, { dir }]) => [pkg, dir]));

let world;
try {
    const props = read(PROPS);
    // EVERY surface is read THROUGH the enrolment registry, so "declared" and "read" are
    // the same act rather than two lists that agree today. A declared surface with no
    // reader simply produces nothing here, and `enrolmentProblems` is what says so.
    const surfaceWidgets = new Map(
        Object.entries(WIDGET_SURFACE_READERS)
            .filter(([, reader]) => reader.widgets !== null)
            .map(([name, reader]) => [name, reader.widgets(ROOT)]),
    );
    const nsFiles = adwaitaNativeScriptWidgets(ROOT);
    const nsWidgets = surfaceWidgets.get('@gjsify/adwaita-nativescript') ?? [];
    // The method half's port side: every widget class's OWN public methods plus those of
    // any ABSTRACT port base it extends, read from the same sources the doors gate reads.
    // A base that is itself a widget file is a row of its own and is not repeated.
    const { sources: nsSources } = readWidgets(ROOT);
    const widgetClasses = new Set([...nsFiles.keys()].map(tagClass));
    const nsMethodsOf = (klass) => {
        const own = nsSources.get(klass);
        const names = own === undefined ? null : publicMethodsOf(own.text, klass);
        if (names === null) return null;
        const out = [...names];
        for (
            let head = extendsOf(own.text, klass);
            head !== null && nsSources.has(head.base) && !widgetClasses.has(head.base);
            head = extendsOf(nsSources.get(head.base).text, head.base)
        ) {
            for (const name of publicMethodsOf(nsSources.get(head.base).text, head.base) ?? []) {
                if (!out.includes(name)) out.push(name);
            }
        }
        return out;
    };
    const renderers = Object.entries(RENDERER_TABLES)
        .filter(([name]) => surfaceWidgets.has(name))
        .map(([name, { table, source, namespaceSource }]) => ({
            package: name,
            widgets: surfaceWidgets.get(name),
            table,
            tableSource: source,
            // Read THROUGH the enrolment registry, for the reason the widget sets are: the
            // reader that answers "has this surface adopted the namespace" for the summary
            // line is the one the rule is held against, so the line at the bottom cannot
            // report an adoption the rule never looked at. Absent key = not held here.
            ...(namespaceSource === undefined
                ? {}
                : { namespaceSource, namespace: WIDGET_SURFACE_READERS[name].namespace(ROOT) }),
        }));
    world = {
        runtime: readRuntimeTable(read(WIDGETS)),
        tags: readTagsConst(read(SURFACE_DATA)),
        byTag: readMembers(props, 'WidgetPropsByTag'),
        byGType: readMembers(props, 'WidgetPropsByGType'),
        classByTag: readMembers(props, 'WidgetClassByTag'),
        vueAliases: readMembers(props, 'WidgetPropsVueAliases'),
        dialects: DIALECTS.map((dialect) => ({ ...dialect, ...readDialect(read(dialect.file)) })),
        webElements: surfaceWidgets.get(WEB_SURFACE) ?? [],
        table: WEB_ELEMENT_ALIGNMENT,
        // Clause 2's side of the same surface, read THROUGH the enrolment registry for the
        // reason the widget sets are: the reader that answers "has this surface adopted the
        // namespace" for the summary is the one the rule is held against, so the line at the
        // bottom cannot report an adoption the rule never looked at.
        webNamespace: WIDGET_SURFACE_READERS[WEB_SURFACE].namespace(ROOT),
        // Clause 2's third side: what each surface still exports FLAT, and who names it.
        // Both are read from the tree rather than declared here — the amendments removed
        // names, and a removal nothing reads is a sentence in an ADR.
        flatExports: new Map(
            Object.entries(NAMESPACE_PACKAGES).map(([pkg, { src }]) => [pkg, rootValueExports(ROOT, src)]),
        ),
        callers: vocabularyCallers(ROOT, callerOwners),
        // Clause 1's side of the same corpus: the PROPERTY each caller writes, held
        // against what the widget really declares. Both readers walk one scan of
        // `VOCABULARY_CALLER_DIRS`, so a directory one of them learns to skip cannot stay
        // visible to the other.
        callerWrites: vocabularyCallerWrites(ROOT, callerOwners),
        nsSurfaces: writeSurfaces(ROOT),
        nsSpellings: readNamespaceSpellings(ROOT),
        nsWidgets,
        nsTable: NS_WIDGET_ALIGNMENT,
        // The declaration half. `declaredWidgetSurfaces` reads the manifests and
        // `WIDGET_SURFACE_READERS` is what this repository can read; the rule is the JOIN,
        // so a fourth surface enrols by declaring itself and fails until it is readable.
        surfaces: { declared: declaredWidgetSurfaces(ROOT), readers: WIDGET_SURFACE_READERS },
        renderers,
        held: [WEB_SURFACE, ...renderers.map((surface) => surface.package)],
        // The property half's two sides: the GIR-derived interfaces, and what each
        // NativeScript widget class lets a caller set. `null` for a class the reader could
        // not find is deliberate — see the control in `propertyProblems`.
        interfaces: readInterfaces(props),
        nsProperties: new Map(
            [...nsFiles].map(([tag, file]) => {
                const setters = settablePropertiesOfClass(read(file), tagClass(tag));
                return [tag, setters === null ? null : [...setters]];
            }),
        ),
        propertyTable: NS_PROPERTY_ALIGNMENT,
        // The method half's two sides: the typelib-read table, and what each NativeScript
        // widget class declares. `null` for an unreadable class is deliberate, as above.
        methodTable: readMethodTable(read(METHODS_FILE)),
        // The value half of clause 2: the hand-written ledger, and the typelib's answer
        // about it, committed by `scripts/generate-value-types.mjs`. Both travel in `world`
        // so the vectors can break either side — the ledger is a module constant, and a
        // rule reading a constant directly is one no vector can make go red.
        valueLedger: CONSTRUCTIBLE_VALUES,
        valueTypes: readValueTypes(read(VALUE_TYPES_FILE)),
        enumTypes: new Set(
            [...readNumberRecord(read(ENUM_VALUES_FILE), 'ENUM_VALUES').keys()].map((key) => splitKey(key)[0]),
        ),
        nsMethods: new Map([...nsFiles.keys()].map((tag) => [tag, nsMethodsOf(tagClass(tag))])),
        methodLedger: NS_METHOD_ALIGNMENT,
    };
} catch (error) {
    console.error(`check-vocabulary-alignment: cannot read an input — ${error.message}`);
    console.error('If a file moved, teach this check where it went. Do not delete it.');
    process.exit(1);
}

const problems = alignmentProblems(world);
if (problems.length > 0) {
    console.error('check-vocabulary-alignment: the surfaces do not name the same widgets:');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
}

// EVERY NUMBER HERE IS DERIVED. The literals this line replaced sat in the header, were
// quoted from there into ADR 0034, and were wrong in both places within a week — the tag
// table went 164 → 168 and the prose did not. A count nothing recomputes is folklore.
//
// The RENDERER segment is derived per enrolled surface rather than written once per
// surface, for the same reason enrolment itself is a declaration: a fifth surface joins
// this line by declaring itself, not by somebody remembering to extend a sentence.
const tagSet = new Set(world.runtime.values());
const kindCount = (table, kind) => Object.values(table).filter((entry) => entry[kind] !== undefined).length;
const aliased = kindCount(WEB_ELEMENT_ALIGNMENT, 'gtk');
const webOnly = kindCount(WEB_ELEMENT_ALIGNMENT, 'webOnly');
const shared = world.webElements.filter((element) => tagSet.has(element)).length;
const rendererLines = world.renderers.map((surface) => {
    const same = surface.widgets.filter((widget) => tagSet.has(widget)).length;
    const converge = kindCount(surface.table, 'gir') + kindCount(surface.table, 'composes');
    return (
        `${surface.widgets.length} ${surface.package} widgets — ${same} share a spelling, ` +
        `${converge} should converge, ${kindCount(surface.table, 'own')} declared own, ` +
        `${kindCount(surface.table, 'gap')} undecided`
    );
});
// THE WEB SURFACE COUNTS. It was left out while `WEB_ELEMENT_ALIGNMENT` was the only
// table and `renderers` was everything else, and the omission survived the moment the
// renderers grew a second table: the line said "distance to one vocabulary" over two of
// the three surfaces the clause binds, so ten elements naming a GTK widget under an
// `adw-` spelling were not in the number that measures exactly that. A count narrower
// than its own sentence reads as progress it has not made — and the direction it hid
// was the expensive one, because a distance that cannot move is a distance nobody works
// on. `gtk` is the web spelling of `gir`: the same widget under another name.
const widgetDistance =
    aliased +
    world.renderers.reduce(
        (total, surface) => total + kindCount(surface.table, 'gir') + kindCount(surface.table, 'composes'),
        0,
    );

// ADR 0034 clause 2, measured rather than asserted. A renderer that has not adopted the
// namespace export is not a failure — it is the work that is left, and the number is
// printed so it stops living in that ADR's table, where it drifts while the code moves.
const namespaced = [];
for (const [name, reader] of Object.entries(WIDGET_SURFACE_READERS)) {
    if (reader.role !== 'renderer' || typeof reader.namespace !== 'function') continue;
    const found = reader.namespace(ROOT);
    if (found) namespaced.push(`${name} exports ${[...found].map(([ns, m]) => `${ns} with ${m.size}`).join(' and ')}`);
}
const renderersDeclared = Object.values(WIDGET_SURFACE_READERS).filter((r) => r.role === 'renderer').length;

const census = propertyCensus(world);
const nsWrites = world.callerWrites.filter((write) => write.package === NS_SURFACE);
const otherWrites = world.callerWrites.length - nsWrites.length;
const propConverge = kindCount(NS_PROPERTY_ALIGNMENT, 'gir');
const methods = methodCensus(world);
const methodConverge = kindCount(NS_METHOD_ALIGNMENT, 'gir');
console.log(
    `check-vocabulary-alignment: self-test green — ${VECTORS.length - 1} failing vector(s), ` +
        `${READER_VECTORS.length + NAMESPACE_BARREL_VECTORS.length + RN_BARREL_VECTORS.length} reader vector(s). ` +
        `${world.surfaces.declared.length} declared widget surface(s), every one of them read. ` +
        `${world.runtime.size} GTK tags across ${DIALECTS.length} dialect surfaces + the runtime table + the ` +
        `surface data; ${world.webElements.length} ${WEB_SURFACE} elements — ${shared} share a spelling, ` +
        `${aliased} alias one, ${webOnly} declared web-only; ` +
        `${rendererLines.join('; ')}. ` +
        `Properties, on @gjsify/adwaita-nativescript only: ${census.widgets} widgets with a GIR counterpart set ` +
        `${census.settable} settable propert(y|ies) between them — ${census.shared} already agree with the ` +
        `counterpart's ConstructorProps, ${census.diverging} do not (${propConverge} should converge, ` +
        `${kindCount(NS_PROPERTY_ALIGNMENT, 'own')} declared own, ` +
        `${kindCount(NS_PROPERTY_ALIGNMENT, 'gap')} undecided). ` +
        `Methods, on the same surface, against the typelib-read generated/methods.mts (${world.methodTable.provenance}): ` +
        `${methods.widgets} widgets with a covered counterpart declare ${methods.methods} public method(s) between ` +
        `them — ${methods.shared} already spell a method of the counterpart's chain, ${methods.diverging} do not ` +
        `(${methodConverge} should converge, ${kindCount(NS_METHOD_ALIGNMENT, 'own')} declared own, ` +
        `${kindCount(NS_METHOD_ALIGNMENT, 'gap')} undecided)` +
        `${methods.unmeasured.length > 0 ? `; ${methods.unmeasured.length} widget(s) whose counterpart the generating host predates: ${methods.unmeasured.join(', ')}` : ''}` +
        "; and every class reaches the host's connect/disconnect through withSignals(), counted by " +
        'check-nativescript-xml-doors. ' +
        // The value half of clause 2, counted for the reason every other number here is: a
        // ledger that quietly emptied would otherwise look exactly like a ledger that holds.
        `Constructible values (ADR 0034 § Amendment 19): ${world.valueLedger.length} namespace member(s) ` +
        `excused as values, ${world.valueTypes.declared.size} answered by the typelib-read ` +
        `${VALUE_TYPES_FILE} (${world.valueTypes.provenance}), none of them a widget. ` +
        `Namespace exports (ADR 0034 clause 2): ${namespaced.length} of ${renderersDeclared} renderer(s)` +
        `${namespaced.length > 0 ? ` — ${namespaced.join(', ')}` : ''}, ` +
        `held at ${world.callers.length} caller import(s) in ` +
        `${new Set(world.callers.map((caller) => caller.file)).size} file(s). ` +
        // The caller's PROPERTY writes, counted for the reason every other number here is:
        // a rule that reports nothing while it holds is one nobody notices has stopped
        // running. A reader that finds none is a FAILURE, so this number is never zero.
        `Caller property writes on ${NS_SURFACE}: ${nsWrites.length} in ` +
        `${new Set(nsWrites.map((write) => write.file)).size} file(s), each held against what the widget class ` +
        'and its @nativescript/core base chain really declare' +
        `${otherWrites > 0 ? `; ${otherWrites} on surfaces with no member reader, read and held by nothing` : ''}. ` +
        `Distance to one vocabulary: ${widgetDistance} widget name(s), ${propConverge} property name(s) and ` +
        `${methodConverge} method name(s), and all three can only go down.`,
);
