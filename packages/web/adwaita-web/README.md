# @gjsify/adwaita-web

Browser Adwaita UI components as Custom Elements, bringing the Libadwaita look (light/dark) to the web with no GJS dependencies. Backed by SCSS that mirrors the upstream `refs/adwaita-web` and `refs/libadwaita` color/sizing tokens.

Write the tags — `<adw-window>`, `<adw-header-bar>`, `<gtk-button>`, `<gtk-entry>`, `<adw-preferences-group>`, `<adw-switch-row>`, `<adw-overlay-split-view>` and the rest — or reach the classes through the GIR namespace the tag names: `Adw.Window`, `Gtk.Button`, `Adw.OverlaySplitView`. Each tag carries the prefix of the library that owns its GType, and the namespace member is that split read back (ADR 0034). There are no `AdwWindow`/`GtkButton` class exports at the package root; the elements with no GTK counterpart at all — `AdwCard`, `AdwDataGrid`, the declarative page and slot wrappers — keep their flat name, because it is their only one.

Part of the [gjsify](https://github.com/gjsify/gjsify) project — Node.js and Web APIs for GJS (GNOME JavaScript).

## Installation

```bash
gjsify install @gjsify/adwaita-web

# npm or yarn also work (e.g. adding it to an existing project):
npm install @gjsify/adwaita-web
yarn add @gjsify/adwaita-web
```

## Usage

```typescript
// Registers all custom elements and self-applies the compiled stylesheet.
import '@gjsify/adwaita-web';
```

It does **not** register the Adwaita Sans `@font-face`, and that is a size
decision rather than an omission: the two faces inlined are 2.39 MB / 1.18 MB
gzip against a 190 KB / 26 KB stylesheet, and `gjsify build --app browser` has no
code splitting, so a lazy face costs the same bytes as an eager one. The
stylesheet names the family; on a GNOME host the system install resolves it.
Where that is not good enough — an app served to arbitrary browsers — opt in:

```typescript
import { applyAdwaitaFonts } from '@gjsify/adwaita-web/fonts';

applyAdwaitaFonts(); // idempotent; injects both faces as `data:` URIs
```

> The stylesheet is injected on import, so a separate `import '@gjsify/adwaita-web/style.css'` is not required (and under a bundler with its own CSS pipeline it injects the same rules twice). The compiled CSS is still exported at `@gjsify/adwaita-web/style.css` if you prefer a static `<link>` with no JS injection.

```html
<adw-window>
  <adw-header-bar slot="header">
    <span slot="title">My App</span>
  </adw-header-bar>
  <adw-preferences-group title="Settings">
    <adw-switch-row title="Dark mode"></adw-switch-row>
  </adw-preferences-group>
</adw-window>
```

The package entry is TypeScript (`src/index.ts`), consumed via a
TypeScript-compiling build — `gjsify build --app browser` / the `gjsifyBrowser()`
Vite preset (or any Vite/bundler setup). Type declarations are shipped
pre-built at `lib/types/index.d.ts`, so `gjsify tsc` consumers resolve the
package's types without compiling its source.

## Widgets built in code

`Adw` and `Gtk` widgets take GJS's constructor properties and verbs, so UI code written against
`gi://` runs on them: `new Adw.ActionRow({ title })`, `row.add_suffix(button)`,
`view.set_content(box)`, `get_`/`set_` for every property, `window.present()`,
`window.add_breakpoint(breakpoint)`. A property nothing answers throws by name. The members are
installed by the package entry (`src/code/`); the element classes' TypeScript types do not list them,
since an application checks against `@girs`.

## Slots are live

These are light-DOM custom elements, so `slot="…"` is emulated rather than native
(see [ADR 0010](../../../docs/adr/0010-adwaita-web-style-isolation.md) for why the
package stays out of the shadow DOM). The emulation is **live**: a child appended
after the element is in the document lands in the same internal box as the
identical child written in the markup.

```typescript
const row = document.querySelector('adw-action-row')!;
const toggle = document.createElement('gtk-switch');
toggle.setAttribute('slot', 'suffix');
row.append(toggle); // lands in the suffix section, exactly as a declared one does
```

Two limits are worth knowing:

- **Append, not reorder.** A late child goes to the end of its slot's box. Once a
  child has been adopted it is no longer a child of the host, so
  `host.insertBefore(next, adopted)` throws in the DOM before this package sees
  it — reorder inside the box you were handed (`row.prefixSection`,
  `view.topBar`, …). Native `<slot>` is what would lift this, and it is part of
  the shadow-DOM path ADR 0010 defers.
- **An unknown slot name is assigned nowhere**, as in the native algorithm: a
  `slot="sufix"` typo stays where you put it instead of quietly becoming default
  content in the wrong box.

## Shared behaviour (`@gjsify/adwaita-core`)

The widget *behaviour* — as opposed to the DOM rendering — comes from
[`@gjsify/adwaita-core`](../adwaita-core), the headless Adwaita layer defined by
[ADR 0004](../../../docs/adr/0004-headless-adwaita-core.md). It is pure TypeScript
with no platform imports, and `@gjsify/adwaita-nativescript` composes the exact
same state machines, so a behaviour fix lands once and both ports pick it up.

| Element | Core state machine | What core owns |
| --- | --- | --- |
| `<adw-toast-overlay>` | `AdwToastQueue` + `AdwToast` | one toast at a time, FIFO ordering, auto-dismiss lifecycle |
| `<adw-combo-row>` | `ComboState` | the list model + its `items-changed` splice, index↔value mapping, out-of-range guards, programmatic-vs-user split |
| `<adw-spin-row>` | `SpinState` | one `adjustment` (`Gtk.Adjustment`'s six numbers, ADR 0047) plus `value`, clamping on every mutation |
| `<adw-toggle-group>` | `ToggleGroupState` | segment list, guarded active index |
| `<adw-expander-row>` | `ExpanderState` | expanded/collapsed disclosure |
| `<adw-alert-dialog>` | `AdwAlertResponses` | response registry, default/close response, resolve-to-chosen-id |

Each element keeps only the DOM half: the markup, the CSS classes and the
`notify::*` / `response` `CustomEvent`s. The public element API is unchanged —
the composition is an implementation detail.

### Toasts are queued, one at a time

`<adw-toast-overlay>` follows `Adw.ToastOverlay`: it shows **exactly one** toast
and queues the rest; a `priority: Adw.ToastPriority.HIGH` toast goes ahead of the
visible one. Each queued toast is shown only after the visible one is dismissed —
by its timeout, by its close button, by its action button, or by `toast.dismiss()`.

```typescript
import { Adw } from '@gjsify/adwaita-web';

const overlay = document.querySelector('adw-toast-overlay');

const toast = new Adw.Toast({ title: 'File moved to Trash', timeout: 3, button_label: 'Undo' });
toast.connect('button-clicked', undo);
overlay.add_toast(toast);
overlay.add_toast(new Adw.Toast({ title: 'Second file moved' }));  // waits its turn

overlay.currentToast?.title;  // 'File moved to Trash'
overlay.pendingToasts;        // 1

toast.dismiss();        // show the next queued toast now
overlay.dismiss_all();  // dismiss the visible one and everything queued
```

`Adw.Toast:timeout` is in **seconds**; `0`
keeps the toast until it is dismissed and holds the queue behind it. The
auto-dismiss runs on the browser's timers by default; assign
`overlay.scheduler` a custom `ToastScheduler` (the seam `@gjsify/adwaita-core`
defines) to drive toast lifetimes from your own clock — that is how the
package's own regression tests advance time without real timers.

## Pango markup (`use-markup`)

`<adw-banner>`'s `title`, `<adw-alert-dialog>`'s `heading` and `body` and
`<gtk-label>` / `<gtk-inscription>`'s `markup` read Pango markup — GTK's eleven
tags (`b`, `i`, `u`, `s`, `tt`, `big`, `small`, `sub`, `sup`, `span`,
`markup`), `<span>` attributes, and `&amp;`/`&lt;`/`&gt;`/`&quot;`/`&apos;`
plus numeric character references.

Pango markup is **not** HTML, and nothing here is handed to `innerHTML`:
`renderPangoMarkup` (in `src/pango-markup.ts`) builds elements and text nodes
from the tree `parsePangoMarkup` (`@gjsify/adwaita-core`) returns. The banner
and the alert dialog therefore DRAW the runs:

```html
<adw-banner title="<b>Metered</b> connection" use-markup revealed></adw-banner>
```

Anything pango cannot parse comes back as **text**, exactly as
`gtk_label_set_markup` keeps an unparseable string: a bare `&`, a `<` in prose,
a mismatched tag — and, importantly, every tag outside pango's set. An
`<img src=x onerror=…>` in a banner title is shown, not run; there is no code
path that creates an element for a name the parser did not recognise, and a
`<span>` attribute becomes a CSS declaration (or is dropped), never a DOM
attribute.

A boxed-list row (`<adw-action-row>` and the rows like it) draws its `title` and
`subtitle` as markup unless `use-markup="false"`, the libadwaita default: set it for
text that comes from data. A link in it asks `activate-link` before it opens, and a
`javascript:`, `data:` or `vbscript:` URL is never followed.

Without `use-markup` every one of the strings above is literal text — that is
`Adw.Banner:use-markup`'s deliberate departure from the libadwaita default of
`TRUE`, documented in `src/elements/adw-banner.ts`.
`scripts/check-adwaita-no-markup-sinks.mjs` holds the no-`innerHTML` rule for
the package's shipping sources.

## Theming a page without `<adw-window>`

The components read their colours from the `--window-*` CSS custom properties,
but only `<adw-window>` paints the window surface. A page that lays out rows or
cards directly on `<body>` (no window chrome) therefore renders on the browser
default and its native controls ignore the dark scheme. Opt into the Adwaita
surface + light/dark `color-scheme` by adding the `adw-root` class to `<body>`
(or the `:root`/`<html>` element):

```html
<body class="adw-root">
  <adw-preferences-group title="Settings">
    <adw-switch-row title="Dark mode"></adw-switch-row>
  </adw-preferences-group>
</body>
```

`adw-root` is opt-in and additive — it binds `--window-bg-color` /
`--window-fg-color` + `color-scheme: light dark` to the page and changes nothing
about the individual components.

## Following the desktop's accent

A page follows the desktop's accent and colour scheme from these sources, highest
first ([ADR 0078](../../../docs/adr/0078-the-desktop-appearance-reaches-a-web-page-through-a-handoff.md)):

1. **your own choice**: `applyAdwaitaAccent('green')`. Nothing below overrides it;
   `clearAdwaitaAccent()` hands the page back.
2. **a server handoff**: `<meta name="adw-accent" content="purple">` and
   `<meta name="adw-color-scheme" content="dark">` in `<head>`, read on import and
   whenever they change, or `applyDesktopAppearance(json)` for live updates. A gjsify
   server writes the tags with `renderAppearanceMeta` from
   `@gjsify/adwaita-app/appearance`.
3. **the CSS system colour `AccentColor`**, once you call `applySystemAccent()` or
   the tag says `content="system"` (#1821).
4. **Adwaita blue**, the stylesheet's own value.

```ts
import { applyDesktopAppearance, applySystemAccent } from '@gjsify/adwaita-web';

applySystemAccent(); // follow AccentColor where the engine resolves it; returns the accent or null
new EventSource('/appearance').onmessage = (event) => applyDesktopAppearance(JSON.parse(event.data));
```

Every source is snapped to one of the nine accents with `nearestAccent`, as libadwaita
does, so the page matches a native Adwaita window on the same desktop.
`adwaitaAccentSource()` tells you which source won. Only `<html>` follows.

`AccentColor` support differs between engines and has not been verified everywhere.
Chrome announced shipping it only in 2026. On a GNOME desktop set to purple,
Playwright's headless Firefox 151 resolved it to `rgb(0, 96, 223)` and headless
Chromium 149 to `rgb(0, 117, 255)`: both blue, neither the desktop's accent. A page
cannot tell such a default from a real accent, which is why the server handoff ranks
above it.

## Platform members

`Gtk.CssProvider`, `Gtk.StyleContext`, `Gtk.Settings`, `Gtk.IconTheme`, `Gtk.EventControllerKey`,
`Gtk.show_uri`, `Gdk.KEY_*`, `Adw.ColorScheme` and the web `Gtk.License` are ONE behaviour in
`adwaita-core/src/gtk-platform.ts`. Each port only supplies a `PlatformHost` (`src/platform-host.ts`):
a `<style>` element, `window.open` and a keydown listener on the web; `Application.addCss`, an Intent
and an `OnKeyListener` on NativeScript, where iOS never delivers keys.

`Gio.Settings` is `@gjsify/app-settings` (ADR 0099), a peer of both ports: each re-exports it from
its root, so it has to be installed (npm and `gjsify install` add it by themselves). A peer and not a
dependency because of its tier (ADR 0003 rule 1).

### Shortcuts

`Gtk.ShortcutController`, `Gtk.Shortcut` and the trigger and action classes are
`adwaita-core/src/gtk-shortcuts.ts`; a `.blp` may write `ShortcutController { Shortcut { … } }`.
`src/key-routing.ts` gives a key to the controllers in GTK's order: capture from the window down,
then the focus, then bubble back up, with `MANAGED` and `GLOBAL` found from the window. A text field
keeps the keys it edits with, a button keeps Return and space, and a key pressed with nothing focused
goes to the newest window of the application. The browser keeps some keys for itself (Ctrl+W, Ctrl+T,
Ctrl+N): a page never sees them, so a shortcut on one fires only where the browser lets it through.

### Paintables

`Gtk.Image`, `Gtk.Picture` and `Adw.StatusPage` show a `Gdk.Texture` or an `Adw.SpinnerPaintable`.
Any other paintable draws into a `Gtk.Snapshot`, which a page does not have, so setting one throws.

### Notifications

`Gtk.Application.send_notification()` uses the browser's Notification API (`src/notification-host.ts`).
The browser asks the user the first time, in Firefox and Safari only after a click or a key; a refusal
is told on the console. A click runs the default action, or activates the application without one.
Sending throws on a page without HTTPS, in a browser without the API, and for a notification with
buttons, which a browser shows only for a service worker.

## Icons, and the ones the stylesheet does not ship

A `<gtk-image icon-name="go-next">` is a CSS mask: the box takes its colour from
`currentColor` and a generated `.adw-icon--<name>` class supplies the `mask-image`, so the
glyph re-themes with whatever contains it. The names that resolve are a **chosen subset** of
[`@gjsify/adwaita-icons`](../adwaita-icons) — a few dozen of them, plus one glyph drawn
locally — because inlining the whole set as data-URIs costs about 1.07 MB, roughly five
times the stylesheet it would sit in.

A name outside that subset draws **`image-missing`**, the broken-image glyph libadwaita
itself substitutes when it has no icon to draw. So does a name that could never be a mask
class at all — a space, a quote, an unregistered reverse-DNS application id — because
`gtk_icon_theme_lookup_icon` has no "found nothing" answer either. It is deliberately
visible: the icon has not silently disappeared, and nothing throws — an icon is decorative,
and neither of the other two Adwaita renderers takes an application down over a glyph. Only
an **absent or empty** name draws nothing, which is the host declining an icon.

### Icons outside the subset

A glyph the subset does not compile — a symbolic of your own, or a full-colour application
icon — comes from the app's GResource, the way GNOME ships it (next section).
`isIconAvailable(name)` answers whether the compiled subset or a resource path draws a name.

An icon of the Adwaita theme that the subset leaves out is added by its name, as SVG text:

```typescript
import { addSymbolicIcons } from '@gjsify/adwaita-web';
import { alarmSymbolic } from '@gjsify/adwaita-icons/status';

addSymbolicIcons({ 'alarm-symbolic': alarmSymbolic });
```

```html
<gtk-image icon-name="dialog-error"></gtk-image>
<!-- …or any widget attribute that takes an icon name -->
<adw-status-page icon="dialog-error" title="Could not connect"></adw-status-page>
```

A status page also takes libadwaita's `.compact` style class as a boolean attribute, for a
narrow surface such as an extension popup — a 96px icon, 24px margins and the smaller
`.title-2` heading (`style-classes.md` "Compact Status Page"):

```html
<adw-status-page compact icon="dialog-error" title="No results"></adw-status-page>
```

### Icons from the app's GResource (ADR 0116)

The way GNOME takes: the app's compiled `.gresource`, registered with the GIO calls it already
makes on GJS. `Gtk.Application` adds `<resource-base-path>/icons/` to the icon theme at startup
(`resource-base-path` defaults to `/` + the application ID with `.` as `/`), so an app that
registers before `run()` needs nothing else:

```typescript
import { Gio } from '@gjsify/adwaita-web';

Gio.resources_register(Gio.Resource.new_from_data(bytes)); // bytes: the embedded .gresource
```

`Gtk.IconTheme.get_for_display(null).add_resource_path(path)` adds a path by hand. Under a path
the lookup follows `gtkicontheme.c`: hicolor subdirectories (`16x16/apps/`, `scalable/apps/`,
`symbolic/apps/`, …, without a `hicolor/` component) by size and scale, then files directly
under the path. A compiled symbolic glyph still answers a `-symbolic` name first. A `-symbolic`
file draws as a mask in `currentColor`, any other SVG or PNG as it is; an XPM or a compressed
entry draws `image-missing` with a warning. An application icon (`application-icon="org.example.App"`)
is a colour file such as `scalable/apps/org.example.App.svg` under the path. If the resource
holds `gtk/menus.ui` or `gtk/help-overlay.ui` under the base path, startup throws: no builder here reads them yet.
`add_search_path` stays a record, since there is no file system to search.

### Why this is a web-only concern

The three Adwaita renderers resolve an icon name three different ways, and it is worth
knowing which one you are on:

| Renderer | How a name resolves | An unknown name |
| --- | --- | --- |
| GTK (`@gjsify/adwaita-app`) | `GtkIconTheme` looks it up in the **system** icon theme at runtime | draws the theme's `image-missing` |
| NativeScript (`@gjsify/adwaita-nativescript`) | `GtkImage` is handed the **SVG source**, not a name | cannot happen — a missing icon is a missing import |
| Web (this package) | a **compile-time** subset, then the `Gtk.IconTheme` resource paths | draws `image-missing` |

All three therefore end on ONE glyph for a name they cannot draw. The web reaches it by two
routes — no mask class for a known-shaped name, or no usable class for a name like
`org.gnome.Builder` that no resource path has answered either.

Only the web renderer has a set that can be missing something at runtime, which is why only
it needs a compiled subset beside the resource paths. `scripts/check-adwaita-icon-masks.mjs` holds the compiled
subset against every name this repository's SHIPPING surfaces emit, in both directions, and
fails on a compiled glyph that did not come from `@gjsify/adwaita-icons`.

## Source-code editor (`adw-source-view`)

An Adwaita-styled source editor — the web twin of GtkSourceView — is available as
an **opt-in subpath** so its CodeMirror dependency never bloats the core bundle:

```typescript
import '@gjsify/adwaita-web';              // app chrome (theme variables, components)
import '@gjsify/adwaita-web/source-view';  // registers <adw-source-view>
```

```html
<!-- Editable 6502 editor with a line-number gutter and a copy button -->
<adw-source-view line-numbers editable copyable style="height: 260px"></adw-source-view>

<!-- Read-only hex monitor: the gutter renders 4-digit hex addresses -->
<adw-source-view
  line-numbers hex-addresses line-number-start="1536"
  readonly copyable language=""></adw-source-view>
```

Backed by CodeMirror 6, it maps 1:1 onto the `common-ui` `SourceViewWidget`
interface: `code`, `editable`/`readonly`, `selectable`, `lineNumbers`,
`lineNumberStart`, `copyable`, `copyButtonIcon`, `copyButtonTooltip`, plus a
`hexAddresses` gutter mode (hex-address line numbers for the monitor / hexdump /
disassembled panes) and a `language` toggle (`6502` enables 6502-assembly syntax
highlighting; empty = plain text). It ships an Adwaita CodeMirror theme mapped to
the same CSS variables, so it follows light + dark automatically. Edits emit a
`code-changed` `CustomEvent` (programmatic `.code =` is suppressed for two-way
binding), the copy button copies the buffer (whitespace-stripped in hex mode),
and the widget is pinned LTR regardless of page direction.

## License

MIT
