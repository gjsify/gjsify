# NativeScript bridge — measured notes (window insets, host ownership, derived counts)

> Detail for [packages/nativescript-bridge/AGENTS.md](../packages/nativescript-bridge/AGENTS.md).
> These are measured results, not design intent — each paragraph is the record of a
> defect that shipped, kept because the rule alone does not survive re-derivation.

## Window insets — the host pays some edges, the widget pays the rest

**The inset was paid twice, and it was visible: 142 px of dead chrome above the header bar
and 63 px of dead band below the content, on a 420-dpi device (54 dp / 24 dp).** The
storybook's title sat a finger's width below the status bar for as long as it had run on
Android.

**Mechanism.** NativeScript's `Page` sets `androidOverflowEdge: 'none'`
(`ui/page/index.android.js:13`), which puts its `org.nativescript.widgets.LayoutBase` on the
branch of `LayoutBase$2.onApplyWindowInsets` that ADDS the system-bar insets to its own
padding — `setPadding` adds `edgeInsets` to the value it forwards to
`ViewGroup.setPadding`. Every OTHER NativeScript layout sets `'ignore'` and pays nothing,
and `AdwToolbarView extends GridLayout` descends from one of those. So exactly one ancestor
pays, and `_applyInsets` added the same reading again.

**Why one attribute cannot fix it, and why the two edges get opposite answers.**

- `androidOverflowEdge="ignore"` on the page (`overflowEdge == -1`) early-returns before
  BOTH branches. Measured A/B on the same text field: without it the chrome stays pinned
  and the content resizes so the field clears the keyboard; with it the whole window pans,
  the header bar leaves the screen and the story text slides under the clock.
  `max(systemBars.bottom, ime.bottom)` appears **only** on the `overflowEdge == 0` branch —
  take that edge away and the keyboard goes with it.
- **TOP — taken back from the page** (`androidOverflowEdge: 'top'`). Not for symmetry: the
  page paints that band in the WINDOW colour, and only `.adw-toolbar-view-top` paints it in
  the pane's own header colour. Proved by painting `.adw-window` magenta and rebuilding —
  with the widget paying nothing, rows 0..141 come back magenta, i.e. the page painting the
  band. That is the same stripe as the colour defect below, reintroduced. With the split,
  the same magenta build shows magenta only at rows 2361..2423.
- **BOTTOM — left with the page**, because that is the branch the IME rides on.

The split itself (`insetsOwedBy`, `host-insets.{ts,android,ios}.ts`) is pure and checked
off-device; only the ownership decision is platform code.

