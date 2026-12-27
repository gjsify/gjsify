<!-- Authored Open-TODO sections — area: NativeScript bridge.
     One `### <title>` per open item. A RESOLVED item is DELETED (its record is the
     commit + CHANGELOG that closed it). See status/open-todos/README.md for the
     full convention and where to add a new entry. -->

### The NativeScript `xmlns` barrels cannot spell every tag a project's templates use

Which tags, and in which templates, is printed by
`node scripts/report-target-gap.mjs <project-dir>`; this entry carries no list because a hand
measurement is stale as soon as a widget lands. `elementFor` refuses a tag with no member in
`packages/nativescript-bridge/adwaita/src/namespace/{adw,gtk}.ts` by design, so each is a clean
refusal and not a wrong widget. Each tag the report lists becomes a widget with a test, ranked by
the report's summary. `GtkSource.View` goes through ADR 0094, not a one-off widget.


### `withSignals` shadows nothing in `@nativescript/core` today, and nothing holds "today"

`widgets/signals.ts` adds `connect` and `disconnect` to every `@gjsify/adwaita-nativescript`
widget (ADR 0034 § Amendment 14) on the measurement that no view base of
`@nativescript/core@9.1.0-alpha.11` declares either — `Observable`, `ViewBase`, `View`,
`LayoutBase` and their platform variants have none, the one `disconnect(` in the package
is `GesturesObserver`'s, and no runtime `.js` assigns the name. That is the same class of
hazard the `cssClasses` incident came from: `ViewBase`'s constructor assigns a member, a
widget shadows it, and the widget dies inside its own constructor.

The ambient slice `src/ns-core.d.ts` holds the hazard in ONE direction only. A member it
declares makes a shadowing widget fail `gjsify tsc`; a member the real package ADDS later
is a name it cannot declare, so a future core that grows `Observable.connect` would be
shadowed by the mixin with no type error anywhere in this repository, and the first place
it would show is a consumer's build against the real package. What would hold it: a step in
`tests/integration/nativescript` — the one venue with the real `@nativescript/core`
installed — that asserts the two names are absent from every base the widgets extend, and
fails the day one appears. Not built here, because that suite is a device-adjacent leg
nobody runs in the required job, and a guard that runs nowhere is prose.


### Route D: which widgets are real GObject subclasses

The count is not written here, because the old heading ("Four … 157 are not") froze one day's
number and was wrong within weeks. Derive it: a widget is a route-D subclass when its
`withSignals` block in `packages/nativescript-bridge/adwaita/src/widgets/` declares both
`GTypeName` and `Properties` (`rg -l 'GTypeName' … | xargs rg -l 'Properties:'`). On 2026-11-14
that was 18: window-title, spinner, action-row, switch-row, entry-row, combo-row, expander-row,
button-content, split-button, carousel, tab-view, view-stack, stack, drop-down, entry,
check-button, toggle-button, menu-button. The rest are still pure-JS twins. The account below
is in landing order.

ADR 0105 § 2's twin route was reversed on 2026-10-19: on NativeScript Android `registerClass`
now takes a `@nativescript/core` parent, so a widget can BE its own GObject instead of carrying
a twin beside it (the gated divergence, [report](../../docs/reports/2026-10-19-adr-0105-route-d.md)).
`widgets/adw-window-title.ts` is the FIRST port widget that uses it, and the seam it went
through is built: on the real engine `AdwWindowTitle` is a GType over `StackLayout`, with
`bind_property` and `Gio.ListStore` identity; on the pure-JS leg it is byte-identical to what it
was. 133 real-gio and 55 pure-JS device cases on an emulator and a Galaxy S9.

THE SEAM IS `widgets/signals.ts`, and the per-widget cost is now a `Properties` block:
`withSignals(Base, { GTypeName, Properties, Signals })` in the port's own vocabulary
(`kind: 'string' | 'boolean' | 'int' | 'uint' | 'double'`). `meta === undefined` is the old
hand-rolled mixin unchanged, which is why 160 untouched widgets did not move. The engine check
was the hard part the previous note predicted, and it is settled by LAZY REALIZATION: the mixin
cannot ask at class-evaluation time, so it asks at the first CONSTRUCTION of the class. The
consequence is deliberate and documented in the seam header — on Android a migrated widget's
first construction throws unless the app opted in or out explicitly, because real GObject is the
Android default (ADR 0110 § 1) and a silent fallback would report the subset from a payload that
carries the whole engine.

`widgets/adw-spinner.ts` is the SECOND, and the first whose properties are not strings
(`spinning` boolean, `size` double). The coercion trap is solved AT THE SEAM, not per widget:
`signals.ts` `coerceDeclared()` turns an XML string into the declared type on BOTH legs (pure
side: in the declared setter; route D: `wrapRouteDAccessors()` over the accessors node-gi
installed). Only strings are touched; `'true'`/`'false'` for booleans, a finite `Number()` for
number kinds, anything else throws. A property whose reading is more lenient than that (`size`
accepts `"24px"` and floors at 16) declares `normalize`, which replaces the seam's coercion on
both legs. No existing widget's observable types changed (window-title is string-kind). The one
consumer-visible change: `spinning="maybe"` used to become false silently and now throws.
The xml-doors gate accepts a declared number/boolean property and checks the seam still calls
`coerceDeclared` on both legs. 702 trees tests, 1714 pure tests; device: emulator API 36 and a
Galaxy S9, 143 real-gio and 61 pure-JS cases each, `specs/spinner.ts`.

`widgets/adw-action-row.ts` and `widgets/adw-switch-row.ts` are the THIRD and FOURTH, and the
first PAIR: `AdwSwitchRow` is a GType registered over `AdwActionRow`'s GType. Measured on the
device, the chain is `AdwSwitchRow -> AdwActionRow -> GObject` — `GridLayout` is a NativeScript
class with no GType, so the base registration roots at GObject rather than at its host parent.

GObject inheritance needed a CORE fix, in node-gi rather than at the seam. `findParentGType`
walked the class-side prototype chain and read `$gtypeName` through it, so an ordinary class
between two registrations — which is what a widget extending a registered mixin IS — handed it
the mixin's dotless name with no registry entry, and it threw. It now skips a class whose
`$gtypeName` is INHERITED (`hasOwnProperty`) and takes the registered ancestor above it, which is
the answer GJS gives. An OWN dotless name with no registry entry still throws. Host-independent,
tested off-device in `test/multilevel-subclass.test.mjs` and `test/foreign-parent.test.mjs`.

The seam's own change is that declaration state is CHAIN-AWARE: a `DECLARATIONS` WeakMap keyed on
the mixin class, and `realizeChain(new.target)` registering the whole declared chain base-first at
the first construction. A derived class reuses the PARENT's captured gi thunks rather than
capturing its own — `$foreignSkipped` on `AdwSwitchRow` lists all 37 GObject verbs it inherits,
`connect`/`disconnect`/`emit` among them, and that is correct rather than a conflict. There is a
second door now: `withProperties(Base, meta)` for a widget that declares properties and no
routers, which is what the derived row uses.

