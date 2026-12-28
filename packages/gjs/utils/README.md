# @gjsify/utils

Shared utility functions for gjsify packages including error polyfills, structured clone, and GNOME library helpers.

Part of the [gjsify](https://github.com/gjsify/gjsify) project — Node.js and Web APIs for GJS (GNOME JavaScript).

## Installation

```bash
gjsify install @gjsify/utils
```

## Two entry points

The package has a GJS-only half and a cross-runtime half, and the specifier you import
from decides which one you get. Pick the narrowest one that covers your imports.

| Specifier | Runtimes | Contents |
|---|---|---|
| `@gjsify/utils/core` | GJS · Node · browser · NativeScript | everything that is well-defined without GLib/Gio |
| `@gjsify/utils` | **GJS only** | `…/core` plus the six modules that call into GLib/Gio |
| `@gjsify/utils/main-loop` | GJS · Node · browser · NativeScript | `startLagMonitor` / `monotonicMs` (ADR 0149), plus `ensureMainLoop` / `holdMainLoop` / `quitMainLoop` / `acquireMainLoop` / `releaseMainLoop` |

```typescript
// Cross-runtime — safe from a package whose browser / nativescript slot is
// `polyfill` or `partial`.
import { makeCallable, nextTick, createNodeError, registerGlobal } from '@gjsify/utils/core';

// GJS-only — importing this is a declaration that your package reaches GLib/Gio.
import { cli, existsSync, readBytesAsync } from '@gjsify/utils';
```

`@gjsify/utils/core` carries the pure helpers (`makeCallable`, `deferEmit`,
`initErrorV8Methods`, the `gio-errors` errno mapping — `createNodeError`,
`createGLibFileError`, `isNotFoundError` and the `GIO_ERROR_TO_NODE` /
`GLIB_FILE_ERROR_TO_NODE` tables — `registerGlobal`, `notImplemented`,
`warnNotImplemented`, `queueMicrotask`, `structuredClone`) plus the two
**GJS-guarded** modules that probe `globalThis.imports?.gi` and fall back to a
portable path (`ensureMainLoop` / `holdMainLoop` / `quitMainLoop`, `nextTick`).

`ensureMainLoop()` arms the GJS main-loop hook only at `GLib.main_depth() === 0`, so it
never stacks a loop under a test runner's `mainloop.run()` or a
`Gtk.Application.runAsync()`. A command that must OUTLIVE its entry module — a watch
loop, a daemon — needs `holdMainLoop()` instead, which arms regardless of depth: GJS
spins the default context itself while a module's top-level await is pending, so a
continuation resumed from a timer or a Gio callback runs at depth 1, where
`ensureMainLoop()` declines and the process exits as soon as the module settles.

`runChunked(steps, done?)` runs long main-loop work, such as filling a list, in turns that end on
the clock (4 ms) and not after a number of steps. The first turn runs before it returns, input and
redraw go in between, and the returned function cancels the rest:

```typescript
import { runChunked, sliced } from '@gjsify/utils/core';

cancel();
cancel = runChunked(rows.map((row) => () => list.append(createRow(row))));

// The same budget for async code. The work belongs inside the inner loop.
for await (const slice of sliced(ids)) {
    for (const id of slice) model.append(readMessage(id));
}
```

`acquireMainLoop()` / `releaseMainLoop()` are the drain half, for consumers whose liveness
follows a handle: one counted hold per live child — `@gjsify/worker_threads` acquires on spawn
and follows `unref()` / `ref()` — released when that handle's exit or `unref()` lands, and the
release reaching zero quits the loop, so the parked blocking `run()` returns and the process
exits like Node's (`node:worker_threads` keeps a script alive while a `Worker` is referenced —
the contract #2339 asked for). The primitives above have no release at all, only
`process.exit()` ends them; a counted hold is the consumer's own — per acquire one release,
never what someone else armed. The io packages that arm via `ensureMainLoop()` today keep
their park-forever behavior until their close paths migrate to the pair.

The root barrel adds `gbytesToUint8Array`, `cli`, `readJSON`, `existsSync`,
`gioAsync`, `readBytesAsync`, `inputStreamAsyncIterator`, `resolve` and
`getPathSeparator` — all of which take a top-level `@girs/*` value import and
therefore only work under GJS.

**Root-barrel rule.** `@gjsify/os` / `@gjsify/module` / `@gjsify/fs` import the root barrel, and
NativeScript resolves every import before tree-shaking. So the root may only re-export modules
whose imports NativeScript can answer: no GJS-only built-in (`system`, `gettext`, `cairo`,
`byteArray`, …) and no typelib outside the `giRenderer`'s namespaces. A module that needs one is
moved to its own subpath (GJS-only slot) — `scripts/audit-runtimes.mjs`'s
`ns-unrenderable-import` check fails otherwise.

| Moved off the root barrel | Now importable from | Needs |
|---|---|---|
| `existsFD` | `@gjsify/utils/fd` | `gi://GioUnix` |
| `getProgramExe`, `getProgramDir`, `getNodeModulesPath` | `@gjsify/utils/program` | built-in `system` |

Off GJS the bundler substitutes an empty module for `@girs/*`, so a GJS-only helper
reached from a browser bundle does **not** fail at build or load time — it throws a
`TypeError` the first time it is called. `scripts/audit-runtimes.mjs --check` enforces
the split statically; see
[ADR 0014](../../../docs/adr/0014-utils-core-subpath-and-platform-entry-routing.md).

## License

MIT
