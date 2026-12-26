# `@gjsify/blueprint`

The Blueprint parser, the GtkBuilder XML it emits, and the corpus of reference-compiler
goldens both are measured against.

**The parser is here now, and the corpus came first — that was the point.** [ADR
0053](../../../docs/adr/0053-blueprint-parsed-in-repo.md) decided that Blueprint is parsed in
this repository and that `blueprint-compiler` stops being a build dependency and becomes the
oracle a parser is measured against — and its § Implementation puts this package first,
because *"a harness with nothing to compare reports green while proving nothing"*.

**The shadow run is silent, and since ADR 0053 Amendment 3 the build takes it:**
`@gjsify/vite-plugin-blueprint` calls `parseBlueprint` + `emitGtkBuilderXml` and spawns nothing,
with no fallback to the binary. `corpus/divergences.mjs` is where a disagreement would be
recorded, per line and with a reason; how many it excuses is printed by stage C on every run and
is deliberately not restated here.
Its own header says what used to be in it — the last entry was an enum property of a class that
is not a widget (`GtkSizeGroup.mode`), which had no join to its enum until the `@girs`
vocabulary stopped being a widget-only vocabulary. Every construct the subset refuses is
refused by name, held by a corpus of its own.

## What is in here

| Path | What it holds |
|---|---|
| `corpus/rules/*.blp` | one small file per language rule |
| `corpus/rules/*.ui` | what `blueprint-compiler compile` produces from each |
| `corpus/refused/*.blp` | one small file per construct the subset does NOT hold, each refused by name and by line |
| `corpus/real/*.ui` | the same, for the 56 `.blp` files this repo already builds |
| `corpus/manifest.mjs` | which rule each file isolates, and which compiler produced the goldens |
| `corpus/manifest.d.mts` | its types, hand-written like `src/index.d.mts` — what lets a TypeScript consumer read a refusal's line rather than copy it |
| `corpus/expectations.mjs` | the `SharedNode` tree each rule file must project to, hand-written |
| `corpus/real-expectations.mjs` | the same for the 56 real files |
| `corpus/divergences.mjs` | where the in-repo parser and the reference compiler still disagree |
| `src/index.mjs` | the package's whole surface: one compile, the five seams it needs, and what it throws |
| `src/errors.mjs` | both error classes — the refusal is part of the contract, so it is not two homes |
| `src/index.d.mts` | the types for those, hand-written — there is no build step |
| `src/ast.d.mts` | the shape a `.blp` parses into — the contract between the three below |
| `src/parser.mjs` | `.blp` text → AST, or a hard error naming its line |
| `src/emit-xml.mjs` | AST → GtkBuilder XML |
| `src/resolve-ident.mjs` | what a bare identifier means — a member's number, an ARIA name's element, a type's GType name — read from the `@girs` vocabulary |
| `src/builtin-types.mjs` | Blueprint's own type keywords (`string`, `bool`, `int`, …) and the GType each means — the one table here that is NOT `@girs`-derived, with the argument for why in its header |
| `src/number-literal.mjs` | one reading of a number's spelling: the parser refuses through it, both exits read through it |
| `src/project.mjs` | AST → `SharedNode`, with every loss named at the seam |
| `src/shared-node.d.mts` | that exit's node shape and loss record — a RESTATEMENT of `SharedTreeNode` in `@gjsify/adwaita-core`, with the two reasons it cannot import it, held to the original by `scripts/check-shared-tree-shape.mjs` |

The real files are listed **by path** and read from where they live. A copy would be a second
transcript that drifts from the file the build actually compiles, and it would keep passing
while it drifted.

## Using it

```js
import { emitGtkBuilderXml, gtypeName, parseBlueprint, resolveIdent } from '@gjsify/blueprint';
// and what a refusal is, because clause 3 makes it part of the contract:
import { BlueprintEmitError, BlueprintSyntaxError } from '@gjsify/blueprint';
```