THREE consumer-visible changes, all narrow: `activatable="maybe"` and `active="maybe"` now throw
(the seam's coercion, same as `spinning` one widget back); the `NotifyActiveEventData` type is
gone, because a real `notify::` carries a `GParamSpec` and not the value — read the state off the
emitter, `(self) => self.active`; and `iconName` no longer throws when something else fills the
prefix slot — it REPLACES it, symmetric with `add_prefix`. That last one is forced, see below.
`SwitchRowState` is gone from the widget and stays in `@gjsify/adwaita-core` for adwaita-web, the
RN pillar and the conformance vectors. 810 pure tests / 1983 assertions; device: emulator API 36
and a Galaxy S9, 172 real-gio and 84 pure-JS cases each, `specs/rows.ts`.

NO BACKWARD COMPATIBILITY (owner, 2026-10-20): no gjsify app exists outside this repo, so a
migration has no third party to spare. The clean GJS-like API is designed and this repo's own
callers — examples, specs, storybook, docs — are updated in the SAME PR. No compat shim, no
deprecated alias, no per-leg migration layer; `NotifyActiveEventData` was deleted under this rule
rather than kept as an alias of `EventData`. A shim would otherwise outlive the reason for it and
become the API.

ONE DOOR PER DECLARED MEMBER, both legs. A declared property's `notify::<prop>` and a declared
signal belong to GObject, and `connect` is the only verb that subscribes to them:
`addEventListener`, `removeEventListener`, `on`, `once` and `off` throw a `TypeError` that names
`connect`, and so does `notify({ eventName: 'notify::<declared>' })`. Five verbs through two
overrides — `on`/`once` call `this.addEventListener` and `off` calls `this.removeEventListener`
in `@nativescript/core` (measured in 9.0.20 and 9.1.3; `View` overrides only the latter two). The
string form `notify('active')` is still `g_object_notify`, and an undeclared NativeScript event
is untouched on all five.

This replaced a REAL per-leg difference, which is what route D may not ship: an
`addEventListener('notify::active')` listener fired off-device and nothing on it, because the
emission belongs to the GObject there. A silence a widget's own specs pass over is worse than a
refusal. To make the refusal reachable on the pure leg at all, that leg's declared emissions moved
off the NativeScript observable into the seam's own `DECLARED_HANDLERS` table — the pure leg now
has exactly the doors route D has. Handler exceptions match too: LOGGED, and the next handler
runs. Measured with the installed `gjs` (a throwing `notify::` handler logs `JS ERROR`, the second
handler still runs, the assignment returns and the property keeps its value) and already node-gi's
behaviour via `SurfacePendingException`. 16 both-legs vectors in `signals-gobject.spec.ts`, 5 on
the device in `specs/rows.ts`.

`widgets/adw-entry-row.ts` is the FIFTH, the second derived registration, and the first whose
properties are not independent of one another: six declared (`text`, `text-length`, `max-length`,
`editable`, `show-apply-button`, `activates-default`) and two declared signals (`apply`,
`entry-activated`, both parameterless as upstream declares them).

THE DELEGATE CHILD, answered: the owned `TextField` is a VIEW, never a store. One funnel each way
— the renderer writes the field from the property, and the field's `textChange` writes back
through `this.text` rather than past it, so typing and a programmatic write take the same
normalizer and the equal-write rule ends the loop. `EntryRowState` is gone from the widget (it
stays in `@gjsify/adwaita-core` for adwaita-web and the conformance vectors); what the widget kept
of it is a handful of additive pure functions there — `clampEntryText`, `entryTextLength`,
`clampEntryMaxLength`, `deriveEntryRowState`, `resolveEntryRowActivation`.

A PROPERTY DERIVED FROM A PROPERTY is the new seam shape. `text-length` is read-only upstream and
read-only here BY DERIVATION: its `normalize` ignores what was written and recomputes from its
SIBLING `text`, which needed `normalize(value, self)` — the seam now hands the instance to the
normalizer on both legs, and `wrapRouteDAccessors` passes it through node-gi's `set_property` too.
A normalizer that must parse an XML string BEFORE its own rule calls the exported
`readDeclaredValue(name, kind, value)` first; `max-length` does, so `maxLength="five"` throws
where `maxLength="5"` clamps. The cost, written down rather than hidden: `notify::text-length`
is emitted from INSIDE the `notify::text` emission.

`setShowIndicator` stayed a METHOD and did not become a property — C:1281-1296 re-derives with no
equality guard, and a declared property would add exactly the guard it must not have.

CONSUMER-VISIBLE: `apply` and `entry-activated` are GSignals reached through `connect`, not
NativeScript events; `NotifyTextEventData`, `NotifyTextLengthEventData` and
`EntryActivatedEventData` are deleted (read the value off the emitter);
`maxLength="five"` throws. `storybook/src/controls.ts` is moved over in the same PR.

An UPSTREAM WRINKLE to keep in view: declaring `max-length` makes it notify on change on both
legs, while `ENTRY_MAX_LENGTH_VECTORS` pins `notifications: 0` because C:1329-1343 has no
`g_object_notify_by_pspec` for `PROP_MAX_LENGTH`. Both are right — `g_object_set_property`
notifies regardless, so upstream's omission only affects its direct C setter, and the vectors
still describe that setter. The pin was left alone.

1746 tests / 4764 assertions (node and gjs), 859 / 2368 trees; device: emulator API 36 and a
Galaxy S9, 194 real-gio and 100 pure-JS cases each, `specs/rows.ts`.

`widgets/adw-expander-row.ts` is the SIXTH, the first property that owns a SUBTREE, and the first
PAIR that gate each other: three declared (`expanded`, `enable-expansion`, `show-enable-switch`),
no new signal.

THE SUBTREE COST THE SEAM NOTHING, which is the answer: `expanded` owns no structure. The rows a
consumer added with `add_row` stay children of the disclosure either way and the reveal is that
view's `visibility`, exactly as a revealer's hidden child stays its child — so the property is a
view attribute after all, one level down. Nothing in the seam had to learn about children.

THE GATE IS TWO NORMALIZERS, NOT TWO HANDLERS, and that is where the work was. libadwaita's order
is not incidental: `adw_expander_row_set_enable_expansion` cross-writes `expanded` and notifies
ITSELF afterwards (C:303-312), so `notify::expanded` always precedes `notify::enable-expansion` on
one assignment. Doing the collapse from a `notify::enable-expansion` handler instead renders
identically and emits in the opposite order forever — so the cross-write lives in
`enable-expansion`'s `normalize`, which sets a private `_expansionGate` to the in-flight value
(the property is not stored yet when it cross-writes), writes `row.expanded`, and clears the gate
in a `finally`. `expanded`'s `normalize` then returns `next && (gate ?? enableExpansion)`, which is
C:264's coercion BEFORE the equal-return: a write of `true` while expansion is off becomes a write
of `false` over a stored `false` and emits nothing. One rule, not two that can disagree — the tap
handlers are ungated for the same reason, as `activate_cb` is (C:94-98).

A HOLE WORTH KNOWING, measured on the device: a silently coerced write leaves a `GBinding` peer
out of step. A binding only propagates on a notify and the coercion emits none, so a peer that
writes `expanded = true` while expansion is off keeps `true` while the row stays `false`, until
something notifies again. libadwaita's binding has the same hole for the same reason; a consumer
that needs the peer corrected drives `enable-expansion`. `show-enable-switch` gates nothing
logically — hiding the switch does not re-enable expansion — it only reveals the one affordance
that writes `enable-expansion` (`.ui:50-52`).

THE SINGLE SUFFIX SLOT had to hold three things, so the row installs ONE horizontal cluster
(`.adw-expander-row-cluster`) through the inherited `super.add_suffix` once, holding a suffix box,
the enable switch and the chevron. `add_suffix` PREPENDS into that box (C:449 is `gtk_box_prepend`)
and the box starts collapsed and re-collapses when it empties, so an expander with no suffix shows
no gap. NO node-gi CHANGE was needed: route D's equal-write guard is already in `gi.js:3184-3196`.

Two new gates: `check-nativescript-disclosure-toggles.mjs` (a disclosure toggle is HEADER-scoped —
never on the row, never on the revealed container, or a touch anywhere inside collapses it) and
`check-nativescript-widget-coverage.mjs`.

CONSUMER-VISIBLE: `ExpanderState` is no longer re-exported from the NS widget or its barrels (it
stays in `@gjsify/adwaita-core`); `NotifyExpandedEventData` and `ExpanderStateListener` are
deleted — the three `notify::` names reach GObject through `connect` and the value comes off the
emitter; `expanded="maybe"` throws where `expanded="true"` takes; and `suffix` now answers the
newest child of the suffix box rather than a single evictable slot.

1751 tests / 4778 assertions (node and gjs), 885 / 2462 trees; device: emulator API 36 and a
Galaxy S9, 212 real-gio and 112 pure-JS cases each, `specs/rows.ts`.

DONE (`widgets/gtk-button.ts`): `GtkButton` declares `clicked` (`Signals: { clicked: {} }`, no
properties — their setters run `_fill`). A tap does `emit('clicked')`; `tap` stays the platform
event (upstream has no `tap`, a gesture is not a GSignal). `on('clicked')`,
`addEventListener('clicked')` and `notify({ eventName: 'clicked' })` are now refused. CONSUMER-VISIBLE:
`GtkToggleButton` toggles through `connect('clicked')` before any user handler; the conformance
`click` driver is gone and the five drivers call `emit('clicked')`. Specs: `gtk-button-clicked.spec.ts`
(both legs), `specs/button.ts` (device). `AdwSplitButton` still dispatches `clicked` through
`notify` — it is not a GtkButton; migrating it is a follow-up.

DONE (`widgets/adw-split-button.ts`): signals `clicked`, `activate`; properties `label`, `icon-name`,
`use-underline`, `can-shrink`, `dropdown-tooltip`. A tap emits `clicked` once; `activate` clicks too.
`label` and `icon-name` exclude each other: the shape in `normalize`, the cross-write in
`afterNotify`, so the OWN property notifies first and the slot it cleared second — measured, not
inferred (GJS 1.88.1 / libadwaita 1.9.4). `icon-name = ''` notifies on every write, because C's
guard is `g_strcmp0 (value, get_icon_name ())` against a readback `GtkImage` keeps at `null`;
`DeclaredProperty.changed` is how the pure leg says so. CONSUMER-VISIBLE: `label`/`iconName` read
`null` when unset (was `''`); `setActionIcon` and the `CLICKED` export are gone;
`on`/`addEventListener`/`notify({ eventName })` refuse `clicked` and `activate`. REMAINDERS:
`direction` stays hand-written (a shadowed name, no enum kind); `menu-model` is declared now (see
the entry below); `popover` and `child` are not properties of this class at all — and with no
`child` property there
is no `notify::child` in the sequence, which is the one part of the measured order this surface
cannot reach. Specs: `split-button-properties.spec.ts` (pure-JS),
`signals-gobject.spec.ts` (the two hooks), `specs/split-button.ts` (device).

DONE (`widgets/adw-button-content.ts`): `icon-name`, `label`, `use-underline`, `can-shrink` are declared
through `withSignals(StackLayout, …)`; each renders from its own `notify::`. `hostButton` is a
NATIVESCRIPT-ONLY accessor, deliberately NOT declared: `Adw.ButtonContent` has no `host-button` in C
(it uses `gtk_widget_get_ancestor`), and a NS `View` is not a GObject. It is a plain accessor on both
legs: identity equality, no `notify::host-button`. CONSUMER-VISIBLE: `useUnderline`/`canShrink` strings
go through the seam's coercion, so `'maybe'` throws (it used to keep the old value silently); the four
notifies now fire. Specs: `button-content-properties.spec.ts` (pure-JS), `specs/button-content.ts` (device).

DONE (`widgets/adw-combo-row.ts`): `model`, `selected` and `selected-item` are declared. The
object-kind question above is ANSWERED (owner, 2026-10-29): `model` and `selected-item` are
`kind: 'object'`, all three are `explicitNotify`, and `isSeamOwned` (`kind === 'object' ||
explicitNotify`) gives such a property a seam-backed accessor on ROUTE D too — so one off-device
spec speaks for both legs, where route D has no harness. The accepted cost is ADR 0122 § A2's:
`g_object_get`, `bind_property` and GtkBuilder read the pspec default forever. `selected` is
declared `kind: 'int'`, NOT `uint` as GTK has it: `GObject.ParamSpec.uint(…, -1)` throws
`value is out of range for uint32`, and the sentinel has to be representable.

Measured, GJS 1.88.1 / libadwaita 1.9.4, and now replayed against the widget: a new model notifies
`selected, selected-item, model`; `selected = 2` → `selected, selected-item`; an equal or
out-of-range write → nothing; `model = null` → `model` ALONE while both derived values move
silently; a splice that drops the selected item → `selected-item, selected`, the INVERSE of a
write. The two channels that produce this: `ComboState.subscribe` PUSHES the derived values
silently (`pushDeclared`), `subscribeNotify` pushes then emits, one name at a time.

CONSUMER-VISIBLE: a programmatic write now notifies — conformance divergence #1 (the `interactive`
carve-out) is a DOM-renderer rule only, and the header in `conformance/rows.ts` says so now;
`NotifySelectedEventData` and `NotifyDropDownSelectedEventData` are DELETED, so
`notify({ eventName: 'notify::selected' })` throws and the value comes off the emitter (the
`NOTIFY_SELECTED` / `NOTIFY_SELECTED_ITEM` consts stay); `selected="second"` throws where it used
to keep the held value silently; and a write to `selected-item` is a silent no-op where libadwaita
THROWS — the seam has no read-only arm, and `normalize` resolving to the derived value is the
existing spelling for one (`AdwEntryRow:text-length`). Specs: `combo-row-properties.spec.ts`
(pure-JS), `specs/combo-row.ts` (device).