**iOS keeps paying both edges, unchanged and UNVERIFIED (#1051).** `host-insets.ios.ts` is a
deliberate no-op. The claim that would need a device is the OPPOSITE one — that a UIKit host
applies no safe-area padding of its own. It is plausible from `ui/page/index.ios.ts` having
no `androidOverflowEdge` twin, and it has never been run.

**Measured on `emulator-5554`, 1080×2424 at 420 dpi** (`insets=Rect(0, 142 - 0, 0)`):

| | before | after |
|---|---|---|
| header-bar bottom border, light sidebar | y 404–406 | y 262–264 |
| dead band above the header | 142 px | 0 |
| status-bar band, light sidebar / detail | `#fafafb` / `#fafafb` | `#ebebed` / `#fafafb` |
| dark sidebar / detail | `#222226` / `#222226` | `#2e2e32` / `#1d1d20` |
| below the story list | 63 px `#ebebed` + 63 px `#fafafb` | 63 px `#fafafb` |
| content reclaimed | — | 205 px = 78 dp |

Acceptance, all on device: the keyboard resize path is byte-for-byte what it was
(`mInputShown=true`, viewport still ending at y≈1533 in both builds, the field visible, the
header bar on screen, no panning); the bottom inset is paid once; the alert dialog's scrim
runs continuously from y=0 to y=2423, under both system bars, which is what #1128 requires.
The EXPANDED breakpoint is the strongest evidence for the design — the band is `#2e2e32`
above the sidebar and `#1d1d20` above the content, two colours in one row, which a
page-painted band cannot produce.

## Edge-to-edge at the bottom — the page pays nothing, the owner of the edge does

The page used to pay the bottom edge (it is the only layout whose padding also folds the
keyboard in), painted in the window colour. A pane that should run down to the screen edge
(Learn6502 wide: the columns, the editor) showed a blank band under the gesture area, plus
51 dp where a collapsed view switcher bar had been, because **a `GridLayout`'s child that
collapses does not make NativeScript re-measure the slot around it** — `AdwViewSwitcherBar`
now asks its parent for a layout pass itself. Since then:

- `host-insets.android.ts` writes `androidOverflowEdge = 'top,bottom'` and the page pays
  neither edge. Toggling it with the keyboard (`top` while it is up) was tried and made the
  page pay the top a second time for good.
- The reading carries `ime` (the keyboard, while it is up) and `AdwToolbarView` pays
  `max(systemBars, ime)` at the bottom (`withKeyboard`), so the window still sits above the
  keyboard.
- A bottom bar that exists but is **collapsed** still owns the bottom edge and pays nothing:
  the content runs under the gesture area. What must not sit there pads itself with
  `padForSystemInsets(view)` — the Help bar of the bottom sheet (`bottomSheetPanel(sheet)`)
  and the scrolling content of the side columns. GTK has no insets and the NativeScript CSS
  subset has no custom properties, so the shared `.blp` stays as it is and the app asks for
  the number after building. With the keyboard up the toolbar view pays and the hook pads 0.
- Measured on `Tablet_API_36` (2560×1600, gestural and three-button navigation) and a
  1080×2400 phone size: the switcher bar paints under the gesture pill; with three buttons
  the inset stays a fixed edge.

## The inset band takes the widget's colour, not the pane's

`AdwToolbarView` pads its top-bar BOX with the status-bar inset, and
`.adw-toolbar-view-top` paints that padding. A consumer that recolours the header BAR and
not the box gets a stripe in the widget default: measured at x=540, the storybook sidebar
had `rgb(255,255,255)` over a `rgb(235,235,237)` pane, and the dark detail pane
`rgb(46,46,50)` over a `rgb(29,29,32)` header. The dark SIDEBAR hid it only because the
widget default happens to equal the storybook's dark sidebar.

The alternative — padding the first top-bar child instead of the box — would have the
chrome write inline padding into a view the consumer styles, clobbering
`.adw-header-bar`'s own `padding: 6 8 6 8`. The NativeScript CSS subset has neither
`inherit` nor custom properties, so there is no third option. **What is not held:** a future
consumer that recolours `.adw-header-bar` without also recolouring
`.adw-toolbar-view-top` walks into the same trap, and no gate notices —
`check-nativescript-theme-classes.mjs` answers "is this class styled", not "does a restyle
cover the sibling the widget paints with".

## One broadcast, and a bundle that made two

`setOnApplyWindowInsetsListener` REPLACES rather than adds, so the window-insets source is
a single broadcast by construction. A bundle can break that without touching the code: the
storybook showcase carries **31 modules of `@gjsify/adwaita-nativescript` twice** — the two
paths are symlinks to one directory, but the resolver keys on the path it walked. Two
`WindowInsetsBroadcast` instances get constructed, one loses the listener, and a widget
wired to the loser reads zero forever. Observed: the shell's panes get the reading, a
story's own `AdwToolbarView` gets none. The Android host-inset variant therefore refuses to
release the page's top edge until it holds a non-zero reading to pay with — a guard around
the duplication, not a fix for it (`status/open-todos/README.md`).

## A count written by hand, next to a count that is derived

**The widget matrix in `AGENTS.md` said 44 while the tree held 45.**

The per-widget matrix and its total are DERIVED into `STATUS.md` from the sources. A
number typed beside them in `AGENTS.md` is a second truth about the same tree, and it
drifted the moment a widget landed — silently, because nothing compares prose to a
generator's output and nothing ever will: the two are not the same kind of artefact.

That is why the rule in the cell is "the count is derived" and the count itself is not
there. The incident is here rather than in the cell for the same reason the cell is
short: it is what makes the rule survive somebody deciding a number would be handy, and
it is not something an agent needs on every turn.

`scripts/check-storybook-widget-coverage.mjs` explains separately why the matrix is not
machine-checked against the same reader that generates it — `f(x)` against `f(x)` is
green for every tree.

## Android back — one NS event, and the window answers it last

`Gtk.Window` maps the back button/gesture to `close-request` through NativeScript's
`activityBackPressed` event on `Application.android` (`window-source.android.ts`). NS 9.1 raises it
from the legacy `onBackPressed` AND from the AndroidX `OnBackPressedCallback` it registers on the
activity's dispatcher for API 33+, where predictive back needs a registered callback. A second
dispatcher callback of our own would race NS's for the gesture, so there is none.

Order, toplevel window only: topmost open dialog, open bottom sheet, innermost
`Adw.NavigationView.popFromShortcut()`, then the window's key controllers get a `key-pressed` of
`Gdk.KEY_Back` (XF86Back, the key GTK delivers for a hardware back key; `state` 0) and the first handler
returning true takes the press, then `close-request` (a handler returning true keeps the window, else
`finish()`). An application binds Back as it would on GNOME (`Gtk.EventControllerKey` on the window) and
`close-request` stays what the X button and Ctrl+W mean. The press reaches the controllers by this event, not
through the view's key listener, so a controller sees it once. The window always
sets `cancel`. A window nested in another window subscribes nothing; `onUnloaded` unsubscribes.
Unverified on a device.

## A `GridLayout` star cell is content-sized on iOS, so a size floor never reaches it (fixed)

Verified on an iPhone 17 simulator (2026-11-03), Learn6502's gamepad A/B buttons
(`gtk-button.ts`'s `GridLayout` with one `star` row/column, as every button-shaped widget in this
port uses): `_adopt()` sets `horizontalAlignment: 'center'`/`verticalAlignment: 'middle'` on the
label BEFORE `addChild` (also tried AFTER — no difference) and `GridLayout.setColumn/setRow(view,
0)`. Logged the label's real `UIView.frame` off `layoutChanged` and again 0.5s/1.5s/3s later (so
not a pre-layout transient): it measures its correct INTRINSIC size (~11×18pt, a one-letter label)
but its `frame.origin` is **always `(0, 0)`** — pinned to the cell's top-left corner, never
centred — regardless of how long the view has been on screen. A regular (non-`circular`) button's
5–16pt padding happened to keep this invisible; `.circular` has none, and Learn6502's gamepad A/B
request 55×55 against a 34px floor, making the uncentred text visibly off in the corner of a
circle.

