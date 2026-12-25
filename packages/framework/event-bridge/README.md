# @gjsify/event-bridge

GTK to DOM event bridge for GJS. Maps GTK4 event controllers to standard DOM events (MouseEvent, PointerEvent, KeyboardEvent, WheelEvent, FocusEvent).

Part of the [gjsify](https://github.com/gjsify/gjsify) project — Node.js and Web APIs for GJS (GNOME JavaScript).

## Installation

```bash
gjsify install @gjsify/event-bridge

# npm or yarn also work (e.g. adding it to an existing project):
npm install @gjsify/event-bridge
yarn add @gjsify/event-bridge
```

## Usage

```typescript
import { attachEventControllers } from '@gjsify/event-bridge';

// Attach GTK4 event controllers that dispatch DOM events
attachEventControllers(gtkWidget, () => domElement);
```

The second argument must not hold the widget: widget → controller → handler → widget is a ring through GTK
that GJS cannot collect, so a widget the app dropped would stay for ever. A widget that owns its element
passes `weakElement`, with a function from module level:

```typescript
import { attachEventControllers, weakElement } from '@gjsify/event-bridge';

const canvasOf = (bridge: MyBridge) => bridge.canvas;

class MyBridge extends Gtk.DrawingArea {
  // A method of its own, not the constructor: a bundler may write a call that is used once out in
  // place, and its functions then hold the scope around it, `this` included.
  connectToGtk() {
    attachEventControllers(this, weakElement(this, canvasOf));
  }
}
```

### Supported Event Mappings

| GTK Controller | DOM Events |
|---|---|
| EventControllerMotion | pointermove, mousemove, pointer/mouse enter/leave/over/out (mouse and pen) |
| GestureClick | pointer/mouse down/up, click, dblclick, contextmenu, pointercancel (mouse and pen) |
| EventControllerScroll | wheel — `deltaMode` follows `Gdk.ScrollUnit`: a wheel notch is `DOM_DELTA_LINE` (three lines), touchpad pixels are `DOM_DELTA_PIXEL` |
| EventControllerKey | keydown, keyup |
| EventControllerFocus | focus, focusin, blur, focusout |
| EventControllerLegacy | the touchscreen: one `PointerEvent` stream per contact (`pointerType: 'touch'`, a distinct `pointerId` per `GdkEventSequence`, `isPrimary` from the pointer-emulating contact) — pointerover/enter/down/move/up/cancel/out/leave, plus the compatibility mouse events and `click` the primary contact owes legacy code, in the order Pointer Events Level 3 prescribes for devices without hover |

`pointerType` is `'mouse'`, `'pen'` or `'touch'` from the GDK device source. Touch movement comes from the raw
event stream because `EventControllerMotion` never fires for a finger, and touch presses never come from
`GestureClick`, which strands its press on multi-finger input. No `TouchEvent`/`TouchList` is emitted — pointer
events carry every field a consumer needs to reconstruct pan and pinch, and `@gjsify/dom-events` has no
`TouchEvent`.

### Keyboard mapping (`key-map.ts`)

Three rules, each from a defect the plain mapping got wrong:

- **A keyval Gdk could not name becomes `key: 'Unidentified'`, `code: ''`** — never Gdk's spelling of it. Gdk answers
  `"0xffffff"` for `GDK_KEY_VoidSymbol` (macOS) and `"U+0010"` for the `0x01000000` private range. Publishing either
  invents a DOM key value, and because *every* unnamed key spells the same string it also folds distinct unidentifiable
  keys into one entry for a consumer that keys held keys by `code` — Excalibur's `Keyboard` does, so a second one is
  swallowed as a duplicate and the first release clears them all.
- **`code` is the physical position and does not move with a modifier.** Gdk names a shifted keyval after the shifted
  character, so `SHIFTED_KEY_BASENAME` routes `less`→`comma`, `exclam`→`1`, `question`→`slash` and the rest; without it
  Shift+Comma and Comma were two different codes for one key. `Gdk.keyval_to_lower` cannot bridge this — measured, it
  folds letters only and returns `less`/`exclam` unchanged — so it is used only for the one case the tables miss, an
  upper-case letter.
- **`key`/`location`** come from Gdk's own name table, with printable characters from `keyval_to_unicode`.

**macOS: with GTK 4.24.0 the arrow and navigation keys never reach the bridge — upgrade to 4.24.1.** Measured on
macOS / darwin-arm64 / Homebrew GTK 4.24.0 (`gdk_macos`), gjs 1.88.1: a `Gtk.EventControllerKey` on a
`PropagationPhase.CAPTURE` controller of the window — the earliest point inside GTK — records **zero** events for
←/→/↑/↓ and Home/End/PageUp/PageDown, while `a`, `space`, `Return`, `Escape` and every keypad key arrive with correct
keyvals. The cause is a GTK 4.24.0 regression, not the bridge: `_gdk_macos_display_translate` began with
`if ([nsevent modifierFlags] & NSEventModifierFlagFunction) return NULL;` (commit `f96ab216`, "do not translate events
that have the Fn (globe) modifier set"), and macOS flags every arrow/navigation key `Function | NumericPad`
(`0xa00000`, read from the `NSEvent`), whereas keypad keys carry `NumericPad` alone. GDK handed those key-downs
straight to AppKit (`doCommandBySelector:` → `moveLeft:`), so no `GdkEvent` was ever made. GTK 4.24.1 and `main` revert
it (`2a35813a`). Recorded in `status/upstream-patch-candidates.md`.

## Design

Two pointer sources, deliberately kept apart. Measured on a OnePlus 6T (postmarketOS, GTK 4.22, mutter 48) with
synthetic touch through `org.gnome.Mutter.RemoteDesktop` and then a real finger (1183 rows):

- `Gtk.EventControllerMotion` emitted **0** `motion` callbacks for a finger, while the raw event stream carried every
  `TOUCH_BEGIN`/`TOUCH_UPDATE`/`TOUCH_END` 1:1 (61 of 61 for a real swipe) at ~8 ms cadence. Touch movement therefore
  comes from `Gtk.EventControllerLegacy`, not from the motion controller.
- `Gtk.GestureClick` strands its press on multi-finger input, and intermittently so: 5 `pressed` / 3 `released` /
  0 `cancel` over the real two-finger gestures, one `released` with `n_press = 0`. Its cause is in GTK's own code:
  a second contact makes the gesture unrecognised and `end` fires with the *second* finger's sequence, which
  `gtk_gesture_click_end` ignores; the first finger's later `TOUCH_END` finds nothing recognised. A touch-sourced
  GestureClick signal (`isTouchEvent(get_current_event())`) is therefore ignored here in every branch — neither
  a missing nor a late `released` can reach the DOM.
- A mouse or pen stays on `EventControllerMotion` + `GestureClick`: widget-local coordinates from the signal, GTK's
  click counting, `pointerType` from `Gdk.InputSource` (`PEN` → `'pen'`, unmeasured here — no stylus).

The touch path (`touch-pointers.ts`, no GTK imports, unit-tested with the frame shapes the adapter extracts):

- **Identity.** `pointerId` is distinct per `GdkEventSequence`. The sequence is an opaque boxed pointer (the Wayland
  backend passes the wl_touch id + 1) with no accessor, and GJS returns a fresh wrapper per call, so `sequenceKey()`
  reads the `native@` address off the wrapper's `toString()` — GTK registers the type with an identity copy, so every
  wrapper of one contact prints the same address (118 of 118 rows on device). A runtime that prints something else
  falls back to the emulating-pointer flag — still correct for two contacts — and says so once.
- **The mouse pointer leaves when a finger lands.** On the first touch after mouse activity GTK emits
  `EventControllerMotion::leave` for the mouse, so `pointerleave` (pointerId 1) plus its `mouseleave`/`mouseout` land
  between the contact's `mousedown` and `mouseup`; the contact's own `mouseout`/`mouseleave` still follow `pointerup`.
  Measured on device, once per mouse→touch transition; a hover consumer sees the leave twice, never a missing one.
- **`isPrimary`** is `GdkTouchEvent.get_emulating_pointer()`, evaluated only after the source is known to be a
  touchscreen (mouse events read `false` too).
- **Coordinates** come from `Gdk.Event.get_position()` (surface-relative) through `surfaceToWidget()`, the same
  translation gtkmain.c performs before running a controller; nothing on the path rounds (a real digitizer at
  scale 3 reports thirds of a pixel).
- **Cancel.** `TOUCH_CANCEL` → `pointercancel` — a GNOME Mobile edge swipe reaches the client as begin + updates and
  is then cancelled by the shell, fanning `cancel` out to every gesture; the translator ignores the fan-out because
  the contact is already gone. `pointercancel` carries the last dispatched position, not the frame's. Every contact
  is cancelled on a `GRAB_BROKEN` to a foreign surface and when the widget unmaps or turns insensitive — the three
  places `GtkGesture` cancels its own sequences (unmeasured; the translator's `cancelAll` is unit-tested). A `begin`
  for a contact still active cancels the stale one first, so a lost `TOUCH_END` heals.
- **Compatibility mouse events** follow Pointer Events Level 3 § "Mapping for devices that do not support hover"
  verbatim: `mousemove, pointerover, pointerenter, mouseover, mouseenter, pointerdown, mousedown, [pointermove,
  mousemove]*, pointerup, mouseup, pointerout, pointerleave, mouseout, mouseleave, click`; primary contact only;
  a cancelled primary `pointerdown` suppresses mousedown/mousemove/mouseup but not the transitions or `click`;
  `pointercancel` sends its `mouseup` at the window. `click` is a `PointerEvent` (PE L3) with `button`/`buttons` in
  the mouse model. `detail` is 1 — GTK's `n_press` was measured untrustworthy on touch — so there is no touch
  `dblclick`.
- **No gesture semantics** (pan, pinch, long-press, tap-vs-stroke) live in the bridge: a consumer rebuilds them from
  the per-contact stream. No `TouchEvent`/`TouchList`: pointer events carry every field needed, `@gjsify/dom-events`
  has no `TouchEvent`, and Excalibur uses pointer events exclusively when `PointerEvent` exists.

Not measured, and not claimed: pen pressure/tilt (no plumbing), `GRAB_BROKEN`, three or more fingers, double-tap
click counts, palm rejection. Pressure is *absent* on 1165 of 1165 real touch rows, so touch reports the spec
constant 0.5 while in contact.

## License

MIT