One compile is `parseBlueprint` then `emitGtkBuilderXml`, and the emitter reaches introspection
through five optional seams (`EmitOptions`) that `resolve-ident.mjs` answers from the `@girs`
vocabulary. Those seven names plus the two error classes are the whole surface, and
`scripts/check-blueprint-corpus.mjs` imports the package by this specifier — so a dropped export
is a red gate and not a discovery made later by a consumer.

**Both classes carry `file` and `line` as FIELDS, and `BlueprintSyntaxError` a `column` besides.**
A consumer that had to regex `blueprint: line 8: …` out of a message would be pinned to the
wording of a sentence written to be read. `BlueprintEmitError` has no column because an AST node
has a line and nothing finer — see the header of `src/errors.mjs`.

`src/project.mjs` is deliberately NOT on it. The `SharedNode` projection is ADR 0053 clause 1's
second, declared-lossy exit; its only caller is stage D of that same gate, one directory over, and
nothing outside this repository has asked for a shape whose whole point is what it drops.

The package is on the release train, and it had to be: `@gjsify/vite-plugin-blueprint` is
published and tier 1, and `scripts/verify-published-closure.mjs` refuses a release-pinned edge
from a published package to a `private` target — npm would resolve the NAME to whatever unrelated
package owns it. The first publish is still a human step, because OIDC cannot create a package
name, and it is queued in `status/pending-npm-bootstrap.json` until a maintainer does it.

## Running it

```sh
node scripts/check-blueprint-corpus.mjs                   # from the repo root
node scripts/check-blueprint-corpus.mjs --write           # re-derive every golden
node scripts/check-blueprint-corpus.mjs --require-oracle  # …and refuse to skip stage B

# and the measurement that is NOT the corpus: the same parser over `.blp` nobody here wrote,
# from nine pinned upstreams. Needs the binary, the tree's @girs pins, and the network once.
node scripts/blueprint-wild-sweep.mjs --help
node scripts/blueprint-wild-sweep.mjs --dry-run           # the pinned sources, fetch nothing
```

Beside it, the census — what the real `.blp` files in the tree actually use:

```sh
node scripts/report-blueprint-census.mjs              # at HEAD
node scripts/report-blueprint-census.mjs 3e12aefe1a^  # …or at any revision
node scripts/report-blueprint-census.mjs --markdown   # ADR 0053's table block
node scripts/check-blueprint-census.mjs               # the ADR still matches the tree
```

The reporter derives its file list from `git ls-tree`, so an older revision reproduces that
revision's numbers. ADR 0053 § Context does not transcribe its table — it carries the
`--markdown` output verbatim, and the gate fails when the two drift. That arrangement exists
because the hand-count it replaced went stale the moment a twelfth `.blp` landed and nothing
noticed, so a failure there is fixed by pasting the measurement, never by editing a number.

Stage A — corpus complete and each file listed once, expectations structurally valid and
projecting as many objects as their golden holds, every refusal listed with the line and the
text its error must carry, no tracked `.blp` left unprobed — runs anywhere. Stage B recompiles every file and diffs it, and needs `blueprint-compiler` on
`PATH`; where it is absent the run says so by name rather than reporting a quiet green. In CI
both stages run in `tree-checks` — the one job with no classifier gate, on the image that
bakes the compiler — and with `--require-oracle`, because an announced skip is honest on a
laptop and a hole in the one run that is supposed to prove something.