DONE (`widgets/gtk-drop-down.ts`): the same three declarations, deliberately VERBATIM — the two
widgets are one `ComboState` behind two renderers, and a declaration that differed between them is
a drift the conformance table cannot catch. Both vector suites therefore run against BOTH widgets.
The rationale is stated once, in `adw-combo-row.ts`. CONSUMER-VISIBLE beyond the row's list: the
drop-down gains `_pendingSelected`, so `<gtk:DropDown selected="1">` is no longer DROPPED when the
XML builder assigns it before `<gtk:DropDown.model>` (a real bug, the row has held it for a while);
and its hand-rolled `static emittedSignals` is gone, so the list is the seam's — `map, unmap,
notify::model, notify::selected, notify::selected-item`, which first offers `notify::model` to a
builder `bind`. Specs: `drop-down-properties.spec.ts` (pure-JS, the twin of the row's),
`drop-down.spec.ts` unchanged below it (it drives `ComboState` from the non-trees entry).

1768 tests / 4701 assertions and 1092 / 3368 trees, node and gjs alike.

SPLIT-BUTTON REMAINDERS, re-examined with the object-kind decision in hand and still NOT taken:
`popover` and `child` are not properties of this class at all. Leaving them hand-written is the
decision, not the backlog.

DONE (`widgets/adw-split-button.ts` + `widgets/gtk-menu-button.ts`): `menu-model` is a declared
OBJECT property on BOTH widgets that hold one — the wall ADR 0128 moved is gone, not postponed.
`valueType: GioMenuModel.$gtype` is the whole type declaration: `registerBaseClass(GioMenuModel,
'GMenuModel', …)` already calls `makeType('GMenuModel')`, so there is no new token to invent, and
`realValueTypeFor` (`nativescript-bridge/gobject/src/engine.ts`) answers `'GMenuModel'` with
`Gio.MenuModel` beside `GObject` and `GListModel`.

THE ParamSpec GAP ADR 0128 § 7 NAMED IS NOT ON THIS PATH, and that is a measurement rather than a
hope: `ParamSpec.object` takes `TYPE_OBJECT` or an INTERFACE and `GMenuModel` is a CLASS, but an
object-kind declared property is `isSeamOwned`, and the pure leg reaches
`installPureJsProperties` and never builds a ParamSpec for a declared foreign property at all
(`PURE_JS_ENGINE.registerForeignClass` throws on one, `gobject.ts:576`), so the `valueType` check
at `gobject.ts:301` is never reached. Widening the twin's `ParamSpec.object` therefore stays its
own ADR with its own vectors, and nothing about menus waits on it.

The two declarations differ in exactly ONE hook, measured on GJS 1.88 / GTK 4.22:
`Adw.SplitButton:menu-model` is `G_PARAM_EXPLICIT_NOTIFY` (`flags=1073742051`) and C notifies
LAST — it swaps the model, rebuilds the dropdown, then calls `g_object_notify_by_pspec` — so the
widget declares `explicitNotify: true` and ends its `afterNotify` with `notify('menu-model')`
after the slot adopted the model. Left to the seam the emission would come FIRST and a handler
would read the PREVIOUS dropdown. It needs NO `changed` hook: C's guard is identity and the
seam's default identity check IS that guard (measured 1, 0, 1, 1, 0 for A, A, B, null, null, and
nothing for `null` on a fresh widget). `Gtk.MenuButton:menu-model` has `flags=227` — no
`EXPLICIT_NOTIFY` and NO guard: every write notifies, the equal ones, `null` over `null` and
`null` on a fresh widget included. That is `changed: () => true`, the `AdwSplitButton:icon-name`
spelling, and no `explicitNotify`, because nothing on the button repaints from the model and the
seam's own emission order is therefore fine.

`Gtk.MenuButton` is the first declared property in the `AdwImageButton` chain, so it migrates
with `withProperties(AdwImageButton, …)` over a base `withSignals` already covers rather than
with a second `withSignals`. Both widgets keep their hand-written `get_menu_model` /
`set_menu_model` verbs — C has them, the seam declares properties — and both route through the
declaration, so a verb notifies like a write. `MenuSlot` split into `read(value)` (the refusals,
for `normalize`) and `adopt(next)` (the snapshot and the watch, for `afterNotify`), because the
seam calls those at two different moments; `write(value) = adopt(read(value))` stays for the one
un-migrated holder, `widgets/gtk-popover-menu.ts`.

THE XML DOOR STAYS SHUT, and not where it first looks: `readDeclaredValue` would answer a string
with `Property 'menu-model' holds an object; 'app-menu' is a string.`, which says nothing about
menus, so `refuseMenuString` runs in `normalize` AHEAD of `readMenuModelWrite` and keeps its own
wording. That is safe because `coerceDeclared` (`widgets/signals.ts:268`) calls `normalize`
INSTEAD of `readDeclaredValue`, not before it — and a refusal may not live in a `notify::`
handler (see CARRY THESE).

CONSUMER-VISIBLE, on both widgets: `menuModelChange` is GONE as an event. The seam no longer
calls `notifyPropertyChange`, so `addEventListener('menuModelChange')` installs a listener that
never fires — it is NOT refused, because `refuseDeclaredEvent` only names the spellings GObject
owns, and `notify::menu-model` / `notify::menuModel` / `notify::menu_model` ARE refused on
`addEventListener` and on `notify({ eventName })`. The door to the change is
`connect('notify::menu-model', …)`. `Gtk.MenuButton` additionally lost its `menuModel` /
`menu_model` hand-rolled accessor pair (the seam installs both, plus `menu-model`), and
`GioMenuModel` gained a `declare static readonly $gtype: GType;` — the `Gtk.FileFilter.$gtype`
precedent — so a consumer can name the type without a cast. Specs:
`split-button-properties.spec.ts` and `menu-button-properties.spec.ts` (pure-JS, the iOS leg),
`menu-model-door.spec.ts` (the ADR 0128 conformance table, now driven through `connect`),
`specs/split-button.ts` and `specs/menu-button.ts` (device, both engines).

THE DEVICE RUN FOUND A ROUTE-D HOLE, AND IT IS WHY THIS PACKAGE NOW HAS A THIRD TEST ENTRY.
S9, first run: pure-js 182/182, real-gio 280/285 — four of `specs/menu-button.ts`'s cases threw
`Cannot read properties of undefined (reading 'call')` from `connect('notify::menu-model')` and a
fifth found no refusal around `notify({ eventName })`, while every split-button case was green.
Cause: `realize()` returns before route D when a declaration has no meta, so
`AdwImageButton extends withSignals(GridLayout)` captured no gi thunks, and `GtkMenuButton`'s
`withProperties` declaration skipped the capture — and the no-silent-fallback throw with it — on
the invariant that an ancestor holds them. Fixed in `widgets/signals.ts` by letting such a leaf
BORROW the verbs (`borrowChainVerbs`): see ADR 0128 Amendment § A5 for the mechanism and for why
registering the meta-less door was rejected.

It survived this long because route D was measured on nothing but a phone — the pure-JS legs
answer a declared property from the seam's own accessors and pass by construction. So
`src/menu-model-route-d.node-gi.spec.ts` + `src/test.node-gi.mts` (`npm run test:gjs-on-node`,
12 cases, `Adw.SplitButton` as the control) drive the device's own vectors against real GObject
off-device, under `node --conditions=gjsify-foreign-parents` — a new node-gi `#host`
(`host.node.foreign.js`) that re-exports `host.node.js` with `FOREIGN_PARENT_CLASSES` flipped and
nothing else. The five failures reproduced there BEFORE the fix; it is now 12/12 and wired into
the `gtk-host-node` job of `.github/workflows/node-gi.yml`.