A CSS restatement of the same intent (`horizontal-align`/`vertical-align`/`text-align: center` on
`.adw-button-label`) was tried and **measured to change nothing** — the label's frame is still
`(0, 0)` with the CSS in place. That is what says the alignment was never the missing half:
`ViewHelper.layoutChild` reads exactly that property and had been reading `'center'` all along,
over a cell with nothing to centre in. Reverted (`004c591d2`/easy6502 `20b97fa`) rather than left
in as a dead restatement.

**The cause, measured on the same device.** `widthRequest`/`heightRequest` map to NativeScript's
`minWidth`/`minHeight` (`widgets/widget-layout.ts`), as GTK's size request is a MINIMUM. On iOS a
`GridLayout` measures in TypeScript, and `MeasureHelper.measure()` ends with "if we are not
stretched and `minColumnStarValue` is less than `maxColumnStarValue` we need to reduce the width
of star columns" — a star cell falls back to its CONTENT whenever the grid is not stretched. The
button is not stretched: its parent (a horizontal box) measures it with `UNSPECIFIED` width, and
`stretchedHorizontally = widthMode === EXACTLY || (horizontalAlignment === 'stretch' &&
!infinityWidth)` answers `false` for that. The floor is applied ONE STEP LATER and only to the
grid's own measurement (`measureWidth = Math.max(measureWidth, this.effectiveMinWidth)`), so it
never flows back into the cell. Logged on device: `btn minWH=165x165 col=0 row=0
stretch=false/false childAlign=center/middle` (device pixels at scale 3 — a 55pt floor, a cell
the size of the letter). On Android the native `org.nativescript.widgets.GridLayout` measures
instead and the TypeScript pass is never entered, which is why only iOS showed it.

