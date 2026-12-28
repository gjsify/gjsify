#!/usr/bin/env node
// Every conformance vector table is either driven by a RENDERER, or says why not —
// and the why-not is READ, not just counted.
//
// THE INCIDENT
//
// `@gjsify/adwaita-core/conformance` exists so a renderer that re-implements a
// derivation instead of delegating to core fails a unit test naming the input —
// which only works if a renderer actually drives the table. A census (#1072)
// found 43 tables driven by core alone, the derivation asserted against itself,
// 16 of them silent gaps rather than deliberate. Some core-only tables are
// legitimate (an intermediate step whose COMPOSED result is renderer-driven), so
// telling the two apart is the whole problem — and two headers here were found
// asserting coverage that did not exist, which reads as a reason not to look.
//
// THE SECOND INCIDENT
//
// The first version of this gate tested that the literal `CORE-ONLY:` appeared in
// the header and stopped there. THREE false coverage claims then landed in the
// very PR that built it, and it passed all three: `SIDEBAR_BOUNDS_VECTORS` and
// `ABOUT_DIALOG_CREDITS_LEGAL_VECTORS` were each called driven by "both
// renderers" when only adwaita-web drives them (NativeScript drives a DIFFERENT
// table, `SIDEBAR_WIDTH_VECTORS`, and has no about-dialog spec at all), and
// `adw-data-grid.ts` said "Both ports are held to DATA_GRID_*_VECTORS" while
// adwaita-web drove none of the six. A reason left outside the check is prose,
// and prose that says "covered" is worse than no reason at all.
//
// THE THIRD INCIDENT
//
// "Driven" then meant NAMED: any `*.spec.ts` under a renderer that spelled the table
// outside a comment. Naming is not running. Measured on this tree for #1365 — delete the
// one line `AdwCarouselNsTest,` from the `run({…})` of
// `packages/nativescript-bridge/adwaita/src/test.mts`, leave the import above it alone —
// and the NS carousel suite executes nowhere while this gate,
// `check-node-test-registration.mjs` and `check-browser-test-registration.mjs` all exit
// 0, still counting `CAROUSEL_NAVIGATE_VECTORS`, `CAROUSEL_REVEAL_VECTORS` and
// `CAROUSEL_PROPERTY_DEFAULT_VECTORS` as renderer-driven. The two registration gates each
// hold a WEAKER fact than "it runs" — one that some entry imports it, the other only in
// browser-ONLY packages — and neither covers the gap this gate was reading through. So
// the fact comes from `scripts/suite-registration.mjs` now, which both this file and
// `check-node-test-registration.mjs` read, rather than from a third derivation here.
//
// WHAT IT CHECKS
//
// SUITE arm — for every `*.spec.ts` naming a table:
//   0. it is LIVE — a test entry of its package hands its suite to `run({…})`  → pass
//      otherwise it drives nothing, whoever else does                          → FAIL
//
// TABLE arm — for every `export const *_VECTORS` in `conformance/`:
//   1. driven by at least one RENDERER suite            → pass
//   2. driven only by the core suite, and its own header (the docblock or the
//      section comment above it) carries a `CORE-ONLY:` line               → pass
//   3. driven only by the core suite with no such line                     → FAIL
//   4. driven by nothing at all                                            → FAIL
//   5. renderer-driven AND still carrying `CORE-ONLY:`                     → FAIL
//
// "Driven" = a LIVE renderer `*.spec.ts` names the table OUTSIDE a comment — the naming
// is `namedPerSpec`, the liveness `suiteDrivers`. OR, since ADR 0051, driven through a TREE.
//
// TREE arm — a third kind of driver, and the one that names no table in its own source.
// It builds an AUTHORED TREE neither renderer wrote and reads the rows that tree
// instantiates; the join lives in `adwaita-core/src/conformance/shared-trees.ts`:
//  13. a name in `SHARED_TREE_TABLES` that no conformance file declares          → FAIL
//  14. a name in `SHARED_TREE_TABLES` no IMPORT of that file backs — a coverage
//      claim with nothing behind it, the class this gate's three incidents are   → FAIL
//  15. a table the binding IMPORTS and leaves off the list, which would silently
//      under-credit every renderer driving it through a tree                     → FAIL
//  16. a spec calling the join that no test entry hands to `run({…})`            → FAIL
//  17. a binding that joins tables while NO live suite drives it                 → FAIL
// The other half — a listed table no corpus node actually REACHES — is not statically
// decidable here, because it needs the corpus evaluated. The drivers assert it themselves
// against `reachedTables`, derived from the trees rather than written down.
//
// CLAIM arm — every comment CLAUSE in the core or either renderer that names a
// vector table is resolved against reality (clause, not sentence — see clausesIn):
//   6. a `*_VECTORS` name or `A/B_VECTORS` pair that matches no declared table → FAIL
//   7. a counted citation ("the five OVERLAY_SWIPE_* tables") whose count is
//      wrong. `OVERLAY_SWIPE_*` IS five real tables, so the arity is the whole
//      question: a checker that rejected globs would reject a true sentence  → FAIL
//   8. "both renderers / both ports / both drive" over tables one renderer
//      does not drive                                                      → FAIL
//   9. "the browser suite" / "the NativeScript suite" over tables THAT suite
//      does not drive                                                      → FAIL
//  10. a `CORE-ONLY:` reason citing a table as its coverage, where no chain of
//      citations from it reaches a renderer-driven table                   → FAIL
//  11. a `CORE-ONLY:` reason that names no table and is not a ledgered GAP  → FAIL
//  12. a SPEC whose every table reaches no renderer, promising renderer coverage
//      in its own header                                                     → FAIL
//
// 10 reads only citations whose clause is PHRASED as coverage (COVERAGE_PHRASING); a
// precedent citation is held by the TABLE arm instead, on the table it names. 11 is what
// makes an exemption falsifiable — every other arm keys off a citation, so naming none
// was the cheapest way to write one.
//
// 12 is the same idea for the OTHER side of the file. Arms 6-10 all begin at a citation,
// so a promise that names no table is invisible to them, and `BOTH_CLAIM` knows "both"
// and "the two" but not "every". Measured: "…so this suite and every renderer suite
// assert the SAME table" stood at the top of two spec files whose vectors are exempted
// `CORE-ONLY: GAP — no renderer drives this table yet`, and every arm passed it. It needs
// no prose parsing to catch, because the file contradicts itself: what a spec is ABOUT is
// readable from its CODE, and where nothing it touches reaches a renderer, a renderer
// coverage claim anywhere in it is false. Widening `BOTH_CLAIM` to "every" would have
// been true and would have caught neither — the clause cites no table, so arm 8 never
// reaches it.
//
// MODULE arm — the table arm is TABLE-keyed, so core behaviour with no table at
// all is invisible to it. Every module under `adwaita-core/src` that exports
// behaviour therefore needs a conformance file of its own, a conformance file that
// imports it FOR VALUE, or an entry in MODULE_REASONS below — itself checked,
// against the declared tables, against whether a renderer drives them, and against
// the open-item ledger.
//
// WHAT IT DOES NOT CHECK: a spec that imports a table and filters the interesting rows
// away still counts as driving it. Measured (six tables) and ledgered under "A table can
// be 'driven' while the rows that matter are skipped" rather than half-guarded — a rule
// catching two shapes of a three-shape class reads as covering the class.
//
// The `CORE-ONLY:` line belongs in the TABLE's own header, not a renderer's
// source: #1072 found three `TOOLBAR_VIEW_*` tables whose reason lived in both
// renderers and nowhere the table's reader would look.
//
// Usage: node scripts/check-adwaita-conformance-drivers.mjs [--root <dir>]

import { readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { toPosixPath } from '../packages/infra/manifest-conformance/lib/index.mjs';
import { stripComments } from '../packages/infra/manifest-conformance/lib/strip-comments.mjs';
import { isTestEntry, readSuiteRegistration, walk as walkFiles } from './suite-registration.mjs';
import {
    TS_SOURCE_EXTENSIONS,
    sourceExtensionRe,
} from '../packages/infra/manifest-conformance/lib/source-extensions.mjs';
import { readOpenTodos } from './generate-status.mjs';

// Every repo-relative path below is COMPARED against a `/`-spelled literal and printed into a
// finding. On win32 `relative()` hands back `packages\web\…`, so the module arm matched nothing
// and reported all 18 core modules as untabled — a red gate saying the opposite of the truth.
// `toPosixPath` and not `replaceAll('\', '/')`: a backslash is a legal POSIX filename character.
const rel = (from, to) => toPosixPath(relative(from, to));

const args = process.argv.slice(2);
const rootFlag = args.indexOf('--root');
const ROOT = rootFlag === -1 ? join(dirname(fileURLToPath(import.meta.url)), '..') : args[rootFlag + 1];

/** Where the CORE drives its own tables. Not a renderer. */
const CORE_SUITE_DIR = join(ROOT, 'packages/web/adwaita-core/src');
const CONFORMANCE_DIR = join(CORE_SUITE_DIR, 'conformance');
/** The renderer suites — driving a table from one of these is the point. */
const RENDERERS = [
    { label: 'adwaita-web', dir: join(ROOT, 'packages/web/adwaita-web/src') },
    { label: 'nativescript', dir: join(ROOT, 'packages/nativescript-bridge/adwaita/src') },
];
// `status/open-todos.md` was split one-file-per-area into `status/open-todos/`
// (nearly every PR touched the single file, DIRTYing every other open PR on
// merge); read through the shared helper so this file and
// `generate-status.mjs` cannot disagree about which area files count.

/**
 * THE THIRD KIND OF DRIVER — a TREE driver (ADR 0051).
 *
 * The two above drive a table from a renderer's own spec, on a widget that spec constructs.
 * A tree driver builds an AUTHORED TREE neither renderer wrote — the gallery blocks in
 * `scripts/adwaita-gallery-shared-trees.mjs` — and reads the rows that tree instantiates off
 * the widgets its renderer produced. It therefore names no table in its own source: the join
 * lives in {@link TREE_BINDING}, and a table driven only that way would read as undriven
 * here, which is the blindness this arm removes.
 *
 * It is derived, never claimed. The binding's table list is read from its CODE, held against
 * the tables it actually imports, and credited only to a driver whose suite RUNS — the same
 * three refusals the rest of this gate is built out of.
 */
const TREE_BINDING = join(CONFORMANCE_DIR, 'shared-trees.ts');
/** The exported join a tree driver calls. Naming it is what makes a spec a tree driver. */
const TREE_ENTRY = 'sharedTreeExpectations';
/**
 * Where a tree driver may live.
 *
 * `gtk-host` is on the list and is deliberately NOT a renderer: it is the GTK host rather
 * than an Adwaita port, so a table only IT drives stays core-only for the table arm — the
 * same treatment the OUTSIDE_DRIVER arm gives `@gjsify/gtk-host`'s menu suite. Being on this
 * list still buys the honest half: if its driver stops running, this gate says so.
 */
const TREE_DRIVER_DIRS = [
    ...RENDERERS.map((renderer) => ({ ...renderer, renderer: true })),
    { label: 'gtk-host', dir: join(ROOT, 'packages/framework/gtk-host/src'), renderer: false },
];

/**
 * THE FOURTH INCIDENT — the tree arm counted drivers GLOBALLY, across all of
 * {@link TREE_DRIVER_DIRS}, so `treeDrivers.length === 0` only failed once EVERY entry had
 * lost its driver. Measured on this tree while building #1726: delete the
 * `sharedTreeExpectations(...)` call (and its import) from gtk-host's
 * `shared-trees.spec.ts` alone, leave adwaita-web and nativescript untouched, and the gate
 * printed "2 live tree driver(s)" — not 3 — and still exited 0. A renderer can lose its
 * tree driver in total silence as long as two of the three others still stand, which is
 * exactly the class ADR 0051 built this arm to catch. Each entry is now held on its OWN
 * below: a directory with no live driver fails by name and path unless
 * {@link TREE_DRIVER_LEDGER} carries a reason for it.
 */
const MIN_REASON = 40;

/**
 * Why a {@link TREE_DRIVER_DIRS} entry may legitimately have NO live tree driver today —
 * keyed by label, floor borrowed rather than invented: `check-vocabulary-alignment.mjs`,
 * `check-storybook-widget-coverage.mjs` and `check-nativescript-widget-coverage.mjs` all
 * buy an exemption with a sentence and all set the floor at 40. Empty is the NORMAL state
 * — the corpus is a website asset every entry on the list is expected to prove itself
 * against — so a row here is a decision, not a default, and it is held both ways: a
 * listed label that drives the tree again fails too, the same ratchet `MODULE_REASONS`
 * and the `CORE-ONLY:` marker above use for a table that stopped being core-only.
 */
const TREE_DRIVER_LEDGER = {};

/** The marker a core-only table must carry, in its own header. */
const CORE_ONLY_MARKER = 'CORE-ONLY:';

/**
 * The open-item headings a module-level gap is ledgered under. Count-free ON PURPOSE: spelled
 * "Four adwaita-core modules …" and matched here as a literal, closing one gap made the heading
 * false and correcting it meant editing THIS FILE in the same change.
 */
const NO_TABLE_LEDGER = 'adwaita-core modules with no conformance vector table';
const NO_DRIVER_LEDGER = 'adwaita-core modules whose only vector table is core-only';

/**
 * Core modules with no conformance file named after them and none importing them for VALUE.
 * `table` — its vectors live in another file under that name; `gap` — the named `###` heading
 * must be an open item in `status/open-todos/README.md`, so the gap has a place to be closed from.
 * Both, where the vectors exist but no renderer drives THEM either — different facts, and an
 * entry that states only the first reads as explained while the module is held to nothing.
 */
const MODULE_REASONS = {
    // Input interpretation, not widget behaviour: it turns macOS's `AppleAccentColor` into
    // an accent NAME, which the renderers then paint through `accent.ts` (tabled). Its only
    // caller is `@gjsify/adwaita-app/system-accent`, a reader outside every renderer.
    // The parser, the canonical names and the matcher behind `Gtk.Application`'s accelerator
    // methods. They are reached only through those methods, so the `accels` rows of
    // `APPLICATION_VECTORS` carry them: real-GTK oracle vectors for the parsed forms, the
    // normalised names, the order and the `[]` removal, driven by both renderers. The keysym
    // SUBSET and the dispatch of a key press are not rows; `accelerators.spec.ts` in core and
    // each port's `application.spec.ts` hold them.
    accelerators: { table: 'APPLICATION_VECTORS' },
    // The scale state behind `@gjsify/adwaita-nativescript/app-scale`: derive a factor from the
    // screen width, clamp it, let a stored setting override it, and `scaleDip` for the lengths
    // TS sets rather than CSS. Exactly ONE renderer consumes it today — the NativeScript port,
    // which re-exports these pure functions and adds the `Screen` read and the single `addCss` —
    // so a table now would assert that port's own derivation against itself. `app-scale.spec.ts`
    // holds it in core; the table is the open item.
    'app-scale': { gap: NO_TABLE_LEDGER },
    'apple-accent': { gap: NO_TABLE_LEDGER },
    breakpoint: { gap: NO_TABLE_LEDGER },
    // The wiring around `breakpoint.ts`: it applies and restores setters through a renderer's
    // property door. `breakpoint-driver.spec.ts` holds it in core; a vector table both
    // renderers drive is the open item.
    'breakpoint-driver': { gap: NO_TABLE_LEDGER },
    'color-scheme': { gap: NO_TABLE_LEDGER },
    // The process-global slot a builder reads for `_()` / `C_()` when its caller passed no
    // `translate`. Its only behaviour is register / read, which no vector row states; what it
    // translates is GLib's gettext, not a derivation of ours. `default-translate.spec.ts` holds
    // it in core and in `@gjsify/adwaita-gobject-native`, which fills it.
    'default-translate': { gap: NO_TABLE_LEDGER },
    // `Graphene.Point` and the `compute_point` geometry: `graphene.spec.ts` holds them in core,
    // each port's widget spec drives the real classes. No GTK-oracle vector table yet.
    graphene: { gap: NO_TABLE_LEDGER },
    easing: { table: 'SPINNER_ARC_PHASE_VECTORS', gap: NO_DRIVER_LEDGER },
    // The `GObjectEngine` type plus the process-global SLOT an app writes to opt into a
    // different engine (ADR 0105 stage 4). The engine CONTRACT is tabled — every engine is
    // held to `GOBJECT_VECTORS` through `driveGObjectVectors`, the pure-JS one as the core's
    // own subject and the real-Gio one as the tier-3 package's — so what has no table of its
    // own is the slot's registration behaviour: write-once, freeze on first read, throw on a
    // second write. That is not a derivation a vector row can state, and no renderer can
    // drive it either: the slot is global to the process, so a renderer suite that registered
    // an engine would decide the engine for every other suite in the same run. It is held by
    // `engine-slot.spec.ts` in core instead, and the missing renderer-driven table is the gap.
    engine: { table: 'GOBJECT_VECTORS', gap: NO_DRIVER_LEDGER },
    // `gdk.ts` is tabled in `conformance/gdk-clipboard.ts`, driven by the core, both doors and real gi://Gdk.
    gdk: { table: 'GDK_CLIPBOARD_VECTORS' },
    // The texture's header reader, the launchers, the focus/drag/drop controllers and the `Gdk` event
    // constants. `gtk-desktop-members.spec.ts` holds them in core, and
    // `desktop-window-members.spec.ts` drives the real classes on NativeScript; the web renderer
    // has no door for them yet, so a table both drive is the open item.
    'gdk-input': { gap: NO_TABLE_LEDGER },
    'gdk-texture': { gap: NO_TABLE_LEDGER },
    'gtk-event-controllers': { gap: NO_TABLE_LEDGER },
    'gtk-launchers': { gap: NO_TABLE_LEDGER },
    'size-group': { gap: NO_TABLE_LEDGER },
    'property-verbs': { gap: NO_TABLE_LEDGER },
    'gtk-enums': { gap: NO_TABLE_LEDGER },
    'adw-enums': { gap: NO_TABLE_LEDGER },
    'built-objects': { gap: NO_TABLE_LEDGER },
    'text-buffer': { gap: NO_TABLE_LEDGER },
    // The keysyms and the match of one key press, which every trigger row goes through; the DOM names
    // are held by `gtk-platform.spec.ts`.
    'gdk-keys': { table: 'SHORTCUT_VECTORS' },
    glib: { table: 'GLIB_CLAMP_VECTORS', gap: NO_DRIVER_LEDGER },
    // `GLib.Bytes` and `GLib.Error` (ADR 0100) are reached through the subject's `GLib`
    // namespace, never imported, so the file-chooser table carries their `bytes`/`error` rows.
    'glib-bytes': { table: 'FILE_CHOOSER_VECTORS' },
    'glib-error': { table: 'FILE_CHOOSER_VECTORS' },
    // The desktop members of GLib and the Pango enums share one table: real gi://GLib and
    // gi://Pango are its oracle, core and both doors drive it. `enum-table` and `utf8` are the
    // helpers its rows go through.
    'enum-table': { table: 'GLIB_DESKTOP_VECTORS' },
    'glib-base64': { table: 'GLIB_DESKTOP_VECTORS' },
    'glib-random': { table: 'GLIB_DESKTOP_VECTORS' },
    'glib-text': { table: 'GLIB_DESKTOP_VECTORS' },
    'glib-time': { table: 'GLIB_DESKTOP_VECTORS' },
    pango: { table: 'GLIB_DESKTOP_VECTORS' },
    utf8: { table: 'GLIB_DESKTOP_VECTORS' },
    // The letter table `glib-unichar.ts` reads, generated from a pinned UCD. Its behaviour is
    // that module's: `GLIB_UNICHAR_VECTORS`, driven by the core, both doors and real gi://GLib.
    'glib-unichar.generated': { table: 'GLIB_UNICHAR_VECTORS' },
    'length-unit': { table: 'ADW_LENGTH_UNIT_VECTORS', gap: NO_DRIVER_LEDGER },
    // THE THREE GIR AUTHORING DOORS (ADR 0034 § Amendment 19). `gio-menu.ts`,
    // `gtk-string-list.ts` and `gtk-adjustment.ts` add NO behaviour of their own: each one
    // is the value beside it — the menu model, the list model, the adjustment — wearing the
    // GIR spelling, and every write through it lands in the normaliser its sibling module
    // already tables. So the vectors that hold them are that value's, named here; a table of
    // their own would assert the same derivation twice under a second name.
    //
    // The SPELLING is the half a table cannot carry, and it is held where it is used: both
    // ports drive `gio-menu.spec.ts` through their own `Gio` door, and both drive
    // `gtk-value-doors.spec.ts`, which asserts that the widget cannot tell the class from the
    // plain array or object literal it replaces.
    'gio-menu': { table: 'MENU_NORMALIZE_VECTORS' },
    'gtk-adjustment': { table: 'ADJUSTMENT_AUTHORED_VECTORS' },
    'gtk-string-list': { table: 'LIST_NORMALIZE_VECTORS' },
    // Text, not a derivation: `markup.ts` prints a shared tree through the case rules in
    // `tags.ts` (`attributeOf` for the HTML, `propertyOf` for the XML, both tabled and driven).
    // What a table could not say is whether the text builds the same widget as the port's own
    // builder, and each port's `blueprint-markup.spec.ts` asks exactly that against every
    // gallery `.blp`.
    markup: { table: 'ATTRIBUTE_OF_VECTORS' },
    // The Pango PARSE, lifted out of `preferences.ts` because it stopped being preferences'
    // own: `stripMarkup` is its text reduction for the search pipeline (that table, still
    // core-only) and adwaita-web's `renderPangoMarkup` builds DOM nodes from the tree it
    // returns. So what a renderer IS held to is the RENDERED result — bold drawn, a tag
    // outside pango's set left as text — which the browser suite asserts against a real
    // widget in `pango-markup.spec.ts` rather than through this corpus. A row here could
    // state that the tree has an element child, which is a spec of the parse rather than of
    // a widget, so the gap is the corpus form of what that suite already asserts directly.
    'pango-markup': { table: 'STRIP_MARKUP_VECTORS', gap: NO_DRIVER_LEDGER },
    // The parser behind `Adw.AboutDialog:release-notes`, reached only through that property:
    // `RELEASE_NOTES_VECTORS` in `conformance/about-dialog-doors.ts` tables its buffer against
    // real Adwaita, driven by the web renderer.
    'release-notes': { table: 'RELEASE_NOTES_VECTORS' },
    scrolling: { gap: NO_TABLE_LEDGER },
    // Half of this module IS driven already: `formatAcceleratorLabel` is a thin wrapper
    // over `shortcut-label.ts`'s `shortcutKeycaps`, so its GTK-accelerator half rides
    // `SHORTCUT_LABEL_VECTORS`, driven by the widget in `adwaita-web`. The other half,
    // `formatManifestShortcut`, parses a WebExtension manifest string (`"Alt+Shift+B"`) —
    // a grammar no libadwaita widget speaks, so no renderer IN THIS REPO has a shortcut
    // to hold it against; the browser extension that does (beifahrer) is a separate repo.
    'shortcut-format': { gap: NO_TABLE_LEDGER },
    source: { gap: NO_TABLE_LEDGER },
    swipe: { gap: NO_TABLE_LEDGER },
    toast: { gap: NO_TABLE_LEDGER },
    // `Adw.Toast` and the `adw-toast-overlay.c` queue. `toast-object.spec.ts` holds it in core and
    // each port's overlay spec drives it through `add_toast`; a shared vector table is the open item.
    'toast-object': { gap: NO_TABLE_LEDGER },
    // Generated data, not behaviour: the token names and values ARE the source of truth,
    // so a vector table would assert the generator against its own output. What is missing
    // is a renderer that reads them — nine registers of these values exist and none consults
    // this module yet, which is the gap the ledger tracks.
    'tokens.generated': { gap: NO_TABLE_LEDGER },
    // The Gtk.Widget tree walk a renderer adds to its elements; `widget-members.spec.ts` (adwaita-web)
    // holds it in the browser, a vector table both renderers drive is the open item.
    'widget-members': { gap: NO_TABLE_LEDGER },
};

/** `PREFIX_*[_VECTORS]` glob | `A/B_VECTORS` pair | a plain table name. */
const CITATION =
    /\b([A-Z][A-Z0-9_]*_)\*(?:_VECTORS)?|\b([A-Z][A-Z0-9_]*)\/([A-Z][A-Z0-9_]*_VECTORS)|\b[A-Z][A-Z0-9_]*_VECTORS\b/g;
/**
 * A citation is a COVERAGE claim only where its clause says so — a reason also cites a table as
 * a precedent, a concession, a contrast. Naming the four PRECEDENT spellings instead, as this
 * started out, made an unrecognised TRUE one ("GAP for the reason X gives") an accusation.
 */
const COVERAGE_PHRASING =
    /\b(?:driven|drives?|driving|covered|asserted|asserts|held to|the RESULT is|same thing twice)\b/i;
/**
 * Three spellings OCCUR — "both renderers", "both drive", "Both ports" — and two of the three
 * false claims used the rarer two, so a checker that knows one spelling misses most of them.
 * "both sides" and "the two ports" say the same thing and are matched pre-emptively.
 */
const BOTH_CLAIM =
    /\bboth\s+(?:renderer\s+suites?|renderers?|ports?|suites?|elements?|sides|drive)\b|\bthe two (?:renderers?|ports?|suites?)\b/i;
/** A named renderer plus a coverage verb — "driven by the browser suite", "NativeScript drives X". */
const SUITE_CLAIMS = [
    { label: 'adwaita-web', pattern: /\b(?:browser|adwaita-web)\b/i },
    { label: 'nativescript', pattern: /\bNativeScript\b/i },
];
const COVERAGE_VERB = /\b(?:suite|drives?|driven by|held to|asserts)\b/i;
/**
 * A renderer named as a CLASS rather than by name — "every renderer suite", "both ports".
 * SUITE_CLAIMS above knows the two renderers by name and is the arm for a claim that picks
 * one; this is for a claim that gestures at all of them, which is how both measured false
 * promises were written.
 */
const RENDERER_WORD = /\b(?:renderers?|ports?|browser|adwaita-web|NativeScript)\b/i;
/**
 * A clause the CLAUSE_TURN split has already headed with a negation states the ABSENCE of
 * coverage — "no renderer drives these yet" is the true sentence to write in exactly the
 * files arm 12 examines, and reading it as a promise would fail the honest wording. `only`
 * is deliberately not here: "only the browser suite drives these" is a claim, not a denial.
 */
const DENIAL = /^\s*(?:no|not|none|neither|nor)\b/i;
/** An exemption that offers no coverage is a GAP, and a GAP with no anchor has no retirement. */
/**
 * A repo-relative spec path inside a `CORE-ONLY:` reason — the OUTSIDE driver arm.
 *
 * THE HOLE THIS CLOSES. A table can be driven against a real implementation by a suite
 * this script does not count as a renderer, and `MENU_DETAILED_ACTION_VECTORS` is the
 * first: its `gioValid` half is asserted by `@gjsify/gtk-host`'s menu suite, which is the
 * GTK host rather than an Adwaita port. Before this arm the reason SAID so in prose and
 * nothing read it — so deleting that loop returned the repo to the exact state the table
 * was written to prevent (a row declaring `'app.x('` legal with nothing handing it to
 * GIO), with this gate and every other one still green.
 *
 * A path is therefore a CLAIM like any other citation: the file must exist and must name
 * the table outside a comment. Prose stays prose; a path is checkable, so it is checked.
 *
 * WHAT IT DOES NOT CHECK, so nobody reads it for more: that the named spec DRIVES the
 * table. It is a NAME check. Measured — keep the identifier and neuter the loop
 * (`for (const row of [] as typeof TABLE)`) and this arm passes. That is the same
 * definition of "driven" the renderer arm already ledgers ("a spec that imports a table
 * and filters the interesting rows away still counts"), so it is consistent rather than
 * a new hole; it closes deletion, not evisceration.
 */
const OUTSIDE_DRIVER = /\b((?:packages|showcases|tests)\/[\w@./-]+\.spec\.[cm]?ts)\b/g;

const GAP_REASON = /\bGAP\b/;
const GAP_ANCHOR = /#\d+/;
const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

// The shared vocabulary, not `.ts`: a conformance table or the spec that drives it is
// a TypeScript source whatever its extension, and a `.mts` table read as ABSENT is
// reported here as "driven by nothing", which is the loud half of the same blindness.
const SOURCE_RE = sourceExtensionRe(TS_SOURCE_EXTENSIONS);
const walk = (dir) => walkFiles(dir, (name) => SOURCE_RE.test(name));

/**
 * Every exported vector table, with the text ABOVE its declaration — back to the
 * previous non-comment line, so the docblock plus any section banner, i.e.
 * exactly what a reader of the table sees.
 */
function tablesIn(file) {
    const source = readFileSync(file, 'utf8');
    const lines = source.split('\n');
    const found = [];
    for (const [index, line] of lines.entries()) {
        const match = /^export const ([A-Z0-9_]+_VECTORS)\b/.exec(line);
        if (!match) continue;
        let start = index - 1;
        while (start >= 0 && /^\s*(\*|\/)/.test(lines[start])) start--;
        found.push({ name: match[1], header: lines.slice(start + 1, index).join('\n'), file, line: index + 1 });
    }
    return found;
}

/** Comment bodies, removed by the shared lexical scanner. */
const withoutComments = stripComments;

/**
 * Which of `names` each `*.spec.ts` under `dir` NAMES, outside a comment.
 *
 * Outside a comment, because a claim must not supply its own evidence — this branch's own fix
 * spelled the five `DATA_GRID_*_VECTORS` out in an adwaita-web comment saying the browser drives
 * NONE of them, and thereby made all five read as browser-driven. It cut the other way too: a
 * truthful cross-reference to an exempt table flipped it to "renderer-driven", and the staleness
 * arm then demanded the true marker be deleted. `*.spec.ts`, because driving means ITERATING in
 * a test; every non-spec mention in either renderer is prose today, so that half only keeps the
 * first from being one file's move away from useless.
 *
 * Per FILE, not merged, because naming is only half of driving — see {@link suiteDrivers}.
 */
function namedPerSpec(dir, names) {
    const perFile = new Map();
    for (const file of walk(dir)) {
        if (file.startsWith(CONFORMANCE_DIR) || !file.endsWith('.spec.ts')) continue;
        const source = withoutComments(readFileSync(file, 'utf8'));
        // Word-boundary, so `FOO_VECTORS` does not match `FOO_VECTORS_2`.
        const named = names.filter((name) => new RegExp(`\\b${name}\\b`).test(source));
        if (named.length > 0) perFile.set(file, named);
    }
    return perFile;
}

/**
 * Which of `names` a suite under `dir` DRIVES — named by a spec that RUNS.
 *
 * #1365: naming was the whole test, so a table stayed "driven" by a spec that executed nowhere.
 * Measured on this tree by deleting one line — the `AdwCarouselNsTest,` key from the `run({…})`
 * of `packages/nativescript-bridge/adwaita/src/test.mts`, its import left in place: the NS
 * carousel suite stopped running and this gate, `check-node-test-registration.mjs` and
 * `check-browser-test-registration.mjs` all stayed green over three tables nothing asserted.
 *
 * Liveness is read by `scripts/suite-registration.mjs` rather than re-derived here, because the
 * cheap local version of it is what opened the hole: a second derivation of the same fact drifts
 * from the first, and the weaker of the two is the one that keeps passing.
 */
function suiteDrivers(dir, names) {
    const { live, opaque } = readSuiteRegistration(dirname(dir));
    const driven = new Set();
    const dead = [];
    let drivers = 0;
    for (const [file, named] of namedPerSpec(dir, names)) {
        if (!live.has(file)) {
            dead.push({ file, named });
            continue;
        }
        drivers += 1;
        for (const name of named) driven.add(name);
    }
    return { driven, dead, opaque, drivers };
}

/** Contiguous runs of comment lines, marker-stripped and joined — one prose block each. */
function commentBlocks(file) {
    const lines = readFileSync(file, 'utf8').split('\n');
    const blocks = [];
    let current = null;
    for (const [index, line] of lines.entries()) {
        const trimmed = line.trim();
        if (!/^(\/\/|\/\*|\*)/.test(trimmed)) {
            current = null;
            continue;
        }
        const text = trimmed
            .replace(/^\/\*+|^\/\/+|^\*+\/?/, '')
            .replace(/\*\/$/, '')
            .trim();
        if (current) {
            current.text += ` ${text}`;
            current.segments.push({ line: index + 1, text });
        } else {
            blocks.push((current = { file, line: index + 1, text, segments: [{ line: index + 1, text }] }));
        }
    }
    return blocks;
}

/** The source line a citation sits on — a 50-line header is not an address. */
const lineOf = (block, spelling) =>
    block.segments.find((segment) => segment.text.includes(spelling))?.line ?? block.line;

/** Split on sentence ends only where a new sentence plausibly starts — `adw-tab-view.ts` must not split. */
const sentencesIn = (text) => text.split(/(?<=\.)\s+(?=[A-Z`(])/);

/**
 * A sentence, cut where it turns. The claim arms read CLAUSES because a sentence is not one
 * claim: three TRUE ones were rejected while they read whole sentences, e.g. "The browser works
 * in CSS pixels …, so ONLY NativeScript drives SIDEBAR_WIDTH_VECTORS", credited to the browser
 * for naming it. Stating single-renderer coverage NAMES the other renderer, or the table that is
 * not covered, in the same sentence. The tree was green only because its reasons had been worded
 * around that — split browser and NativeScript into two sentences, write "these rows" instead of
 * the table's name — and dodged by wording is not satisfied.
 *
 * The marker STARTS the next clause, so the contrasted half is still read; it just stops
 * inheriting the claim from the half before it.
 */
const CLAUSE_TURN = /(?=\b(?:but|unlike|neither|nor|rather than|instead|whereas|while|except|not|no|none|only)\b)/i;
const clausesIn = (sentence) => sentence.split(CLAUSE_TURN);

/**
 * The tables a citation names. `missing` is what the spelling promised and the tree does not
 * have — a name or a pair half. A glob that expands to nothing is not in `found` at all.
 */
function citationsIn(text, declared) {
    const found = [];
    for (const match of text.matchAll(CITATION)) {
        const [spelling, globPrefix, pairHead, pairTail] = match;
        if (globPrefix) {
            const expanded = [...declared].filter((name) => name.startsWith(globPrefix));
            // A glob that expands to NOTHING is not a citation: these trees are ports of C and
            // cite upstream constant families the same way (`GTK_STATE_FLAG_*`, `O_*`). Reading
            // one as a broken citation blocked every merge — this gate has no `paths:` filter.
            if (expanded.length === 0) continue;
            found.push({ spelling, kind: 'glob', index: match.index, names: expanded, missing: [] });
        } else if (pairHead) {
            const shared = pairHead.slice(0, pairHead.lastIndexOf('_') + 1);
            const expanded = [`${pairHead}_VECTORS`, `${shared}${pairTail}`];
            found.push({
                spelling,
                kind: 'pair',
                index: match.index,
                names: expanded.filter((name) => declared.has(name)),
                missing: expanded.filter((name) => !declared.has(name)),
            });
        } else {
            const known = declared.has(spelling);
            found.push({
                spelling,
                kind: 'name',
                index: match.index,
                names: known ? [spelling] : [],
                missing: known ? [] : [spelling],
            });
        }
    }
    return found;
}

/**
 * The count word immediately before a citation — only for a spelling that CAN expand to several
 * tables. A plain name always expands to one, so the only count that passes is "one", and "the
 * three TAB_TOOLTIP_VECTORS rows below" fails on an arity nobody stated. Digits were already
 * excluded for that reason ("at 96 dpi ADW_LENGTH_UNIT_VECTORS" is arithmetic).
 */
function statedCount(sentence, index, kind) {
    if (kind === 'name') return undefined;
    const before = sentence.slice(0, index).replace(/[`'"\s]+$/, '');
    const word = /([A-Za-z]+|\d+)$/.exec(before)?.[1];
    if (!word) return undefined;
    if (/^\d+$/.test(word)) return kind === 'glob' ? Number(word) : undefined;
    const spelled = COUNT_WORDS.indexOf(word.toLowerCase());
    return spelled === -1 ? undefined : spelled;
}

const tables = walk(CONFORMANCE_DIR).flatMap(tablesIn);
if (tables.length === 0) {
    console.error('check-adwaita-conformance-drivers: found no vector tables — the scan is broken.');
    process.exit(1);
}

const names = tables.map((table) => table.name);
const declared = new Set(names);
const suites = [...RENDERERS, { label: 'adwaita-core', dir: CORE_SUITE_DIR }].map((suite) => ({
    ...suite,
    ...suiteDrivers(suite.dir, names),
}));
const byLabel = new Map(suites.map(({ label, driven }) => [label, driven]));
const byRenderer = new Set(RENDERERS.flatMap(({ label }) => [...byLabel.get(label)]));
const byCore = byLabel.get('adwaita-core');

/** The `CORE-ONLY:` reason a table carries, as one line. */
const reasons = new Map();
for (const table of tables) {
    const lines = table.header.split('\n');
    const start = lines.findIndex((line) => line.includes(CORE_ONLY_MARKER));
    if (start === -1) continue;
    const text = lines
        .slice(start)
        .map((line) => line.trim().replace(/^\/\/+|^\*+\/?/, ''))
        .join(' ')
        .replace(/\*\/\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
    reasons.set(table.name, text);
}

const claimUnitsIn = (text) => sentencesIn(text).flatMap(clausesIn);

/** The tables a reason offers AS ITS COVERAGE — a citation whose own clause says so. */
function coverageCitedIn(reason) {
    const cited = [];
    for (const clause of claimUnitsIn(reason)) {
        if (!COVERAGE_PHRASING.test(clause)) continue;
        for (const citation of citationsIn(clause, declared)) cited.push(...citation.names);
    }
    return cited;
}

/**
 * Does the exemption chain from `name` end at a table a renderer actually drives?
 * One hop is the common case (an intermediate step naming its composed result); the
 * about-dialog licence tables are three hops deep, and a chain that only ever cites
 * other exempt tables is the shape this arm exists to reject.
 */
function reachesADriver(name, seen = new Set()) {
    if (byRenderer.has(name)) return true;
    if (seen.has(name)) return false;
    seen.add(name);
    const reason = reasons.get(name);
    if (!reason) return false;
    return coverageCitedIn(reason).some((cited) => cited !== name && reachesADriver(cited, seen));
}

const failures = [];
/** What each arm actually resolved. A gate that reports only "green" cannot show it ran. */
const resolved = {
    chains: 0,
    citations: 0,
    both: 0,
    suite: 0,
    counted: 0,
    exempted: 0,
    specs: 0,
    promises: 0,
    outside: 0,
    tree: 0,
};

// TREE arm. Runs BEFORE the table arm, because it decides which tables are driven.
const treeTables = new Set();
{
    let source = null;
    try {
        source = readFileSync(TREE_BINDING, 'utf8');
    } catch {
        failures.push(
            `${rel(ROOT, TREE_BINDING)}: the tree binding is gone, so nothing joins an authored tree to a ` +
                'vector row and this arm credits nobody. Restore it, or delete the arm with it.',
        );
    }
    if (source !== null) {
        const code = stripComments(source);
        const listed = /export const SHARED_TREE_TABLES\s*=\s*\[([\s\S]*?)\]/.exec(code)?.[1] ?? '';
        for (const [, name] of listed.matchAll(/'([A-Z][A-Z0-9_]*_VECTORS)'/g)) treeTables.add(name);
        // What the binding actually IMPORTS FOR VALUE. The two must agree: a name in the
        // list that no import backs is a coverage claim with nothing behind it, and a table
        // imported but left off the list makes this arm under-credit the renderers driving
        // it. Import clauses and not every occurrence, because a DECLARATION naming the
        // table it does NOT join ("SHORTCUT_LABEL_VECTORS is deliberately off
        // SHARED_TREE_TABLES") is the opposite of a join, and reading it as one accused the
        // honest wording — the same shape the CLAUSE_TURN split exists for one arm over.
        const read = new Set(
            [...code.matchAll(/import\s*\{([^}]*)\}\s*from/g)].flatMap(([, clause]) =>
                [...clause.matchAll(/\b([A-Z][A-Z0-9_]*_VECTORS)\b/g)].map(([, name]) => name),
            ),
        );
        for (const name of treeTables) {
            if (!declared.has(name)) {
                failures.push(`${rel(ROOT, TREE_BINDING)}: lists ${name}, which no conformance file declares.`);
            } else if (!read.has(name)) {
                failures.push(
                    `${rel(ROOT, TREE_BINDING)}: lists ${name} as tree-driven while nothing in the file reads ` +
                        'it, so no authored tree can reach a row of it. Join it, or drop it from the list.',
                );
            }
        }
        for (const name of read) {
            if (declared.has(name) && !treeTables.has(name)) {
                failures.push(
                    `${rel(ROOT, TREE_BINDING)}: joins ${name} to the tree without listing it in ` +
                        'SHARED_TREE_TABLES, so every renderer driving it through a tree goes uncredited here.',
                );
            }
        }
        if (treeTables.size === 0) {
            failures.push(
                `${rel(ROOT, TREE_BINDING)}: SHARED_TREE_TABLES is empty — the scan is broken, or the binding ` +
                    'no longer reaches any table.',
            );
        }
    }

    // Which suites RUN a tree driver. Liveness comes from `suite-registration.mjs` for the
    // same reason the SUITE arm's does: naming is not running, and the cheap second
    // derivation of that fact is what opened #1365.
    const treeDrivers = [];
    for (const { label, dir, renderer } of TREE_DRIVER_DIRS) {
        const { live } = readSuiteRegistration(dirname(dir));
        let driversForLabel = 0;
        for (const file of walk(dir)) {
            if (
                !file.endsWith('.spec.ts') ||
                !new RegExp(`\\b${TREE_ENTRY}\\b`).test(withoutComments(readFileSync(file, 'utf8')))
            )
                continue;
            if (!live.has(file)) {
                failures.push(
                    `${rel(ROOT, file)}: drives the shared authored tree, but no test entry of ${label} hands ` +
                        `its suite to \`run({…})\` — so it runs NOWHERE. Register it, or delete it.`,
                );
                continue;
            }
            driversForLabel += 1;
            treeDrivers.push({ label, renderer });
        }

        // PER-ENTRY, not global — see the comment on TREE_DRIVER_LEDGER above for why.
        const reason = TREE_DRIVER_LEDGER[label];
        if (treeTables.size > 0 && driversForLabel === 0) {
            if (reason === undefined) {
                failures.push(
                    `${label}: no live suite under ${rel(ROOT, dir)} calls \`${TREE_ENTRY}\` — this entry of ` +
                        'TREE_DRIVER_DIRS has lost its tree driver. Add one back, or add a ' +
                        `"${label}" entry to TREE_DRIVER_LEDGER saying why it cannot drive the tree yet.`,
                );
            } else if (reason.trim().length < MIN_REASON) {
                failures.push(
                    `TREE_DRIVER_LEDGER["${label}"]: a ${reason.trim().length}-character reason, under the ` +
                        `${MIN_REASON}-character floor the sibling ledgers set: "${reason.trim()}". Say why ` +
                        `${label} has no live suite under ${rel(ROOT, dir)} calling \`${TREE_ENTRY}\`.`,
                );
            }
        } else if (driversForLabel > 0 && reason !== undefined) {
            failures.push(
                `TREE_DRIVER_LEDGER["${label}"]: ${label} drives the shared tree again now — drop the entry.`,
            );
        }
    }
    resolved.tree = treeDrivers.length;
    if (treeTables.size > 0 && treeDrivers.length === 0) {
        failures.push(
            `${rel(ROOT, TREE_BINDING)}: joins ${treeTables.size} table(s) to the authored corpus and no live ` +
                'suite drives it. ADR 0051 exists because a corpus nothing builds proves nothing.',
        );
    }
    // A renderer that RUNS a tree driver drives every table the binding joins — which is the
    // credit this arm exists to give. `gtk-host` is on the driver list and off this one.
    for (const { label, renderer } of treeDrivers) {
        if (!renderer) continue;
        for (const name of treeTables) {
            byLabel.get(label).add(name);
            byRenderer.add(name);
        }
    }
}

// SUITE arm. The arms below key off which tables are driven, so a spec that names a table
// while running nowhere would otherwise surface one step downstream, as "driven only by the
// core suite" pointing at the TABLE — sending the reader to the file that is fine. Name the
// spec instead: it is the thing to fix, and it is a defect even where another live spec
// happens to drive the same table.
for (const { label, dead, opaque, drivers } of suites) {
    resolved.specs += drivers;
    for (const entry of opaque) {
        failures.push(
            `${rel(ROOT, entry)}: this gate cannot tell what the ${label} entry registers — no ` +
                `\`run({…})\`, no delegation to a sibling entry, nothing called by hand. Until it can, ` +
                `"driven" is unknowable here rather than false.`,
        );
    }
    for (const { file, named } of dead) {
        failures.push(
            `${rel(ROOT, file)}: names ${named.join(', ')}, but no test entry of ${label} hands its ` +
                `suite to \`run({…})\` — so it runs NOWHERE and drives nothing. Register it, or delete it.`,
        );
    }
}

for (const table of tables) {
    const where = `${rel(ROOT, table.file)}:${table.line} → ${table.name}`;
    if (byRenderer.has(table.name)) {
        // The exemption is a claim about TODAY. Without this direction it only ever
        // ratchets one way: a table that gains a driver keeps its excuse forever, and
        // the next reader takes "CORE-ONLY" for the current state of the port.
        if (reasons.has(table.name)) {
            failures.push(
                `${where}: renderer-driven, but still carries "${CORE_ONLY_MARKER}" — it landed, drop the marker.`,
            );
        }
        continue;
    }
    if (!byCore.has(table.name)) {
        failures.push(`${where}: driven by NOTHING — not even the core suite.`);
        continue;
    }
    const reason = reasons.get(table.name);
    if (reason === undefined) {
        failures.push(
            `${where}: driven only by the core suite. Either drive it from a renderer, or state why not ` +
                `with a "${CORE_ONLY_MARKER} <reason>" line in the table's own header.`,
        );
        continue;
    }
    resolved.exempted += 1;
    // An exemption either rests on another table and NAMES it — as coverage (chain-resolved
    // below) or as a precedent, whose own header the table arm holds — or rests on nothing and
    // is a GAP with somewhere to close it from. The third shape reads like coverage and names
    // nothing: `CORE-ONLY: both renderers exercise this through their real widgets` passed
    // every arm. Three of the 43 were that shape; two were measurably false.
    const named = citationsIn(reason, declared)
        .flatMap((citation) => citation.names)
        .filter((name) => name !== table.name);
    const coverage = coverageCitedIn(reason).filter((name) => name !== table.name);
    if (named.length === 0 && !GAP_REASON.test(reason)) {
        failures.push(
            `${where}: its ${CORE_ONLY_MARKER} reason names no table, so no part of it is checkable. ` +
                `Name the table whose coverage makes this one redundant, or spell it ` +
                `"${CORE_ONLY_MARKER} GAP — <why no renderer can drive it>. Tracked in #<issue>".`,
        );
    }
    // A reason naming a spec OUTSIDE this script's renderer set is held against that
    // spec: the file exists, and it names the table where the code can see it.
    for (const [, spec] of reason.matchAll(OUTSIDE_DRIVER)) {
        const absolute = join(ROOT, spec);
        let driver;
        try {
            driver = readFileSync(absolute, 'utf8');
        } catch {
            failures.push(
                `${where}: its ${CORE_ONLY_MARKER} reason names ${spec} as the suite that drives it, ` +
                    'and that file does not exist. A reason that points at nothing is prose wearing a path.',
            );
            continue;
        }
        resolved.outside += 1;
        if (!new RegExp(`\\b${table.name}\\b`).test(stripComments(driver))) {
            failures.push(
                `${where}: its ${CORE_ONLY_MARKER} reason names ${spec} as the suite that drives it, ` +
                    `but that file does not name ${table.name} outside a comment. Either it stopped ` +
                    'driving the table — which is the deletion this arm exists to catch — or the reason ' +
                    'names the wrong file.',
            );
        }
    }
    // Regardless of what a GAP cites — several name the table they USED to be exempted by.
    if (GAP_REASON.test(reason) && !GAP_ANCHOR.test(reason)) {
        failures.push(`${where}: a ${CORE_ONLY_MARKER} GAP with no issue anchor has no owner and no retirement.`);
    }
    for (const name of coverage) {
        resolved.chains += 1;
        if (reachesADriver(name)) continue;
        failures.push(
            `${where}: its reason cites ${name} as the coverage that makes this table redundant, but ` +
                `no chain of citations from ${name} reaches a table any renderer drives.`,
        );
    }
}

// PROMISE arm. Every arm below starts at a citation, so a header that promises renderer
// coverage without naming a table reaches none of them. This one starts at the CODE
// instead: the tables a spec IMPORTS are what it is about, and where not one of them
// reaches a renderer — directly or through an exemption chain — any renderer coverage
// claim in that file is false, whatever words it is written in. That is why it needs no
// new prose matcher precise enough to be argued with: the condition is already decided
// before a clause is read.
for (const file of walk(CORE_SUITE_DIR)) {
    if (file.startsWith(CONFORMANCE_DIR) || !file.endsWith('.spec.ts')) continue;
    // From the code, with comments blanked — the same rule as the TABLE arm, and for the
    // same reason: a claim must not supply its own evidence.
    const code = withoutComments(readFileSync(file, 'utf8'));
    const about = names.filter((name) => new RegExp(`\\b${name}\\b`).test(code));
    if (about.length === 0 || about.some((name) => reachesADriver(name))) continue;
    resolved.promises += 1;
    for (const block of commentBlocks(file)) {
        for (const clause of claimUnitsIn(block.text)) {
            if (DENIAL.test(clause) || !RENDERER_WORD.test(clause) || !COVERAGE_PHRASING.test(clause)) continue;
            failures.push(
                `${rel(ROOT, file)}:${block.line}: promises renderer coverage — "${clause.trim()}" — while no ` +
                    `renderer drives ${about.join(', ')} and no exemption chain from them reaches one. ` +
                    `Drive them from a renderer, or say what is actually true here.`,
            );
        }
    }
}

// The CLAIM arm runs over the whole surface, not just table headers: two of the three
// false claims #1072 shipped were in prose ABOUT a table rather than above one, and
// `adw-data-grid.ts` put its "Both ports" a renderer-tree away from any conformance file.
for (const dir of [CORE_SUITE_DIR, ...RENDERERS.map((renderer) => renderer.dir)]) {
    for (const block of walk(dir).flatMap(commentBlocks)) {
        for (const clause of claimUnitsIn(block.text)) {
            const citations = citationsIn(clause, declared);
            if (citations.length === 0) continue;
            for (const citation of citations) {
                const where = `${rel(ROOT, block.file)}:${lineOf(block, citation.spelling)}`;
                resolved.citations += 1;
                for (const name of citation.missing) {
                    failures.push(`${where}: names ${name}, which no conformance file declares.`);
                }
                const stated = statedCount(clause, citation.index, citation.kind);
                if (stated !== undefined) {
                    resolved.counted += 1;
                    if (stated !== citation.names.length) {
                        failures.push(
                            `${where}: says ${stated} ${citation.spelling} table(s); the tree declares ${citation.names.length}.`,
                        );
                    }
                }
                if (citation.names.length === 0) continue;
                if (BOTH_CLAIM.test(clause)) {
                    resolved.both += 1;
                    for (const { label } of RENDERERS) {
                        const undriven = citation.names.filter((name) => !byLabel.get(label).has(name));
                        if (undriven.length > 0) {
                            failures.push(
                                `${where}: claims BOTH renderers cover ${citation.spelling}, but ${label} drives ` +
                                    `none of ${undriven.join(', ')}.`,
                            );
                        }
                    }
                }
                for (const { label, pattern } of SUITE_CLAIMS) {
                    if (!pattern.test(clause) || !COVERAGE_VERB.test(clause)) continue;
                    resolved.suite += 1;
                    const undriven = citation.names.filter((name) => !byLabel.get(label).has(name));
                    if (undriven.length > 0) {
                        failures.push(
                            `${where}: credits the ${label} suite with ${undriven.join(', ')}, which it does not drive.`,
                        );
                    }
                }
            }
        }
    }
}

// MODULE arm. Everything above is keyed by TABLE, so a core module with no table is
// not under-covered by this gate — it is INVISIBLE to it. `breakpoint`, `color-scheme`,
// `scrolling` and `toast` had no vector table at all, three of them named in
// packages/web/AGENTS.md as the core's flagship shared behaviour, and the ledger that
// reported "156 tables, every one driven or explained" said nothing about any of them.
const conformanceFiles = walk(CONFORMANCE_DIR);
const conformanceSource = conformanceFiles.map((file) => readFileSync(file, 'utf8')).join('\n');
const openTodos = readOpenTodos(ROOT);

/** Does this module export anything a renderer could be held to? */
const HAS_BEHAVIOUR = /^export\s+(?:async\s+)?(?:const|function|class|let|var|enum|default)\b/m;

for (const file of walk(CORE_SUITE_DIR)) {
    // Recursive, unlike the readdir this arm started with: the arm exists because the table arm
    // had an invisible set, and a non-recursive scan reproduces that one directory down.
    if (file.startsWith(CONFORMANCE_DIR) || file.endsWith('.spec.ts')) continue;
    // A test ENTRY is not a core module. `test.android.mts` exports `runAndroidGObjectSuites`
    // so the APK's own code can inject `requireGi` — an export, so HAS_BEHAVIOUR matched and
    // this arm demanded vectors for the harness that RUNS the vectors. The shared
    // `isTestEntry` and not an extension check: its three `test.*.mts` siblings export
    // nothing and were invisible here by accident, not by rule.
    if (isTestEntry(basename(file))) continue;
    const module = rel(CORE_SUITE_DIR, file).slice(0, -3);
    if (module === 'index') continue;
    const source = readFileSync(file, 'utf8');
    // Skipping a types-only module is DERIVED, not allowlisted — there is nothing to vector, so
    // demanding vectors forces the author to invent a table or a ledger item.
    if (!HAS_BEHAVIOUR.test(source)) continue;
    const where = rel(ROOT, file);
    // A VALUE import: `import type { AdwLengthUnit } from '../length-unit.js'` borrows a name
    // for a field and proves nothing, and it was the whole of what covered `length-unit.ts`.
    const valueImport = new RegExp(`import\\s+(?!type\\b)[^;]*?from '\\.\\./${module}\\.js'`);
    const covered =
        conformanceFiles.some((candidate) => toPosixPath(candidate).endsWith(`/${module}.ts`)) ||
        valueImport.test(conformanceSource);
    const reason = MODULE_REASONS[module];
    if (covered) {
        if (reason)
            failures.push(`${where}: listed in MODULE_REASONS, but conformance covers it now — drop the entry.`);
        continue;
    }
    if (!reason) {
        failures.push(
            `${where}: no conformance file is named after it and none imports it for value, so nothing ` +
                `tables its behaviour. Add vectors for it, or a MODULE_REASONS entry saying which table carries them.`,
        );
        continue;
    }
    if (reason.table && !declared.has(reason.table)) {
        failures.push(`${where}: MODULE_REASONS points at ${reason.table}, which no conformance file declares.`);
    }
    // A `table:` naming an undriven table says where the vectors LIVE and nothing about who is
    // held to them. Left at `declared.has()`, the entry reads as resolved either way.
    if (reason.table && declared.has(reason.table) && !byRenderer.has(reason.table) && !reason.gap) {
        failures.push(
            `${where}: its vectors live in ${reason.table}, which no renderer drives either — so no ` +
                `renderer is held to this module. That is a gap; give the entry a ledger heading too.`,
        );
    }
    if (reason.gap && !openTodos.includes(`### ${reason.gap}`)) {
        failures.push(`${where}: MODULE_REASONS calls this a gap under "${reason.gap}", which is not an open item.`);
    }
}

if (failures.length > 0) {
    console.error(`check-adwaita-conformance-drivers: ${failures.length} finding(s):\n`);
    for (const failure of new Set(failures)) console.error(`  - ${failure}`);
    console.error(
        `\nA table with no renderer behind it asserts a derivation against itself. That is sometimes right —\n` +
            `an intermediate step whose composed result IS renderer-driven — and sometimes a silent gap. The\n` +
            `marker is what tells a reader which, in the place they are already looking — so the marker's own\n` +
            `reason is resolved against the tree, because a false "both renderers drive it" reads as a reason\n` +
            `not to look.`,
    );
    process.exit(1);
}

console.log(
    `check-adwaita-conformance-drivers: ${tables.length} vector tables driven from ${resolved.specs} live ` +
        `spec(s) and ${resolved.tree} live tree driver(s) over ${treeTables.size} joined table(s), ` +
        `${resolved.exempted} core-only, ` +
        `${resolved.chains} coverage chain(s) walked to a driver. Read ${resolved.citations} prose citation(s), ` +
        `of which ${resolved.both} both-renderer claim(s), ${resolved.suite} single-suite claim(s) and ` +
        `${resolved.counted} counted glob(s) were resolved against the tree, and read the header of ` +
        `${resolved.promises} spec(s) no renderer stands behind.`,
);