1798 tests / 4778 assertions (node and gjs), 1226 / 3812 trees, 12 route-D (node-gi).
`libnode_gi.so` for arm64-v8a is built from this worktree in
`~/.cache/gjsify-android/routed-lib-2026-10-31`, with the AAR in place.

DONE (`widgets/gtk-entry.ts`): `text`, `text-length`, `max-length`, `placeholder-text` and
`editable` are declared, plus the signals `changed` and `activate`. The question this one had to
answer first: `text` and `editable` are `GtkEditable` properties UPSTREAM, not `GtkEntry` ones
(`Gtk.Entry.find_property('text').owner_type` is `GtkEditable`, measured), and declaring an
interface property on a class that implements no interface could have blocked route D. It does
not — the port registers its own GType and implements nothing, so there is no interface slot to
collide with, and `AdwEntryRow` has carried both since route D. `text` and `max-length` are
`explicitNotify` and therefore SEAM-OWNED, each because it owes an ORDER a change-based store
cannot produce: `changed` lands BEFORE `notify::text` on a programmatic write and AFTER it on a
typed one (`gtk_editable_set_text` emits then notifies; `insert_text`/`delete_text` notify then
emit), and a SHRINKING `max-length` truncates the held text first — `changed`, `notify::text`,
`notify::max-length`. `text-length` is declared `uint` and read-only BY DERIVATION (the
normalizer answers with the count of the entry's own text), so it stays in the GObject and the
seam emits its notify, as `AdwEntryRow:text-length` already does. `placeholder-text` carries
`changed: () => true`: `gtk_entry_set_placeholder_text` guards on nothing, so an EQUAL write
notifies every time (measured; `AdwSplitButton` and `AdwActionRow:subtitle` are the precedents).

THREE DELIBERATE DIVERGENCES, each measured and each recorded in the module header: GTK emits
`changed` TWICE for a write to a non-empty entry and emits it even for an EQUAL one, because
`gtk_editable_set_text` is `delete_text (0, -1)` then `insert_text` and a handler between the two
reads `''` — this port has no `GtkEntryBuffer`, so it emits once per real change and nothing for
an equal write rather than announcing a value the text never held; `Gtk.Entry` NEVER notifies
`text-length` (the length lives on `GtkEntryBuffer:length`, which this port does not have, so a
consumer would have nowhere to listen); and `text = null` leaves the value standing upstream (a
`text != NULL` assertion, no change, no emission), which this class follows rather than
`AdwEntryRow`'s coercion to `''`.

`visibility` stays absent for the reason `shadowed-properties.ts` already records
(`refused: ['GtkEntry']` — NativeScript's `View.visibility` owns the name and means something
else), and `activates-default` stays absent because libadwaita vendors no `adw-entry.c`, so it
would be a guess. The `max-length` ceiling comes from the vendored `Adw.EntryRow`
(`ENTRY_ROW_MAX_LENGTH_LIMIT`) and the measurement agrees: `-1` reads back `0`, `1000000` reads
back `65535`, and the truncation counts CODE POINTS.

CONSUMER-VISIBLE: the hand-rolled `static emittedSignals` is gone, so the list is the seam's —
`map, unmap, changed, activate, notify::text, notify::text-length, notify::max-length,
notify::placeholder-text, notify::editable`, which `construct-vectors.spec.ts` no longer pins by
hand; `NotifyEntryTextEventData` is DELETED, so `notify({ eventName: 'notify::text' })` throws and
a handler reads the value off the emitter; the four scalars beside `text` go through the seam's
coercion, so `editable="maybe"` throws where it used to keep the held value silently; the three
new notifies fire; `text-length`, `max-length`, `placeholder-text` and `editable` each gained a
`notify::` export (`NOTIFY_TEXT_LENGTH`, `NOTIFY_MAX_LENGTH`, `NOTIFY_PLACEHOLDER_TEXT`,
`NOTIFY_EDITABLE`, re-exported from the barrel under `ENTRY_`-prefixed aliases so they do not
collide with the row's); and `clampEntryMaxLength` from the core replaces the ceiling this class
used to arrive at by hand. Specs: `entry-properties.spec.ts` (pure-JS), `specs/entry.ts` (device).

DONE: `AdwEntryRow:text` now refuses a written `null`/`undefined` like `gtk_editable_set_text`
(value stays, no notify), matching the bare entry. CONSUMER-VISIBLE: `row.text = null` used to
clear to `''` and is now a no-op; write `''` to clear.

DONE (`widgets/gtk-check-button.ts`): `active`, `inconsistent`, `label` and `use-underline` are
declared with `withProperties` over `AdwStyledLayoutBase` — a meta-less door, so the node-gi leg
(`check-button-route-d.node-gi.spec.ts`) is what keeps it from regressing as `Gtk.MenuButton` did —
and `toggled` / `activate` are declared signals. All four pspecs are `explicit-notify`, so each
`afterNotify` owes its own notify. Measured on GJS (GTK 4.22): `active = true` is
`[notify::active, toggled]`; `activate()` is `[notify::active, toggled, activate]`; a tap is
`set_active (!active)` alone (`click_released_cb`) and clears nothing; `label` notifies on EVERY
write and reads `''` back as `null`; in a group `set_group` is silent and `set_active (TRUE)`
deactivates the others BEFORE it notifies itself, while `activate()` on the active member emits
`activate` only. `group` (write-only, takes a View) and `child` stay hand-written.

CONSUMER-VISIBLE: a tap no longer emits `activate` and no longer clears `inconsistent` (GTK4 never
did; "this has to be done manually"); `emit('activate')` now toggles; `notify::active` now comes
BEFORE `toggled` (it was after); `notify::inconsistent`, `notify::label` and `notify::use-underline`
are declared and listed in `emittedSignals` (the hand-written list is gone), each with a
`NOTIFY_CHECK_*` export; `notify({ eventName: 'notify::<declared>' })` throws; the seam's coercion
applies, so `active="maybe"` throws and `active = null` is `false`; `label` notifies on every write
and `''` reads back `null`. Specs: `check-button-properties.spec.ts` (pure-JS),
`check-button-route-d.node-gi.spec.ts` (real GI), `specs/check-button.ts` (device).

DONE (`widgets/gtk-toggle-button.ts`): `active` is a declared boolean (`explicit-notify`, so
`afterNotify` owes its own notify) and `toggled` a declared signal, `withProperties` over `GtkButton`
— the first one over a base that is itself declared (`clicked`), not meta-less. `signals.ts` needed
NO change: `clicked` stays inherited, appears once in `emittedSignalsOf`, and fires through the
declared base. `group` (write-only), the linked-list group and `_stateClasses` stay hand-written.
Measured on real GTK 4.22: `active = true` is `[toggled, notify::active]` — the port's order was
already right, and the migration brief's `notify::active` first was WRONG (`GtkCheckButton`
measured the other way round, so the two widgets differ in GTK itself); in a group the other active
member's `toggled` + `notify::active` come first, then this one's; `set_group` is silent and keeps
active states; `clicked` on an ACTIVE grouped member emits `clicked` alone. `notify::group` is NEVER
emitted by GTK — not by `set_group(a)`, a repeat, `set_group(null)` nor `group = a` (the pspec is
WRITABLE | STATIC_STRINGS) — so the port's `notify::group` is gone. The real-Gtk measurement runs in
a CHILD PROCESS (`test.node-gi.mts`): real `Gtk.ToggleButton` and the port's `GtkButton` both
register the GType name `GtkButton`, so they cannot share one process.

CONSUMER-VISIBLE: `notify::group` is no longer emitted and the `NOTIFY_TOGGLE_GROUP` constant of
`widgets/gtk-toggle-button.ts` is gone; `active="maybe"` throws (it used to fall back silently) and `active = null` is `false`;
`notify({ eventName: 'notify::active' })` throws; the hand-written `emittedSignals` is gone.
Specs: `gtk-toggle-button.spec.ts` (pure-JS), `toggle-button-route-d.node-gi.spec.ts` (real GI),
`specs/toggle-button.ts` (device — run on the S9: real-gio 301/301, pure-js 198/198).

BEFORE AUTO-MERGING a seam migration, the desktop suites must be green too, not only the device run:
the reverse-bridge suites under Xvfb (`node-gi.yml`, job `gtk-host-node`) and
`tests/e2e/report-target-gap`. PR #2532 passed its device run and still went red on both — the probe
of a real widget needs a display, and the reporter did not read seam-declared properties. Run them
locally under `scripts/headless-run` before queueing.

DONE (`widgets/gtk-stack.ts`): `visible-child` and `visible-child-name` are declared through
`withSignals(GridLayout, …)`. `visible-child` is object-kind (`valueType: TYPE_OBJECT`) and
`visible-child-name` is `explicitNotify`, so both are seam-owned; `ViewStackState` still owns the
selection, and its subscriber pushes both values silently then emits `notify::visible-child` FIRST
and `notify::visible-child-name` second — the order measured on GTK 4.22. A repeated or no-match
write emits nothing, matching real GTK. The custom `NotifyStackVisibleChildEventData` payload is
deleted: a real `notify::` carries no value, so the value comes off the emitter. Specs:
`gtk-stack.spec.ts` (pure-JS), `gtk-stack-route-d.node-gi.spec.ts` (real GI),
`specs/gtk-stack.ts` (device).

DONE (`widgets/adw-view-stack.ts`): `visible-child` and `visible-child-name` are declared through
`withSignals(GridLayout, …)`, the same seam shape as `GtkStack`. `visible-child` is object-kind
(`valueType: TYPE_OBJECT`) and `visible-child-name` is `explicitNotify`; `ViewStackState` still owns
the selection and emits `notify::visible-child` FIRST, then `notify::visible-child-name`, matching
real Adw.ViewStack measured on libadwaita 1.9.4. A repeated or no-match write emits nothing, and
removing the visible child clears it silently. The custom `NotifyVisibleChildEventData` payload and
its `NOTIFY_VISIBLE_CHILD` / `NOTIFY_VISIBLE_CHILD_NAME` exports are deleted: `connect('notify::visible-child')`
replaces them. Internal consumers `view-switcher-base.ts` and `adw-view-switcher-bar.ts` switch to
`connect`/`disconnect`. `visible-child-name` reads/writes `null` for "no selection", like `GtkStack`.
Specs: `adw-view-stack.spec.ts` (pure-JS), `adw-view-stack-route-d.node-gi.spec.ts` (real GI),
`specs/adw-view-stack.ts` (device).

DONE (`widgets/adw-tab-view.ts`): `selected-page` is declared through `withSignals(GridLayout, …)`,
object-kind (`valueType: TYPE_OBJECT`) and `explicitNotify`; `TabViewState` still owns the selection
and the subscriber pushes the page silently, then emits `notify::selected-page`. Real Adw.TabView
(libadwaita 1.9.4) emits it once per selection move (first append, `set_selected_page`, close of the
selected page, close of the last page) and nothing on a later append or a repeated write. The setter
takes the page, and also its id, because an XML attribute can carry nothing else. The custom
`NotifySelectedPageEventData` payload (`selectedId` / `previousId` / `interactive`) and the
`NOTIFY_SELECTED_PAGE` export are deleted, with `tabViewNotifyPayload`: `connect('notify::selected-page')`
plus `selectedPage` replace them. Specs: `tab-view.spec.ts` (pure-JS state),
`adw-tab-view-route-d.node-gi.spec.ts` (real GI), `specs/adw-tab-view.ts` (device).

DONE (`widgets/adw-carousel.ts`): `position` (double) and `n-pages` (uint) are declared through
`withSignals(GridLayout, …)`, both `explicitNotify`; `CarouselState` still owns them and its
subscriber pushes the value silently, then emits `notify::position` or `notify::n-pages` (a geometry
change moves `position`, as C notifies it unconditionally). Both are read-only upstream
(`G_PARAM_READABLE`): `n-pages` is read-only by derivation like `Adw.EntryRow:text-length`, and
`position` keeps its port-only setter, which scrolls to the page the value settles on. Real
Adw.Carousel emits `notify::n-pages` once per add/remove and nothing for a reorder. The custom
`NotifyPositionEventData` payload, `NOTIFY_POSITION` / `NOTIFY_N_PAGES` and `carouselNotifyPayload`
are deleted: `connect('notify::position')` plus the property replace them; the dots/lines indicators
switch to `connect`/`disconnect`. Specs: `carousel.spec.ts` (pure-JS state),
`adw-carousel-route-d.node-gi.spec.ts` (real GI), `specs/adw-carousel.ts` (device).

MIGRATE NEXT: the remaining hand-rolled `NOTIFY_*` exports, e.g. `adw-combo-row.ts` /
`gtk-drop-down.ts` (`selected`, `selected-item`) or `gtk-entry.ts`
(`rg "export const NOTIFY_" packages/nativescript-bridge/adwaita/src/widgets`).

RESOLVED (owner, 2026-10-27): `emit('<undeclared>')` throws `No signal '<name>' on object '<class>'`,
as in GJS, on both legs. `emit` is GObject's only; a NativeScript event goes through
`notify({ eventName, object })`.

CARRY THESE: `vfunc_*` does not work on a foreign-parent class, so a widget that needs one stays
on the twin. A REFUSAL MAY NOT LIVE IN A `notify::` HANDLER: an exception thrown there is logged
and the next handler runs — GJS's rule, node-gi's, and now the seam's on both legs — while the
write that caused it keeps its value, so there is nothing for a throw there to reject. That is
what dropped `AdwActionRow.iconName`'s "needs the prefix slot" TypeError; a declared property that
wants to refuse has to do it in a `normalize`, where the seam calls it on both legs before the
value lands. And a name the host
chain owns is skipped, not shadowed: read `$foreignSkipped` in
the device spec when a property silently does not take. For `AdwWindowTitle` it measures
`get_property, set_property, setProperty` — the first two are the PORT's own one-argument
property door answering before node-gi could install the introspected pair, the third is
NativeScript's `Observable.setProperty`. So the list mixes both kinds of owner, and a name in it
is not by itself evidence of a conflict. (The third item is GONE: a handler that
captures an enclosing `this` used to be immortal — node-gi's C↔JS closure cycle — so every
migrated widget had to use the emitter argument. Signal closures hold their callback weakly now,
as in GJS; `finalized=true` on both devices, asserted by `foreign-parent.ts` and `inversion.ts`.
The emitter argument the mixin passes first stays the idiomatic spelling, not a requirement.)

KEEP iOS GREEN: every migrated widget gets a test that builds it under the pure-JS engine
(`engine-target.ios.ts`'s default) and asserts the same properties, notifies and signals as the
Android leg. iOS has no node-gi, so a widget that only works through `registerClass` breaks there
silently — the owner's condition for route D (2026-10-19) is that iOS stays on the twin unharmed.


### The theme-class gate counts a name only if it starts with `adw-`

`check-nativescript-theme-classes.mjs` holds every style class a NativeScript widget emits
against the stylesheet that must carry it, and its filter is one line:

    const isTracked = (name) => name.startsWith('adw-') || UNPREFIXED.has(name);

**Right today, and only because of a distinction ADR 0034 § Amendment 10 had to state
explicitly**: a widget is named after the library owning its GType, a style class after the
design system whose stylesheet carries it. Every class this port emits is Adwaita's — the five
widgets that took GIR names (`GtkButton`, `GtkDropDown`, `GtkEntry`, `GtkMenuButton`,
`GtkImage`) all still set `adw-*` classes, deliberately.

**What it cannot see** is the day that stops being true. A widget emitting a `gtk-`-prefixed
class would leave the gate's sight silently: not reported as unstyled, not reported at all —
the same shape as a seed that matches nothing (#1544), one file over. Measured while renaming
`AdwIcon`: moving its class to `gtk-image` produced *"listed, but no widget emits it any
more"* for the ledger entry and NOTHING for the new class, which is the asymmetry.

**Why it is not widened now.** A rule widened before it has a case to serve is a rule nobody
can check: with no `gtk-`-prefixed class in the tree, the widened filter and the current one
are indistinguishable on every input, and the vector that would separate them has to invent
the thing it tests. The trigger to act is the first widget that genuinely wants a GTK-named
class — at which point the filter becomes `startsWith('adw-') || startsWith('gtk-')` and the
ledger keys move with it.


### `Adw.Avatar:custom-image` has no NativeScript counterpart, and the blocker is the CLIP

`AdwAvatar` on `@gjsify/adwaita-nativescript` now carries four of its GType's five
writable properties — `text`, `size`, `showInitials` and `iconName`. The fifth,
`custom-image`, is not there, and the reason it is an entry rather than a fix is worth
stating precisely, because the property's own header comment used to give the wrong one
("the CSS-subset widget has no icon-theme lookup") for the two that WERE implementable.

The VALUE is not the obstacle. `Adw.Avatar:custom-image` is a `GdkPaintable`, and
NativeScript's honest counterpart is `ImageSource` (a decoded `android.graphics.Bitmap`
/ `UIImage`) or the `src` string an `Image` already accepts — the browser element next
door settled the same question by taking an image URL. The obstacle is that
`update_visibility` puts the image INSIDE a circle, and this port cannot show that a
NativeScript view clips a bitmap to one:

  · `packages/nativescript-bridge/AGENTS.md` records the measured fact that NS does not
    clip children to a parent's border-radius — which is why every row here is
    transparent and the `.boxed-list` card paints the rounded fill. So the avatar's own
    `GridLayout` radius will not clip a child `Image`.
  · An `Image` carrying its OWN `borderRadius` is a different question and the answer is
    per-platform. iOS sets `clipsToBounds = true` on every image
    (refs/nativescript/packages/core/ui/image/index.ios.ts:88#clipsToBounds), so a layer
    corner radius clips there. Android routes background *and* the four corner radii
    into one `org.nativescript.widgets.BorderDrawable.refresh(…)` call
    (refs/nativescript/packages/core/ui/styling/background.android.ts:79#borderDrawable.refresh),
    which is the BACKGROUND drawable — an `ImageView`'s own drawable is painted above it,
    and whether that one is clipped is Java this repo does not vendor.
  · A `background-image` on the avatar's GridLayout would go through that same
    `BorderDrawable` and might therefore be clipped for free. That is an inference from
    one call signature, not a measurement, and `background-size: cover` is a second
    unmeasured assumption on top of it.

So the honest state is: one of two plausible implementations, neither verified, on a
port whose iOS half is unverified on device at all (#1051). What closes this is a run,
not a design decision — set a square photo on an avatar under both spellings on an
Android emulator and an iOS device, and see which (if either) comes out round. Until
then a `customImage` setter would be a property that silently draws a square where GTK
draws a circle, which is the shape this repo treats as the defect rather than the
fallback.

Note for whoever picks it up: `avatarMode` in `@gjsify/adwaita-core` already returns
`'image'`, `avatarVisibilities` in `widgets/avatar-view.ts` already answers for it, and
`AdwAvatar._applyMode` passes a hardcoded `hasCustomImage: false` with a comment saying
so. The wiring is one property and one child view; only the clip is open. The vocabulary
ledger cannot hold this: `NS_PROPERTY_ALIGNMENT` measures properties the PORT has that
the GIR counterpart does not, so a GIR property the port LACKS is invisible to it and to
every other gate in the tree.


### Three NS widgets hand-roll a sheet lookup the tree already solved

`Dialogs.action()` returns the chosen STRING, so every NativeScript widget that
substitutes a sheet for a popover has to map that string back to an entry. The
tree has a correct answer for it and does not use it three times.

`widgets/split-button.ts` exports `menuSheetActions()` + `resolveMenuChoice()`:
the first seeds the used-label set with the dismiss text and appends zero-width
spaces until every action is distinct, so a second entry with the same label and
an entry literally called `Cancel` both stay addressable; the second returns `-1`
for a dismissal. Both are spec'd (`split-button.spec.ts:144-174`, incl. the
`Cancel` case). `adw-alert-dialog.ts` solves the same problem the other correct
way, delegating to core's `resolveLabel`.

`gtk-menu-button.ts:85`, `adw-combo-row.ts:132` and `gtk-drop-down.ts:116` each
call `labels.indexOf(chosen)` over the raw labels with a bare
`cancelButtonText: 'Cancel'` instead — the addressing core documents as wrong in
`SplitButtonState.activateMenuEntry` ("silently dispatches the first of two
identically named entries and cannot tell an entry called `Cancel` from a
dismissed sheet"). `adw-menu-button` also carries its own `entry.id ?? entry.label`
fallback, which the browser twin repeats at `gtk-menu-button.ts:229`.

Deferred rather than done here because the home is NOT the local helper: both
renderers need it, so `menuSheetActions`/`resolveMenuChoice` belong in
`@gjsify/adwaita-core` beside `parseMenuEntries`, with conformance vectors, and
the web copies of the id-fallback go at the same time. That is a widget-behaviour
change to four files across two renderers; it was found during a pass on the
widget-coverage READER, and landing it there would have moved the published
core-backed count for a reason that has nothing to do with how the count is read.

It does move that count when it lands: `split-button.ts` imports
`@gjsify/adwaita-core` for `splitButtonArrowIcon`, so `adw-menu-button` reaching
the shared helper gives it the value edge the matrix asks for — flipping its row
because it became true, not because a marker said so.


### F-Droid needs every Android binary built from source, and the NativeScript runtime is the blocker

F-Droid builds an app from source and rejects prebuilt binaries it did not build. Today a gjsify
NativeScript APK carries three kinds of native code:

- **`@nativescript/android`** (9.1.1) ships its runtime as prebuilt AARs
  (`framework/app/libs/runtime-libs/nativescript-{regular,optimized,optimized-with-inspector}.aar`:
  V8 plus `libNativeScript.so`). This is **the blocker.** It needs a from-source recipe, which means
  building NativeScript/android-runtime, V8 included, from a pinned tag. Then it needs either an
  F-Droid `srclibs` entry or a gjsify-owned build that F-Droid can reproduce.
- **`@gjsify/gi-runtime-android` / `-gtk`**: the AAR is built from `gjsify/android-sysroot` (whose CI
  can rebuild it, ADR 0117 § Amendment) plus `libnode_gi.so`. It can be built from source, but there
  is no F-Droid recipe yet.
- Any sherpa or other prebuild a given app pulls in. Check this per app.

Done means that an F-Droid metadata file for one sample app builds an APK with no prebuilt `.so`
or `.aar` left, as F-Droid's `scanner` reports it.

This blocks **only** F-Droid's main repo. Google Play, IzzyOnDroid and a plain APK accept FOSS
prebuilts. IzzyOnDroid's reproducible-build check additionally needs
[NativeScript/android#1885](https://github.com/NativeScript/android/issues/1885), an open bug from
2025-11 where `buildMetaData` output is not deterministic.

**What exists already (researched 2026-11-03).**

How NativeScript has been packaged so far:
- [fdroiddata#2309 "Packaging NativeScript apps"](https://gitlab.com/fdroid/fdroiddata/-/work_items/2309)
  (2021, closed) solved the packaging:
  - the runtime is built from source as a srclib (fdroiddata MR 8337);
  - `node_modules` blobs are removed with `scandelete`;
  - every plugin that ships an AAR needs its own srclib.
- fdroiddata carries a NativeScript build template (MR 12369, merged 2023) and
  [`srclibs/NativeScript_android-runtime.yml`](https://gitlab.com/fdroid/fdroiddata/-/raw/master/srclibs/NativeScript_android-runtime.yml).
  That srclib still points at the old repo name `NativeScript/android-runtime`.
- Its only user, EnRecipes (`com.vishnuraghav.EnRecipes`), is dead (`NoSourceSince: 2.0.2`, runtime
  v7.0.1).
- A request for another NativeScript app has been open since 2025-10
  ([rfp#3337](https://gitlab.com/fdroid/rfp/-/work_items/3337)).

Where V8 is the gap:
- Runtime v7.0.1 still had `libv8.a` (52 MB) committed in the repo, so even that recipe did not build
  V8.
- Today the runtime pins V8 in `V8_RELEASE` (`v8-14.9.207.39-7`). `download_v8.sh` fetches the
  monoliths from `NativeScript/v8-buildscripts` release assets, and `V8_SKIP_DOWNLOAD=1` accepts a
  local build.
- Building V8 itself on F-Droid means a full V8 build per ABI.

**The "trusted" route the owner asked about exists, and it has a precedent.** The
[Inclusion Policy](https://f-droid.org/en/docs/Inclusion_Policy/) allows prebuilt FLOSS binaries in
two ways:
- **From trusted Maven repos (Maven Central and others), "with specific conditions".** NativeScript
  publishes only `org.nativescript:canvas` there, and not the runtime.
- **As named exceptions.** Today these are "the Android SDK, Flutter SDK and Hermes". Up to
  2026-02 the policy gave the reason for the JS engines: "JSC/Hermes … can be built from source
  which takes hours. Currently we downloaded them from npm and scanignore them."

NativeScript's V8 is the same case, but nobody has asked for it. There are two options:
- ask F-Droid to treat V8 from `NativeScript/v8-buildscripts` releases (or the runtime AARs) like
  Hermes;
- get NativeScript to publish the runtime on Maven Central.

Either one helps every NativeScript app, not only ours. Both are requests at third-party projects,
so per werkstatt's upstream rule Pascal files them himself. We prepare a gjsify issue
`Upstream (F-Droid / NativeScript, file by hand): …` with these facts, plus a working fdroiddata
recipe for one sample app as evidence.

### Upstream PRs in flight (NativeScript) — track until merged

Two fixes contributed upstream so NS apps work without gjsify-side workarounds. **Both OPEN as of 2026-06-04.** Revisit when either merges + ships in a NativeScript release: drop the corresponding workaround, then bump the version floor / re-validate.

| PR | Fixes | Our interim workaround | Drop when merged + released |
|---|---|---|---|
| [NativeScript/NativeScript#11259](https://github.com/NativeScript/NativeScript/pull/11259) — `fix(vite): support Vite 8 / Rolldown` | `@nativescript/vite`'s function-replacement `resolve.alias` + `@rollup/plugin-commonjs` that Vite 8 / Rolldown reject | `@gjsify/nativescript-vite`'s `applyVite8Fixes()` drops both at compose time | When `@nativescript/vite` ships Vite-8 support, `applyVite8Fixes` can shrink to (or drop) the two fixes — gate on the `@nativescript/vite` version |
| [NativeScript/nativescript-cli#6056](https://github.com/NativeScript/nativescript-cli/pull/6056) — `fix(bundler): copy the vite bundle to native in non-watch builds` | NS CLI copies the Vite bundle into the APK only in watch mode; `ns build` / `ns run --justlaunch` leave `assets/app` empty → SBG fails | `tests/integration/nativescript/scripts/run-on-device.mjs` does `ns prepare` → manual copy → `gradle assembleDebug` | When the fixed NS CLI ships, the runner can use plain `ns build` / `ns run --justlaunch` again |

Check status: `gh pr view 11259 --repo NativeScript/NativeScript --json state` / `gh pr view 6056 --repo NativeScript/nativescript-cli --json state`. No CLA required on either repo; both are auto-reviewed by CodeRabbit — address only blocking findings.


### NativeScript apps that pull web-API third-party deps — eval-time global injection (Welle 5 follow-up)

On-device teapot re-validation confirmed the css-tree fix, but the teapot still does not render on NS V8: its third-party deps (`@nativescript/canvas-polyfill`, `@xmldom/xmldom`, `three`) instantiate web globals at module-evaluation time (`new TextEncoder()` / `new XMLHttpRequest()` / `new FileReader()` at top level) and NS V8 doesn't provide those globals that early. The same class as the `@gjsify/buffer` eager-`TextEncoder` bug, but in deps gjsify doesn't own. The gjsify-side fix is a composer feature: inject/seed the web-API globals (or hoist canvas-polyfill's registration) at the very top of the NS bundle, before any module evaluates — analogous to the GJS `process-stub` `renderChunk` prepend. Design open (which globals; seed-from-`@gjsify/web-*` vs hoist canvas-polyfill; `optimizeDeps`/`renderChunk` prepend). Until then, NS apps whose dependency graph instantiates web globals at eval time (canvas/WebGL/three.js stacks) build but crash on launch; headless logic packages run fine. Related open items:

- **NS CLI 9.0.6 Vite bundle-copy is watch-mode-only** — `compileWithoutWatch` never calls `copyViteBundleToNative`; the smoke runner works around it (manual copy after `ns prepare`); the real fix is the upstream NS-CLI PR above.
- **iOS smoke test** — only Android was validated on-device; the platform path is symmetric (`.ios` extensions, `__IOS__`/`__APPLE__` defines) but unproven; add an iOS build smoke test when a macOS runner is available.
- **Conditional-export precedence** — `resolve.conditions` keep upstream's `browser` active alongside `nativescript`; a package with divergent `browser` vs `nativescript` conditional exports may resolve its `browser` variant. Decide a policy (drop `browser` for NS, or document) + add a regression test.
- **Worker builds** — the upstream `worker` config is passed through verbatim; gjsify transforms are not propagated into `worker.plugins`. Validate + propagate when a worker-using NS showcase lands.
- **Full ownership (Level 3)** — the composer keeps `@nativescript/vite` as an optional peer. Owning the NS-runtime plugins outright remains the larger goal — gated on whether the peer proves a maintenance burden + the upstream NS-CLI pluggable-`bundler` PR.


### NativeScript pillar coverage (Welle 5+, parallel implementations)

The slot backfill (all 80 declarable packages), `@gjsify/native-fs-bridge`, the `@gjsify/crypto` NS entry and the on-device integration suite have landed. Remaining Wellen (each a separate PR/worktree):

- **Welle 5-D — `@gjsify/stream` + `@gjsify/http`-client** (M): client-side over NS' native `fetch()`; server-side (`createServer` etc.) throws ENOTSUP; `runtimes.nativescript: 'partial'`.
- **NS `fetch()` multipart gaps** (measured on-device, emulator API 36, `specs/https-fetch.ts`): a `FormData` with a `Blob` part arrives as the string `[object Blob]` in `form`, never as a file; a `Uint8Array` body is dropped; a failed TLS handshake rejects with only `TypeError: Network request failed` (the reason is lost). Workaround today: hand-build the multipart body and pass `body.buffer` (an `ArrayBuffer`). Fix at the core: a Blob-aware `FormData`/multipart encoder and `Uint8Array` bodies in the NS fetch layer, then flip the "blob part as file" `info` line in the spec to an assertion.
- **Welle 5-F — extend `tests/integration/nativescript/`** per pillar as 5-D lands (CI runner may need a privileged container for the NS emulator stack).
- **Welle 5-G — `gjsify create-app --template nativescript-*`** (M): mobile-app scaffold templates. Adwaita-feel-on-mobile is an open design question — could use NS' native UI with gjsify polyfills providing the data layer.


### NativeScript build-feature ownership — Level 3 (gjsify as a first-class NS production bundler)

Level 2 (platform file resolution + platform defines) is owned by gjsify. **Level 3 (north-star, L, multi-week):** make `gjsify build --app nativescript` (or the Vite preset) produce a standalone NS-loadable production bundle, replacing `@nativescript/{webpack,vite}` for the JS-bundling step. The NS-runtime subset still to replicate: main-entry + bundle-emit to NS's expected dist layout (≈150 LOC sans HMR), static-copy of `App_Resources`/fonts/assets, the `@NativeClass()` transform (≈43 LOC), optionally app-components/XML page registration (≈278 LOC — skippable for code-only canvas apps) + CSS/theme-core. HMR is the bulk of `@nativescript/vite`'s complexity and is NOT needed to ship (production-only target). **Hard blocker:** NS's CLI bundler dispatch is a hardcoded `webpack|rspack|vite` switch — `bundler: 'gjsify'` needs an upstream NS-CLI PR for a pluggable bundler, OR gjsify masquerades under the `vite` name (current Level-1 path). The spawn contract is discoverable (`node <bundler>/bin build --config=<path>`, `NATIVESCRIPT_BUNDLER_ENV` JSON env, dist copied into APK assets).


### The theme-class gate does not hold the label classes the NativeScript theme now ships

`scripts/check-nativescript-theme-classes.mjs` now reads the storybook showcase's views
and templates as well as the bridge's widgets, and it closed three `adw-`-prefixed gaps
(`.adw-card`, `.adw-action-buttons`) plus one unprefixed one it could already see
(`.dimmed`, which had only an ancestor-scoped rule). What it still cannot see is the rest
of the unprefixed half, and the same showcase is full of it: `carousel.ns.ts` builds each
page with `className = 'adw-card accent|success|warning'` and labels it `title-1`,
`bottom-sheet.ns.ts` uses `title-2` — and **not one of those five had a rule** in any of
the three stylesheets `app.css` imports, nor in the `@nativescript/theme` core sheet it
imports first. The pages rendered at body size in the default colour where the browser
twin sets `font-size:24pt;font-weight:800` and a 14% accent tint
(`carousel.web.ts:12-14,36`), inline, because the web storybook does not use the classes
either.

`bottom-sheet.ns.ts:43` is the one to read first, because it said the quiet part: "Match
the GTK `.title-2` typography (bold heading) — NS has no typography utility class, so a
plain bold Label stands in." There was no stand-in. The next three lines set `text` and
`className = 'title-2'` and nothing else, so the label was neither bold nor larger — a
comment describing a fallback that was never written.

**THE TYPOGRAPHY HALF HAS LANDED.** `theme/adwaita.css` now carries `_labels.scss`'s ramp
(`.title-1`…`.title-4`, `.heading`, `.body`, `.caption`, `.caption-heading`), so those
labels are bold and larger without any widget setting a local property. Upstream states
the ramp as percentages of the document font; the NS CSS subset has no document font to
inherit from, so the stylesheet ships the products, and the percentage each product came
from lives in `scripts/check-nativescript-font-sizes.mjs`'s `RULES` next to every other
derived size in the theme. That gate recomputes the product, so a hand-rounded step fails
the build — the drift it catches is invisible otherwise (26.55 rounded to 27 is a
slightly bolder heading, not a broken layout, and it no longer matches
`.adw-status-page-title`, which is also 26.55).

The ramp's font-WEIGHTS are not gated, only its sizes: `check-nativescript-font-sizes.mjs`
is a font-size gate by construction and giving it a weight column means a second value on
all 60 rows. Worth doing when something actually drifts.

`line-height: 140%` and `.numeric`'s `font-variant-numeric` are NOT ported: the NS subset
has neither property, and `.numeric` is absent rather than empty because a utility that
sets nothing is a lie. `.document`/`.monospace` are embedder font tokens, not theme
constants.

**THE COLOUR HALF HAS LANDED TOO.** `.accent`, `.success`, `.warning` and `.error` colour a label, a
row and the icons in both, in either scheme: `status-colors.ts` runs upstream's
`oklab(from var(--…-bg-color) var(--standalone-color-oklab))` per scheme, `accent-theme.ts` follows an
accent changed at runtime. Open is the gate below, and one case: the text of a row's own child widgets
does not take the row's colour when the class is written after the row is on screen, because a
NativeScript label inherits no `color`.

Setting the two properties on the Label is NOT the fix, and this is the trap worth
writing down: NativeScript drops a CSS value for any property a widget set as a LOCAL one
(`properties/index.js:585-598`, the reason `status/nativescript-theme-classes.json`
exempts `adw-icon`), so a local `fontWeight` would permanently shadow the `.title-2` rule
this entry is asking for. The theme rule has to come first.

WHY THE GATE DOES NOT HOLD IT YET, measured rather than assumed. Its tracked set is
`adw-*` plus a named handful of unprefixed classes, deliberately: a bare-word heuristic
would sweep up every lowercase string in the tree. The obvious principled widening — take
the names from `refs/libadwaita/doc/style-classes.md`, which
`check-adwaita-style-classes.mjs` already reads — was tried and measured against the tree
as it stands: **53** documented classes, 15 emitted by the bridge or the showcase, **8
with no unconditional rule**. Four of the eight are noise: `.content`, `.inline` and
`.sidebar` are slot names and property values in `split-view-base.ts`,
`view-switcher-model.ts` and `adw-sidebar.ts` that happen to match a documented class
name, and `.circular` is the equality test `if (style === 'circular')` in
`button-styles.ns.ts:74`. A gate that accuses in four cases out of eight gets routed
around, so the widening waits for a reader that can tell a `className` assignment from
any other string.

That count is 53 and not 52 for a reason worth keeping: `style-classes.md` writes most
classes in backticks and exactly one — `.accent`, the colour-utility table at `:368` — in
`<tt>` tags. `check-adwaita-style-classes.mjs` read only backticks, so a DOCUMENTED
libadwaita style class was outside the gate whose whole job is that document, and its
ledger had no entry for it either. `.accent` has always been implemented on the web
(`scss/_labels.scss:53`); what was missing was anything that would notice if it stopped
being. Both are fixed. The lesson is the shape: a reader keyed on ONE spelling of an
upstream document is a reader with a hole the size of whatever that document spells
differently, and nothing points at the hole.


### The NativeScript list-model setter is held by core's vectors, not by a widget test

`AdwComboRow.model` and `GtkDropDown.model` on `@gjsify/adwaita-nativescript` run
`normalizeComboOptions`, so one authored model — bare strings included — moves
between the surfaces unchanged (ADR 0046 § 5). It fixed a real defect: the setter
took descriptors only, so `model = ['a', 'b']` stored strings and every label read
back `undefined`.

Nothing in that package asserts it. `drop-down.spec.ts` and `index.spec.ts` drive
`ComboState` directly, for the reason `drop-down.spec.ts`' own header gives: the
widget module cannot be imported there, because `GtkDropDown extends StackLayout`
evaluates the bare `@nativescript/core` specifier at module-eval, which is
unresolvable on GJS and on Node. `LIST_NORMALIZE_VECTORS` is driven through the
browser elements' real `model` property and through core, so the RULE is measured
twice — but the NativeScript widget's own door is measured by nothing, and this is
what a reader should know before treating that surface's normalisation as covered.

The same gap covers every other pure-delegation line in those two widget classes.
What closes it is whatever eventually lets a NativeScript widget module be
evaluated in the suite — the `ns-core.d.ts` ambient slice is the type-level half of
that problem and does not run anything.

### The real-Gio engine's object value-type refusal is measurable only on a device

`createRealGioEngine`'s `realValueTypeFor` translates an object property's declared
value type into a real GType and refuses every token it has not been taught, naming
the two it has (ADR 0122 § 6, ADR 0105's no-silent-fallback rule). The positive half
is measured: `GOBJECT_VECTORS`' eleven `objectProperty` rows now run on this engine
(`vector-subject.ts` supplies the pair), so a `Gio.ListModel`-typed property really is
a `g_param_spec_object` over the real interface.

The REFUSAL is not, on any host leg. The core's `ParamSpec.object` rejects an
untranslatable value type before the engine sees it, and `registerClass` rejects
anything that is not a `ParamSpec` instance at all — so neither the real door nor a
hand-built spec arrives. The one door that hands the engine an unvalidated value type
is route D's `foreignParamSpecFor`, and `registerForeignClass` throws on
`$foreignParentClasses` before reaching it everywhere except NativeScript.

So it closes in `tests/integration/nativescript-gi/`, with a route-D class declaring
an object property whose value type is neither `GObject` nor `Gio.ListModel`. Until
then the engine's gate is a second gate behind a firing one, which is the shape a rule
rots in unnoticed. Reaching it on the host leg would mean mutating a real ParamSpec's
`valueType` after construction, which measures a fabricated object and not a door.

### The layout rules of the NativeScript boxes exist on Android only

`box-view.android.ts`, `flex-view.android.ts`, `dialog-card-view.android.ts` and `switch-view.android.ts`
bring GTK's measuring to `Gtk.Box`, `Gtk.FlowBox`, `Adw.WrapBox`, `Adw.Dialog` and the switch
(ADR 0034 § Amendment 25). On iOS their base files answer `null`: a row too narrow for its children
overflows, lines break where the platform breaks them, and a dialog with a scrolling content takes the
whole height. There the layout runs in TypeScript (`onMeasure` / `onLayout` of the widget), so the pure
halves (`boxTrackPlan`, `box-minimum.ts`, `flowBoxLines`, `wrapBoxLines`) can be used as they are.

No suite holds the native views. They were compared by eye with a desktop window on an Android 16
emulator; `tests/integration/nativescript-gi/` could assert a handful of frames.

### Members a shared desktop template finds on NativeScript and not on the web

- The derived verbs (`get_title ()`, `set_title ()` of any property) exist at runtime and in no declared
  type, so TypeScript code against the package's own types does not see them.
- `measure ()`, `compute_bounds ()`, `Gtk.EventControllerFocus`, `Gtk.GestureDrag` and `Gtk.DropTarget`
  have no door in `@gjsify/adwaita-web`; the controllers themselves are in the core.
- `@gjsify/adwaita-web` lays out header bar, banner and wrap box in CSS and does not use the core's
  `headerBarBackTarget`, banner and `wrapBoxLines` rules.
- An `Adw.Breakpoint` in a template loses its `id` on the web.

### An app that loads the real GIO registers its resources past the port's icon theme

With `@gjsify/adwaita-gobject-native`, `Gio.resources_register` is the real one, and
`Gtk.IconTheme` of the port reads the embedded resources of ADR 0116. An application has to hand its
icons to the port itself.

### The words the NativeScript port writes itself are not translated

"Back", "Close" and "Preferences" are GTK's and libadwaita's own words, translated there by their
catalogues. The port has no catalogue, so they stay English in a translated application.
