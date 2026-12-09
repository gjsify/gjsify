# @gjsify/priel-native

[Priel](https://github.com/JumpLink/priel) — touch-first Adwaita widgets — as a prebuilt shared
library plus `Priel-0.typelib`, so `gi://Priel?version=0` resolves without a system libpriel.

```js
import Priel from 'gi://Priel?version=0';
const chip = new Priel.FilterChip({ label: 'Unread' });
```

No JavaScript is shipped; the prebuilt files arrive through the per-target `optionalDependencies`
(`@gjsify/priel-native-linux-x64`, `-linux-arm64`). Types: `@girs/priel-0`.

## Build

```sh
meson setup build . && meson compile -C build
```

`meson setup` clones the Priel revision pinned in `subprojects/priel.wrap`. Needs GTK >= 4.22 and
libadwaita >= 1.9 on the host (Fedora 44 or newer).

## What is built

The upstream library is wrapped unchanged. This package adds an unversioned leaf `libpriel-0.so`
and a typelib recompiled against it, so the loader needs no RUNPATH (same approach as
`@gjsify/spiel-native`).

## Tests

```sh
meson test -C build --print-errorlogs
```

- `elf-deps` reads DT_NEEDED, exports and the glibc floor back from the built file.
- `load-typelib-gjs` resolves the typelib under gjs and registers the widget GTypes (no display).
- `widget-gjs` is the gate: it shows `Priel.FilterChip` and `Priel.ComposerBar` and measures that they
  were mapped and allocated. It needs a display (a headless compositor, or `gtk4-broadwayd` with
  `GDK_BACKEND=broadway BROADWAY_DISPLAY=:5`); `GJSIFY_PRIEL_REQUIRE_DISPLAY=1` turns "no display"
  from a skip into a failure.

## License

Package: MIT. The shipped library is LGPL-2.1-or-later (its `behaviour/` part MIT).
