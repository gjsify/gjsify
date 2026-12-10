# 155. Priel reaches every platform through the port, and real GTK stays the switch we measure

- Status: **Accepted** (2026-12-10). Plan only; implementation waits until there is budget for it.
- Date: 2026-12-10
- Deciders: Pascal Garber
- Related: [ADR 0096](0096-a-gobject-subset-runs-on-the-browser-and-nativescript.md) and
  [ADR 0098](0098-a-minimal-application-runs-on-the-browser-and-nativescript.md) (the subsets the
  port re-creates),
  [ADR 0104](0104-real-gtk-and-gi-on-android-are-opt-in-tracks-beside-the-nativescript-port.md)
  (track C′: real GTK renders on Android),
  [ADR 0105](0105-real-gobject-backs-the-nativescript-subset-on-android.md) (route D: real GObject
  behind the port on Android),
  [ADR 0117](0117-android-gi-namespaces-are-selected-at-build-time.md) (the Android GI payload),
  the reports [GObject in Wasm](../reports/2026-10-27-gobject-wasm-prototype.md) and
  [its boundary cost](../reports/2026-10-27-gobject-wasm-boundary.md),
  `packages/framework/priel-native`, [Priel](https://github.com/JumpLink/priel)

## Context

[Priel](https://github.com/JumpLink/priel) is a C library of touch-first Adwaita widgets on GTK 4
and libadwaita (swipe actions, pull to refresh, long-press context menu, keyboard inset, …) with a
typelib, `Priel-0`. Every app of the owner is meant to use it. Today Curlew, Reminder and Lotsman
each carry their own copy of the same optional seam (`gi://Priel` resolves or the window works
without it), and `@gjsify/priel-native` ships libpriel and its typelib for Linux x64 and arm64.

The same apps also ship on Android through NativeScript, and iOS and the web are wanted. On Android
the apps run real GLib, GObject and Gio (route D), but no GTK: the UI is the port in
`@gjsify/adwaita-nativescript`, which re-creates the Adwaita widgets on native views. A GTK widget
cannot draw there, so `gi://Priel` does not resolve and every app silently falls back to "no
Priel". The question was how Priel should reach Android, iOS and the web.

Facts the decision rests on, as of this date:

- **Real libpriel on Android is buildable.** The Android sysroot `2026.11.19` carries GTK 4.25.0 and
  libadwaita 1.11.alpha; Priel needs GTK >= 4.22, libadwaita >= 1.9 and Gio, nothing else. An
  add-on beside `@gjsify/gi-runtime-android-gtk` could ship it.
- **But it only helps where GTK renders**, which on Android is track C′ (ADR 0104): GTK in GDK's own
  Activity beside NativeScript's. That track has no accessibility bridge on Android, and GTK's
  Android backend is experimental upstream; a GTK release can break it. None of the apps use it.
- **GTK has no iOS backend and no backend for a static web app.** Broadway needs a running GTK
  process on a server. So for iOS and the web, a re-created widget is the only route there is.
- **Two Priel features are silent off Linux:** haptics go through feedbackd over D-Bus, the
  keyboard inset listens to the shell's D-Bus signal.
- **Priel's API 0 is not frozen.** Its decision 0001 (back swipe versus row swipe) is provisional
  and decides `PrielSwipeBin`'s API.
- **Real GObject in the browser works.** The Wasm prototype ran `registerClass`, `notify::`,
  `connect`, `emit` and a typelib namespace on Node, Chromium and Firefox without cross-origin
  isolation, at ~1.4 MB gzipped and ~90 ms startup. A property `set` with one `notify` handler costs
  ~21 µs, an `emit` ~3.7 µs, against 88 ns for the same `emit` in C inside the module: almost all of
  it is the boundary between JS and Wasm, not Wasm. For scale, route D's set+notify on a Galaxy S9
  costs 40–58 µs (ADR 0105) and is usable there. The browser numbers are from a desktop machine; a
  phone browser is unmeasured.
- **iOS can link GLib statically** (roadmap, reasoned, not measured), so real GObject without GTK
  is plausible there too.

## Decision

### 1. One shared Priel seam, in gjsify

The three copies of the seam become one package in gjsify. It keeps the seam's contract: optional
at runtime, never at build time; the app sees a kit or `null`; one environment switch turns Priel
off. It is the only place an app touches `gi://Priel`. It helps the desktop on day one, before any
port exists.

### 2. On Android, iOS and the web, Priel is re-created in the port

`gi://Priel?version=0` resolves on NativeScript (and later the web) to widgets in the port, as
`gi://Adw` does today: the same class names, properties, signals and actions as libpriel, drawn
with the platform's views. On Android their state is real GObject (route D). On iOS and the web the
pure-JS subset carries them until §4 says otherwise.

- **Measured against the original.** Each re-created widget has vectors for its properties,
  signals and actions, and a leg that runs the same vectors against real libpriel on Linux through
  `@gjsify/priel-native`, the way `adw-carousel-route-d.node-gi.spec.ts` measures `Adw.Carousel`.
  A widget whose vectors are not measured against libpriel does not ship.
- **Only what the apps use, in this order:** `ContextBin` and `RefreshView` first, then
  `KeyboardInset` and `FilterChip`. `SwipeBin` waits until Priel's decision 0001 is final.
- **Look and motion values come from Priel**, from its design specs and its tokens
  (`src/stylesheet/tokens.css`, the Adwaita preset), never picked in the port.
- **Haptics and the keyboard inset get platform drivers** in the port (Android's vibrator and
  window insets), behind the same API. A missing driver is a no-op, as on a desktop without
  feedbackd.

### 3. Real GTK on Android stays a measured switch, not a product route

Because the app code only speaks `gi://Adw` and `gi://Priel`, and the port is held to the
originals' behaviour by §2's vectors, moving an app to real GTK on Android later is a build switch,
not a rewrite. So we do not wait for GTK, and we do not lock ourselves out of it.

The switch is decided by criteria, not by feel. An app moves to track C′ on Android only when all
of these hold:

1. GTK's Android backend exposes the UI to Android's accessibility services.
2. Text input through the on-screen keyboard works (composition, autocorrect, insets).
3. A reference app scrolls and swipes on a Galaxy S9 within the tolerances Priel's experiment uses
   against stock Android, measured, not estimated.
4. GTK no longer marks the backend experimental.

To be able to check them, libpriel and its typelib get Android triplets as a track C′ probe (a
`priel-native` add-on next to `gi-runtime-android-gtk`), at low priority. iOS and the web keep the
port in any case.

### 4. Real GObject in the browser is an option, not a prerequisite

The web starts on the pure-JS subset, like iOS. A Wasm GObject backend behind the port follows only
if a measurement says it pays: set+notify and emit in a phone browser against a frame budget, plus
the download size. Where it pays even without that: pure C computation that crosses the boundary
rarely, such as Priel's spring and gesture decisions. Priel keeps that layer (`behaviour/`)
internal in API 0; using it from the port needs Priel to publish it first, which is Priel's
decision. The roadmap item "Decide whether a WebAssembly backend gets an ADR" stays open for the
backend itself; this ADR only fixes its role.

## Consequences

- One widget behaviour, several drawings. Each re-created widget costs a PR with its vectors and
  an emulator run; the libpriel leg keeps it from drifting.
- Priel's touch-feel experiment stays on Linux and VibeOS. On Android the port uses the platform's
  own gesture handling, so it measures nothing about GTK. For the products that is fine.
- A change to Priel's public API now also costs a change in the port. This is one more reason to
  freeze API 0 only after decision 0001.
- Nothing here is built yet. The first step, when there is budget, is §1.

## Alternatives rejected

- **Real GTK everywhere now (track C′ on Android).** It gives up iOS and the web for good, ships
  without accessibility on Android, and ties every app to an experimental backend.
- **Wait for GTK on Android and build nothing meanwhile.** It leaves Android without Priel for an
  unknown time and still gives no answer for iOS and the web.
- **Re-create Priel freely, without the libpriel leg.** Cheaper per widget, but the port would
  drift from the original and the GTK switch in §3 would turn back into a rewrite.