**The fix** is `widgets/star-cell.ts` plus a two-line `onMeasure` override on the widget: measure,
then measure AGAIN at the size the first pass settled on (`EXACTLY` on both axes), so the cells
are told the size the floor produced. The second pass is idempotent, and it is skipped when the
parent already pinned both axes. `width-request` stays a minimum; what this adds is the half GTK
has for free — a widget allocated at least its request allocates that to its child. Inert on
Android by construction (that `onMeasure` is never called there), so the fix is iOS-only without
a platform branch. Verified on the iPhone 17 simulator: the gamepad A/B labels moved from
`(298.7, 461)` — the button's own origin — to `(321, 479.7)`, which is `(55 − 10.3) / 2` and
`(55 − 18) / 2` into a 55×55 circle. `GtkButton.onMeasure` is declared `own` in
`NS_METHOD_ALIGNMENT`: GTK measures through a class-table vfunc and has no public method to
converge on.

**Not held:** every other widget built from a 1×1 `star` cell has the same shape, and only
`GtkButton` carries the override. It bites a widget whose own size floor exceeds its content —
`AdwImageButton` and `AdwAvatar` are the candidates — and nothing fails when one of them is
added without it.

## Shipped declarations are judged without `skipLibCheck`

`tests/e2e/consumer-types-adwaita` type-checks the built declarations of `adwaita-web`, `adwaita-nativescript` and `gtksource-nativescript` with and without `lib.dom`; `@nativescript/core` is never loaded (its own `.d.ts` fail under TS 6, and its `global-types.d.ts` redeclares `Reflect`/`WeakRef`), the ns cases merge its upstream `View`/`GridLayout` members onto `ns-core.d.ts` instead. Shipped declarations name no `lib.dom` type directly (`BridgeCanvas`/`FrameCallback` in the canvas2d bridges), and a mixin whose accessors the base class re-declares ships as a `declare abstract class` (`GtkWidgetLayoutMembers`), never an interface (TS2611). The fixture's `KNOWN_GAPS` is empty. A GTK property whose name an NS `View` member already owns (`AdwBottomSheet.modal`, `AdwDataGrid.rows`/`columns`, `AdwSplitButton.direction`) has no JS accessor on NS: it stays reachable through `get_/set_`, `get_property`/`set_property`, `notify::`, `bind_property` and Blueprint, which the builder routes through the table in `widgets/shadowed-properties.ts`. The NS XML writer refuses those names, since NS's `Builder` would assign them to the View member. `AdwToggle.name` was our own clash with `GtkWidgetLayoutMembers.name` and now returns `''` when unset. `scripts/check-gtk-host-member-clashes.mjs` fails when a new GTK property name collides with a member from the `@nativescript/core` or `lib.dom` snapshots in `status/`. The rule: [ADR 0112](adr/0112-gtk-properties-never-take-a-platform-member-name.md).

## Layout on Android — what the platform does where GTK does something else

Measured with NativeScript 9 on an Android 16 emulator, while a desktop window was brought to 411 dip
(ADR 0034 § Amendment 25). The answers are in `box-view.android.ts`, `flex-view.android.ts` and
`native-measure.ts`.

- `org.nativescript.widgets.GridLayout` measures `auto` columns without a limit, so a row is as wide as
  its children ask, whatever the window has. Given `AT_MOST` and a `*` row, it takes the whole height.
- A view measured directly, and not through its parent, ignores the `width`, `height` and minimums in
  its own layout parameters. `requested()` reads them.
- Measuring a child to learn its natural width measures its children too, so nested boxes doubled the
  work per level and a page of settings stopped answering. Natural widths are kept for one measure pass.
- A grid made taller by `min-height` keeps its content at the top; the theme gives the content the height.
- `org.nativescript.widgets.HorizontalScrollView` measures its content without a limit, unless the
  layout parameters of the content name a width: then at exactly that (`viewport-view.android.ts`).
- `maxLines` of 0 or less crashes: the platform passes `Number.MAX_SAFE_INTEGER` to a Java `int`
  (`line-limit.ts`).
- `android.widget.Switch` takes the optical insets of its thumb off the way of the knob, so a thumb in
  an `InsetDrawable` stops short of the end. A layer with an inset has none.
- A Java array is made with `Array.create`. A JavaScript array handed to a constructor throws, and an
  exception while a native view is being created reaches no log: the view is simply missing.
- In CSS, `vertical-align: center` is not a value (`middle` is), and an invalid value is dropped silently.

## Opening a file in another application

`Gtk.FileLauncher` calls NativeScript's `Utils.openFile`, which hands the file over through a
`FileProvider` with the authority `<application id>.provider`. The application declares it in its
manifest, with an `xml` resource naming the folders it shares. Without it Android throws.