Stage C runs the in-repo parser and emitter over every file and diffs the result against the
goldens. A disagreement fails unless `corpus/divergences.mjs` says why, and it says why per
LINE: an entry excuses the lines it lists and every other line of that file is held to the
golden. An entry for a file that no longer disagrees fails too, and so does a listed line that
now agrees, so the ledger cannot only grow — and that second direction is what retired the
last eleven entries, as eleven failures saying "delete me" rather than a hand edit. Stage D
runs the projection over the same files and holds the hand-written `SharedNode` trees and
their declared losses against it, which is what turns them from a claim into an oracle.
Stage E runs the same pipeline over every file under `corpus/refused/` and holds the XML exit to
a hard error that names the construct and the line, and the projection to what the manifest
records of it — the one stage that can measure ADR 0053 clause 3, because stages C and D see
only what the parser accepts. Where the oracle is present, stage B
also records what it does with each refused file, so the table says which refusals are limits
of the subset (the oracle compiles the file) and which are errors the two compilers share.
None of these stages needs a compiler — only the committed goldens — so all run on every
runner, and none has a skip path: the parser, the emitter, the resolver and the projection
live in this repository, so a missing one is a deletion and fails rather than skipping.

If stage B fails on a version mismatch, that is not noise. [ADR 0053 clause
5](../../../docs/adr/0053-blueprint-parsed-in-repo.md): after an upstream release, a run that
starts reporting **is** the upgrade notice. Re-derive with `--write`: it names every golden
whose bytes moved and moves `ORACLE.version` in `corpus/manifest.mjs` itself, so the goldens
and the version that produced them land in one commit — then read that diff, because it is
the notice.

## What the goldens settled

Each of these is reproducible from the `.ui` file named. They are written up here and not
beside the data, and the header of `corpus/manifest.mjs` says why: they are findings about the
corpus rather than facts about that table, and a second copy of them next to the data is what
would drift.

1. **Emission needs introspection, not just a parse.** `orientation: vertical` leaves the
   compiler as `<property name="orientation">1</property>` (`rules/03-property-enum.ui`). ADR
   0053 reserved the typelib for *validation*; enum-valued properties mean the emitter needs
   GIR knowledge too, which is [§ Amendment
   1](../../../docs/adr/0053-blueprint-parsed-in-repo.md).
