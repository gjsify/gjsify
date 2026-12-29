---
title: CLI Reference
description: Every gjsify command, with its flags, defaults and examples.
---

`gjsify` is the only binary a GJSify project needs. It scaffolds, builds, runs, tests, formats, packages and publishes.

Get it with the runtime you already have. The bootstrap script installs a standalone `gjsify` and is itself run by `gjs`, so it works on a machine with no Node on it:

```bash
curl -fsSL https://github.com/gjsify/gjsify/releases/latest/download/install.mjs \
  -o /tmp/g.mjs && gjs -m /tmp/g.mjs && rm /tmp/g.mjs
```

The three package runners fetch the CLI from npm and run it in place:

```bash
npx @gjsify/cli@latest <command>
bunx @gjsify/cli@latest <command>
deno run -A --reload --min-dep-age=0 npm:@gjsify/cli@latest <command>
```

See [Install & Update](/gjsify/guides/install/) for the details.

Keep the `@latest` tag. All three runners reuse a cached copy of an unpinned bin, so a plain `npx @gjsify/cli …` can go on serving a release from months ago. Deno adds a second rule and refuses anything published in the last 24 hours. Neither one tells you it happened. [Which version do `npx`, `bunx` and `deno run` give you?](/gjsify/guides/install/#which-version-do-npx-bunx-and-deno-run-give-you) has the measurement. Every example below writes plain `gjsify`. Swap in whichever launcher you use.

`gjsify --help` lists every command, and its last line tells you which runtime the CLI itself is on, for example `Running on GJS 1.88.1 (SpiderMonkey)` or `Running on Node.js v24.x.y`. Each command prints its own flags with `gjsify <command> --help`. The two pass-through commands, `run` and `tsc`, hand `--help` to the target they launch instead. That host runtime picks the default `--app` target for `gjsify build` and the default `--runtime` for `gjsify run` and `gjsify storybook`.

## Commands at a glance

| Task | Commands |
|---|---|
| Start a project | [`create`](#gjsify-create) |
| Build and run | [`build`](#gjsify-build) · [`dev`](#gjsify-dev) · [`run`](#gjsify-run) · [`exec`](#gjsify-exec) · [`test`](#gjsify-test) · [`clear`](#gjsify-clear) · [`copy`](#gjsify-copy) |
| Dependencies | [`install`](#gjsify-install) · [`link`](#gjsify-link) · [`unlink`](#gjsify-unlink) · [`uninstall`](#gjsify-uninstall) · [`prune`](#gjsify-prune) · [`upgrade`](#gjsify-upgrade) · [`dlx`](#gjsify-dlx) · [`self-update`](#gjsify-self-update) · [`generate-installer`](#gjsify-generate-installer) |
| Monorepos | [`foreach`](#gjsify-foreach) · [`workspace`](#gjsify-workspace) · [`affected`](#gjsify-affected) |
| Code quality | [`check`](#gjsify-check) · [`tsc`](#gjsify-tsc) · [`format`](#gjsify-format) · [`lint`](#gjsify-lint) · [`fix`](#gjsify-fix) · [`barrels`](#gjsify-barrels) |
| GNOME assets | [`gresource`](#gjsify-gresource) · [`gsettings`](#gjsify-gsettings) · [`gettext`](#gjsify-gettext) |
| Environment | [`system-check`](#gjsify-system-check) · [`info`](#gjsify-info) |
| Explore | [`showcase`](#gjsify-showcase) |
| Debug a running app | [`storybook`](#gjsify-storybook) · [`debug`](#gjsify-debug) · [`browse`](#gjsify-browse) |
| Browser extensions | [`webext`](#gjsify-webext) |
| Ship it | [`ship`](#gjsify-ship) · [`flatpak`](#gjsify-flatpak) · [`site`](#gjsify-site) |
| Publish to npm | [`pack`](#gjsify-pack) · [`publish`](#gjsify-publish) · [`whoami`](#gjsify-whoami) · [`release-notes`](#gjsify-release-notes) · [`credits`](#gjsify-credits) · [`android-icons`](#gjsify-android-icons) · [`login`](#gjsify-login) · [`logout`](#gjsify-logout) · [`trust`](#gjsify-trust) · [`onboard`](#gjsify-onboard) |

## Start a project

### `gjsify create`

Scaffold a new project into a new directory.

```bash
gjsify create my-app --template gtk-minimal
gjsify create my-app --template cli --runtime deno
gjsify create my-app --template cli --package-manager pnpm --install
gjsify create                       # pick template, runtime and manager interactively
```

On a terminal it asks three questions in order (template, runtime, package manager), each narrowing the next. Every one can be answered by a flag instead, which is how you drive it without a TTY. `npm create @gjsify/app` is the same scaffolder and takes the same flags.

| Option | Default | Description |
|---|---|---|
| `[project-name]` | `my-gjs-app` | Directory to create. |
| `-t`, `--template <name>` | prompted | Which template to scaffold from. Required when stdin is not a TTY. |
| `-r`, `--runtime <rt>` | the host runtime | One of the runtimes the chosen template declares. Decides which package managers are on offer and which start script the next steps name. |
| `-p`, `--package-manager <pm>` | the runtime's first | Must be one the chosen runtime can install for. Required alongside `--install` when there is no TTY, since that default would write your `node_modules` and lockfile. |
| `-f`, `--force` | `false` | Scaffold into a directory that already has files in it. |
| `--install` | `false` | Run an install right after scaffolding. |

An installer has to produce the module layout its runtime resolves against, so the runtime decides which managers are offered: `gjs` → `gjsify`; `node` → `npm`, `yarn`, `pnpm`, `gjsify`; `bun` → `bun`; `deno` → `deno`. Where a runtime offers exactly one, nothing is asked. gjsify uses it and says so. Passing `-p` without `-r` settles the runtime too, since a pinned manager already names one (`-p bun` sets the project up for Bun).

The templates:

| Template | What you get |
|---|---|
| `gtk-minimal` | A `Gtk.ApplicationWindow` declared in Blueprint. No Adwaita. |
| `adw-canvas2d` | Adwaita app rendering through HTML Canvas 2D, Blueprint UI. |
| `adw-webgl` | Adwaita app with WebGL and three.js, Blueprint UI. |
| `adw-game` | Adwaita game shell on Excalibur.js, WebGL with a Canvas2D fallback. |
| `cli` | Command-line tool built on yargs. |
| `web-server-express` | HTTP server on Express. |
| `web-server-hono` | HTTP server on Hono, fetch-style API. |

Every template ships `src/`, a `tsconfig.json` and a `package.json` with `build`, `start`, `dev`, `check` and `clear` scripts. All seven declare `gjs`, `node`, `bun` and `deno` in `gjsify.example.runtimes` and build both bundles (`build:gjs` and `build:node`). So `-r` only decides which start script the printed next steps name: `start` for gjs, `start:node`, `start:bun` or `start:deno` for the others. It does not limit what the project can do later. The GTK templates list `@gjsify/node-gi` as a dependency, which is what carries `gi://` on the three non-GJS runtimes. Scaffolding is done by [`@gjsify/create-app`](https://www.npmjs.com/package/@gjsify/create-app).

## Build and run

### `gjsify build`

Compile and bundle with [Rolldown](https://rolldown.rs/). Node.js and Web API imports are aliased to their `@gjsify/*` equivalents automatically, so `import { readFileSync } from 'node:fs'` works on GJS with no configuration.

```bash
gjsify build src/index.ts --outfile dist/index.js
gjsify build src/index.ts --outfile dist/index.js --no-minify   # readable output
gjsify build src/index.ts --watch                               # rebuild on change
```

| Option | Values | Default | Description |
|---|---|---|---|
| `[entryPoints..]` | paths | `bundler.input`, else `src/index.ts` | Entry points to bundle. |
| `--app` | `gjs` \| `node` \| `browser` \| `nativescript` | the host runtime's target | Build target. Under GJS you get `gjs`; under Node, Bun or Deno you get `node`. Bun and Deno consume the same `node` bundle, so they have no target of their own. Override here or with `gjsify.app` in `package.json`. |
| `--pricing` | `free` \| `paid` | `free` | Distribution pricing. Sets the `__GJSIFY_PRICING__` compile-time define. Override here or with `gjsify.ship.pricing` in `package.json`. |
| `-o`, `--outfile` | path | from `package.json` | Output file (application mode). |
| `-d`, `--outdir` | path | from `package.json` | Output directory (library mode). |
| `--minify` | bool | `true` | Minify the output. Pass `--no-minify` for pretty-printed code. |
| `--globals` | string | `auto` | Which globals to inject. See [Globals](#globals). |
| `--dialect` | `react-native` | none | Build a React Native application for a desktop target. Aliases `react-native` to [`@gjsify/react-native`](/gjsify/frameworks/react-native/) so your files keep the import they already have, and fails the build on a name that layer does not implement, naming the file and the line. Opt-in only, on `--app gjs` and `--app node`; also readable as `gjsify.dialect` in `package.json`. |
| `--gi-renderer` | bool | `false` | Resolve `gi://Ns?version=X` to the target's widget renderer instead of to an empty module, so `import Adw from 'gi://Adw?version=1'` is the same line on every target. `--app browser` answers `gi://Adw` and `gi://Gtk` out of [`@gjsify/adwaita-web`](/gjsify/adwaita/), `--app nativescript` out of `@gjsify/adwaita-nativescript`; `@girs/adw-1` reaches the same namespace. A namespace with no renderer, and a `?version=` the renderer's vocabulary was not generated against, both FAIL the build by name, and reading a widget the renderer does not ship throws naming it. Opt-in only, on those two targets. |
| `--exclude-globals` | list | none | Identifiers to drop from the auto-detected set, for false positives out of dead compat code (`--exclude-globals fetch,XMLHttpRequest`). |
| `--shebang` | bool | `false` | Prepend a target-appropriate shebang and `chmod 755` the output: `#!/usr/bin/env -S gjs -m` for `--app gjs`, `#!/usr/bin/env node` for `--app node`. Needs a single `--outfile`. |
| `-w`, `--watch` | bool | `false` | Watch sources and rebuild on change, logging each rebuild with its duration. Ctrl-C stops it cleanly. Rejected with `--library`, and it needs the npm `rolldown` engine, so run it under Node. On GJS use [`gjsify dev`](#gjsify-dev), which needs no watcher API and relaunches the app too. |
| `--verbose` | bool | `false` | Print detected globals and build details. |

<details>
<summary>The rest of the build flags</summary>

| Option | Values | Default | Description |
|---|---|---|---|
| `--format` | `iife` \| `esm` \| `cjs` | auto | Override the output format. |
| `--library` | bool | `false` | Build a reusable library instead of an application. |
| `-r`, `--reflection` | bool | `false` | Enable TypeScript runtime types via Deepkit's type compiler. |
| `--console-shim` | bool | `true` | Inject the GJS console shim, so output has no GLib prefix and ANSI colours work. `--no-console-shim` turns it off. GJS app builds only. |
| `--exclude` | glob[] | `[]` | Glob patterns to exclude from entry points and aliases. |
| `--log-level` | `silent` \| `error` \| `warning` \| `info` \| `debug` \| `verbose` | `warning` | Bundler log level. |
| `--external` | name[] | `[]` | Package names that stay as runtime imports instead of being bundled. Exact names only, no globs. Repeat the flag or pass a comma-separated list. Appended to the built-in externals for the target. `<pkg>/register` subpaths are always inlined for `--app gjs`, whatever you pass here. |
| `--define` | `KEY=VALUE`[] | `[]` | Compile-time constants. `VALUE` is a JS expression, so string literals need quoting: `--define VERSION='"1.2.3"'`. Repeatable. |
| `--alias` | `FROM=TO`[] | `[]` | Extra module aliases on top of the built-in map. Handy for stubbing heavy deps: `--alias typedoc=@gjsify/empty`. Repeatable. |

For `--app gjs` the JS target is `firefox140` (SpiderMonkey 140), and `gi://*`, `cairo`, `system` and `gettext` stay external. For `--app node` the target is `node24`.

**Native N-API addons on GJS.** A `--app gjs` build routes a compiled `.node` addon through [`@gjsify/napi`](/gjsify/projects/napi/)'s `loadAddon`. It intercepts the addon's own `bindings` or `node-gyp-build` helper, or a direct `.node` import, and finds the binary with node-gyp-build's probe order. So `import Database from 'better-sqlite3'` works after `gjsify install @gjsify/napi`, with no config. It does nothing when no native addon is in the graph, and it never applies to `--app node`, `browser` or `nativescript`.

</details>

#### Compile JSX and Vue templates

JSX and `.vue` are compiler input, not runtime syntax, so the build needs a plugin that knows which framework you meant. Name one under `gjsify.bundler.plugins` ([below](#name-a-bundler-plugin-instead-of-writing-a-config-file)) and build the entry normally:

```bash
gjsify build src/app.tsx --app gjs --outfile dist/app.gjs.mjs
```

- [`@gjsify/rolldown-plugin-solid`](/gjsify/frameworks/solid/) for SolidJS JSX
- [`@gjsify/rolldown-plugin-vue`](/gjsify/frameworks/vue/) for Vue single-file components

**`--app gjs` refuses a JSX entry that configures no transform**, and that refusal is the point. Left unset, the transformer falls back to the automatic React runtime, so the bundle imports `react/jsx-runtime`. GJS resolves no bare specifier, so the build would report the miss as a *warning*, exit 0, and the artifact would abort at load with `ImportError: Module not found: react/jsx-runtime`. On a project that does have React installed it is worse: the bundle builds React elements, which a GTK host does nothing with.

Answer the question one of three ways, and the error message lists all three:

| Answer | How |
|---|---|
| Preserve the JSX for a framework compiler | `"jsx": "preserve"` in tsconfig or `gjsify.bundler.transform.jsx`, plus the plugin above. Pair with tsconfig `"jsxImportSource": "@gjsify/gtk-host"` for the types. |
| Use an automatic runtime you actually have | `"jsx": "react-jsx"` + `"jsxImportSource": "<pkg exporting ./jsx-runtime>"`. **Not** `@gjsify/gtk-host`. Its `/jsx-runtime` is types only and throws when called. |
| Say the entry holds no JSX | `"jsx": false`, and the transformer reports the JSX itself. |

`--app node` and `--app browser` are unaffected. The React default is a legitimate answer there, and refusing would break builds for a mistake they did not make.

#### Bundle a third-party CLI that reads its own `package.json`

Tools like `typedoc` and `prettier` read their own `package.json` during top-level evaluation, via something like `Path.join(fileURLToPath(import.meta.url), '../../../package.json')`. Once bundled, `import.meta.url` points at your bundle, the lookup escapes the package, and the tool crashes on startup.

On Node, keep those packages external so Node's own resolver finds them in `node_modules`, and supply any build-time constants they expect with `--define`:

```bash
gjsify build src/cli.entry.ts --app node --outfile dist/cli.mjs \
  --define '__MY_VERSION__="1.0.0"' \
  --external typedoc,prettier,@inquirer/prompts,inquirer
```

On GJS this does not work: `gjsify run` has no `node_modules`-style runtime resolver, so an externalised package fails with `ImportError: Module not found`. Bundle them there instead.

### Globals

`--globals auto` is the default. It reads the bundled output and injects only the register modules your code actually needs, so most projects never touch this flag.

| Mode | Usage | What it does |
|---|---|---|
| `auto` | `--globals auto` | Detect everything from the bundled output. |
| `auto,<extras>` | `--globals auto,dom` | Auto plus explicit extras, for globals the detector cannot see. |
| explicit list | `--globals fetch,Buffer` | Exactly these, no detection. |
| `none` | `--globals none` | Inject nothing. |

Three group names expand to sets of identifiers: `node` (Buffer, process, URL and friends), `web` (fetch, streams, crypto, events) and `dom` (document, Image, navigator).

The detector cannot follow value-flow indirection. Excalibur, for instance, stashes `globalThis` in a field and calls methods through it, so nothing named `matchMedia` ever appears in the bundle. Keep auto on and add the extras:

```bash
gjsify build src/gjs/gjs.ts -o dist/gjs.js --globals auto,dom
gjsify build src/index.ts -o dist/index.js --globals auto,matchMedia,FontFace
```

`--verbose` shows what auto found:

```bash
gjsify build src/index.ts -o dist/index.js --verbose
# [gjsify] --globals auto: converged after 2 iteration(s), 11 global(s):
#   AbortSignal, Buffer, HTMLElement, document, fetch, navigator, …
```

[How It Works](/gjsify/how-it-works/#automatic-globals-detection) describes the multi-pass machinery.

### Known identifiers

Anything in this table can appear in `--globals`, and auto detection recognises the same set. The subpaths are granular on purpose: asking for `Buffer` does not drag in `process` or `URL`.

**Node.js core globals**

| Identifier(s) | Register subpath |
|---|---|
| `Buffer` | `@gjsify/node-globals/register/buffer` |
| `process` | `@gjsify/node-globals/register/process` |
| `setTimeout`, `setInterval`, `clearTimeout`, `clearInterval`, `setImmediate`, `clearImmediate` | `@gjsify/node-globals/register/timers` |
| `queueMicrotask` | `@gjsify/node-globals/register/microtask` |
| `structuredClone` | `@gjsify/node-globals/register/structured-clone` |
| `btoa`, `atob` | `@gjsify/node-globals/register/encoding` |
| `URL`, `URLSearchParams` | `@gjsify/node-globals/register/url` |
| `Blob`, `File` | `@gjsify/buffer/register` |

GJS provides `setTimeout` and `setInterval` natively, but their return value is a boxed `GLib.Source` whose finalizer can crash the process. They are listed here so the replacement, which returns numeric ids, is injected wherever timers are used.

**Fetch and XHR**

| Identifier(s) | Register subpath |
|---|---|
| `fetch`, `Headers`, `Request`, `Response` | `fetch/register/fetch` |
| `XMLHttpRequest`, `XMLHttpRequestUpload` | `fetch/register/xhr` |

**Streams**

| Identifier(s) | Register subpath |
|---|---|
| `ReadableStream`, `ReadableStreamBYOBReader`, `ReadableStreamBYOBRequest`, `ReadableByteStreamController`, `ReadableStreamDefaultController`, `ReadableStreamDefaultReader` | `web-streams/register/readable` |
| `WritableStream` | `web-streams/register/writable` |
| `TransformStream` | `web-streams/register/transform` |
| `TextEncoderStream`, `TextDecoderStream` | `web-streams/register/text-streams` |
| `ByteLengthQueuingStrategy`, `CountQueuingStrategy` | `web-streams/register/queuing` |
| `CompressionStream`, `DecompressionStream` | `compression-streams/register` |

**Crypto**

| Identifier(s) | Register subpath |
|---|---|
| `crypto` | `webcrypto/register` |

**Abort, messaging and events**

| Identifier(s) | Register subpath |
|---|---|
| `AbortController`, `AbortSignal` | `abort-controller/register` |
| `MessageChannel`, `MessagePort` | `message-channel/register` |
| `Worker` | `web-worker/register` |
| `Event`, `EventTarget` | `dom-events/register/event-target` |
| `CustomEvent`, `MessageEvent`, `ErrorEvent`, `CloseEvent`, `ProgressEvent` | `dom-events/register/custom-events` |
| `UIEvent`, `MouseEvent`, `PointerEvent`, `KeyboardEvent`, `WheelEvent`, `FocusEvent` | `dom-events/register/ui-events` |
| `EventSource` | `eventsource/register` |
| `WebSocket` | `websocket/register` |
| `DOMException` | `dom-exception/register` |

**Performance and FormData**

| Identifier(s) | Register subpath |
|---|---|
| `performance`, `PerformanceObserver` | `@gjsify/web-globals/register/performance` |
| `FormData` | `@gjsify/web-globals/register/formdata` |

**WebAssembly promise APIs**

| Identifier(s) | Register subpath |
|---|---|
| `WebAssembly` (`compile`, `instantiate`, `validate`, `compileStreaming`, `instantiateStreaming`) | `webassembly/register/promise` |

**DOM parsing, audio and gamepads (GJS only)**

| Identifier(s) | Register subpath |
|---|---|
| `DOMParser` | `@gjsify/domparser/register` |
| `AudioContext`, `webkitAudioContext`, `Audio`, `HTMLAudioElement` | `@gjsify/webaudio/register` |
| `GamepadEvent` | `@gjsify/gamepad/register` |
| `Serial`, `SerialPort` | `@gjsify/webserial/register` |

**WebRTC, on GStreamer webrtcbin (GJS only)**

| Identifier(s) | Register subpath |
|---|---|
| `RTCPeerConnection`, `RTCSessionDescription`, `RTCIceCandidate`, `RTCPeerConnectionIceEvent` | `@gjsify/webrtc/register/peer-connection` |
| `RTCDataChannel`, `RTCDataChannelEvent` | `@gjsify/webrtc/register/data-channel` |
| `RTCError`, `RTCErrorEvent` | `@gjsify/webrtc/register/error` |
| `MediaStream`, `MediaStreamTrack`, `RTCTrackEvent` | `@gjsify/webrtc/register/media` |
| `MediaDevices` (`navigator.mediaDevices`) | `@gjsify/webrtc/register/media-devices` |

**DOM and browser compatibility (GTK backed)**

| Identifier(s) | Register subpath |
|---|---|
| `document`, `HTMLElement` | `@gjsify/dom-elements/register/document` |
| `HTMLCanvasElement` | `@gjsify/dom-elements/register/canvas` |
| `Image`, `HTMLImageElement` | `@gjsify/dom-elements/register/image` |
| `MutationObserver`, `ResizeObserver`, `IntersectionObserver` | `@gjsify/dom-elements/register/observers` |
| `FontFace` | `@gjsify/dom-elements/register/font-face` |
| `matchMedia` | `@gjsify/dom-elements/register/match-media` |
| `location` | `@gjsify/dom-elements/register/location` |
| `navigator` | `@gjsify/dom-elements/register/navigator` |

**Canvas 2D, iframe and WebGL (GTK, WebKit and GLArea backed)**

These are deliberately not part of the coarse `dom` group. Injecting one requires its package (and WebKitGTK for the iframe) to be installed, so auto detection pulls them in only when the identifier really appears in the bundle.

| Identifier(s) | Register subpath |
|---|---|
| `ImageData`, `Path2D` | `@gjsify/canvas2d/register` |
| `HTMLIFrameElement` | `@gjsify/iframe/register` |
| `WebGLRenderingContext`, `WebGL2RenderingContext` | `@gjsify/webgl/register` |

Identifiers outside this table are ignored. If you still hit `ReferenceError: X is not defined`, add `X` as an extra: `--globals auto,X`.

The two GTK-backed groups are the ones an `--app node` build can also ask for. A plain `--globals auto` node build injects nothing, because Node, Bun and Deno bring their own `fetch`, streams, crypto and events. Name a group or an identifier explicitly and it injects the same register modules the `--app gjs` target would, reaching GTK through [`@gjsify/node-gi`](/gjsify/projects/node-gi/). That is what the Adwaita templates' `build:node` script does. `gtk-minimal` needs none of it, because plain GTK reaches no DOM API:

```bash
gjsify build src/index.ts --app node --outfile dist/index.node.mjs --globals auto,dom
```

### `gjsify dev`

Watch the project, rebuild on change and relaunch the app. All seven templates wire their `dev` script to it.

```bash
gjsify dev                       # watch, rebuild and relaunch on the host runtime
gjsify dev --runtime node        # build and launch the `--app node` bundle instead
gjsify dev src/main.ts --watch-dir src
gjsify dev --build-only          # rebuild on every change, never launch
```

| Argument / Option | Description |
|---|---|
| `[entry]` | Entry point to build. Default: the one the build script names, e.g. `src/index.ts` out of `build:gjs`. |
| `--runtime <gjs\|node\|bun\|deno>` | Runtime to build for and launch on. Default: the host runtime. `node`, `bun` and `deno` all build the same `--app node` bundle. |
| `--script <name>` | The `package.json` script the build flags are read from. Default: `build:gjs`, or `build:node` for `node`/`bun`/`deno`. |
| `--globals <value>` | Override the build script's `--globals` value. |
| `--outfile <path>` | Override the build script's `--outfile` path. |
| `--watch-dir <dir>` | Directory watched recursively. Default: the directory of the entry point. |
| `--debounce <ms>` | Quiet window after a change before the rebuild starts. Default: `200`. |
| `--build-only` | Rebuild on every change but never launch the app. |

**What gets built is not declared twice.** `gjsify dev` reads your own `build:gjs` / `build:node` script and layers its flags on top, so the dev loop and `gjsify run build` cannot drift into producing different bundles. Override one flag at a time with `--globals` or `--outfile`, pass a different entry as the positional argument, or point `--script` at another script to follow a different build entirely.

**Why this is not `gjsify build --watch`.** That flag drives rolldown's watcher API, which only the npm engine exposes. On a Node-free GJS host it is not there at all. `gjsify dev` asks for no watcher API. It watches with `fs.watch` and rebuilds by re-entering the ordinary build command, so the same loop runs on gjs, node, bun and deno.

### `gjsify run`

Run a script from `package.json`, or launch a built bundle.

```bash
gjsify run start                    # the `start` script from ./package.json
gjsify run build -w cli             # the `build` script in the `cli` workspace
gjsify run dist/index.js            # a built bundle
gjsify run ./server.mjs -- --port 8080
```

| Argument / Option | Description |
|---|---|
| `<target>` | A script name from the current `package.json`, or a path to a built bundle. |
| `[args..]` | Extra arguments forwarded to the script or to the runtime. Use `--` before flags you do not want gjsify to parse. Everything after `--` reaches the target as you typed it, numbers included: `-- --port 8080` arrives as `--port 8080`, and `-- --scale 1.0` arrives as `1.0` rather than `1`. |
| `-w`, `--workspace <name>` | Run `<target>` as a script in the named workspace, like `npm run <script> -w <name>`. Matches the package name, the workspace-relative path, or the directory basename. |
| `--runtime <gjs\|node\|bun\|deno>` | Launch a bundle **file** on this runtime. Forces file mode. |
| `--node-script` | Treat `<target>` as an unbundled Node-style script that imports `node:` builtins, and run it on the host runtime. Under GJS the file is bundled `--app gjs` on the fly first, which is what lets a repo script run on a machine with no Node. Cannot be combined with `--runtime` or `--workspace`. |
| `--exec` | Replace the CLI process with `gjs` instead of running the bundle as its child, so nothing stays resident beside the app (a supervising parent holds 120 to 200 MB). Exit code, signals and stdio are then the app's own. For launchers: a `.desktop` file, an app that restarts itself. Needs a gjs bundle file. When the CLI itself runs on GJS, the `gjsify` launcher that `gjsify install` writes does the replacing, so run `gjsify install` once after updating. On Windows, on Node before 22.15, and for a CLI bundle started with a bare `gjs -m`, the bundle runs supervised as without the flag and a line on stderr says so. |

A script name in `package.json` wins over a same-named file on disk, so `gjsify run build` still runs your `build` script even when a `build/` directory exists. To force file mode, write a path (`./build`) or pass `--runtime`.

For a bundle file, `gjsify run` also sets `GI_TYPELIB_PATH` plus the host's library-search variable (`LD_LIBRARY_PATH` on Linux, `DYLD_LIBRARY_PATH` on macOS, `PATH` on Windows) so native prebuilds load.

#### Run a bundle on gjs, node, bun or deno

Without `--runtime`, a bundle file follows the host runtime the CLI is on. A `--app gjs` bundle is the exception and always runs on `gjs`, because it has no node-gi shim. gjsify recognises it by its `gi://` imports and its `gjs` shebang. `gjs` runs it via `gjs -m`. `node`, `bun` and `deno` all run the **same** `--app node` bundle, since Node-API is their common ABI. `@gjsify/node-gi` is only needed when the bundle actually uses `gi://`.

```bash
gjsify build src/app.ts --app gjs  --outfile dist/app.gjs.mjs
gjsify build src/app.ts --app node --outfile dist/app.node.mjs

gjsify run --runtime gjs  dist/app.gjs.mjs    # gjs -m
gjsify run --runtime node dist/app.node.mjs   # node
gjsify run --runtime bun  dist/app.node.mjs   # bun, same node bundle
gjsify run --runtime deno dist/app.node.mjs   # deno run -A --node-modules-dir=manual
```

If the package declares [`gjsify.example.runtimes`](#per-example-runtime-declaration), the requested runtime is checked against it, so an unsupported runtime fails with a clear message instead of a bundle crash.

<details>
<summary>Running a bundle without gjsify run</summary>

`gjsify run` is a convenience wrapper. With no native prebuilds you can call `gjs` yourself:

```bash
gjs -m dist/index.js
```

With native prebuilds, export the environment first:

```bash
eval $(gjsify info --export)
gjs -m dist/index.js
```

</details>

### `gjsify test`

Build and run the package's `src/test.mts` aggregator on GJS and Node, then aggregate the results.

```bash
gjsify test                     # both runtimes
gjsify test --runtime gjs       # one runtime
gjsify test --no-build          # reuse existing bundles
gjsify test --rebuild           # rebuild even if bundles look fresh
```

| Option | Default | Description |
|---|---|---|
| `--runtime <gjs\|node\|all>` | `all` | Which runtimes to build and run. |
| `--entry <path>` | `gjsify.test.entry`, else `src/test.mts` | Test entry. |
| `--outdir <path>` | `gjsify.test.outdir`, else `dist/` | Where `test.{gjs,node}.mjs` is written. |
| `--rebuild` | `false` | Always rebuild, even when the outputs look up to date. |
| `--build` | `true` | Build before running. `--no-build` skips it when bundles already exist. |
| `--verbose` | `false` | Print the resolved entry and outdir plus per-step timing. |

`gjs` and `node` are the only two runtimes this command drives. It builds the `--app gjs` and `--app node` bundles and runs each on its own runtime. Bun and Deno consume the same `--app node` bundle, so you can point them at it yourself with [`gjsify run --runtime`](#gjsify-run), but `gjsify test` does not drive them.

A runtime you did not ask for explicitly is skipped when its binary is not on `PATH`, with a line saying so. Set defaults in `package.json`:

```json
{
  "gjsify": {
    "test": {
      "entry": "src/test.mts",
      "outdir": "dist",
      "runtimes": ["gjs", "node"]
    }
  }
}
```

The entry usually aggregates [`@gjsify/unit`](https://www.npmjs.com/package/@gjsify/unit) suites:

```ts
// src/test.mts
import { run } from '@gjsify/unit';
import myFeature from './my-feature.spec.js';
import other from './other.spec.js';
run({ myFeature, other });
```

You get one summary line, `[gjsify test] ✅ gjs (412ms)  ✅ node (88ms)`, and a non-zero exit whenever any build or run fails.

### `gjsify clear`

Delete build output. A portable `rm -rf` for your `clear` scripts, so they work on every host.

```bash
gjsify clear dist lib tsconfig.tsbuildinfo
gjsify clear "dist/*.mjs" --dry-run
```

| Option | Default | Description |
|---|---|---|
| `[paths..]` | `[]` | Paths to delete, relative to the current package. A missing path is fine, not an error. `*` and `?` work in the last segment. |
| `--dry-run` | `false` | Print what would be deleted and touch nothing. |
| `-v`, `--verbose` | `false` | Print each path as it goes. |

### `gjsify copy`

Copy files and directories into the build output. A portable `mkdir -p` plus `cp -r`.

```bash
gjsify copy src/style.css dist/
gjsify copy "data/*.ui" data/icons dist/data/
```

| Option | Default | Description |
|---|---|---|
| `[paths..]` | `[]` | One or more sources followed by the destination. |
| `--dry-run` | `false` | Print what would be copied and touch nothing. |
| `-v`, `--verbose` | `false` | Print each path as it goes. |

### `gjsify env`

Run a command with extra environment variables, like `env(1)`. A portable spelling of the `NAME=value command` prefix, which `cmd.exe` cannot run, so npm scripts that set a variable work on Windows too.

```bash
gjsify env NODE_ENV=production node dist/server.mjs
gjsify env LC_ALL=C GJSIFY_HOST_PROBE=1 gjs -m dist/app.gjs.mjs
```

| Option | Default | Description |
|---|---|---|
| `<entries..>` | — | Leading `NAME=VALUE` words, then the command and its arguments. A later `X=y` is passed to the command as an argument. |

Every flag after the command belongs to the command, a `--` included. The exit code is the command's own.

The destination is treated as a directory when it ends in `/`, when you pass several sources, or when a source has a wildcard. Otherwise it is the exact target path. Missing parent directories are created. `*` and `?` work in the last segment of a source.

### `gjsify exec`

Run a bin your project installed, like `npx <bin>`, on the runtime gjsify itself runs on. Under Node, Bun or Deno the bin runs unchanged. Under GJS, which cannot load an npm bin directly, gjsify rebuilds the bin `--app gjs` once, caches the result, and runs it with `gjs`.

```bash
gjsify exec semver 1.2.3 -r '>=1.0.0'
gjsify exec json5 --version
gjsify exec --runtime node prettier --check .   # run it on Node, whatever gjsify runs on
gjsify exec --rebuild wxt --version             # ignore the cached rebuild
```

| Argument / Option | Default | Description |
|---|---|---|
| `<bin> [args..]` | — | The bin name, then its own arguments. Every flag after the bin belongs to the bin. |
| `--runtime <gjs\|node\|bun\|deno>` | the runtime gjsify runs on | Run the bin on this runtime instead. |
| `--rebuild` | off | Rebuild for GJS even when a cached build matches. |
| `--verbose` | off | Show the bundler's warnings during a rebuild, and the command that runs the bin. |

gjsify's own options go **before** the bin name. `gjsify exec wxt --runtime x` hands `--runtime x` to wxt.

The bin is looked up like `npx` does it: your project's own `package.json#bin`, then every `node_modules` from the current directory up. A package that ships its own GJS bundle (`gjsify.bin`) runs that bundle under GJS and is not rebuilt. An unknown bin exits with 127.

Arguments, the working directory, the environment, stdin/stdout/stderr and the exit code all pass through unchanged.

#### The GJS rebuild

The rebuilt bundle is cached in `node_modules/.cache/gjsify/exec/`. It is reused while the package version, the project's lockfile and the gjsify version stay the same, and rebuilt when any of them changes. Your project's own bin and linked workspace packages are rebuilt on every run, because their code changes without a version bump. `.node` addons load through `@gjsify/napi`.

If the rebuild fails, `gjsify exec` prints the bundler's diagnostics and runs nothing. It never falls back to Node on its own. Pass `--runtime node` when that is what you want.

Not every Node bin runs under GJS yet. The rebuild uses the same Node polyfills as `gjsify build`, so a bin that needs an API they lack fails, and the failure names it. Which bins were checked, and what failed, is listed in the [bundled toolchains notes](https://github.com/gjsify/gjsify/blob/main/docs/bundled-toolchains.md).

## Configure it in `package.json`

Anything you would pass repeatedly on the command line can live in the `gjsify` field of `package.json`, or in `.gjsifyrc.js` / `gjsify.config.mjs`. CLI flags always win.

| Key | What it sets |
|---|---|
| `app` | Default `--app` target for this project. |
| `bundler` | Rolldown options passed through. Most projects only set `output.file`, `output.dir` or [`plugins`](#name-a-bundler-plugin-instead-of-writing-a-config-file). |
| `globals` | Default `--globals` value. |
| `excludeGlobals` | Identifiers to drop from the auto-detected set. |
| `exclude` | Glob patterns to exclude from entry points and aliases. |
| `consoleShim` | Inject the GJS console shim. Default `true`, and read by `--app gjs` builds only. |
| `shebang` | `true` for the built target's own line (`#!/usr/bin/env -S gjs -m` for `--app gjs`, `#!/usr/bin/env node` for `--app node`), `false` for none, or your own string. |
| `aliases` | Extra module aliases, the config form of `--alias`. |
| `loaders` | Extension to loader kind, for files Rolldown does not classify. |
| `defineFromPackageJson` | Compile-time constants read out of `package.json`. |
| `defineFromEnv` | Compile-time constants read out of `process.env` at config-load time. |
| `nodeScript` | `globals` / `excludeGlobals` overrides for the ad-hoc bundle `gjsify run --node-script` builds. |
| `library`, `typescript` | Library-mode `package.json` fields and TypeScript options (`reflection: true` turns on Deepkit). |
| `main`, `bin` | The GJS entry (and named GJS bins) that `gjsify dlx` and `gjsify ship` read. |
| `prebuilds` | Directory holding native prebuilds. |
| `test` | Defaults for [`gjsify test`](#gjsify-test). |
| `example` | Declared runtimes for [`gjsify run --runtime`](#gjsify-run) and [`gjsify showcase`](#gjsify-showcase). |
| `storybook` | Defaults for [`gjsify storybook`](#gjsify-storybook). |
| `browse`, `devtools` | Defaults for [`gjsify browse`](#gjsify-browse), [`gjsify debug`](#gjsify-debug) and [`gjsify devtools`](#gjsify-devtools). |
| `flatpak` | Config for the [`gjsify flatpak`](#gjsify-flatpak) commands. |
| `ship` | Config for [`gjsify ship`](#gjsify-ship). Metadata falls back to `flatpak`. |
| `androidIcons` | `resources`, `icon` and `background` for [`gjsify android-icons`](#gjsify-android-icons). |
| `credits` | `output`, `overrides` and `ignore` (patterns that replace the default bot and AI list) for [`gjsify credits`](#gjsify-credits). |

### Where `define` goes

`define` belongs under `bundler.transform.define`, not at the top level of `bundler`. Rolldown reads only the nested one. If you write `bundler.define`, GJSify moves it for you and warns at build time. Move it yourself to silence the warning.

```jsonc
// works, but warns on every build
{ "gjsify": { "bundler": { "define": { "__APP_ID__": "\"org.example.App\"" } } } }

// canonical
{ "gjsify": { "bundler": { "transform": { "define": { "__APP_ID__": "\"org.example.App\"" } } } } }
```

To pull a constant out of `package.json` or the environment instead, use the dedicated keys:

```jsonc
{
  "gjsify": {
    "defineFromPackageJson": { "__PACKAGE_VERSION__": { "field": "version" } },
    "defineFromEnv": { "__PREFIX__": { "env": "PREFIX", "default": "/usr" } }
  }
}
```

An unset variable with no `default` becomes the literal `undefined`, so you can guard with `typeof __PREFIX__ === 'undefined'`.

### Name a bundler plugin instead of writing a config file

`bundler.plugins` takes a list of plugin *entries*, so a project that needs one extra transform keeps its whole build in `package.json`:

```jsonc
{
  "gjsify": {
    "bundler": {
      "plugins": [
        { "name": "@gjsify/rolldown-plugin-solid" },
        { "name": "./build/my-plugin.mjs", "export": "myPlugin", "options": { "verbose": true } }
      ]
    }
  }
}
```

| Field | Default | What it does |
|---|---|---|
| `name` | required | A package name, or a path relative to the project. Resolution is anchored at the project root, so the project's own `node_modules` wins over the CLI's. |
| `export` | `default` | Which export to call. It has to be a function returning a Rolldown plugin. |
| `options` | `{}` | Passed to that function. |

`plugins` is an array, and every entry is an object with those fields. A bare `"@gjsify/rolldown-plugin-solid"` string is not the same thing and is not accepted.

A named plugin must be a real dependency of the package that configures it: `dependencies`, `devDependencies` or `optionalDependencies`, any of the three. In a monorepo an undeclared one resolves anyway through the hoisted root `node_modules`, then stops resolving the moment the package is installed from npm. That declaration is true in your tree and false everywhere else, so `gjsify` conformance fails on it rather than letting it ship.

Plugins run in the order listed.

Under `--app gjs` the CLI bundles the plugin to one self-contained ESM file before importing it, because GJS's own ESM loader does not follow `package.json#exports` subpath maps. So the plugin's whole dependency tree has to load under GJS, not only its entry.

### Loading unusual file types

Rolldown does not classify unknown extensions, so without a loader it tries to parse them as JavaScript and fails. Map them yourself:

```jsonc
{
  "gjsify": {
    "loaders": {
      ".glsl": "text",
      ".ui":   "text",
      ".asm":  "text",
      ".png":  "dataurl"
    }
  }
}
```

| Kind | Output | Use it for |
|---|---|---|
| `text` | `export default "<file contents>"` | GLSL shaders, GtkBuilder `.ui` XML, assembly source. |
| `dataurl` | `export default "data:<mime>;base64,<b64>"` | Images for Excalibur's `ImageSource`, or any API taking a data URL. |

MIME types for `dataurl` are inferred from the extension: `.png`, `.jpg` / `.jpeg`, `.gif`, `.svg`, `.webp`, `.wasm`, and `application/octet-stream` for everything else.

### A shebang that outer build tools can fill in

`shebang` also accepts a string, with `${env:NAME}` and `${env:NAME:-default}` placeholders resolved against `process.env`. That is what you want when Meson or Flatpak exports the interpreter path:

```jsonc
{ "gjsify": { "shebang": "${env:GJS_CONSOLE:-/usr/bin/env -S gjs} -m" } }
```

A leading `#!` is added if you leave it out.

## Manage dependencies

### `gjsify install`

Install npm dependencies. A drop-in for `npm install` and `yarn install`. Its default backend resolves, downloads and unpacks the tree itself, so neither Node nor the npm CLI has to be on the machine.

```bash
gjsify install                  # full project install
gjsify install --immutable      # CI: install strictly from gjsify-lock.json
gjsify install lodash           # add lodash to dependencies
gjsify install -D vitest        # add to devDependencies
gjsify install -g @gjsify/cli   # global install under ~/.local/share/gjsify/global/
```

A dependency you remove from `package.json` leaves `node_modules` on the next `gjsify install`: whatever the previous `gjsify-lock.json` placed and the rewritten one no longer does is deleted. Packages no lockfile ever named, such as the GJS bundler engine `gjsify install` adds on its own, and symlinked workspaces or `gjsify link` checkouts stay. `--immutable` removes nothing; it refuses a tree that holds packages its lockfile does not describe.

| Option | Default | Description |
|---|---|---|
| `[packages..]` | `[]` | Package specs. Omit for a full project install. |
| `-g`, `--global` | `false` | Install into `~/.local/share/gjsify/global/` and symlink bins into `~/.local/bin/`. |
| `-D`, `--save-dev` | `false` | Save to `devDependencies`. |
| `--save-peer` | `false` | Save to `peerDependencies`. |
| `-O`, `--save-optional` | `false` | Save to `optionalDependencies`. |
| `--immutable` | `false` | Install strictly from `gjsify-lock.json`, failing if it is missing or stale. Same idea as `yarn --immutable` or `npm ci`. |
| `--focus <workspace…>` | none | Install only the named workspaces, the workspaces they depend on and the packages those need, like `yarn workspaces focus`. Reads the complete `gjsify-lock.json` and never rewrites it; a missing or stale lockfile is an error. The root is part of the focus only when named. Combines with `--immutable`. |
| `--refresh-lockfile` | `false` | Re-resolve every dependency to the newest version its range allows and rewrite the lockfile. Without it, versions already pinned are preserved and only new or changed deps are resolved. |
| `--backend <native\|npm>` | `native` | `native` goes through `@gjsify/{semver,npm-registry,tar}`. `npm` shells out to `npm install` as an escape hatch for cases the native backend does not model yet, such as Yarn PnP repos and lifecycle scripts. Wins over `GJSIFY_INSTALL_BACKEND`. |
| `--progress` | `true` on a TTY | TTY-aware progress bar for resolve, download and extract. Off under `--verbose` or `--quiet`. |
| `--quiet` | `false` | Silence the progress bar. |
| `--verbose` | `false` | Per-package install log. |
| `--timeout <ms>` | `1800000` | Overall wall-clock budget. On timeout, in-flight registry fetches abort and the install exits non-zero. `0` disables it. |
| `--os <name>` | this host | Resolve and install for another OS (`darwin`, `win32`, `linux`). The lockfile stays platform independent either way. |
| `--cpu <arch>` | this host | Resolve and install for another CPU architecture (`x64`, `arm64`). |
| `--libc <glibc\|musl>` | probed | Resolve for another libc family. Only meaningful with `--os=linux`. |
| `--force` | `false` | Install a required dependency even when its `os` / `cpu` / `libc` excludes the target, instead of failing with `EBADPLATFORM`. Incompatible optional dependencies stay skipped. |
| `--prune` | `true` | Afterwards, remove packages an earlier install left behind that this host cannot use, see [`gjsify prune`](#gjsify-prune). `--no-prune` disables. Skipped under `--immutable`, and whenever `--os`/`--cpu`/`--libc` is given. |

The resolver follows npm v3 and later semantics, and honours npm-style `overrides` and yarn-style `resolutions` in `package.json`. The lockfile is `gjsify-lock.json`, a path-keyed `packages` map at `lockfileVersion` 4. [How It Works](/gjsify/how-it-works/#how-gjsify-install-resolves-a-tree) has more on how the tree is built.

### `gjsify link`

Link this project against a local gjsify checkout for development, so it builds against workspace sources instead of a published release.

```bash
gjsify link ../gjsify                          # link every workspace package this project depends on
gjsify link ../gjsify --packages '@gjsify/cli'  # only this one
gjsify link ../gjsify --dry-run                 # print the plan, write nothing
```

| Option | Default | Description |
|---|---|---|
| `<checkout>` | required | Path to the gjsify checkout to link from (a repo whose `package.json` declares `workspaces`). |
| `--packages <glob>` | all | Name glob selecting which of the checkout's workspace packages take part. Repeatable. Matched against the package name with the same single-segment dialect as [`gjsify foreach --include`](#gjsify-foreach), so a whole scope is `@gjsify/*` — a bare `*` matches no scoped name. Only packages this project actually depends on are ever linked. |
| `--dry-run` | `false` | Print the links that would be made and write nothing. |

The pointer is a git-ignored `.gjsify-link.json`, and every later `gjsify install` re-applies it and prints that it did. `gjsify install --immutable` refuses a project with an active link instead of silently ignoring it, because CI and release builds must build only what is committed.

### `gjsify unlink`

Undo `gjsify link`: remove the development links and the `.gjsify-link.json` override, then reinstall the registry copies.

```bash
gjsify unlink
gjsify unlink --dry-run       # print what would be removed
gjsify unlink --no-install    # leave the holes for a later `gjsify install`
```

| Option | Default | Description |
|---|---|---|
| `--dry-run` | `false` | Print what would be removed and change nothing. |
| `--install` | `true` | Reinstall after unlinking, to put the registry copies back where the links were. `--no-install` leaves the holes for a later `gjsify install`. |

### `gjsify uninstall`

The inverse of `gjsify install -g`. Removes the package tree from `~/.local/share/gjsify/global/node_modules/<pkg>/` and any bin shims under `~/.local/bin/` pointing into it.

```bash
gjsify uninstall -g <pkg>
gjsify uninstall -g <pkg> --dry-run
gjsify uninstall -g <pkg1> <pkg2>
```

| Option | Default | Description |
|---|---|---|
| `<packages..>` | required | One or more package names, optionally with a version. |
| `-g`, `--global` | `false` | Required. Only global mode is supported today. |
| `--dry-run` | `false` | Print what would be removed and touch nothing. |
| `--verbose` | `false` | Verbose logging. |

It exits non-zero when nothing matched.

### `gjsify prune`

Remove installed packages this host cannot use: the ones an *earlier* install put there before the platform filter could skip them.

```bash
gjsify prune -g --dry-run       # what would go, and how much it frees
gjsify prune -g                 # remove it
gjsify prune                    # the same, for this project's node_modules
gjsify prune -g --os=darwin     # what a darwin host could not use
```

The decision is a **pure manifest read** of npm's own `os`, `cpu` and `libc`, through the same check the installer filters with. So a pruned prefix converges on what a fresh install would have placed. A package that declares **no** platform is never touched, however unusable it looks. Inferring that from a package *name* is how a prune starts deleting things it cannot justify.

`install` and `self-update` run the same pass automatically, and `--no-prune` opts out. That pass uses the **measured** host and refuses outright when `--os`, `--cpu` or `--libc` is given, so an install can never delete against a target you typed. On this command those flags are honoured, because asking is not a side effect.

| Option | Default | Description |
|---|---|---|
| `-g`, `--global` | `false` | Prune the user-global prefix instead of this project's `node_modules`. |
| `--dry-run` | `false` | Report what would be removed and touch nothing. |
| `--verbose` | `false` | List every package rather than the first few. |
| `--os <name>` / `--cpu <arch>` / `--libc <name>` | this host | Decide as if the host were this target. |

Removing nothing is a success, since this is idempotent housekeeping. It exits non-zero only when a removal you asked for failed. Sizes are **apparent**, summed from the files, so `du`, which counts allocated blocks, reports a different number.

### `gjsify upgrade`

Check the registry for newer versions of your declared dependencies and update `package.json`. A drop-in for `yarn upgrade-interactive` and `npx npm-check-updates`, and workspace-aware: it walks every `package.json` in the monorepo, groups by dependency and flags inconsistencies.

```bash
gjsify upgrade                          # interactive: pick what to upgrade
gjsify upgrade --latest                 # bump everything, major bumps allowed
gjsify upgrade --minor                  # stay within the current major
gjsify upgrade --patch                  # patches only
gjsify upgrade --latest --dry-run       # print the plan, write nothing
gjsify upgrade --filter '@gjsify,vite'  # narrow by substring
gjsify upgrade --check                  # CI gate for inconsistent ranges
gjsify upgrade --align                  # fix them, offline
gjsify upgrade --latest --exact --filter @girs   # pin at the newest release, no operator
gjsify upgrade --check --exact --filter @girs    # CI gate for exactness
gjsify upgrade --align --exact --filter @girs    # fix that gate, offline
```

| Option | Default | Description |
|---|---|---|
| `--latest` | `false` | Non-interactive bulk update, major bumps allowed. |
| `--minor` | `false` | Non-interactive, semver-minor and patch only. |
| `--patch` | `false` | Non-interactive, semver-patch only. |
| `--filter <substring>` | none | Match against package names, case-insensitive. Repeatable, comma-separated values are split. |
| `-p`, `--workspace <pattern>` | all | Restrict to some workspaces. Matched against the package name and the directory path. Repeatable. |
| `--exclude-workspace <pattern>` | none | Skip workspaces, for ones with deliberate dependency drift such as integration tests pinned to a specific upstream. Repeatable. |
| `--align` | `false` | Offline repair mode: find deps declared at several ranges and align them to the highest. With `--exact`, also drop the operator from declarations that already agree. No registry calls. |
| `--check` | `false` | CI gate: exit non-zero when any dep is declared inconsistently across workspaces. Offline. `--align` with the same flags is the fix. |
| `--exact` | `false` | Pin without a range operator. Writing, emits `1.2.3` instead of `^1.2.3`; with `--check`, fails on any matched dep that carries one; with `--align`, repairs exactly that. Pair with `--filter`. A repository-wide exactness run touches every ordinary caret dep by design. |
| `--dry-run` | `false` | Print the plan without writing. |
| `-y`, `--yes` | `false` | In interactive mode, select everything without prompting. |
| `--cwd <path>` | `process.cwd()` | Project directory. From inside a workspace it walks up to the monorepo root. |
| `--verbose` | `false` | Print resolution details. |

`workspace:`, `file:`, `link:`, `git:`, `git+`, `http(s):`, `npm:`, `*` and `latest` ranges are skipped, since none of them is an external npm dependency. The range prefix is preserved: `^1.2.3` becomes `^2.0.0` and `~0.4.0` becomes `~0.5.0`, unless `--exact` drops it. Lines the update does not touch are left byte-for-byte as they were, so a dependency bump never arrives as a diff over unrelated fields. The registry URL comes from `~/.npmrc`, then `<cwd>/.npmrc`, with `npm_config_registry` overriding both, and scope-specific registries and auth tokens are honoured.

Output is a colour-coded table (red major, yellow minor, green patch, cyan prerelease). Run `gjsify install` afterwards to fetch the new versions.

`@gjsify/*` packages ship as one release train, so upgrade them together: `gjsify upgrade --latest --filter @gjsify`. See [Versioning & Compatibility](/gjsify/versioning/).

`--check` and `--align` answer the same two questions, so whatever the gate rejects the repair with the same flags fixes. Without `--exact` the question is consistency alone, and a tree where every manifest agrees on `^4.1.0` is done. `--exact` adds exactness, which consistency cannot answer, because those same manifests all carry an operator. So `--align --exact` widens to every matched declaration that has one and rewrites it at its declared version, operator dropped. It never asks the registry: `^4.1.0` becomes `4.1.0`, not the newest 4.x. Use `--latest --exact` when you want the newest release instead. A range that names no single version (`^1.x`) cannot be pinned offline. `--align` names those deps and exits non-zero rather than reporting a repair the gate will still reject.

`@girs/*` is pinned **exactly** in this repository, and a CI step holds it that way. Consistency is not the same question. Every manifest agreeing on one caret is perfectly consistent and still resolves to whatever is newest, and a published package's declaration is what a consumer installs against with no lockfile of ours. Since `@gjsify/gtk-host` consumes the `@girs/<ns>/vocabulary` subpath, a minor release moving it under such an install is a real hazard. So the pin is the whole version.

### `gjsify dlx`

Run the GJS bundle of a published package without adding it to your project, like `npx` or `yarn dlx`. It is strictly a GJS-bundle runner. It resolves the package's GJS entry and calls `gjs -m <bundle>`. A package with no GJS entry fails loudly.

```bash
gjsify dlx @gjsify/example-node-express-webserver
gjsify dlx @scope/pkg@1.2.3                    # version-pinned
gjsify dlx @scope/pkg my-bin -- --opt value    # pick a bin, forward args
gjsify dlx ./local/path                        # local dir, no install, no cache
```

| Option | Default | Description |
|---|---|---|
| `<spec>` | required | `name`, `name@version`, `@scope/name@spec`, or a local path. |
| `[binOrArg]` | none | A bin name when `gjsify.bin` has several entries. Otherwise the first argument forwarded to the bundle. To pass a flag here, use `--`: `gjsify dlx <pkg> -- --help`. |
| `[extraArgs..]` | `[]` | Extra args forwarded to `gjs -m <bundle>`. |
| `--cache-max-age <minutes>` | `10080` (7 days) | Cache TTL. `0` bypasses the cache. |
| `--reinstall` | `false` | Bypass the cache for this run. Same as `--cache-max-age=0`. |
| `--frozen` | `false` | Use the project-local `gjsify-lock.json` verbatim, failing if it is missing or stale. No resolver pass. |
| `--registry <url>` | from `.npmrc` | Registry override. |
| `--verbose` | `false` | Verbose logging. |

Downloads are cached under `$XDG_CACHE_HOME/gjsify/dlx/`, keyed by the package specs and registries, and swapped in atomically, so parallel runs of the same spec are safe.

#### How `dlx` finds the GJS entry

`dlx` reads a top-level `gjsify` object from the package's `package.json`:

```jsonc
{
  "name": "@scope/my-app",
  "main": "dist/node.js",        // optional Node entry
  "gjsify": {
    "main": "dist/gjs.js",       // the GJS entry dlx runs
    "bin": { "fireworks": "dist/gjs.js" },  // optional: several GJS entries
    "prebuilds": "prebuilds"
  }
}
```

It picks, in order: the bin you named in `gjsify.bin`, the only entry in `gjsify.bin`, `gjsify.main`, then `package.json#main` as a fallback (with a hint to add `gjsify.main`). If none of those exist it fails with a fix hint. A multi-bin package with no bin chosen tells you the names to pick from.

### `gjsify self-update`

Refresh the installed `@gjsify/cli` to the latest release, or to a pinned dist-tag.

```bash
gjsify self-update              # latest
gjsify self-update --check      # compare only, exit 1 if outdated
gjsify self-update --force      # reinstall the same version
gjsify self-update --tag next   # a specific dist-tag or version
```

| Option | Default | Description |
|---|---|---|
| `--check` | `false` | Compare current against target without installing. Exit 0 if up to date, 1 if outdated. |
| `--force` | `false` | Reinstall even when the target already matches. |
| `--tag <tag>` | `latest` | npm dist-tag or a pinned version. |
| `--skip-deps` | `false` | Update only the `@gjsify/cli` bundle, not its runtime dependencies (rolldown, lightningcss, `@gjsify/tsc`, the native `gi://` bridges). Faster, but it can leave those stale relative to the new bundle. |
| `--prune` | `true` | Afterwards, remove packages an earlier install left behind that this host cannot use, see [`gjsify prune`](#gjsify-prune). `--no-prune` disables. |

It reuses the same install backend as `gjsify install -g`, so transitive native prebuilds, the lockfile and bin shims are handled. It only works for CLIs installed under `~/.local/share/gjsify/global/`, which is where the `install.mjs` bootstrap and `gjsify install -g` put them. An `npm install -g` lands elsewhere, and `self-update` says so.

### `gjsify generate-installer`

Scaffold an `install.mjs` for your own GJS-runnable package, so your users get the same `curl … | gjs -m -` install story GJSify has.

```bash
cd my-gjs-app
gjsify generate-installer

gjsify generate-installer \
  --target @my-org/my-app \
  --bin-name my-app \
  --bootstrap-url https://example.com/cli.gjs.mjs \
  --output bin/install.mjs --force
```

| Option | Default | Description |
|---|---|---|
| `[target]` | `package.json#name` | The npm package the installer installs. |
| `--bin-name <name>` | first key of `gjsify.bin` or `bin` | Bin name the installer produces. |
| `--bootstrap-url <url>` | GJSify's `releases/latest/download/cli.gjs.mjs` | Where the bootstrap bundle comes from. |
| `--output <file>` | `install.mjs` | Where to write it. |
| `--force` | `false` | Overwrite an existing file. |

The generated file is a copy of GJSify's own `install.mjs` with three constants substituted. Commit it. [Distributing GJS apps](/gjsify/guides/distributing-gjs-apps/) has the full publication workflow.

## Work in a monorepo

### `gjsify foreach`

Run a script across all, or some, workspaces. A drop-in for `yarn workspaces foreach`.

```bash
gjsify foreach build                          # `build` everywhere
gjsify foreach -p -t build                    # parallel, topological order
gjsify foreach --no-private build             # skip private:true workspaces
gjsify foreach --include '@gjsify/web-*' test # glob filter
gjsify foreach --exec -- npm publish --tag latest
gjsify foreach --exec -- gjsify publish --verify-timeout 5 --tag latest
```

| Option | Default | Description |
|---|---|---|
| `[script]` | none | Script to run. With `--exec`, the command to run. |
| `[args..]` | `[]` | Extra arguments forwarded to each invocation. |
| `-A`, `--all` | `false` | Include workspaces marked `private: true`. |
| `-p`, `--parallel` | `false` | Run in parallel, capped by `--jobs`. |
| `-t`, `--topological` | `false` | Wait for each workspace's production dependencies to finish first. |
| `--topological-dev` | `false` | Like `--topological`, but also respects `devDependencies`. Often cyclic, so use it sparingly. |
| `--include <glob>` | all | Include workspaces matching the glob. Repeatable. A pattern that matches nothing is a hard error. |
| `--exclude <glob>` | none | Exclude workspaces matching the glob. Repeatable. |
| `-d`, `--with-dependencies` | `false` | Also select everything the filtered set depends on. `--include` only filters and `--topological` only orders, so neither can say "and the packages these need". Excludes are re-applied afterwards. |
| `--private` | `true` | Include private workspaces. `--no-private` skips them. |
| `-j`, `--jobs <n>` | cpu count | Max concurrent workspaces in `--parallel` mode. |
| `--exec` | `false` | Treat `<script> [args..]` as an arbitrary command. Use `-- <cmd>` so flags reach the command. Everything after `--` is forwarded verbatim, numbers included. |
| `--cached` | `GJSIFY_BUILD_CACHE=1` | Content-hash build cache. See [Build cache](#build-cache). Script mode only. |
| `--shard <index>/<total>` | none | Run one deterministic slice of the matched workspaces, for example `--shard 2/4`, to fan a long run across parallel CI jobs. Partitioned by sorted name, so shards are disjoint and their union is the full set. Order-independent, so fine for tests and wrong for ordered builds. |
| `-v`, `--verbose` | `false` | Echo every spawned command. |

### `gjsify workspace`

Run one script in one workspace. A drop-in for `yarn workspace <name> run <script>`.

```bash
gjsify workspace @gjsify/cli build
gjsify workspace @gjsify/fetch test:gjs
gjsify workspace @gjsify/website build -d      # build its deps first
```

| Argument | Description |
|---|---|
| `<name>` | Workspace name, matching `package.json#name`. |
| `<script>` | Script to run. The yarn spelling `workspace <name> run <script>` also works. |
| `[args..]` | Extra arguments forwarded to the script. |

| Option | Default | Description |
|---|---|---|
| `-d`, `-t`, `--with-dependencies`, `--topological` | `false` | Build the workspace's transitive workspace dependencies in topological order first. Deps without the script are skipped. |
| `--include-dev` | `false` | With `-d`, also walk `devDependencies`. |
| `--continue-on-error` | `false` | With `-d`, keep going after a dependency fails. |
| `--cached` | `GJSIFY_BUILD_CACHE=1` | Content-hash build cache. See [Build cache](#build-cache). Also applies to the deps run by `-d`. |
| `-v`, `--verbose` | `false` | Echo every spawned command. |

### Build cache

`gjsify foreach <script>` and `gjsify workspace <name> <script>` can skip workspaces whose inputs are unchanged and restore the stored outputs instead of re-running the script. Turn that on with `--cached` or `GJSIFY_BUILD_CACHE=1`. An explicit `--no-cached` wins over both.

```bash
gjsify foreach build -tp --cached          # rebuild only what changed
GJSIFY_BUILD_CACHE=1 gjsify run build      # opt a whole script chain in
```

The cache key is a sha256 over the script name and its arguments, a toolchain salt (the resolved `@gjsify/cli`, `@gjsify/tsc`, `rolldown` and `typescript` versions), the package's own inputs (`src/**`, `package.json`, root `tsconfig*.json`, hashed by content) and the same for its full transitive workspace-dependency closure. Editing a dependency therefore re-runs every dependent.

Entries live in `node_modules/.cache/gjsify/build/<pkg>/<key>/`, at most two keys per package, oldest evicted. Only the conventional output directories (`lib/`, `dist/`, `dist-templates/`) that the script actually modified are stored, and a cache hit replaces exactly those. A package that does not define the script is never written to. It is script mode only, `--exec` is rejected, and any cache error falls back to running the script uncached.

### `gjsify affected`

Print the workspaces a change touches, so CI can test those and skip the rest.

```bash
gjsify affected                                   # text list
gjsify affected --format globs                    # feed into --include
gjsify affected --base "$BASE_SHA" --format github-actions
gjsify foreach test --include $(gjsify affected --format globs)
```

| Option | Default | Description |
|---|---|---|
| `--base <ref>` | `origin/main` | Diff base, resolved with `git rev-parse`. On a pull request, use the base SHA. |
| `--head <ref>` | `HEAD` | Diff head. |
| `--format <shape>` | `text` | `text`, `json`, `globs` or `github-actions`. |
| `--changed-from-stdin` | `false` | Skip `git diff` and read a newline-separated list of repo-relative paths from stdin. |
| `--cwd <path>` | discovered | Workspace root. |

The output is the seed workspaces plus everything that transitively depends on them.

## Check and fix code

### `gjsify check`

Run TypeScript type checks across the workspace. The peer of `format`, `lint` and `fix`.

```bash
gjsify check                              # workspace-wide, parallel
gjsify check --include '@gjsify/process'  # one package
gjsify check --no-parallel --verbose      # sequential, full output
```

| Option | Default | Description |
|---|---|---|
| `--include <glob>` | all | Only run in workspaces matching these globs. Repeatable. |
| `--exclude <glob>` | none | Skip workspaces matching these globs. Repeatable. `@girs/*` is always excluded. |
| `-p`, `--parallel` | `true` | Run checks in parallel. `--no-parallel` for sequential. |
| `-j`, `--jobs <n>` | `os.cpus().length` | Max workers when parallel. |
| `--verbose` | `false` | Log each per-workspace command before spawning. |

In a workspace root it walks every package that defines a `check` script and runs `npm run check` in each. Inside a single package it runs that package's `check` script directly. Exit code is 1 if any check fails. With `--no-parallel` you get the first non-zero code. In parallel mode you get a summary of the failures.

### `gjsify tsc`

Run the TypeScript compiler, with every argument passed straight through. Same job as `npx tsc`.

```bash
gjsify tsc --noEmit
gjsify tsc -p tsconfig.build.json
```

Two engines back it, and the machine picks. The `@gjsify/tsc` bundle runs as `gjs -m <bundle>` when that bundle resolves and `gjs` is on `PATH`. Otherwise gjsify spawns upstream npm `typescript` on Node. If neither is there it says so and exits 1, naming both fixes. It is the same thing as the `gjsify-tsc` bin from `@gjsify/tsc`. Most templates wire it into their `check` script.

### `gjsify format`

Format JS and TS through [oxfmt](https://oxc.rs/docs/guide/usage/formatter).

```bash
gjsify format --init             # write recommended .oxlintrc.json + .oxfmtrc.json
gjsify format src/               # format in place, the default
gjsify format --check src/       # CI: exit non-zero on drift, write nothing
gjsify format --no-write src/    # report drift locally without writing
```

| Option | Default | Description |
|---|---|---|
| `[paths..]` | `.` | Files or directories to format. |
| `--write` | `true` | Apply changes in place. `--no-write` reports drift instead. |
| `--check` | `false` | CI mode: report drift and stats, exit non-zero, write nothing. |
| `--config-path <path>` | nearest one | Path to an `.oxfmtrc.json`. By default it walks up from the cwd. |
| `--init` | `false` | Write recommended `.oxlintrc.json` and `.oxfmtrc.json` into the cwd, skipping existing files unless `--force`. |
| `--force` | `false` | With `--init`, overwrite the existing config files. |
| `--verbose` | `false` | Echo the resolved oxfmt launcher and args before spawning. |

A bare `gjsify format` writes. There is no flagless report mode. `--check` is the read-only CI mode, `--no-write` the read-only local one.

Under GJS, formatting runs in-process through the `@gjsify/oxfmt-native` bridge. Everywhere else the `oxfmt` npm launcher is resolved from `node_modules` and spawned with `node`. Set `GJSIFY_OXFMT=npm` to force the launcher, or `GJSIFY_OXFMT=native` to fail instead of falling back when the prebuild is missing. From inside a sub-workspace, resolution walks up to the workspace root, so a single `.oxfmtrc.json` there applies everywhere.

oxfmt itself formats JSON, CSS and TOML as well as JS and TS. The `.oxfmtrc.json` that `--init` writes ignores every one of those, so a GJSify project formats JS and TS only. Drop a pattern from `ignorePatterns` to widen it.

If oxfmt is missing you get `[gjsify oxc] oxfmt not found.` with `gjsify install -D oxfmt` as the hint, and exit 1.

#### What `--init` writes

`.oxfmtrc.json`: 4-space indent, single quotes, semicolons, trailing commas everywhere, arrow parens always, print width 120, bracket spacing on. This matches the GJSify codebase and the GNOME Shell style guide. Generated artifacts are excluded (`dist`, `lib`, `cli.gjs.mjs`, `test.{gjs,node}.mjs`), along with Flatpak build directories, `refs/`, prebuilds and compiled `.metainfo.xml`.

`.oxlintrc.json`: oxlint's `correctness` category as errors, plus `typescript/no-non-null-assertion` off (the `!` operator is needed on `@girs/*` types), `typescript/no-explicit-any` and `typescript/consistent-type-imports` as warnings, `unicorn/prefer-node-protocol` as an error, and `eslint/no-unused-vars` as a warning. Same excludes as the formatter.

### `gjsify lint`

Run [oxlint](https://oxc.rs/docs/guide/usage/linter) diagnostics.

```bash
gjsify lint              # everything
gjsify lint src/         # specific paths
gjsify lint --fix        # apply safe fixes
```

| Option | Default | Description |
|---|---|---|
| `[paths..]` | `.` | Files or directories to lint. |
| `--fix` | `false` | Apply safe lint fixes in place. |
| `--config-path <path>` | nearest one | `.oxlintrc.json` override. |
| `--verbose` | `false` | Echo the resolved oxlint launcher and args. |

oxlint is spawned through its Node launcher so its JavaScript plugin host is available. That host is what runs GJSify's own plugin, `@gjsify/oxlint-plugin-gjsify`. Add it to your own `.oxlintrc.json` to get the same rules:

```json
{
    "jsPlugins": ["@gjsify/oxlint-plugin-gjsify"],
    "rules": { "gjsify/prefer-blueprint-template": "error" }
}
```

An oxlint plugin that cannot be loaded is a configuration error rather than a skipped rule, so the package has to be installed before the config names it. The gjsify workspace itself points `jsPlugins` at the plugin's source path instead, so its own lint runs on an unbuilt checkout. The seven rules:

| Rule | Catches |
|---|---|
| `gjsify/register-class-order` | Static GObject metadata (`GTypeName`, `Properties`, `Signals`, `InternalChildren`, `Template`, `CssName` and siblings) declared after a `static { GObject.registerClass(…) }` block, where `registerClass` runs before the field is assigned and the metadata is silently ignored. Autofixes by hoisting the fields above the block. |
| `gjsify/deferred-process-exit` | A bare `process.exit()`. GJS has no atexit hook, so the call does not halt: code after it keeps running and the requested exit code can be lost. |
| `gjsify/no-css-side-effect-import` | A bare `import '<something>.css'`. The build's CSS loader turns it into `export default "<css>"`, which has no side effect, so the import tree-shakes away and the build exits 0 with the styles never applied. |
| `gjsify/no-literal-widget-label` | User-visible text handed to a widget as a bare string literal instead of `_("…")` or a Blueprint `translatable="yes"` attribute, invisible to `xgettext` extraction. |
| `gjsify/prefer-blueprint-template` | A widget tree assembled in TypeScript (`new Gtk.Box()`, `.append()`, …) instead of declared in a Blueprint template. |
| `gjsify/spawn-node-binary` | Spawning `process.execPath` to relaunch the current runtime. Under the GJS bundle that resolves to `gjs-console`, not Node, so handing it a Node script starts the wrong interpreter. |
| `gjsify/todo-needs-anchor` | A bare `// TODO` with no tracking reference, so nothing fails when the deferred work is abandoned. |

Name the rule when you need to configure or silence it. [GObject classes](/gjsify/patterns/gobject-classes/) explains the `register-class-order` trap and the forms that avoid it.

Use [`gjsify fix`](#gjsify-fix) for format plus safe lint fixes in one pass.

### `gjsify fix`

`oxfmt --write` followed by `oxlint --fix`.

```bash
gjsify fix               # format, then apply safe lint fixes
gjsify fix --no-write    # report only
```

| Option | Default | Description |
|---|---|---|
| `[paths..]` | `.` | Files or directories to process. |
| `--write` | `true` | Apply fixes. `--no-write` reports only. |
| `--config-path <path>` | nearest one | `.oxlintrc.json` / `.oxfmtrc.json` override. |
| `--verbose` | `false` | Echo the resolved oxc launchers and args. |

Not to be confused with [`gjsify check`](#gjsify-check) (TypeScript) or [`gjsify system-check`](#gjsify-system-check) (system libraries).

### `gjsify barrels`

Regenerate `index.ts` barrel files. A drop-in for `barrelsby`.

```bash
gjsify barrels src/widgets src/utils
gjsify barrels src --check          # CI: fail when a barrel is stale
```

| Option | Default | Description |
|---|---|---|
| `[paths..]` | `[]` | Directories to regenerate. |
| `--ext <js\|ts\|none>` | `none` | Extension on the import specifiers. `none` is bundler-mode resolution. |
| `-b`, `--base-dir <dir>` | cwd | Resolve `paths` against this directory. |
| `--exclude <regex>` | `\.test\.`, `\.spec\.`, `\.test-data\.` | File names to skip. Repeatable. |
| `--header <text>` | none | Header comment prepended to every generated file. |
| `--semicolon` | `false` | Emit a trailing `;` on each export line. |
| `--single-quotes` | `true` | Use `'` for import specifiers. `--no-single-quotes` for `"`. |
| `--check` | `false` | Report drift without writing, exit non-zero if any barrel is stale. |
| `--verbose` | `false` | Log each file scanned and written. |

### `gjsify system-check`

Verify that the system libraries a GJSify project needs are installed.

```bash
gjsify system-check
gjsify system-check --json
```

| Option | Default | Description |
|---|---|---|
| `--json` | `false` | Emit the results as JSON. |

It reports an install command for your detected package manager when something is missing, and exits 1 if any required dependency is absent. The required set is fixed rather than read off your project: the GNOME stack a GTK app links against, plus the `gjs` binary. Only the optional rows follow your dependencies. So a `--app node` project that reaches GTK through `@gjsify/node-gi` is still told to install `gjs`, even though it never runs it.

This used to be called `gjsify check`. The bare name now runs the TypeScript checks described above.

<details>
<summary>What it checks</summary>

**Required.** Always checked, and a miss is fatal: `gjs`, `pkg-config`, `meson`, plus `gtk4`, `libadwaita-1`, `libsoup-3.0` and `gobject-introspection-1.0`. On Windows the Microsoft Visual C++ runtime is checked too, because the GTK bundle's DLLs will not load without it.

**Node.js** is reported but never required. The `install.mjs` bootstrap is run by `gjs`, so "not installed" is a legitimate answer here.

**Build toolchain, optional.** `ninja` and `vala` for the Vala bridges, `cargo` for the three Rust-backed engines (`@gjsify/rolldown-native`, `@gjsify/lightningcss-native`, `@gjsify/oxfmt-native`). You only need these if you rebuild a prebuild from source.

**Not checked: `blueprint-compiler`.** A `.blp` template asks nothing of your machine — `@gjsify/vite-plugin-blueprint` parses and emits it in process (ADR 0053 clause 5), so there is no toolchain for this command to report on. It used to be a row here; ADR 0063 removed it rather than leave the command asking for a tool no build of yours can spend.

**Library dependencies, optional.** Checked only when the matching `@gjsify/*` package is in your project:

| System dependency | Needed by |
|---|---|
| `manette-0.2` | `@gjsify/gamepad` |
| `gstreamer-1.0`, `gstreamer-app-1.0` | `@gjsify/webaudio` |
| `gstreamer-1.0`, `gstreamer-webrtc-1.0` | `@gjsify/webrtc-native` |
| `webkitgtk-6.0` | `@gjsify/iframe` |
| `gdk-pixbuf-2.0` | `@gjsify/dom-elements`, `@gjsify/canvas2d`, `@gjsify/canvas2d-core`, `@gjsify/webgl` |
| `pango`, `pangocairo`, `cairo` | `@gjsify/canvas2d`, `@gjsify/canvas2d-core` |
| `epoxy`, plus the `gwebgl` npm package | `@gjsify/webgl` |
| `json-glib-1.0` | `@gjsify/rolldown-native` |
| `gnutls` | `@gjsify/tls-native` |
| `libnghttp2` | `@gjsify/http2-native` |

</details>

<details>
<summary>JSON output</summary>

```bash
gjsify system-check --json
```

```json
{
  "packageManager": "dnf",
  "deps": [
    {
      "id": "gjs",
      "name": "GJS",
      "found": true,
      "version": "1.88.1",
      "severity": "required"
    },
    {
      "id": "manette",
      "name": "libmanette",
      "found": false,
      "severity": "optional",
      "requiredBy": ["@gjsify/gamepad"]
    }
  ]
}
```

</details>

### `gjsify info`

List the native GJSify packages in `node_modules` and print the environment `gjs` needs to load their prebuilds.

```bash
gjsify info dist/index.js
eval $(gjsify info --export)
```

| Argument / Option | Description |
|---|---|
| `[file]` | Bundle path to use in the generated example command. |
| `--export` | Emit only shell `export` statements, ready for `eval`. |

You get `GI_TYPELIB_PATH` plus whichever library-search variable this host's loader reads: `LD_LIBRARY_PATH` on Linux, `DYLD_LIBRARY_PATH` on macOS, `PATH` on Windows. Only the variables that apply here are emitted.

## Build GNOME assets

### `gjsify gresource`

Compile a GResource XML descriptor into a binary `.gresource` bundle, so UI templates and assets ride along with your app without pulling in meson. It wraps `glib-compile-resources`.

```bash
gjsify gresource data/org.example.App.data.gresource.xml \
  --sourcedir data \
  --target dist/org.example.App.data.gresource
```

| Option | Default | Description |
|---|---|---|
| `<xml>` | required | Path to the `.gresource.xml` descriptor. |
| `--sourcedir <dir>` | the descriptor's directory | Where the referenced resource files live. |
| `-t`, `--target <file>` | `<xml>` without `.xml`, next to it | Output `.gresource` file. |
| `--verbose` | `false` | Print the underlying `glib-compile-resources` call. |

Needs `glib-compile-resources` (`glib2-devel` on Fedora, `libglib2.0-dev-bin` on Debian and Ubuntu).

### `gjsify gsettings`

Compile GSettings schemas (`*.gschema.xml`) into a binary `gschemas.compiled`. It wraps `glib-compile-schemas`.

```bash
gjsify gsettings data/schemas
gjsify gsettings data/schemas --targetdir dist/schemas
```

| Option | Default | Description |
|---|---|---|
| `<schemadir>` | required | Directory holding the `*.gschema.xml` files. |
| `-t`, `--targetdir <dir>` | `<schemadir>` | Where to write `gschemas.compiled`. |
| `--strict` | `true` | Abort on any schema warning. `--no-strict` to relax. |
| `--verbose` | `false` | Print the underlying `glib-compile-schemas` call. |

Needs `glib-compile-schemas` (`glib2-devel` on Fedora, `libglib2.0-dev-bin` on Debian and Ubuntu).

### `gjsify blueprint`

Blueprint (`.blp`) tooling. Today it has one subcommand.

| Subcommand | What it does |
|---|---|
| [`blueprint types`](#gjsify-blueprint-types) | Write the `<name>.d.blp.ts` type sidecar for each `.blp`. |

#### `gjsify blueprint types`

Generate the `<name>.d.blp.ts` sidecar beside each `.blp`, so `import { build }` and
`import { GTypeName }` from a `.blp` type-check before anything is built (ADR 0088).
`@gjsify/vite-plugin-blueprint` writes the same sidecar during a build; this command is for
a type-check without one, such as a fresh clone or `gjsify check` in CI.

```bash
gjsify blueprint types
gjsify blueprint types src/ --check
```

| Option | Default | Description |
|---|---|---|
| `[paths..]` | the current directory | Files or directories to scan for `.blp`. `node_modules`, `dist`, `lib` and dot-directories are skipped. |
| `--check` | `false` | Write nothing; exit non-zero when a sidecar is missing or stale. |
| `--verbose` | `false` | Print every file considered, not only the ones that changed. |

### `gjsify gettext`

Compile gettext `.po` files. It wraps `msgfmt` with the output shapes GNOME apps need: a per-language `.mo` locale tree, and template substitution for a `.desktop` entry or an AppStream component.

```bash
# Runtime .mo locale tree
gjsify gettext translations dist/locale --domain org.example.App

# Merge every catalogue into an AppStream template
gjsify gettext translations dist/metainfo \
  --domain org.example.App \
  --format xml \
  --template data/metainfo/org.example.App.metainfo.xml.in

# …or into a desktop entry
gjsify gettext translations dist/applications \
  --domain org.example.App \
  --format desktop \
  --template data/org.example.App.desktop.in
```

| Option | Default | Description |
|---|---|---|
| `<poDir>` | required | Directory holding `<lang>.po` files. |
| `<outDir>` | required | Output directory. A locale tree for `--format mo`, a plain directory otherwise. |
| `--domain <id>` | required | Text domain or application id. |
| `--format <kind>` | `mo` | `mo`, `xml` or `desktop`. |
| `--template <path>` | none | Required for `--format xml` and `--format desktop`: the file `msgfmt` substitutes into. `--metainfo` is a deprecated alias. |
| `--filename <name>` | `<domain>.<ext>` | Override the output filename. |
| `--remove-xml-comments` | `true` | For `--format xml`, strip XML comments from the output. |
| `--verbose` | `false` | Print each `msgfmt` call. |

Needs `msgfmt` (the `gettext` package).

`--format xml` and `--format desktop` **require** `--template`. `msgfmt` cannot produce either shape from `.po` files alone, and refuses with `--desktop requires a "--template template" specification`. The catalogues are merged one at a time with `msgfmt --locale=<lang>`, so no `LINGUAS` file is needed.

For `--format xml`, the template's **filename** matters. `msgfmt --xml` finds its ITS rules by filename *pattern*, not by reading the document. gettext walks `/usr/share/gettext/its/*.loc`, and AppStream's rule there pairs `pattern="*.metainfo.xml"` with the root element `component`. So an AppStream template must be named `*.metainfo.xml` or `*.metainfo.xml.in`. Named `app.xml.in`, the same content fails with `cannot locate ITS rules for app.xml`. Both `metainfo.loc` and `metainfo.its` come from the `appstream` package.

There is no `--format json`, because `msgfmt` has no JSON writer. Use `@gjsify/vite-plugin-gettext`'s `po2jsonPlugin`, which parses the catalogues directly.

## Explore

### `gjsify showcase`

List or run the curated showcase applications.

```bash
gjsify showcase                           # list them
gjsify showcase express-webserver         # run one
gjsify showcase --json                    # machine-readable list
```

| Option | Default | Description |
|---|---|---|
| `[name]` | none | Showcase to run. Omit to list. |
| `--list` | `false` | Force list mode. |
| `--json` | `false` | Output JSON. List mode only. |
| `--runtime <gjs\|node\|bun\|deno>` | `gjs` when gjs is installed, else the host runtime | Which runtime to run the showcase on. |

Before launching a showcase on `gjs`, it verifies the required system libraries are installed and prints the install command for your package manager when any are missing. That check is skipped for `node`, `bun` and `deno`, which never touch the GJS bundle.

#### Run a showcase on Node, Bun or Deno

The default is `gjs` whenever a `gjs` binary is available, because a showcase's canonical artifact is its `--app gjs` bundle. Only on a host without gjs does the default follow the host runtime.

`node`, `bun` and `deno` resolve the showcase's `--app node` bundle and run it there. The runtime is validated against the showcase's [`gjsify.example.runtimes`](#per-example-runtime-declaration) declaration, so a showcase that does not declare the runtime you asked for fails with a clear message rather than crashing. Most do ship one: the Adwaita storybook, the Express server and the Canvas 2D, three.js and Excalibur showcases all declare `gjs`, `node`, `bun` and `deno`.

```bash
gjsify showcase express-webserver                  # gjs
gjsify showcase express-webserver --runtime node   # the --app node bundle, on Node.js
gjsify showcase express-webserver --runtime bun    # same bundle, on Bun
gjsify showcase express-webserver --runtime deno   # same bundle, on Deno
```

#### Per-example runtime declaration

An example or showcase can declare which runtimes it supports, so `--runtime` validates the request up front:

```jsonc
// package.json
"gjsify": {
  "example": {
    "runtimes": ["gjs", "node", "bun", "deno"], // optional; omit to allow any
    "node": "dist/app.node.mjs"                 // optional; otherwise derived
  }
}
```

Leaving `runtimes` out is permissive. A package built on `@gjsify/iframe` (WebKit) or `@gjsify/webrtc` (GStreamer WebRTC) declares `["gjs"]`, so `--runtime node` errors cleanly. When `node` is omitted, the node bundle is derived from the GJS entry by convention: `dist/<name>.gjs.js` becomes `dist/<name>.node.mjs`.

## Debug a running app

### `gjsify storybook`

Discover every `*.story.ts` in your project and launch the GTK and Adwaita component browser from [`@gjsify/storybook`](https://www.npmjs.com/package/@gjsify/storybook): a sidebar grouped by category, a live preview, and a generated controls panel. There is no per-project storybook application to maintain.

```bash
gjsify storybook                       # discover src/**/*.story.ts and launch
gjsify storybook --stories packages    # scan somewhere else
gjsify storybook --watch               # rebuild and relaunch on change
```

| Option | Default | Description |
|---|---|---|
| `--stories <dir>` | `src`, or `gjsify.storybook.stories` | Directory scanned recursively for `*.story.ts`. |
| `--app-id <id>` | `gjsify.storybook.applicationId`, else derived from the package name | GApplication id. |
| `--title <text>` | none | Window title. |
| `--globals <value>` | `auto` | Value for `gjsify build --globals`. Use `auto,dom` for canvas or DOM stories. |
| `--runtime <gjs\|node\|bun\|deno>` | the host runtime | Runtime to build for and launch on. `node`, `bun` and `deno` build the same `--app node` bundle and need `@gjsify/node-gi` installed in the project. |
| `--out <path>` | `node_modules/.cache/gjsify-storybook` | Output bundle path. |
| `--watch` | `false` | Rebuild and relaunch when a story file changes. |
| `--build-only` | `false` | Build the bundle without launching it. |

Set defaults under `package.json#gjsify.storybook` (`applicationId`, `title`, `stories`, `globals`, `runtime`). Runtime precedence is the flag, then the config value, then the host default.

With `GJSIFY_DEVTOOLS=1` the storybook host also exposes the devtools control plane on any of the four runtimes, so an agent can drive it with `gjsify debug --profile storybook`. See the [Debugging and remote control guide](/gjsify/guides/devtools/).

### `gjsify debug`

Launch an MCP bridge for a running, devtools-enabled GJSify app, talking to its `org.gjsify.Devtools` D-Bus control plane. An MCP client uses this as its server command. The bridge speaks JSON-RPC on stdio and translates each tool call to D-Bus. It comes from [`@gjsify/devtools-mcp`](https://www.npmjs.com/package/@gjsify/devtools-mcp).

```bash
# In .mcp.json:
#   { "mcpServers": { "my-app": { "command": "gjsify", "args": ["debug", "--bus-name", "org.example.App"] } } }

gjsify debug --bus-name org.example.App               # generic profile
gjsify debug --profile storybook                      # storybook tools
gjsify debug --build-only --out dist/bridge.gjs.mjs   # build once, point .mcp.json at the bundle
```

| Option | Default | Description |
|---|---|---|
| `--bus-name <name>` | `gjsify.devtools.busNameBase`, else the storybook or browser app id | The app's D-Bus base name. |
| `--address <addr>` | `GJSIFY_DEVTOOLS_ADDRESS`, then the address file the app publishes, then the session bus | Peer D-Bus address (`unix:path=…`, `nonce-tcp:…`) instead of the session bus. This is how you reach an app on macOS or Windows, which have no session bus. |
| `--ssh <host>` | none | Reach an app on another machine (`user@host` or an ssh_config alias). The bridge runs `ssh <host>` and relays D-Bus through its stdio, so no port forwarding is needed. The host needs `systemd-stdio-bridge`, `socat` or `nc` and the app running with `GJSIFY_DEVTOOLS=1`. |
| `--ssh-option <opt>` | none | Extra `ssh -o` option, repeatable (for example `Port=2222`). Needs `--ssh`. |
| `--remote-address <addr>` | the address file the app publishes on the host | `unix:path=…` address the app listens on, on the remote host. Needs `--ssh`. |
| `--profile <kind>` | auto | `generic`, `storybook`, `browser` or `cdp`. Auto picks `storybook` when `@gjsify/storybook` is a dependency, `browser` for `@gjsify/devtools-browser`, `cdp` for `@gjsify/devtools-cdp`, otherwise `generic`. |
| `--globals <value>` | `auto` | Value for `gjsify build --globals`. |
| `--out <path>` | `node_modules/.cache/gjsify-debug` | Output bundle path. |
| `--build-only` | `false` | Build the bridge bundle without launching it. |

`gjsify debug` logs to stderr only, because stdout is the JSON-RPC channel. The bridge resolves `@gjsify/devtools-mcp` from your project's `node_modules`. There is no `--runtime` here. The bridge bundle is always built `--app gjs` and launched with `gjs`, whichever runtime the CLI itself is on. The app it talks to can be on any of the four, since the two only ever meet over D-Bus. Full workflow: [Debugging and remote control](/gjsify/guides/devtools/).

### `gjsify devtools`

Drive a running, devtools-enabled GJSify app from a **script**: the same `org.gjsify.Devtools` control plane and the same transport as [`gjsify debug`](#gjsify-debug), with an argv front end instead of MCP. Where `debug` is the shape an AI agent wants, this is the one a Makefile, a CI step or a shell script wants — an MCP answer is base64 inside a JSON-RPC frame, so `Screenshot` cannot be piped into a file, and `gdbus` cannot write binary either.

```bash
gjsify devtools shot /tmp/app.png --bus-name org.example.App   # PNG on disk + the size it carries
gjsify devtools find Adw.StatusPage:error --bus-name org.example.App   # stdout = the widget path
gjsify devtools activate /toplevel:0/child:3 --bus-name org.example.App
gjsify devtools help                                          # every operation and flag
```

Operations mirror the control-plane methods: `shot`, `find`, `activate`, `key`, `tree`, `property`, `focused`, `toplevels`, `resize`, `present`, `status`, `actions`, `css`, `gsettings`, `instances`.

| Option | Default | Description |
|---|---|---|
| `--bus-name <name>` | `gjsify.devtools.busNameBase`, else the storybook or browser app id | The app's D-Bus base name — its GTK application id. There is no derived fallback, because the bus name **is** the application id and a guess produces a name nothing answers to. |
| `--address <addr>` | `GJSIFY_DEVTOOLS_ADDRESS`, then the address file the app publishes, then the session bus | Peer D-Bus address (`unix:path=…`, `nonce-tcp:…`) instead of the session bus — the only way to reach the app on macOS or Windows. |
| `--instance <label>` | `GJSIFY_DEVTOOLS_INSTANCE` | Instance label of a multi-instance app. |
| `--timeout <seconds>` | `30` | Poll `GetStatus` until the control plane answers. `0` does not wait. Polling rather than sleeping is deliberate: a cold start measured 94 s before the first call was served. |
| `--globals <value>` | `auto` | Value for `gjsify build --globals`. |
| `--out <path>` | `node_modules/.cache/gjsify-devtools` | Output bundle path. |

The result goes to **stdout** and progress to **stderr**, so `$(gjsify devtools find …)` is the widget path. **Exit codes are the contract**: `0` done, `1` the app said no (no match, refused key, no image), `2` the request itself was wrong (unknown operation, no `--bus-name`). `shot` prints the size out of the PNG header rather than the size asked for — `ResizeWindow` answers with the size it was *asked* for, so a window that ignored the resize still reports success.

### `gjsify browse`

Launch the minimal Adwaita web browser from [`@gjsify/devtools-browser`](https://www.npmjs.com/package/@gjsify/devtools-browser), optionally at a URL. With `--devtools` it exposes the same `org.gjsify.Devtools` control plane, so an agent can navigate, screenshot the rendered page, evaluate JS, inspect elements and read the DOM, network and accessibility trees over MCP. It is meant for debugging web apps you wrote with gjsify.

```bash
gjsify browse                                     # open page:welcome
gjsify browse https://gnome.org                   # open a URL
gjsify browse https://localhost:8080 --devtools   # plus the MCP control plane
gjsify browse https://localhost:8080 --screenshot shot.png
```

| Option | Default | Description |
|---|---|---|
| `[url]` | `page:welcome` | Initial URL: a `page:*` built-in page or an `https://` address. |
| `--app-id <id>` | `gjsify.browse.applicationId`, else derived from the package name | GApplication id. |
| `--title <text>` | none | Window title. |
| `--globals <value>` | `auto,dom` | Value for `gjsify build --globals`. WebKit and the iframe need DOM globals. |
| `--out <path>` | `node_modules/.cache/gjsify-browse` | Output bundle path. |
| `--devtools` | `false` | Enable the MCP devtools control plane (sets `GJSIFY_DEVTOOLS=1`). |
| `--inspector-port <n>` | none | Enable WebKit's remote inspector protocol on this port plus the `Cdp*` methods. Implies `--devtools`. |
| `--screenshot <path>` | none | One-shot: load the URL, capture a WebKit screenshot to this path, exit. Handy in CI. |
| `--build-only` | `false` | Build the bundle without launching it. |

The browser is built on [`@gjsify/iframe`](https://www.npmjs.com/package/@gjsify/iframe), a `WebKit.WebView` postMessage bridge. It is always built `--app gjs` and launched with `gjs`, whichever runtime the CLI itself is on. With `--inspector-port` it also sets `WEBKIT_INSPECTOR_HTTP_SERVER` and exposes the [`@gjsify/devtools-cdp`](https://www.npmjs.com/package/@gjsify/devtools-cdp) methods (`CdpDiscoverTargets`, `CdpConnect`, `CdpSend`, `CdpDrainEvents`) over the control plane. That is the full Runtime, DOM, CSS, Network, Console and Debugger protocol. Drive it with `gjsify debug --profile browser`, described in the [Debugging and remote control guide](/gjsify/guides/devtools/).

## Browser extensions

### `gjsify webext`

Build a WebExtension for several browsers from one source: one folder per target, each with its own manifest, plus a zip per target for the stores. The whole configuration lives in `package.json#gjsify.webext`. The [Browser Extensions guide](/gjsify/guides/browser-extensions/) walks through it.

```bash
gjsify webext build                        # one folder per target under .output/
gjsify webext build --target firefox-mv2   # only this target
gjsify webext zip                          # production build + <name>-<version>-<target>.zip each
gjsify webext dev                          # build, open Firefox with the extension, rebuild on change
gjsify webext dev --target chrome-mv3 --browser-binary ~/chrome-for-testing/chrome
gjsify webext dev --no-launch              # rebuild in place, load the folder yourself
```

| Option | Applies to | Description |
|---|---|---|
| `--target <t..>` | all | Targets to build, from `gjsify.webext.targets`. `dev` takes one; default the first Firefox target. |
| `--out-dir <dir>` | all | Output directory. Default `gjsify.webext.outDir`, else `.output`; `dev` appends `-dev`. |
| `--define KEY=VALUE` | all | Compile-time constant for every bundle, on top of `gjsify.webext.define`. |
| `--mode <production\|development>` | `build` | Passed to the manifest as `ctx.mode`. `development` also skips minification. |
| `--no-launch` | `dev` | Rebuild on change without starting a browser. |
| `--browser-binary <path>` | `dev` | The Firefox or Chromium executable web-ext starts. |
| `--profile <dir>` | `dev` | Browser profile. Default `$XDG_CACHE_HOME/gjsify/webext/<name>/<target>`, kept between runs. |
| `--headless` | `dev` | Start the browser without a window. |

Targets are `<browser>-mv<2|3>` with browser `chrome`, `edge`, `firefox`, `opera` or `safari`. `chrome-mv2` and `edge-mv2` are refused because both browsers have removed Manifest V2, and `opera-mv2` because Opera's store accepts Manifest V3 only. `dev` launches the browser through [`web-ext`](https://github.com/mozilla/web-ext), which it looks for in the project's `node_modules/.bin`, then on `PATH`.

## Ship it

### `gjsify snap`

Snap Store helpers around `snapcraft`, for a `.snap` that `gjsify ship --target snap` wrote.

```bash
gjsify snap register hello-app                       # claim the store name (after `snapcraft login`)
gjsify snap upload out/hello-app_1.0.0_amd64.snap    # upload only
gjsify snap upload out/hello-app_1.0.0_amd64.snap --release edge,beta
gjsify snap status hello-app                         # revisions per channel
```

`upload` authenticates through `$SNAPCRAFT_STORE_CREDENTIALS` only; create the value with `snapcraft export-login` and keep it in a CI secret. It is checked for presence and never read, logged or printed. The name is always an argument. The file, the channels and the credential are checked before `snapcraft` starts.

### `gjsify ship`

Turn a built application into something a stranger can install. The payload is staged once, then wrapped per format. Full walkthroughs live under [Ship your app](/gjsify/ship/), one page per operating system.

```bash
gjsify ship                     # this host's layout; on Linux, a .deb and an .rpm
gjsify ship linux               # the same two, from a Mac or from Windows
gjsify ship linux --target flatpak         # a single-file Flatpak bundle (needs flatpak-builder)
gjsify ship linux --target appimage        # a self-contained .AppImage (needs appimagetool)
gjsify ship linux --target linux-tar       # a .tar.gz to unpack anywhere; linux-tar-flatpak is the source for a Flatpak
gjsify ship darwin --arch arm64            # a macOS <App>.app and a zip around it
gjsify ship darwin --target macos-app-dmg  # a .dmg, on macOS only
gjsify ship windows                        # a program directory and its zip
gjsify ship windows --target msi           # a Windows Installer package (needs wixl or WiX v3)
gjsify ship --skip-build        # package what is already built
gjsify ship --stage             # produce the payload and stop
gjsify ship --from-stage ./ship/stage      # pack a payload assembled elsewhere
gjsify ship --from-stage ./stage --sign -  # ad-hoc sign the payload (macOS, no certificate)
```

The positional names the operating system whose LAYOUT to assemble: `linux`, `darwin`, `windows` (`win32` is accepted too). It defaults to this host. Assembling is not host-bound, so any layout can be staged anywhere.

| Option | Default | Description |
|---|---|---|
| `--target <fmt..>` | `gjsify.ship.targets`, else every format wrapping the target layout that needs no extra tooling | Formats to build. Comma-separated or repeated. Naming a format that wraps another layout is an error; a configured `gjsify.ship.targets` drops such a name with a printed note instead, because it is a project default rather than a claim about one run. |
| `--out <dir>` | `gjsify.ship.outDir`, else `ship` | Output root, relative to the project. |
| `--stage` | `false` | Produce the staged payload and stop, packing nothing. |
| `--from-stage <dir>` | none | Pack a payload an earlier `--stage` run wrote. It needs no project at all, so no `package.json`, no config and no built bundle. |
| `--expect-target <os>-<arch>` | none | Used with `--from-stage`. Refuses a stage assembled for a different matrix leg, such as `linux-arm64`. Compares against what the stage recorded, not against this host. |
| `--skip-build` | `false` | Do not run the project's `build` script first. |
| `--arch <arch>` | this host | Target architecture, in `process.arch` spelling. Labels the artifact and picks the runtime packages; cross-builds nothing. |
| `--pricing` | `free` \| `paid` | `gjsify.ship.pricing`, else `free` | Distribution pricing. Passed to the project build as `GJSIFY_PRICING` and compiled into `__GJSIFY_PRICING__`. |
| `--sign <identity>` | `gjsify.ship.sign.<os>.identity` | Sign the payload with this identity, a NAME `codesign` or `signtool` looks the private key up by, never a certificate. `-` signs ad-hoc. Absent means unsigned, which is a legitimate output, and the skip is printed to stderr. darwin and win32 only. |
| `--notarize <profile>` | none | Submit the signed artifact with `xcrun notarytool submit --keychain-profile <p> --wait`. Needs `--sign`, and runs on darwin only. |
| `--verbose` | `false` | Print every staged file, the GI namespaces the bundle imports, and every tool invocation. |

What lands under `ship/`:

```
ship/stage/            the payload for one layout
ship/stage/.gjsify-ship-stage.json   the closure a packing host needs when it is not this one
ship/overlay/<format>/ per-format additions, such as the licence where each format wants it
ship/flatpak/          --target flatpak only: the generated manifest, the build dir, the export repo
ship/schemas/          off Linux only: where gschemas.compiled is built before it is staged
ship/out/              the artifacts
```

`ship/out/` is packed by reading `ship/stage/` back, so what you inspect is what ships.

#### The formats, and where each one packs

| Format | Layout | In the default set | Packs on | Needs installed |
|---|---|---|---|---|
| `deb` | linux | yes | any host | nothing |
| `rpm` | linux | yes | any host | nothing |
| `apk` | linux | no | linux | nothing |
| `flatpak` | linux | no | linux | `flatpak-builder`, `flatpak` |
| `appimage` | linux | no | linux | `appimagetool`, `glib-compile-schemas` |
| `snap` | linux | no | linux | `snapcraft` |
| `linux-tar` | linux | no | linux | `glib-compile-schemas`, if the app has GSettings schemas |
| `linux-tar-flatpak` | linux | no | linux | `glib-compile-schemas` |
| `macos-app` | darwin | yes | any host | `glib-compile-schemas` |
| `macos-app-zip` | darwin | yes | any host | `glib-compile-schemas` |
| `macos-app-dmg` | darwin | no | darwin | `hdiutil`, part of macOS |
| `windows-dir` | win32 | yes | any host | `glib-compile-schemas` |
| `windows-dir-zip` | win32 | yes | any host | `glib-compile-schemas` |
| `msi` | win32 | no | linux or win32 | `wixl` from `msitools`, or WiX Toolset v3.14 |

`.deb`, `.rpm` and both zips are written by `ship` itself, with no `dpkg-deb`, no `rpmbuild` and no `zip`. `glib-compile-schemas` is a tool rather than a host, so the formats that declare it still pack anywhere. A non-Linux layout has no install step, so the schemas are compiled while the tree is assembled.

Ask for a format this host cannot finish and you get a refusal naming the two-phase way across, never a broken file:

```bash
gjsify ship darwin --stage --target macos-app-dmg   # here, any OS, offline
gjsify ship --from-stage ./ship/stage \
            --target macos-app-dmg                  # there, on a Mac
```

Name the format in the `--stage` run as well. Phase one renders one licence overlay per format, and a stage that never saw a format is refused when that format is asked for. A missing tool is a separate message from the wrong host, because the fixes differ, and both fire before your `build` script runs.

#### What it works out for you

- **Runtime dependencies** come from the `gi://` imports in your built bundle, mapped to the package that ships each typelib (`gir1.2-gtk-4.0` on Debian, `gtk4` on Fedora). A namespace the table does not know fails the build and names itself, because an undeclared runtime dependency otherwise fails on a user's machine after the download. Fill the gap with `gjsify.ship.typelibPackages`.
- **Architecture** is `all` or `noarch` unless the payload contains a `.so` or `.node`. A pure-JS app really does install everywhere, and claiming `amd64` would make apt refuse it on a machine it runs on. Where the payload does carry a native image, `ship` reads its ELF `e_machine` or Mach-O `cputype` back and refuses a label that contradicts it.
- **The launcher** works out its own location at run time, so one payload works under `/usr`, under `/app`, inside a `.app` and inside a Windows program directory. It execs the interpreter your bundle was built for, and `ship` refuses a package whose launcher and dependency disagree.
- **Localised metadata** is folded in from `gjsify.ship.localeDir`. The compiled `.mo` catalogues become `Name[xx]=` in the `.desktop` entry and `xml:lang` in the AppStream component.
- **Metadata** falls back to `gjsify.flatpak`, so a project that already ships a Flatpak usually needs no `gjsify.ship` block at all.

Packing the same build twice gives byte-identical files. [How It Works](/gjsify/how-it-works/#reproducible-ship-artifacts) explains how.

#### Configure it

```jsonc
"gjsify": {
  "ship": {
    "appId": "io.github.you.MyApp",        // else gjsify.flatpak.appId, else package.json#name
    "binaryName": "my-app",                // else the package name, scope stripped
    "bundle": "dist/index.gjs.js",         // else gjsify.main, else package.json#main
    "icon": "data/icons",                  // a file or a directory
    "schemas": "data",                     // *.gschema.xml, named after the app id
    "depends": { "rpm": ["dconf"] },       // appended to the derived set
    "typelibPackages": {                   // fill a gap in the built-in table
      "Nautilus-3.0": { "deb": "gir1.2-nautilus-3.0", "rpm": "nautilus" }
    }
  }
}
```

| Key | Default | What it does |
|---|---|---|
| `appId` | `gjsify.flatpak.appId`, else `package.json#name` | Reverse-DNS id. Names the desktop entry, the AppStream component, the installed icon, `CFBundleIdentifier` and the MSI upgrade code, so it cannot be guessed. |
| `binaryName` | package name, scope stripped and lowercased | Package name and the launcher's filename. |
| `name` | title-cased `binaryName` | Display name. The `.desktop` `Name=`, `CFBundleName`, the `<App>.app` directory and the Windows program directory. |
| `version` | `package.json#version` | Upstream version, normalised. An `.msi` needs a plain `major.minor.build` and refuses a prerelease. |
| `release` | `1` | Package revision within one upstream version. |
| `maintainer` | `package.json#author` | `Maintainer:`, `Packager:` and the MSI's `Publisher`, as `Name <email>`. dpkg refuses a package without one. |
| `targets` | every format wrapping the target layout that needs no extra tooling | Formats built when `--target` is not given. |
| `outDir` | `ship` | Output root. |
| `bundle` | `gjsify.main`, else `package.json#main` | The built bundle the launcher executes. Its whole directory is staged. |
| `icon` | `data/icons` or `data/icons/hicolor` | Icon file or directory. Sizes are read from the path or the filename. |
| `schemas` | `data` | A `*.gschema.xml` file or a directory of them. |
| `licenseFile` | first of `LICENSE`, `LICENSE.md`, `LICENSE.txt`, `COPYING` | Licence file to ship. |
| `section` / `group` | derived from `categories` | deb `Section:` and rpm `Group:`. |
| `mimeTypes` | `[]` | shared-mime-info types the app opens. Rendered into `share/mime/packages/` and into the desktop entry's `MimeType=`. |
| `minGjsVersion` | `1.86` | Minimum GJS the emitted dependency asks for. |
| `minNodeVersion` | `24` | Minimum Node the emitted dependency asks for. Only used when the payload is an `--app node` bundle on Linux. |
| `depends` | `{}` | Extra runtime dependencies per format, appended to the derived set. For things that are not typelibs. |
| `typelibPackages` | `{}` | GI namespace to the package shipping its typelib. This is what unblocks an unknown namespace. |
| `executables` | `[]` | Further launchers over the same bundle: `[{ "name", "entry", "gui"? }]`, `entry` inside the `gjsify.main` directory. Staged as `bin/<name>` (`Contents/MacOS/<name>` on macOS, `<name>.cmd` plus a `<name>.exe` stub when `gui` on Windows). See `docs/ship-formats.md`. |
| `bundledTypelibs` | `[]` | Directories whose `*.typelib` and `*.so` the package carries itself, for GI libraries that arrive as npm prebuilds rather than distro packages. Staged into `lib/<name>/gi/`, with the launcher pointing `GI_TYPELIB_PATH` and `LD_LIBRARY_PATH` there. |
| `giCompanions` | none | macOS only: under the key `darwin-arm64`, a list of `{ dir, typelib, library }` staged into the bundled GTK closure beside the built-in Dock-reopen bridge. A missing directory or file fails the run. |
| `localeDir` | none | Directory of COMPILED gettext catalogues in `<lang>/LC_MESSAGES/<domain>.mo` layout. Staged into `share/locale/`; the launcher exports `GJSIFY_LOCALE_DIR`. `.po` sources are refused, because `bindtextdomain` reads `.mo` only. |
| `nodeModules` | none | npm package NAMES a bundle imports or loads an addon from but cannot contain (a Node-API addon package stays external; a GJS bundle finds it through `@gjsify/napi`, relative to the bundle), e.g. `["node-llama-cpp"]`. Staged into the bundle's `node_modules/` with their `dependencies` and `optionalDependencies` at the paths they are installed at; an optional dependency that is not installed is skipped (run `gjsify install --os <os> --cpu <cpu>` before `ship` to pick the per-platform addon), a missing required one is an error. Applies to a GJS payload too, which also needs the `GjsifyNapi` typelib in `bundledTypelibs` (`@gjsify/napi-<os>-<arch>/prebuilds/<os>-<arch>`). A dependency installed for another `os`/`cpu` than the target is left out too, and so is every `prebuilds/<os>-<arch>/` directory of a multi-platform package (node-gyp-build layout, e.g. `@signalapp/libsignal-client`) that is not the target's; the target's glibc and musl variants stay. |
| `nodeModulesExclude` | none | Package names `nodeModules` leaves out wherever they appear in the closure, e.g. the CUDA/Vulkan builds of an inference addon a CPU-only program never loads, or the other CPU architectures of a package that declares several `cpu` values (the arch guard refuses a stage whose payload does not match its label). |
| `fonts` | none | Font files or a directory of them, staged into `share/fonts/<appId>/`. See [Fonts](#fonts) below. |
| `extraFiles` | `{}` | Extra payload entries: prefix-relative destination to project-relative source. |
| `execArgs` | `[]` | Arguments the launcher appends before the user's own. |
| `desktopExecArgs` | `[]` | Arguments for the desktop entry's `Exec=` line only, after the command and before the `%u`/`%f` field code. Unlike `execArgs` they are not baked into the launcher, so a binary that is both CLI and GUI (`curlew window`) keeps a working CLI. Quoted per the Desktop Entry spec; a newline is refused. |
| `flatpak` | derived | The Flatpak half: `runtime` (`gnome`/`freedesktop`), `runtimeVersion`, `branch` (`stable`), `sdkExtensions`, `appendPath`, `finishArgs`, `cleanup`. |
| `snap` | none | The Snap half (ADR 0149): `plugs`, the interfaces the app plugs beyond the `gnome` extension's, e.g. `["network", "network-bind"]` for an app that serves on loopback. Interface names only; anything else is refused before snapcraft runs. |
| `sign` | none | Default signing identity per OS: `{ "darwin": { "identity": "…" }, "win32": { "identity": "…" } }`. An IDENTITY only. `linux` is not a valid key and is refused, because a `.deb` or `.rpm` is signed by the repository that serves it. |

Metadata keys (`name`, `summary`, `description`, `developer`, `license`, `categories`, `keywords`, `homepageUrl`, `screenshots`, and the rest) are shared with `gjsify.flatpak` and listed under [`flatpak init`](#gjsify-flatpak-init).

#### Fonts

`gjsify.ship.fonts` stages your faces into `share/fonts/<appId>/` on all three layouts.
What differs is who reads them, because the font backends differ rather than the
packaging:

- **Linux.** A fontconfig directory entry. `.deb`/`.rpm` get `<dir>/usr/share/fonts</dir>`,
  every other prefix `<dir prefix="xdg">fonts</dir>`, which fontconfig also expands over
  `XDG_DATA_DIRS`, the variable the launcher already exports. Nothing to call.
  (That expansion is not in `fonts-conf(5)`. It is measured across eight independent
  fontconfig builds, 2.14.1 through 2.18.3.)
- **macOS.** `ATSApplicationFontsPath` in the `Info.plist`. Declarative, and the ordering
  is the argument. The CoreText font map has no re-scan path, and the OS activates the
  faces before any of your code runs. *Not verified end to end. Nothing here launches a
  real `.app` yet.*
- **Windows.** Nothing declarative exists. `pangocairo` selects the win32 backend and
  populates from DirectWrite alone, so a fontconfig directory is inert. Pointing
  `FONTCONFIG_FILE` at the staged directory moves the default font map by **zero**
  families, even when it is the only configuration present. Registering the face at
  runtime moves it by **one**, and the family then resolves for real rather than
  substituting.

The launcher exports **`GJSIFY_FONT_DIR`** at the staged directory on every layout,
because only it knows whether the payload became `/usr`, a `--prefix` tree, `/app`, a
bundle's `Contents/Resources` or a Windows program directory. Reading it is your app's
side of the handover, and `@gjsify/gtk-host` does it for you:

```ts
import { initFonts } from '@gjsify/gtk-host/fonts';

const fonts = initFonts();
```

Call it once at startup and **before any text is laid out**. That ordering is
load-bearing rather than tidy. The fontconfig backend caches the fontset it resolved for
a description, and registering afterwards does not invalidate it. A layout that measured
the family first goes on measuring the fallback for the life of the process.
`initFonts()` reads `GJSIFY_FONT_DIR` itself, does nothing when the app ships no faces
and never throws. It returns which faces were registered, which the font map declined
and which failed. macOS declines correctly, because its bundle already activated them
before your code ran. Safe to call on all three operating systems, so there is no
platform branch to write.

#### Signing

`--sign` takes an **identity**, never a certificate. `codesign` and `signtool` are both handed a string and look the private key up themselves, so `gjsify ship` is never given a secret and there is nothing to redact from a log.

| | darwin | win32 | linux |
|---|---|---|---|
| tool | `codesign` | `signtool` | none |
| what it signs | every Mach-O image in the payload | every PE image in the payload | nothing |
| runs on | macOS | Windows | none |
| project default | `gjsify.ship.sign.darwin.identity` | `gjsify.ship.sign.win32.identity` | refused |

With no identity the run skips, prints why on stderr, and exits 0. `--sign` on the `--stage` phase is refused, because that phase produces no artifact. `--sign -` signs ad-hoc and needs no Apple Developer Program membership.

`--notarize <keychain-profile>` is darwin-only and needs `--sign`. It does not staple, and no run in this repository has ever invoked it against a real Apple account. [Sign your artifacts](/gjsify/ship/signing/) is the full picture.

#### Where the interpreter comes from

On **Linux** it is depended on, not shipped: `gjs (>= 1.86)`, or `nodejs (>= 24)` on deb and `nodejs(engine) >= 24` on rpm for an `--app node` bundle. Both floors exclude current Debian stable, and `gjsify ship` warns rather than lowering them. Set `gjsify.ship.minGjsVersion` or `minNodeVersion` if your bundle genuinely runs on an older one.

On **macOS and Windows** there is no system interpreter to depend on, so the artifact carries its own from `@gjsify/node-runtime-<target>`, with the GTK closure from `@gjsify/gtk-runtime-<target>` and the addon from `@gjsify/node-gi`. You install the interpreter and `@gjsify/node-gi` yourself in the project you package; they are resolved **by name** out of your own `node_modules` at ship time. The GTK closure you do not install: when nothing provides one, `gjsify ship` fetches `@gjsify/gtk-runtime-<target>` at the CLI's own version into its cache, because a copy in your `node_modules` puts a second GLib next to Homebrew's on every Mac and breaks builds and runs there. `GJSIFY_NODE_RUNTIME` and `GJSIFY_GTK_RUNTIME` override the first two with a directory, and `GJSIFY_GTK_RUNTIME` skips the fetch. All six names are published, at the same version as the rest of the release train, and re-measured against the registry before every release. [macOS app bundles](/gjsify/ship/macos/) and [Windows artifacts](/gjsify/ship/windows/) carry the copy-pasteable blocks.

That is also why the four macOS and Windows formats accept `node` only. There is no relocatable GJS to put inside a downloadable bundle, and there is no GJS host on Windows at all.

Which runtime a target ships is `gjsify.ship.app.<os>`, keyed `linux`, `darwin` and `win32`, falling back to `gjsify.app`. It is per target because the answer changes with the OS: a project can be GJS on Linux, where the distribution provides one, and Node where nothing does. One field for both questions meant that asking for a `.app` moved the Linux package's `Depends:` with it.

### `gjsify flatpak`

The Flatpak toolchain, for shipping GJS apps and CLIs to Flathub.

| Subcommand | What it does |
|---|---|
| [`flatpak init`](#gjsify-flatpak-init) | Scaffold the Flathub asset set: manifest JSON, MetaInfo XML, `.desktop` (apps only), `flathub.json`. |
| [`flatpak check`](#gjsify-flatpak-check) | Run `appstreamcli validate --strict`, `flatpak-builder-lint` and Flathub's quality guidelines locally. |
| [`flatpak build`](#gjsify-flatpak-build) | Wrap `flatpak-builder`, with `--force-clean`, `--sandbox` and `--delete-build-dirs` on. |
| [`flatpak deps`](#gjsify-flatpak-deps) | Wrap `flatpak-node-generator` to produce the offline npm cache. |
| [`flatpak sources`](#gjsify-flatpak-sources) | Generate an offline `sources` array from any lockfile. |
| [`flatpak ci`](#gjsify-flatpak-ci) | Scaffold `.github/workflows/flatpak.yml`. |
| [`flatpak sync-flathub`](#gjsify-flatpak-sync-flathub) | Point the Flathub tracking-repo manifest at a new tag and commit. |
| [`flatpak diff`](#gjsify-flatpak-diff) | Compare local git state against that manifest and report drift. |
| [`flatpak release`](#gjsify-flatpak-release) | Chain init, check, tag and sync-flathub. |

End-to-end guides: [Ship a GTK app as a Flatpak](/gjsify/guides/flatpak-app/) and [Ship a CLI tool as a Flatpak](/gjsify/guides/flatpak-cli-tool/).

#### `gjsify flatpak init`

Generate the Flathub asset bundle from `package.json#gjsify.flatpak`.

```bash
gjsify flatpak init                 # GTK/Adwaita desktop app
gjsify flatpak init --kind cli      # CLI tool: no .desktop, console-application MetaInfo
```

| Option | Default | Description |
|---|---|---|
| `--app-id <id>` | `gjsify.flatpak.appId`, else `package.json#name` | Reverse-DNS app id. |
| `--kind <app\|cli>` | `app` | `cli` emits console-application MetaInfo and a `flathub.json` with `skip-icons-check: true`, and no `.desktop`. |
| `--cli-only` | `false` | Deprecated alias for `--kind cli`. |
| `--runtime <gnome\|freedesktop>` | `gnome` | Runtime family. Both kinds default to GNOME, because GJS bundles need GLib and GIO at runtime. |
| `--runtime-version <v>` | `50` for gnome, `24.08` for freedesktop | Runtime version. |
| `--manifest <path>` | `<app-id>.json` | Manifest output path. |
| `--metainfo <path>` | `data/<app-id>.metainfo.xml.in` | MetaInfo output path. |
| `--desktop <path>` | `data/<app-id>.desktop.in` | `.desktop` output path. App kind only. |
| `--flathub-json <path>` | `flathub.json` | flathub.json output path. |
| `--command <name>` | `gjsify.flatpak.command`, else the app id | Binary name in `/app/bin`. |
| `--sdk-extension <ext>` | none | Extra SDK extension, for example `org.freedesktop.Sdk.Extension.node24`. Repeatable. |
| `--finish-arg <arg>` | defaults | Extra finish-arg. Repeatable. |
| `--format` | `true` | Run `oxfmt --write` on generated JS/TS when oxfmt is present. The JSON, XML and `.desktop` files are not reformatted. `--no-format` to skip. |
| `--force` | `false` | Overwrite existing outputs. By default they are skipped and logged. What you added by hand to the `.desktop` file or the MetaInfo stays, see below. |
| `--verbose` | `false` | Print resolved fields before writing. |

Each output is checked for existence on its own, so a hand-tuned `.desktop` does not block re-running `init` to refresh the others. Missing MetaInfo fields are reported with the exact `gjsify.flatpak.<key>` to set. The manifest still writes, and MetaInfo and `.desktop` wait until you fill the gaps.

`--force` takes everything a `gjsify.flatpak` key can set from the config, and keeps the rest of an existing `.desktop` or MetaInfo file: vendor keys such as `X-…`, translated keys, `[Desktop Action …]` groups, and elements such as `<replaces>` or `<provides><id>`. It prints what it kept. The manifest and `flathub.json` are written from the config alone.

<details>
<summary>Every gjsify.flatpak metadata key</summary>

| `gjsify.flatpak.<key>` | Required for | Notes |
|---|---|---|
| `appId` | both | Reverse-DNS. |
| `kind` | both | `"app"` (default) or `"cli"`. |
| `name` | optional | Display name for `<name>` and `.desktop` `Name=`. Derived from `package.json#name` by default, so set it when the npm name is not the display name (npm `learn6502` against `"Learn 6502 Assembly"`). |
| `developer.id` / `developer.name` | metainfo | AppStream OARS 1.1 and later require `<developer id="…">`. |
| `developer.email` | optional | Emits `<email>` inside `<developer>`. |
| `developer.nameTranslatable` | optional | Default `false`, which emits `translate="no"`. Set `true` for descriptive names. |
| `summary` | metainfo | 80 characters or fewer, no trailing period. |
| `summaryTranslatorHint` | optional | Emits a `<!-- TRANSLATORS: ... -->` comment before `<summary>`. |
| `description` | metainfo | A string (blank lines split it into `<p>`), or a `DescriptionBlock[]` of `{p, translatorHint?}` paragraphs and `{ul:[...], translatorHint?}` lists. |
| `license.metadata` | metainfo | SPDX id for the metadata itself. Defaults to `CC0-1.0`. |
| `license.project` | metainfo | SPDX id of the software. |
| `homepageUrl` | metainfo | `<url type="homepage">`. |
| `bugtrackerUrl` / `vcsBrowserUrl` / `donationUrl` / `translateUrl` | optional | Extra `<url>` entries. `translateUrl` is your Weblate or Crowdin URL. |
| `iconRemote` | optional | `<icon type="remote">`, useful for a Flathub thumbnail before a local SVG ships. |
| `categories` | metainfo (app), desktop | Freedesktop menu categories. |
| `keywords` | optional | Search keywords. |
| `releases` | metainfo | `[{ version, date, description? }]`. Flathub needs at least one. |
| `screenshots` | optional (app) | `[{ url, caption?, captionTranslatorHint?, environment?, type? }]`. |
| `branding` | optional (app) | `{ accentLight, accentDark }` hex colours. |
| `aiInvolvement` | optional | `{ level, disclosure? }` (ADR 0153): `level` is `none`, `assisted` or `agent-built`, rendered as `<custom><value key="gjsify::ai-involvement">`. `disclosure` is one English sentence (the gettext msgid, translated by readers, never by `ship`) and becomes `gjsify::ai-disclosure`. |
| `icon` | optional (app) | Path to a scalable SVG. You get a warning if it is missing. |
| `contentRating` | optional | An OARS keyword string (default `oars-1.1`), or `{ type?, attributes? }` with OARS keys mapped to `none`, `mild`, `moderate` or `intense`. |
| `kudos` | optional | Flathub quality markers such as `ModernToolkit`, `HiDpiIcon`, `TouchscreenSupport`, `UserDocs`. |
| `provides.binaries` | optional | Defaults to `[command]`. |
| `provides.mimetypes` / `provides.dbus` | optional | Extra `<mediatype>` and `<dbus>` entries. |
| `supports.controls` | optional | `["keyboard", "pointing", "touch", "gamepad", "tablet", "console", "vision"]`. |
| `supports.internet` | optional | `"always"`, `"offline-only"` or `"first-run"`. |
| `requires.displayLengthMin` / `recommends.displayLengthMin` | optional | Minimum display length in pixels. Phone portrait is about 360, tablet about 480. |
| `requires.controls` / `recommends.controls` | optional | Hard and soft control requirements. |
| `runtime` / `runtimeVersion` | optional | Runtime family and version. |
| `sdkExtensions` / `appendPath` | optional | Extra SDK extensions and PATH components inside the build sandbox. |
| `command` | optional | The binary in `/app/bin`. Defaults to the app id. |
| `finishArgs` | optional | Sandbox capabilities. Defaults for `kind: "app"` are `--device=dri`, `--share=ipc`, `--socket=fallback-x11`, `--socket=wayland`; `kind: "cli"` gets none. |
| `extraModules` | optional | Extra modules prepended before the generated Meson module. |
| `modules` | optional | Replaces the module array outright, so neither `extraModules` nor the Meson default is emitted. This is what a plain JS CLI wants, since the Meson default does not apply to it. |
| `flathubRepo` | optional | Overrides the `flathub/<app-id>` derivation for repos that do not follow the convention. |

Every translatable string (`summary`, description paragraphs and list items, screenshot captions, release notes) takes a parallel `translatorHint` that becomes a `<!-- TRANSLATORS: ... -->` comment in the generated `.metainfo.xml.in`. `xgettext` and `msgfmt --xml --template` forward those to the `.po` files, so translators see the context. [Ship a GTK app as a Flatpak](/gjsify/guides/flatpak-app/#rich-appstream-features-i18n-ready) has a worked example.

</details>

#### `gjsify flatpak check`

Run the Flathub linters locally, the same ones Flathub's PR CI runs.

```bash
gjsify flatpak check                              # auto-detect the manifest
gjsify flatpak check eu.jumplink.Learn6502.json   # explicit manifest
gjsify flatpak check --repo repo                  # also lint a built repo
```

| Option | Default | Description |
|---|---|---|
| `[manifest]` | auto | Manifest path. Defaults to `<app-id>.json`, or the single `.json` that looks like a manifest. |
| `--metainfo <path>` | `data/<app-id>.metainfo.xml.in` | MetaInfo to validate. Skipped when missing. |
| `--repo <path>` | none | Also run `flatpak-builder-lint repo <path>`, after a build. |
| `--appstream` | `true` | Run `appstreamcli validate --strict`. `--no-appstream` skips it. |
| `--builder-lint` | `true` | Run `flatpak-builder-lint manifest`. `--no-builder-lint` skips it. |
| `--quality` | `true` | Run Flathub's [quality guidelines](https://docs.flathub.org/docs/for-app-authors/metainfo-guidelines/quality-guidelines) on the MetaInfo. `--no-quality` skips it. |
| `--strict` | `false` | Treat quality warnings as errors. |
| `--json` | `false` | Print only the quality findings, as JSON, and skip the manifest lint. For CI. |
| `--quality-network` | `false` | Fetch `http(s)` screenshot URLs to measure their size. Off by default. |
| `--verbose` | `false` | Stream linter output through. |

**Quality check.** `appstreamcli` answers "is the file valid"; the quality check answers "is the listing good". It is pure TypeScript (no extra tool, same result under Node and GJS) and reads every `xml:lang` variant. Each finding carries a rule id, a severity, the location (`summary[de]`, `screenshot[2]/caption`, `release 1.0`) and a link to the guideline anchor. Limits the page words as "must" (name ≥ 20 characters, summary > 35, icon not square or under 256 px) are errors; everything phrased as "should" is a warning. Exit code is non-zero on errors only, or on any finding with `--strict`. Screenshot and icon sizes are measured from local files only; an image it cannot read is skipped, not failed.

Needs `appstreamcli` and `flatpak-builder-lint` on `PATH`. Both ship inside the `org.flatpak.Builder` Flatpak: `flatpak install -y flathub org.flatpak.Builder`. The command prints that hint when a binary is missing. Exit code is non-zero if any linter fails or any binary is absent.

#### `gjsify flatpak build`

Build the Flatpak with `flatpak-builder`, then install it, export it to a repo, bundle it or tar the build directory up.

```bash
gjsify flatpak build
gjsify flatpak build --install
gjsify flatpak build --repo repo --bundle my-app.flatpak
```

| Option | Default | Description |
|---|---|---|
| `[manifest]` | first manifest-shaped `.json` in cwd | Manifest path. |
| `--build-dir <dir>` | `flatpak-build` | flatpak-builder working directory. |
| `--install` | `false` | After the build, run `flatpak-builder --user --install`. |
| `--repo <dir>` | none | Export into this OSTree repo. |
| `--bundle <path>` | none | After a `--repo` export, build a single-file bundle here. |
| `--tarball <path>` | none | Create a tarball of the build directory. |
| `--force-clean` | `true` | Pass `--force-clean` to flatpak-builder. |
| `--sandbox` | `true` | Pass `--sandbox`. |
| `--delete-build-dirs` | `true` | Pass `--delete-build-dirs`. |
| `--install-deps-from <remote>` | none | Pass `--install-deps-from`, for example `flathub`. |
| `--verbose` | `false` | Print the underlying invocations. |

#### `gjsify flatpak deps`

Generate the Flatpak offline npm cache from a `yarn.lock` or `package-lock.json`, wrapping `flatpak-node-generator`.

| Option | Default | Description |
|---|---|---|
| `--lockfile <path>` | `yarn.lock` or `package-lock.json` in cwd | Lockfile to read. |
| `--type <yarn\|npm>` | from the filename | Lockfile type. |
| `--out <path>` | `flatpak-node-sources.json` | Output sources file. |
| `--xdg-layout` | `true` | Pass `--xdg-layout`, recommended for Yarn Berry and PnP. |
| `--electron-node-headers` | `false` | Pass `--electron-node-headers`. |
| `--verbose` | `false` | Print the underlying invocation. |

#### `gjsify flatpak sources`

Generate an offline flatpak-builder `sources` array from any lockfile, so a Flathub build needs no network. Unlike `deps`, this one reads `gjsify-lock.json` too and needs no external generator.

```bash
gjsify flatpak sources
gjsify flatpak sources --print-module
```

| Option | Default | Description |
|---|---|---|
| `--lockfile <path>` | first of `gjsify-lock.json`, `package-lock.json`, `yarn.lock`, `pnpm-lock.yaml` in cwd | Lockfile to read. |
| `--type <gjsify\|npm\|yarn\|pnpm>` | from the filename | Lockfile format. |
| `--out <path>` | `gjsify-sources.json` | Output sources file. |
| `--cache-root <dir>` | `flatpak-gjsify-cache` | Directory the tarballs download into. Point `XDG_CACHE_HOME` here in the build. Tarballs land at `<cache-root>/gjsify/tarballs/v1/<algo>/<shard>/<hex>.tgz`. |
| `--focus <workspace…>` | none | List only the tarballs the named workspaces and their workspace dependencies need, the same closure as `gjsify install --focus`. `gjsify-lock.json` only. |
| `--arch <x86_64\|aarch64>` | every Linux arch | Also leave out packages whose `cpu` does not match this Flatpak arch. The file then serves that arch only. |
| `--all-platforms` | `false` | Keep the packages no Flatpak build can install. Cannot be combined with `--arch`. |
| `--print-module` | `false` | Also print a ready-to-paste manifest module snippet to stderr. |

A Flatpak build is always Linux with glibc, so packages gated to another `os` or `libc` are left out: `gjsify install` skips them inside the build and flatpak-builder would only download them. That needs the platform fields in the lockfile, which a `yarn.lock` does not have.

#### `gjsify flatpak ci`

Scaffold `.github/workflows/flatpak.yml` around the flathub-infra container and the `flatpak-builder` action.

| Option | Default | Description |
|---|---|---|
| `--manifest <path>` | `<app-id>.json` | Manifest the workflow points at. |
| `--bundle <name>` | `<app-id>.flatpak` | Bundle filename the action produces. |
| `--runtime-image <image>` | derived from `gjsify.flatpak.runtime` and `runtimeVersion` | Container image override, for example `ghcr.io/flathub-infra/flatpak-github-actions:gnome-50`. |
| `--branches <name..>` | `main` | Branches the workflow runs on push for. |
| `--out <path>` | `.github/workflows/flatpak.yml` | Output path. |
| `--cache-key <key>` | `flatpak-builder-${{ github.sha }}` | Override the action cache key. |
| `--force` | `false` | Overwrite an existing workflow file. |
| `--verbose` | `false` | Print resolved fields. |

#### `gjsify flatpak sync-flathub`

Flathub publishes each app from its own repo, whose manifest pins your upstream tag and commit. After cutting a release, this updates that pin and opens the PR.

```bash
gjsify flatpak sync-flathub                                  # latest local tag
gjsify flatpak sync-flathub --version v0.6.6 --commit 1a2b3c4d
gjsify flatpak sync-flathub --version v0.6.6 --dry-run       # show the plan
gjsify flatpak sync-flathub --version v0.6.6 --no-pr         # clone, commit, push, no PR
```

| Option | Default | Description |
|---|---|---|
| `--version <tag>` | `git describe --tags --abbrev=0` | Git tag to sync to. |
| `--app-id <id>` | `gjsify.flatpak.appId` | Used to locate the manifest in the tracking repo. |
| `--flathub-repo <owner/name>` | `gjsify.flatpak.flathubRepo`, else `flathub/<app-id>` | Tracking repo. |
| `--commit <sha>` | `git rev-list -n 1 <version>` | Commit to pin. |
| `--branch <name>` | `update-to-<version>` | Branch in the tracking repo. |
| `--sources-file <path>` | `gjsify-sources.json` | Offline tarball list generated by [`flatpak sources`](#gjsify-flatpak-sources) to carry into the Flathub repo and name in the manifest. Skipped when the tag does not carry it. |
| `--source-index <n>` | first `type: git` source | Which `modules[0].sources[]` entry to update. |
| `--pr` | `true` | Open a PR with `gh pr create` after commit and push. `--no-pr` stops after the push. |
| `--dry-run` | `false` | Report the resolution, branch and commit, touching no files. |
| `--verbose` | `false` | Echo every `git` and `gh` invocation. |

It clones or updates `flathub/<app-id>` under `$XDG_CACHE_HOME/gjsify/flathub-sync/` and edits `modules[0].sources[<i>]` to set `tag` and `commit`. It adds an `x-checker-data` block if missing, so Flathub's update bot can pick up future releases, and it preserves the manifest's original indentation and key order. Needs `git` always, and `gh` unless you pass `--no-pr`. Re-running with the same `--version` does nothing when the manifest is already pinned.

#### `gjsify flatpak diff`

Compare local git state against the Flathub tracking-repo manifest before you publish.

```bash
gjsify flatpak diff
gjsify flatpak diff --version v0.6.6
gjsify flatpak diff --against ./flathub/<app-id>.json   # offline
gjsify flatpak diff --detail
```

| Option | Default | Description |
|---|---|---|
| `--version <tag>` | `git describe --tags --abbrev=0` | Local version to compare. |
| `--app-id <id>` | `gjsify.flatpak.appId` | Reverse-DNS app id. |
| `--flathub-repo <owner/name>` | `gjsify.flatpak.flathubRepo`, else `flathub/<app-id>` | Tracking repo to fetch from. |
| `--against <path>` | none | Read a local manifest instead of fetching. |
| `--detail` | `false` | Also print the full Flathub source entry. |
| `--source-index <n>` | first `type: git` source | Which `modules[0].sources[]` entry to inspect. |
| `--verbose` | `false` | Echo the fetch URL and resolved values. |

Exit 0 when the tags match, exit 1 on drift, with the exact `gjsify flatpak sync-flathub` command that fixes it.

#### `gjsify flatpak release`

Cut a release end to end: `flatpak init` to regenerate assets, `flatpak check` to lint, `git tag` and push, then `flatpak sync-flathub` to open the Flathub PR.

```bash
gjsify flatpak release v0.6.6
gjsify flatpak release v0.6.6 --dry-run     # show the plan
gjsify flatpak release v0.6.6 --skip-tag    # the tag already exists
```

| Option | Default | Description |
|---|---|---|
| `<version>` | required | Release tag, for example `v0.6.6`. |
| `--skip-init` | `false` | Skip the `flatpak init --force` regeneration. |
| `--skip-check` | `false` | Skip the linter step. |
| `--skip-tag` | `false` | Skip `git tag` and the push. |
| `--push-tag` | `true` | Push the tag after creating it. |
| `--flathub-repo <owner/name>` | none | Override forwarded to `sync-flathub`. |
| `--dry-run` | `false` | Print each step without running any of them. |
| `--verbose` | `false` | Echo every sub-command. |

`init` and `check` run before the tag is created, so a failure leaves you with no tag rather than a half-released one.

### `gjsify site`

Render the project's static landing page from the files it already has — the AppStream metainfo, the root `package.json`, the app's gettext catalogues — plus the GitHub release and Flathub APIs at build time. The generator is [`@gjsify/site`](https://www.npmjs.com/package/@gjsify/site), installed per project (`gjsify install -D @gjsify/site`); nothing app-specific is compiled into it, the input is one `gjsify.site` block.

The page shows the screenshots the metainfo's `<screenshots>` lists, in that order and with those captions — the same images Flathub shows, so the page doubles as a preview of the store listing. There is no screenshot setting: an image whose URL points into the app's own repository is read from the checkout, any other is downloaded (and cached, so a later `--offline` build still finds it). The app's `<branding>` colour paints the masthead, with the text colour measured against it.

```bash
gjsify site build                       # render ./dist from package.json's gjsify.site
gjsify site build --root <repo> --out <dir>
gjsify site build --offline             # no network: links the releases page, drops the counts
gjsify site i18n                        # update the page catalogues of <root>
gjsify site i18n --check                # fail instead of writing
```

| Option | Default | Description |
|---|---|---|
| `<operation>` | required | `build` renders the pages, `i18n` syncs the page catalogues. |
| `--overview <file>` | none | `build`: render the support overview listed in this JSON file (`url`, `languages`, `apps`) instead of one app. |
| `--root <path>` | cwd | Repository to work on — a checkout whose root `package.json` has `gjsify.site`. |
| `--out <dir>` | `<root>/dist` | Output directory, emptied first. |
| `--offline` | `false` | Skip every network call. |
| `--no-cache` | cache on | Ignore the one-hour HTTP response cache. |
| `--cache-dir <dir>` | `<root>/node_modules/.cache/gjsify-site` | Where the response cache and the image renditions live. |
| `--check` | `false` | `i18n`: report what is out of date instead of writing it. |
| `--package` | `false` | `i18n`: sync `@gjsify/site`'s own catalogues instead of this project's. |
| `--runtime <gjs\|node\|bun\|deno>` | the host runtime | Runtime to build for and run on. `node`, `bun` and `deno` build the same `--app node` bundle and need `@gjsify/node-gi` installed in the project. |
| `--globals <value>` | `auto` | Value for `gjsify build --globals`. |

This is a subcommand rather than a `gjsify-site` bin on purpose: a bin's shebang would pick the runtime for you, while the CLI already runs on whichever runtime you installed it with. The screenshot renditions go through GdkPixbuf — natively under GJS, through the [`@gjsify/node-gi`](#gjsify-install) reverse bridge otherwise — so the page is built the same way on all four. `GITHUB_TOKEN` is optional and only raises the API rate limit; a failed lookup warns rather than failing the build.

Blog code blocks are rendered plain — no highlighter is compiled into the generator, and the page has to keep working without JavaScript. A project that wants colours drives the build through [`buildSite`](https://github.com/gjsify/gjsify/tree/main/packages/infra/site#code-blocks) instead of the CLI and passes a `markdown.highlight` hook; [`@gjsify/site-highlight`](https://www.npmjs.com/package/@gjsify/site-highlight) is the ready-made one (Shiki, light and dark from CSS variables, Blueprint included).

## Publish to npm

### `gjsify pack`

Produce an npm-compatible `.tgz` for a workspace. A drop-in for `npm pack`. `workspace:^`, `workspace:~` and `workspace:*` dependencies are always rewritten to resolved version ranges, so the tarball is portable.

```bash
gjsify pack                                # the current workspace
gjsify pack packages/infra/cli             # a specific one
gjsify pack --pack-destination dist        # write it somewhere else
gjsify pack --json                         # npm-pack-compatible metadata
```

| Option | Default | Description |
|---|---|---|
| `[path]` | cwd | Workspace to pack. |
| `--pack-destination <dir>` | the workspace | Where to write the tarball. |
| `--json` | `false` | Emit pack metadata as JSON on stdout. |
| `--dry-run` | `false` | Compute everything, write no `.tgz`. |
| `--ignore-scripts` | `false` | Skip the `prepack` lifecycle script. Use it when an outer workflow already ran the scripts. |

It honours the `files` allowlist plus `.npmignore` and `.gitignore` with npm's precedence, and always includes `package.json`, `README*`, `LICENSE*`, `NOTICE*`, and the `main` and `bin` entries even when `files` leaves them out.

### `gjsify publish`

Pack and upload a workspace. A drop-in for `npm publish`, using [`gjsify pack`](#gjsify-pack), so the `workspace:^` rewrite happens for you.

```bash
gjsify publish                                  # the current workspace
gjsify publish packages/infra/cli --tag latest
gjsify publish --access public                  # first publish of a scoped package
gjsify publish --access public --otp 123456     # with a 2FA code
gjsify publish --tolerate-republish             # treat "already published" as success
gjsify publish --dry-run                        # pack only
```

| Option | Default | Description |
|---|---|---|
| `[path]` | cwd | Workspace to publish. |
| `--tag <tag>` | `latest` | Dist-tag. |
| `--access <kind>` | none | `public` or `restricted`. Required for the first publish of a scoped package. |
| `--otp <code>` | none | npm 2FA code, sent as the `npm-otp` header. If the registry answers `401 OTP-required` and you did not pass one, an interactive terminal prompts once and retries; a non-TTY exits non-zero with an actionable message. |
| `--tolerate-republish` | `false` | Treat "version already published" as success, covering both the classic 409 and the OIDC-path 403. |
| `--tolerate-untrusted-new` | `false` | Exit 0 when OIDC token exchange says "package not found" and no fallback token is configured, which is a never-published scoped package whose Trusted Publisher is not set up yet. Without it, one un-bootstrapped package breaks a whole serialized `gjsify foreach publish`. |
| `--trusted` | auto | Authenticate through npm Trusted Publishing, exchanging the GitHub Actions id-token for a short-lived npm token. Auto-detected when `ACTIONS_ID_TOKEN_REQUEST_URL` and `_TOKEN` are set and the resolved npmrc has no `_authToken`. Needs `permissions: id-token: write` in the workflow and a Trusted Publisher on npmjs.com. |
| `--check-trusted` | `false` | Do the OIDC exchange, report success or failure, and exit without publishing. Useful as a bulk verifier via `gjsify foreach publish --check-trusted`. |
| `--verify-timeout <s>` | `600` | Seconds to keep asking the registry for the version just published, before giving up. `0` disables the read-back, and the success line then says `UNVERIFIED`. |
| `--verify-defer` | `false` | Report an unverified publish and exit 0 instead of 1. Only for a caller that re-checks the same set afterwards. |
| `--provenance` | `false` | Recorded in the payload. No signing happens yet. |
| `--dry-run` | `false` | Pack only, do not upload. |
| `--json` | `false` | Emit publish metadata as JSON. |

Auth reads `process.env.NPM_CONFIG_USERCONFIG` first (where `actions/setup-node` writes the auth-token npmrc), falling back to `~/.npmrc`.

**A 2xx from npm is an accepted write, not a durable one, so the upload is read back.** After the PUT
succeeds, `gjsify publish` asks the registry for that exact `name@version` and prints
`+ name@version` only once it is served. A 2xx that never resolves is its own outcome,
`publish-unconfirmed`, exit 1. The message then states what was PUT, what was asked and what came
back. The retry window exists because npm's write really is eventually consistent: measured over
the 199 packages of the v0.46.0 release, 90.5% were committed before the response arrived and 9.5%
between 56 and 252 seconds after it, while one was never committed at all under a green job. A
`409 already published` tolerated by `--tolerate-republish` is read back the same way, because npm
can refuse to overwrite a version seconds before it serves it. The read-back GET carries the same
credential the upload did, so a registry that requires a token to read packuments does not turn a
good publish into a red one, and every probe carries a cache key of its own — measured against
registry.npmjs.org, `cache-control: no-cache` is ignored by the edge (`cf-cache-status: HIT`, with
an `age` up to the packument's own `max-age=300`) and only a unique query parameter reaches origin.

**The success line says what it established.** A confirmed publish prints
`+ name@version (verified on <registry> — N probe(s), Xs)`; `--verify-timeout 0`, the escape hatch
for a registry with no packument read path, prints
`+ name@version (UNVERIFIED — read-back disabled by --verify-timeout 0)` and a GitHub Actions
warning annotation beside it. A bare `+ name@version` with no clause is a CLI older than v0.47.0,
which had no read-back at all. `--json` carries the same facts as `verified` and `verification`.

**An unconfirmed read-back says WHICH of three things it found**, because the remedies differ:
`not-published` (the registry has no record of the version — re-publish), `recorded-not-served`
(the registry records the write and its install document does not serve it yet — wait; a
re-publish is answered 409), and `unknown` (a 5xx, a timeout, a dropped connection: nothing was
established, in particular not that the publish failed).

Publish every workspace in one go with [`gjsify foreach`](#gjsify-foreach):

```bash
gjsify foreach --no-private --exec -- gjsify publish --tag latest --access public
```

### `gjsify whoami`

Print the npm username behind your current token, with a clear message when the token is dead, missing, or the registry is unreachable.

```bash
gjsify whoami
gjsify whoami --json
```

| Option | Default | Description |
|---|---|---|
| `--registry <url>` | scope-aware `.npmrc` lookup, else `https://registry.npmjs.org/` | Registry to probe. |
| `--json` | `false` | Emit `{username, registry}`, or `{error, registry}`, as one line. |

### `gjsify release-notes`

Print the `releases` entry for one version as GitHub Markdown, the same entry that becomes the metainfo `<release>` block. Paragraphs stay paragraphs, lists become `- ` items, translator hints are dropped. Exits 1 when the version has no entry or no description, so a release job fails instead of publishing an empty body.

```bash
gjsify release-notes                      # version from package.json
gjsify release-notes v0.1.7 --compare
gjsify release-notes --metainfo data/eu.example.App.metainfo.xml
gh release create v0.1.7 --notes "$(gjsify release-notes v0.1.7 --compare)"
```

| Option | Default | Description |
|---|---|---|
| `[release]` | `version` in `package.json` | Version or tag; a leading `v` is accepted. |
| `--compare` | `false` | Append `**Full changelog:** <vcsBrowserUrl>/compare/v<prev>...v<version>` using the next-older `releases` entry. Skipped without a previous entry or `vcsBrowserUrl`. |
| `--metainfo <path>` | none | Read the `<release>` entries from this AppStream metainfo file instead of the config. |

Lookup order: `--metainfo`, then `gjsify.ship.releases`, then `gjsify.flatpak.releases`, then the file named by `gjsify.site.metainfo`. The metainfo reader takes the untagged `<description>` of each `<release>` (`xml:lang` translations are skipped): `<p>` becomes a paragraph, `<ul>`/`<ol>` with `<li>` become `- ` items, `<em>`/`<code>`/`<strong>` become `*…*`/`` `…` ``/`**…**`, and entities are decoded. Newest entry first, as in the file, so `--compare` uses the next entry down.

### `gjsify flatpark`

Write a FlatPark package (`registry/<app-id>/`) from a `gjsify ship --stage` directory and the `.gjsify-release.json` record of the packed `linux-tar-flatpak` artifact. Files only: no network, no hashing, and the output is byte-identical across runs. `url`, `sha256` and `size` come from the record; a missing record aborts.

```bash
gjsify flatpark --out packages/flatpark/eu.example.App                 # stage and release dir under the ship out dir
gjsify flatpark --out pkg --stage ship/stage --release-dir ship/out    # explicit inputs
gjsify flatpark --out pkg --repo owner/name --tag-prefix v             # release URL source
```

### `gjsify credits`

Derive contributor credits from the git history and write them as `credits.json`, for an About dialog or a README. Authors and `Co-authored-by:` trailers are read from the log with `.mailmap` applied. The output holds names only, never e-mail addresses.

```bash
gjsify credits                  # write credits.json
gjsify credits --stdout         # print instead of writing
gjsify credits --check          # exit 1 when credits.json is stale
```

A commit that touches any file other than `.po` / `.pot` credits its people as `developers`. A commit that touches `.po` files credits them as `translators` for each language, the language being the `.po` basename (`de`, `pt_BR`). A Weblate co-author trailer counts as a translator for the languages the commit touched. Merge commits are skipped. Each list is sorted by commit count, then name.

```json
{
  "developers": ["Ada Example"],
  "translators": { "de": ["Max Beispiel"] },
  "supporters": ["Example Foundation"]
}
```

| Option | Default | Description |
|---|---|---|
| `-o, --output <path>` | `credits.json` | Where to write the file. |
| `--overrides <path>` | `credits.overrides.json` | Manual additions and exclusions. Missing is fine at the default path and an error when you name it. |
| `--check` | `false` | Compare with the file on disk, ignoring formatting. Exits 1 when it is stale. |
| `--stdout` | `false` | Print the JSON instead of writing. |

Bots and AI co-authors are dropped by name or e-mail. Set `gjsify.credits.ignore` in `package.json` to a list of patterns (`*` is the only wildcard, matched against the whole name or e-mail, case-insensitive) to replace the default list.

`credits.overrides.json` takes `developers`, `translators` (language to names), `supporters`, `exclude` (patterns, every list) and `excludeTranslators` (language or `*` to patterns, translators only; explicit `translators` still win).

A translator is pinned to a language by commits with exactly one person and one `.po` language. A Weblate squash merge names everyone of its batch, so it credits each person only to the languages they are pinned to, or to all of its languages when nothing pins them. Unknown keys are an error. `supporters` comes only from this file. A shallow clone is an error, because the history would be incomplete.

### `gjsify android-icons`

Generate the Android launcher icon and splash logo of a NativeScript app from the one app icon a GNOME app already declares, so nobody hand-maintains Android rasters. The icon is `hicolor/scalable/apps/<id>.svg`, rendered through librsvg (needs `gjs` and the Rsvg typelib, like [`gjsify ship`](#gjsify-ship)).

```bash
gjsify android-icons            # write under <resources>/Android/src/main/res
gjsify android-icons --check    # exit 1 when missing or the inputs changed
```

Written files: `mipmap-*/ic_launcher.png` and `ic_launcher_round.png` (48 to 192 px; the round one is the icon on a circle in the background colour), adaptive-icon layers `ic_launcher_foreground.png` (108 dp, icon scaled into the 66 dp safe zone), `values/ic_launcher_background.xml`, `mipmap-anydpi-v26/ic_launcher.xml` and `ic_launcher_round.xml`, and `drawable-*/logo.png` (the splash logo, 96 dp square). When a `-symbolic` SVG sits next to the icon it also writes `ic_launcher_monochrome.png` and a `<monochrome>` layer for Android 13 themed icons. The template's `drawable/ic_launcher_foreground.xml` is removed. `--check` compares a stamp, `.gjsify-android-icons.json`, holding a hash of the SVGs, the colour and the generator version plus the file list. It never compares PNG bytes, because librsvg versions antialias differently.

| Option | Default | Description |
|---|---|---|
| `--resources <dir>` | `gjsify.androidIcons.resources`, else `appResourcesPath` of `nativescript.config.ts`, else `App_Resources` | The App_Resources directory. |
| `--icon <svg>` | `gjsify.androidIcons.icon`, else the hicolor icon under `data/icons` here or in a sibling package | The scalable app icon. |
| `--background <color>` | `gjsify.androidIcons.background`, else the metainfo light `<branding>` primary colour, else `#FFFFFF` | Adaptive-icon background. |
| `--check` | `false` | Write nothing; exit 1 when stale. |

### `gjsify login`

Log in to an npm registry and write the token to `~/.npmrc`.

```bash
gjsify login
gjsify login --scope @my-org
gjsify login --username me --otp 123456
```

| Option | Default | Description |
|---|---|---|
| `--registry <url>` | `https://registry.npmjs.org/`, or the scope's registry | Registry to log in to. |
| `--scope <name>` | none | Associate the login with a scope, resolving that scope's registry from `.npmrc`. |
| `--username <name>` | prompted | Username. |
| `--otp <code>` | prompted on demand | 2FA code. |
| `--json` | `false` | Emit `{username, registry}` on success. |

It prompts for the password with the input hidden. This is npm's legacy credentials flow. The web OAuth flow is not supported.

### `gjsify logout`

Revoke the token on the registry (best effort) and remove it from `~/.npmrc`.

```bash
gjsify logout
gjsify logout --scope @my-org
```

| Option | Default | Description |
|---|---|---|
| `--registry <url>` | `https://registry.npmjs.org/`, or the scope's registry | Registry to log out of. |
| `--scope <name>` | none | Log out of a scope's registry, resolved from `.npmrc`. |
| `--json` | `false` | Emit `{registry, revoked, removed}`. |

### `gjsify trust`

Configure npm Trusted Publishers (OIDC through GitHub Actions) for your publishable workspace packages, so `release.yml` can publish without a long-lived token. No `npm` binary needed, and it skips packages that are already configured.

```bash
gjsify trust                        # every publishable workspace
gjsify trust '@gjsify/web-*'        # a subset
gjsify trust --list                 # report state, change nothing
gjsify trust --dry-run
```

| Option | Default | Description |
|---|---|---|
| `[packages..]` | all publishable | Package-name globs limiting the sweep. |
| `--repository <owner/repo>` | inferred from `origin` | GitHub repo the Trusted Publisher is scoped to. |
| `--workflow <file>` | `release.yml` | Workflow allowed to publish. Basename only. |
| `--environment <env>` | none | GitHub Actions environment the workflow must run in. |
| `--registry <url>` | scope-aware `.npmrc` lookup | Registry override. |
| `--otp <code>` | prompted on demand | 2FA code, sent as `npm-otp`. |
| `--dry-run` | `false` | List what would be configured. |
| `--force` | `false` | Re-POST the config even for already-trusted packages. |
| `--list` | `false` | Only report each package's current trust state. |
| `--private` | `false` | Include private workspaces. They are not publishable, so this is off by default. |

### `gjsify onboard`

Make sure every publishable package in a monorepo is both published on npm and has a Trusted Publisher configured, doing only the missing work. It folds the whole manual first-publish and trust bootstrap into one idempotent sweep.

Nothing about it is specific to a gjsify project. It works on any npm or yarn workspace, and `--packages` extends it to a monorepo with no workspace manifest at all: a repo whose package directories sit next to each other.

```bash
gjsify onboard                       # publish and trust whatever is missing
gjsify onboard --dry-run             # report the plan
gjsify onboard --packages '*'        # a monorepo with no root package.json
gjsify onboard --exclude '@acme/*'   # filter the set by package name
gjsify onboard --otp 123456          # seed the shared 2FA code
gjsify onboard --json                # machine-readable summary as the last stdout line
gjsify onboard --yes                 # non-interactive
```

| Option | Default | Description |
|---|---|---|
| `--packages <glob>` | root manifest `workspaces` | Directory glob naming package folders, resolved against the repo root. Repeatable. Merged with the root manifest's own globs when it has any. A pattern that matches no directory is a hard error. |
| `--include <glob>` | all | Include packages by name. Repeatable. |
| `--exclude <glob>` | none | Exclude packages by name. Repeatable. |
| `--repository <owner/repo>` | inferred from `origin` | GitHub repo the Trusted Publisher is scoped to. |
| `--workflow <file>` | `release.yml` | Workflow allowed to publish via OIDC. Basename only. |
| `--environment <env>` | none | GitHub Actions environment the workflow must run in. |
| `--access <a>` | `public` | npm access for a package this sweep publishes for the first time. An already-published package keeps the access it has. |
| `--build` / `--no-build` | `--build` | Run a to-be-published package's `build` script first. Turn it off for a repo whose packages are generated artifacts. |
| `--registry <url>` | scope-aware `.npmrc` lookup | Registry override. |
| `--otp <code>` | prompted once on demand | The initial shared 2FA code. |
| `--concurrency <n>` | `4` | How many packages to read state for in parallel. Kept small so one token does not burst npm. The first read is always serial, to prompt for the shared code once. |
| `--write-concurrency <n>` | `4` | How many Trusted-Publisher writes to issue in parallel. Publishes always stay serial, because publish order is a correctness property; see below. |
| `-v, --verbose` | `false` | List every package in the plan, not just the rows that need work. The counts always cover all of them. |
| `--dry-run` | `false` | Report the plan without changing anything. |
| `--json` | `false` | Emit a summary object as the final stdout line. |
| `--yes` | `false` | Never prompt. Fail clearly if a login or an OTP is needed and not supplied. |

What it does, in order: check the token is live (running the [`login`](#gjsify-login) flow only if it is not), enumerate the publishable packages, read each package's Trusted Publisher state concurrently, then act only on the gaps. One 2FA code is reused across every publish and trust operation, so a sweep of many packages usually asks you for a code once. Re-running when everything is already published and trusted does nothing and exits 0.

The sweep reports progress through both phases. The state-read phase ticks (`read 600/703`, then
`590 to do, 10 already done`) and every write is numbered (`[123/662] trusted @acme/x`). Nothing
else writes to the terminal while a 2FA prompt is open. Those messages are held and flushed once
you have answered, so a notice from a concurrent worker cannot land inside the digits you are
typing.

One 2FA code covers the whole sweep, and it is asked for **once at a time**. Concurrent probes
share the prompt rather than each opening their own. npm codes expire on their ~30-second window,
so a long sweep may ask again later. Each such expiry costs exactly one prompt.

Trusted-Publisher **writes** run at `--write-concurrency` (default 4); **publishes** stay serial,
because publish order is a correctness property. Raising the write concurrency buys fewer 2FA
prompts rather than raw speed. Measured against a 703-package repo, npm rate-limits the sweep at
serial pace already, so the registry sets the ceiling, not the loop. What serial cost was codes:
one lives about 30 seconds, so the sweep crossed a code boundary roughly every 38 packages.

An HTTP 429 is waited out, not reported. npm throttles a long sweep, and because it is cumulative
it lands on the *tail* of the list. That reads as "these packages are special" when the truth is
that the sweep asked too fast. A 429 **anywhere pauses everywhere**. Retrying one throttled
request in isolation leaves the rest of the sweep provoking the very limit that retry is waiting
out, which is how a real run spent its retry budget and reported `trust failed (HTTP 429)`. Reads and writes share one cool-down, so the
sweep self-paces down to whatever npm will serve. The wait is a TIME budget (5 minutes per request), not an
attempt count. A fixed number of doubling retries is only ~30 seconds of patience, and npm's
window is longer than that: a real 703-package sweep failed its last 73 writes inside a single
cooldown. Only throttling that outlasts the budget is reported, in the plan AND in the closing
summary. A write is throttled long after the plan has scrolled away, and `73 failed` on its own
reads as 73 broken packages.

npm advertises no budget ahead of time, and there are no `X-RateLimit-*` headers on ordinary
responses. So the first 429 of a run prints what the registry actually said, including when it
said nothing and the delay is the CLI's own. Re-running is safe, because the sweep is idempotent
and skips whatever already landed.

A package whose own `package.json` names a **different** `repository` than the one being
configured is refused, with the foreign repo and the count. A workspace of a repo is not the same
claim as a package published from it: `gjsify/ts-for-gir` has 703 generated `@girs/*` workspaces
that publish from `gjsify/types`, and a Trusted Publisher scoped to the wrong repository points
that package's OIDC exchange at a workflow that never publishes it. Narrow the set with
`--exclude` / `--include`, or point `--repository` at the repo that does publish them. A package
that declares no repository is not evidence of a mismatch, and passes.

The first line of output names the repo root and every enumeration source with its count: `root=/src/types | packages(*)=703`. Read it before you let a sweep write to npm. The package list is the whole blast radius, and a total on its own cannot tell the right tree from a plausible wrong one. `--json` carries the same three fields (`root`, `sources`, `discovered`) in its summary object.