2. **`@girs` supplies it — and it took two releases, not one.** The number behind a nick
   (`ENUM_VALUES`, ts-for-gir [#465](https://github.com/gjsify/ts-for-gir/pull/465), `@girs`
   4.8.0) is only half; the other half is WHICH enum a property is (`PROP_ENUMS`,
   [#467](https://github.com/gjsify/ts-for-gir/pull/467), 4.9.0), and without it the emitter
   would have had to search the nick lists for an enum with a member called `never` and guess
   between the several that have one. `src/resolve-ident.mjs` does both lookups, from a pinned
   npm dependency rather than an installed typelib, so stage C keeps running on a runner with
   no GNOME on it.
3. **The member spelling is not the nick spelling.** Blueprint writes a member with
   UNDERSCORES and the GIR keys it with hyphens: `halign: baseline_fill` is `4` and
   `halign: baseline-fill` is an error (`rules/03-property-enum.ui`).
4. **A flag set is not numbered, and a lone flag is.** `input-hints: word_completion |
   lowercase` stays `word-completion|lowercase` — hyphenated, joined with no spaces — while
   `input-hints: lowercase` on its own is `8`: the oracle reads a `|`-joined set as flags and
   a single identifier as a literal, which it numbers whatever the type. The rule file held
   only the set, and the resolver returned the nick for both, until it held the second entry
   (`rules/27-property-flags.ui`). And the `|` carries a type check of its own: a set on an
   ENUM (`orientation: vertical | horizontal`) is "not a bitfield type" to the oracle, and the
   resolver emitted it by member count until `corpus/refused/flags-on-enum.blp` held it.
5. **Values are normalised, not copied.** `1.0` comes out as `1`, `0.25` and `0.5` unchanged
   (`rules/17-numeric-forms.ui`).
6. **`layout { }` and `accessibility { }` do not resolve through the widget.**
   `Gtk.Grid { Gtk.Label { layout { halign: center; } } }` emits `center`, because a layout
   entry belongs to `GtkGridLayoutChild` and not to the label (`rules/19-layout.ui`);
   `Gtk.Label { accessibility { orientation: vertical; } }` emits `1` although `GtkLabel` is
   not orientable at all, because the ARIA table answers there. The widget is the table
   nearest to hand and it is the wrong one in both blocks.
7. **An `accessibility { }` block is three kinds of element, not one — and the same is true
   of its values.** `label` is a `<property>`, `row-index` a `<relation>` and `checked` a
   `<state>`, all spelled alike in the block (`rules/20-accessibility.ui`). Which name is which
   IS in the vocabulary — the nick lists of `GtkAccessibleProperty`, `GtkAccessibleRelation`
   and `GtkAccessibleState`. The VALUE was not, and became so in `@girs` 5.1.0
   (`ARIA_VALUE_TYPES` + `ARIA_VALUE_ENUMS`, read from each member's own GIR documentation
   because `gtk_accessible_property_init_value` is C and not introspectable). The sharpest
   line in that golden is the pair of `<state>` elements: `checked: true` is `1` because the
   slot is a `GtkAccessibleTristate`, and `hidden: true` — the same four characters — stays
   `true` because that slot is a boolean. The emitter wrote `<property>` for every entry, and
   then the source spelling for every value, until this rule file held anything else. And it
   was thin a third time, found in review: with every `<state>` a boolean and every enum
   `<property>` an identifier, a rule keyed by ELEMENT kind — identifiers resolve on a property,
   booleans on a state — was byte-equal against the whole corpus. `pressed: mixed` is `2`, an
   identifier on a state and the tristate's third member, and holds it out. The greedy guess
   Amendment 1 refused — search every enum's nicks for the member, take the first hit — is held
   out too, but by no numbered line: on this GTK the ARIA enums sort first in `ENUM_VALUES` and
   win every collision (20 of 20 rows), so it is `refused/unknown-accessibility-member.blp` that
   catches it, by accepting `sideways`.
8. **A GType name is not namespace plus name, and the prefix is not ours to keep.**
   `Gio.ListStore` is `<object class="GListStore">`, and the emitter concatenated — right for
   `Gtk` and `Adw`, whose C prefix is the namespace, and silently wrong for any third `using`.
   The name became a resolver seam that refuses a namespace it has no vocabulary for
   (`corpus/refused/namespace-without-vocabulary.blp`) — and the projection, which concatenated
   the same way, takes the same seam, because a tag is the one thing that exit must spell right.
   The prefix itself was then a two-entry `Map` in `resolve-ident.mjs`, which is the hand-written
   table ADR 0053 clause 6 forbids, short enough not to look like one; it became a DERIVATION off
   the GTypes each vocabulary declares (their longest common prefix, backed off to a CamelCase
   boundary), and that derivation said of itself that it was a reading of the five namespaces then
   loaded and not a law about GIR: swept over the 135 GIRs installed on one workstation it gets 28
   of the 104 that declare a concrete class WRONG — `GdkX11` and eight `Gst*` among them — and it
   named the condition for its own deletion, *"none of the 28 publishes a vocabulary, so none is
   reachable; the day one does, the prefix has to come from upstream instead"*.
   **That day is the `@girs` 5.3.0 bump.** ts-for-gir #476 emits a vocabulary for every namespace a
   UI file can name, so all eight of those publish one now, and 5.3.0 ships the prefix itself as
   `PROVENANCE.identifierPrefixes`. The derivation is gone: measured on the 5.3.0 tarballs it
   answers `GdkX11`/`GdkWayland` where the GIR says `Gdk`, `GstAudio`/`GstGL`/`GstTest` where it
   says `Gst`, `GnomeB` where it says `Gnome` and the empty string for `Nice`, and reading the
   field gets all eight right and the nine loaded here unchanged.
   `rules/39-namespace-vocabulary.blp` holds two namespaces the corpus was not written against.
9. **The vocabulary is a widget vocabulary.** `Gtk.SizeGroup { mode: horizontal; }` emits
   `1` from the oracle and `horizontal` from the resolver, because `PROP_ENUMS` has no join
   for a class outside the widget tree — the last entry the shadow ledger held
   (`rules/29-enum-non-widget.ui`), retired by the `@girs` 5.2.0 bump in #1692.
10. **A type reference asks two different questions, and one table answers only one of them.** `<prefix><Name>` is checked against
    `DECLS` where the type is INSTANTIATED — a wrong prefix is then a refusal and not a class
    GtkBuilder resolves to nothing, and that is empirical rather than proved: over all 2182
    concrete classes in those GIRs there is no case where a wrong derivation still lands on a
    declared name, and `{FooBarOne, FooBarBarOne}` is the shape that would. It is NOT checked
    where a type is merely NAMED: `template $Foo: Gtk.Widget { }` is a file the oracle compiles,
    `DECLS` holds instantiable GTypes only, and applying the object position's check to a template
    parent refused all 19 abstract classes Gtk and Adw declare. The reference implementation draws
    the same line, in its own `tests/sample_errors/abstract_class.blp`.
    `rules/41-template-parent-abstract.blp` and `refused/abstract-instantiation.blp` are the two
    sides, and neither sweep could have found it — which is what a written rule file is for. The
    object half is a strengthening the merge-base did not have: `Gtk.Widget { }` used to emit
    `<object class="GtkWidget">` for a file the oracle rejects.
11. **The vocabulary gate was per NAMESPACE, it was upstream's, and it is closed.** ts-for-gir
    used to emit the `./vocabulary` subpath only for a namespace declaring a concrete `GtkWidget`
    descendant. `GtkSource`, `Shumate` and `WebKit` qualified; `Gdk`, `Gio` and `GObject` did not,
    although `Gdk.Cursor`, `Gio.ListStore` and `GObject.Object` are all legal in a `.blp` and all
    three appear in files the reference implementation compiles. Nothing in this package could
    close it, and this entry said the fix was upstream and that a namespace would then arrive as
    one import and one dependency line. ts-for-gir #476 landed it in `@girs` 5.3.0 — a vocabulary
    for every namespace a UI file can name — and that is exactly what the arrival cost:
    `rules/49-namespace-core-vocabulary.blp` is the three of them in one file, with
    `GListStore` and `GObject` as the two GType names no concatenation reaches. Measured over the
    wild sweep, closing it took the language corpus from 58 byte-equal to 62 and Muzika from 57 of
    58 to 58 of 58. **What is left refusing is not upstream's gate but this package's dependency
    set**, which is finite by construction and always was underneath — and 5.3.0 makes that set's
    COMPLETENESS checkable for the first time, because every vocabulary now names the siblings a
    join may reach into (`PROVENANCE.requiredVocabularies`) and `resolve-ident.mjs` refuses at
    import a list that is missing one. `refused/namespace-without-vocabulary.blp` holds the
    remainder with `GdkPixbuf`, whose C prefix is `Gdk`: the oracle writes `GdkPixbuf` where
    concatenation writes `GdkPixbufPixbuf`.
12. **Members on one line keep source order inside a menu too.** `submenu { item (…) label:
    "…"; }` emits the item first; the menu body had no `order` counter and the emitter's own
    comment called it a known gap that no file reached (`rules/26-one-line-members.ui`).
13. **The projection has to read a number's spelling as carefully as the XML exit does.**
    `margin-start: 1_000` projected as `null`, because `Number("1_000")` is `NaN`, while the
    XML exit had stripped the underscore all along — and with the underscore stripped,
    `-0x10` still did, because `Number()` reads no sign on a hex string, while the XML exit
    had split the sign off all along. Two exits, two readers, the second one wrong twice: both
    read through `src/number-literal.mjs` now, and the parser refuses `0xZZ` there by line, as
    the oracle does. Stage D caught both the moment `rules/17-numeric-forms.blp` held the form
    — the first defects that stage has found.

14. **An extern type is not a type with the sigil stripped.** `$MyWidget { }` — the form 49
    files and 58 sites need (ADR 0062) — emits `<object class="MyWidget">`, and a dotted
    `$Ns.Inner` CONCATENATES to `NsInner`, which is the one place concatenation is right
    rather than the fallback item 8 corrected. What the name cannot carry is the other half:
    nothing inside an extern object is resolved, because the class is in no GIR. Measured in
    one file, `rules/33-extern-unresolved.ui`: `$GtkBox { orientation: vertical; }` emits
    `vertical` and `Gtk.Box { orientation: vertical; }` emits `1`, under the identical
    `class="GtkBox"`. So extern-ness travels on `TypeRef.extern` and cannot be read back off
    the GType name — and it travels to TWO call sites, the object body and a `setters { }`
    target, which is why that file writes both.

    It is also the one spelling that reaches a namespace the resolver has no vocabulary for,
    and `rules/35-extern-real-class.blp` pins how far that goes. It was written when `Gio` was
    such a namespace: `$Gio.ListStore` does NOT reach `GListStore` — concatenation makes that
    `GioListStore`, a different class — while `$GListStore` does, because the C name is written
    out and GtkBuilder resolves the result. The `@girs` 5.3.0 bump loads `Gio`, so the dotted
    form now resolves too and `rules/49-namespace-core-vocabulary.blp` holds it; the extern rule
    is unchanged, and its file keeps measuring the same thing against a namespace one import
    further out. So the gate holds on the dotted form, the extern form asks for the GType by
    name, and the node's `extern: true` (ADR 0093) says the tag is a class the application
    registers — it reads nothing about whether the tag is unknown to a toolkit.

    **And extern-ness stops at the VOCABULARY, which rules 32-35 above could not show.**
    They probe properties and a `setters { }` target; a body may also hold `accessibility { }`,
    `layout { }`, `styles [ ]` and signals, and all four emit on an extern object exactly as on a
    GIR class — including `checked: true` becoming `<state name="checked">1</state>`, resolved
    against the ARIA table rather than against the widget. So an implementation that read
    properties in an extern body and refused a block would have been byte-equal on every one of
    rules 32-35. What found it was the CONSUMER: the 42 `.blp` of the pinned `refs/map-editor`
    write `styles [ ]` inside `$PixelRpgTilePalette`, properties inside a `$PixelRpgFloatingFab`
    under an `[overlay]`, and an extern PARENT on seven of their templates.
    `rules/57-extern-body-blocks.blp` is the four blocks in one extern object beside a real
    sibling writing the same property — the `vertical` / `1` pair of item 14, held one more time
    where a block could have hidden it — and `rules/58-extern-composition.blp` is the shape an
    application actually writes: an extern template with an extern parent and extern children in
    a `child:`, an `[overlay]` and a second named property at once.

15. **A `bind` has two output shapes and the source decides which — including by its
    brackets.** `bind labelOne.label` is `<property … bind-source="labelOne"
    bind-property="label"/>` and `bind (labelOne.label)` is a `<binding>` element wrapping a
    `<lookup>`: the same lookup, two outputs, told apart by nothing but a parenthesis. The
    collapsed form survives exactly ONE cast (`… as <string> as <string>` is the element form
    again) and is the only form that may carry flags — `Only bindings with a single lookup can
    have flags` is the oracle's own words for the same predicate. A cast between the identifier
    and the dot moves the id out of the lookup's text and into a nested `<constant>`. A parser
    that dropped parentheses as noise would emit the collapsed shape for a file the oracle
    refuses, which is why `ParenExpression` is a node in `ast.d.mts` rather than a formatting
    detail. `rules/42-expression-binding-shape.blp` is all seven shapes in one file.

16. **The one table in here that is not `@girs`-derived, and the measurement that proves it
    cannot be.** `as <string>` is `gchararray`, `as <int>` is `gint` — twelve keywords that
    belong to Blueprint's grammar, not to any GIR, so nothing in `@girs` has a row to key them
    by. That much is an argument; `as <double>` is the measurement. 0.20.4 writes **`gfloat`**
    for it, exactly as for `as <float>`, so a table derived from GObject's fundamentals would
    have said `gdouble` and been wrong on that row. `src/builtin-types.mjs` carries both the
    table and that reasoning, and `rules/46-expression-cast-builtins.blp` holds the twelve
    answers.

17. **A second thing `@girs` does not ship, and it has the same owner as item 11.** The oracle
    infers a type from a PROPERTY in two places: the middle of an uncast lookup chain
    (`a.parent.name` is `<lookup name="name" type="GtkWidget">`, read off `GtkLabel.parent`)
    and the return type of an uncast closure (`label: bind $f()` is
    `<closure … type="gchararray">`, read off `GtkLabel.label`). The vocabulary has no
    property-to-GType table — `OWN_PROPS` is a list of property NAMES and `PROP_ENUMS` joins
    only the enum-typed ones — so neither can be derived, and clause 6 forbids writing one out
    by hand. Both are refused by name and by line
    (`refused/binding-lookup-chain.blp`, `refused/expression-closure-untyped.blp`), and the fix
    is upstream in ts-for-gir where item 11's was — which is now the only one of the two still
    open, item 11's having shipped in `@girs` 5.3.0. Every closure in the 273-file wild corpus writes
    its cast; eight files in the reference implementation's `tests/samples` do not.

18. **`item` emits nothing, which is exactly why it needs a check of its own.** It is the
    implicit subject of a list-item expression, so `expr item as <Gtk.Entry>.visible` is
    `<lookup name="visible" type="GtkEntry"></lookup>` with an empty body. An emitter that
    simply skipped it therefore produced well-formed output for two files 0.20.4 rejects —
    `item` inside a `bind` (`"item" can only be used in an expression literal`) and `item` as a
    value rather than a lookup base (`"item" can only be used for looking up properties`). That
    is the `accepted-past-oracle` bucket, never seen in the wild corpus before and unreachable
    by any golden, because a golden exists only for a file both compilers accept.
    `refused/expression-item-in-bind.blp` holds it.

Most of these were found the same way: by asking a rule file that probed ONE shape of its
construct what the other shapes looked like. A rule file that probes one case proves nothing
about the others, and a construct nothing probes is one nothing prints either.

And one that writing the expectations found: `SharedNode.slot` carries both `[start]`
(a `<child type="start">`) and `content:` (a `<property name="content">`), so the projection
cannot be inverted. The header of `corpus/expectations.mjs` has that and the rest.

The two constructs beside it — the class a `template` DEFINES and the `id` a node is addressed
by — were losses until ADR 0066 gave each a field, which is why shipped `.blp` files project
without loss at all now and none did before. Both are held against the oracle's own bytes:
stage D compares `node.template` to the golden's `<template class="…">` and every `node.id` to
the golden's `id="…"`, so the two exits cannot describe one file's addressing differently.

The `_()` marking joined them under ADR 0067, held the same way — the golden's
`translatable="yes"` and `context="…"` against `node.translatable`, as a multiset, because the
emitter re-orders and the hand-written tree is what pins WHERE each marking sits. It reaches
the 26 markings that sit on a scalar property; the corpus's other 17 sit inside a menu, a value
list, a `responses` block, a closure or a `marks` list and leave with those. The file-level
`translation-domain` stays a loss: it is a fact about the file, and this shape is a tree.

The style classes joined them under ADR 0068, and they are the entry that shows why a per-KIND
census can hide a family: Blueprint spells one GTK property two ways, `styles ["flat"]` as a
block and `css-classes: ["flat"]` as a property value, and the projection named their losses
`styles` and `value-list`, so nothing had ever counted them together. Both fill `styleClasses`
now, through one reader the projection and the loss census both ask. The arm reads the golden's
two patterns — `<class name="…"/>` inside a `<style>` block, and the NEWLINE-separated text of a
`<property name="css-classes">` — and that newline is what decided the field is a list: a joined
string would have to pick one join and could not be held where the oracle picked the other.

Value-carrying extensions joined them under ADR 0072, in one field, `extensions`: a
`Gtk.StringList`'s `strings [ ]`, an `Adw.AlertDialog`'s `responses [ ]` and, as object ids, a
`Gtk.SizeGroup`'s `widgets [ ]`. Until then the
first projected an EMPTY list model, which renders as a legitimate empty dropdown. Each item
keeps its `_()` marking beside it, and a response carries the `appearance` and `enabled` its
flags stand for. The arm reads the golden's `<item>` elements inside a `GtkStringList` (only
there: `Gtk.ComboBoxText`'s `items [ ]` writes the same elements and stays a loss) and its
`<response>` elements, with every attribute the oracle writes on them.

### An earlier version of this file got item 2 wrong, and how

It claimed the published types already carried positional enum values — measured on
`node_modules/@girs/gtk-4.0`, which sat at **4.1.0** while the lockfile pinned **4.6.0**. An
independent review reached the same wrong answer from the same stale file. Two readings of one
out-of-date artefact agree with each other and not with the tree, which is worth more than the
claim they agreed on: read what is INSTALLED, and say which version that was.

## Reference sites, enumerated

An object reference is an id GtkBuilder looks up, and the oracle refuses one nothing declares
(`error: Could not find object with ID doesNotExist`). The emitter must refuse it too, so the
question "have we covered them all" needs an answer that is not a memory of the ones we fixed —
the first cut of that rule fixed three sites and shipped a fourth unchecked, and it was a
reviewer and not the corpus that found it.

The enumeration is mechanical. Every attribute or text node `emit-xml.mjs` builds from a parsed
IDENTIFIER is a candidate; `grep -n 'xml.startTag\|xml.selfClosing\|xml.text' src/emit-xml.mjs`
lists all of them, and each one is then read off as "does GtkBuilder resolve this string as an
object id". That gives eleven, and every one is accounted for:

| site | written from | verdict |
|---|---|---|
| `bind-source` on a property | `simpleLookup(…).source` | checked (`objectRef`) |
| a property value, resolver branch | `value.name` | checked |
| `object` on a `<setter>` | the setter target | checked |
| `object` on a `<signal>` | `signal.object` | checked |
| a property value, pass-through branch | `value.name` | NOT a reference — a `layout { }` entry is resolved by the layout manager, and a property on an EXTERN body (or a setter on an extern target) has no vocabulary to resolve against; the oracle passes the spelling through in both, byte-equal |
| `<widget name=…>` in a list | `listItemText` | unchecked, declared |
| an `accessibility { }` entry | `extensionText` | unchecked, declared |
| `id` on a `<response>` | `response.name` | NOT a reference — a response id is not an object id, and stays one even when an object of that id exists |
| an item of a property array | `arrayItemText` | a reference the oracle resolves, that our parser never reaches — see below |
| an identifier inside an expression | `identConstantText` | checked (`objectRef`), in both shapes it takes — a `<lookup>`'s text and a `<constant>` element |
| `type` on a `<lookup>` | `expressionType` | NOT a reference — it is the GType NAME of the object the id names, read out of the same index, and a `<lookup type=…>` GtkBuilder cannot resolve is a type error and not a missing id. The id it was derived FROM is checked one row up, on the same node |

The two unchecked ones are in `status/open-todos/README.md` with what each would take. The rule for
anyone adding another: if the string is an id, it takes `objectRef`, and it gets a file under
`corpus/refused/` so stage E holds the refusal by name and by line.

The last row is the one to read before loosening anything. `css-classes: [doesNotExist];` is a
reference to the oracle — `Could not find object with ID doesNotExist` — but `arrayItemText`
never sees it, because the parser refuses a non-string array item first. Both ends refuse, so
nothing diverges today, and the day that parser rule is relaxed the reference becomes unchecked
in the same commit. It is the same shape as the named-menu-section note in `indexObjectIds`: a
row whose verdict rests on a limit somewhere else, which is why it is written down beside the
rows that rest on the language.
