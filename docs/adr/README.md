# Architecture Decision Records (ADR)

Cross-cutting architecture decisions for the gjsify ecosystem — decisions that span
multiple packages/pillars, change a workspace invariant, or bind the ecosystem's
consumers (easy6502, pixel-rpg/map-editor, ts-for-gir).

Per-package decisions do NOT need an ADR — they follow the normal AGENTS.md +
status-data governance. An ADR is warranted when a decision (a) affects more than one pillar or
repo, (b) changes a published contract (versioning, tiering, artifact strategy), or
(c) deliberately scopes/limits a whole track (e.g. node-gi).

## Format

MADR-style, one file per decision: `NNNN-<slug>.md` with `Status` / `Context` /
`Decision` / `Consequences` / `Implementation` sections. Statuses: `Proposed`,
`Accepted`, `Superseded by NNNN`, `Rejected`. An accepted ADR's follow-up work is
tracked in `status/open-todos/README.md` (per governance); the ADR records the *why*,
the TODO records the *what's left*.

## Index

| ADR | Title | Status |
|---|---|---|
| [0001](0001-install-clean-separation.md) | `gjsify install` is non-destructive — install/clean separation (amended) | Accepted |
| [0002](0002-bootstrap-bundle-minimization.md) | Minimize committed bootstrap bundles — the previous release supplies the toolchain, never the installer (amended) | Accepted |
| [0003](0003-package-tiering.md) | Explicit package tiering (stability contract) | Accepted |
| [0004](0004-headless-adwaita-core.md) | Headless Adwaita core — share widget behavior across renderers | Accepted |
| [0005](0005-node-gi-scope.md) | node-gi (Axis 5) stays experimental and dependency-isolated | Accepted |
| [0006](0006-per-package-build-artifacts.md) | Per-package build cache; publish-time-only lib builds (spike) | Accepted |
| [0007](0007-web-pillar-common-ui.md) | Web targets implement the shared controller/view layer (experiment) | Accepted |
| [0008](0008-release-versioning-policy.md) | Release-train versioning policy for `@gjsify/*` | Accepted |
| [0009](0009-native-adwaita-app-shell.md) | Native Adwaita app shell — extract the GTK application shell | Accepted |
| [0010](0010-adwaita-web-style-isolation.md) | adwaita-web style isolation — light-DOM boundary reset + token contract | Accepted |
| [0011](0011-napi-host-in-gjs.md) | N-API host in GJS (`@gjsify/napi`) | Accepted |
| [0012](0012-framework-register-ownership.md) | Global registration ownership for GTK/WebKit-backed DOM classes | Accepted |
| [0013](0013-sab-native-platform-scope.md) | `@gjsify/sab-native` stays address-keyed; Linux ships, macOS is the one reachable port, Windows is blocked (amended: the macOS port landed) | Accepted |
| [0014](0014-utils-core-subpath-and-platform-entry-routing.md) | Cross-runtime reachability — `@gjsify/utils/core` subpath, `polyfill`-slot platform-entry routing, machine-checked invariant | Accepted |
| [0015](0015-headless-package-contract.md) | Headless package contract — `gjsify.headless` as a declared, machine-checked promise about the root entry | Accepted |
| [0016](0016-status-as-data.md) | Status as data — authored status data (`status/`) + derived facts, gated by the `status-data` conformance rule; the rendered STATUS.md is generated, not committed (amended) | Accepted |
| [0017](0017-native-package-distribution.md) | Distribution of platform-specific native builds — per-target packages behind an `optionalDependencies` bridge | Accepted |
| [0018](0018-os-axis-declaration.md) | The OS axis is a declared, checked claim; Linux + macOS + Windows are the target | Accepted |
| [0019](0019-ts-for-gir-as-library.md) | ts-for-gir as a library; the `.gir` travels with the runtime package | Proposed |
| [0020](0020-engine-as-optional-dependency.md) | The GJS engine set becomes an `optionalDependencies` edge of `@gjsify/cli` | Proposed |
| [0021](0021-launcher-free-prebuild-resolution.md) | Native prebuilds resolve in-process via girepository's own search paths; the launcher becomes an optimisation | Accepted |
| [0022](0022-webkit-on-darwin.md) | `@gjsify/iframe` on macOS — Apple's WebKit behind a GObject shim that answers to `gi://WebKit` 6.0 | Accepted |
| [0023](0023-gtk-source-precedence.md) | Which GTK a node-gi process uses: the app author installs a bundle, a per-OS policy decides, a from-source addon never gets one | Accepted |
| [0024](0024-ship-installable-artifacts.md) | `gjsify ship` — one payload, a runtime policy derived per OS, several install formats; `gjsify flatpak` migrates under it | Accepted |
| [0025](0025-prune-the-install-prefix.md) | Prune the install prefix — remove what this host cannot use, decided by a pure manifest read; an install never prunes against a typed target | Accepted |
| [0026](0026-html-parsing-and-selector-engine.md) | HTML parsing stays in `@gjsify/domparser` behind leaf subpaths; one adapter-based selector engine serves both DOM models; verification is differential against parse5 | Accepted |
| [0027](0027-gtk-host-layer.md) | One GTK host layer, framework adapters on top | Accepted |
| [0028](0028-widget-table-provenance.md) | GIR-generated widget table, runtime ParamSpec for values | Accepted |
| [0029](0029-girs-widget-vocabulary.md) | The widget vocabulary ships from `@girs/*` under a `surface` subpath, with no JSX namespace | Accepted |
| [0030](0030-one-corpus-gjs-as-oracle.md) | One test corpus per claim, parameterised by runtime; GJS is the oracle | Accepted |
| [0031](0031-node-gi-napi-outside-the-workspace.md) | `node-gi` and `napi` stay outside the npm workspace | Accepted |
| [0032](0032-react-native-on-the-gtk-host.md) | A React Native view layer over the GTK host, split so every binding can use the shared half | Proposed |
| [0033](0033-declarative-templates-preferred.md) | A widget tree is declared in a template file; TypeScript holds the behaviour | Accepted |
| [0034](0034-widget-vocabulary-convergence.md) | Every widget surface: named from the GIR, exported as a namespace, remainder declared | Proposed |
| [0035](0035-web-view-on-win32.md) | A web view on Windows: WebView2 behind the same `gi://WebKit` 6.0 namespace | Accepted |
| [0036](0036-third-party-react-native-surfaces.md) | Third-party React Native surfaces: one registry, one package, one subpath each | Proposed |
| [0037](0037-gtk-runtime-bundles-carry-the-uri-source.md) | The GTK runtime bundles carry the http(s) source, and the TLS backend behind it | Accepted |
| [0038](0038-shipped-application-fonts.md) | A shipped application font: one payload directory, and the declarative mechanism each OS actually has | Accepted |
| [0039](0039-react-native-prop-surface.md) | The React Native PROP surface is published as a subpath; a refused prop keeps throwing | Proposed |
| [0040](0040-gui-launcher-and-the-macos-seal.md) | A GUI-subsystem launcher `gjsify ship` writes itself, and the three macOS steps that were refused for a wrong reason | Proposed |
| [0041](0041-build-time-serializer-stays-with-the-application.md) | A build-time serializer of a component tree into declarative UI files stays with the application that owns the content | Proposed |
| [0042](0042-portable-menu-model.md) | A menu is a value: `GMenuModel`'s own shape, portable across every surface | Proposed |
| [0043](0043-react-native-entry-point-hands-back-the-application.md) | The React Native entry point runs on the app shell, and hands the application back | Proposed |
| [0044](0044-an-instrument-states-what-it-measured.md) | An instrument states what it measured — counters, hooks, a depth bound and a discarded step outcome | Proposed |
| [0045](0045-portal-placement-in-the-gtk-host.md) | A node whose host node is not its parent node: a placement axis beside the child policy, so an `Adw.Dialog` is presented rather than appended | Accepted |
| [0046](0046-portable-list-model.md) | A list is a value — but only for the widgets GTK gives a `model` | Proposed |
| [0047](0047-portable-adjustment.md) | A numeric range is a value, and the value is `Gtk.Adjustment` | Proposed |
| [0048](0048-page-selection-by-identity.md) | A selection takes the shape its counterpart gives it: a name, a page, or an ordinal | Proposed |
| [0049](0049-style-classes-are-a-list.md) | A look is a style class, and a widget carries a LIST of them | Proposed |
| [0050](0050-effect-platform-services-for-gnome.md) | Effect's platform services for GNOME are a platform package, not a renderer | Accepted |
| [0051](0051-one-authored-tree-rendered.md) | One authored tree, rendered: ADR 0027 § 9's criterion becomes a suite | Accepted |
| [0052](0052-attribute-meaning-in-the-fence.md) | An attribute's meaning is a generated comment in the fence a reader copies | Proposed |
| [0053](0053-blueprint-parsed-in-repo.md) | Blueprint is parsed in-repo, into the node shape ADR 0051 already renders | Accepted |
| [0054](0054-toplevel-placement-and-the-unparentable-refusal.md) | The quiet half of the abort class: `toplevel` placement and a structural refusal | Accepted |
| [0055](0055-declared-media-capabilities.md) | A runtime bundle declares the media formats it decodes, and the declaration names its own evidence | Proposed |
| [0056](0056-win32-audio-payload-is-bounded-by-gvsbuild.md) | What the Windows runtime bundle decodes is bounded by gvsbuild's project list | Accepted |
| [0057](0057-bundle-images-do-not-search-outside-the-bundle.md) | A runtime bundle's images do not search outside the bundle: an absolute `LC_RPATH` is a redirect, not a fallback | Accepted |
| [0058](0058-translatable-marking-gets-a-spelling.md) | The translatable marking gets a spelling; the other twelve losses stay refusals | Proposed |
| [0059](0059-foreign-platforms-carry-their-own-configuration.md) | A foreign platform carries its own CONFIGURATION, not only its own libraries | Proposed |
| [0060](0060-what-the-cli-borrows-from-yarn.md) | What `gjsify install` borrows from Yarn 4 next, and what it refuses — P2 shipped in #1686 before it merged (amended) | Proposed |
| [0061](0061-pinned-upstream-on-the-failure-path.md) | A pinned `refs/` submodule is a cache key, and upstream is the failure path | Accepted |
| [0062](0062-the-blueprint-conversion-frontier-is-composition.md) | The Blueprint conversion frontier is composition, not `.ui` files — blocker 1 closed, measured on the consumer (amended) | Accepted |
| [0063](0063-the-blueprint-toolchain-dependency-is-deleted.md) | The Blueprint toolchain dependency is deleted, and the oracle stays | Accepted |
| [0064](0064-the-vocabulary-resolves-the-gir-it-does-not-cache-it.md) | The vocabulary RESOLVES the GIR; it does not cache it | Accepted |
| [0065](0065-a-development-link-is-an-override-not-a-manifest.md) | A development link is an OVERRIDE the installer reads, not a manifest edit | Accepted |
| [0066](0066-composition-gets-a-spelling-template-and-object-id.md) | Composition gets a spelling: `template` and `object-id` become fields | Proposed |
| [0067](0067-the-translatable-marking-becomes-a-field.md) | The translatable marking becomes a field, on ADR 0058's own spelling | Proposed |
| [0068](0068-style-classes-get-a-field-both-spellings.md) | Style classes get a field, and it carries both of Blueprint's spellings for them | Proposed |
| [0069](0069-accessibility-is-a-grouped-prop-relations-are-a-gap.md) | Accessibility is ONE grouped prop, and relations are a declared gap | Proposed |
| [0070](0070-a-blp-reaches-a-renderer-through-a-second-specifier.md) | A `.blp` reaches a non-GTK renderer through a second SPECIFIER, and a lossy one is refused | Accepted |
| [0071](0071-a-slot-is-a-placement-a-renderer-answers-to.md) | A slot is a placement, and a renderer either answers to its name or refuses it | Proposed |
| [0072](0072-value-lists-become-a-typed-extensions-field.md) | String lists and dialog responses become a typed `extensions` field | Proposed |
| [0073](0073-win32-opengl-is-an-opt-in-package.md) | OpenGL on win32 is an opt-in package that node-gi preloads, never part of the bundle | Accepted |
| [0074](0074-one-declared-macos-floor.md) | Every shipped darwin binary targets one declared macOS floor: 15.0 | Accepted |
| [0075](0075-darwin-gamepad-backend-is-sdl3-behind-a-gobject-shim.md) | The darwin gamepad backend is SDL3 behind a GObject shim, reached through a device-source seam (Amendment 1: SDL3 on every OS) | Proposed |
| [0076](0076-a-node-bin-is-rebuilt-for-the-host-runtime.md) | A Node bin is rebuilt for the runtime gjsify runs on, and never silently run on another (`gjsify exec`) | Accepted |
| [0079](0079-window-follows-the-runtime.md) | `window` follows the runtime: no define on Node, an EventTarget on GJS | Accepted |
| [0080](0080-tsc-declares-builtin-deps.md) | `@gjsify/tsc` declares its builtin substitution dependencies | Accepted |
| [0081](0081-auto-globals-skips-process-stub.md) | `--globals auto` skips the process stub banner | Accepted |
| [0082](0082-format-check-warns-on-skipped-files.md) | `gjsify format --check` warns about files skipped by oxfmt-native | Accepted |
| [0083](0083-os-axis-derived-data.md) | OS axis second derivation signal — `gjsify.osDerived` for build outputs that encode platform-specific data | Proposed |
| [0084](0084-an-addon-is-found-by-package-identity.md) | A GJS bundle finds its addon by package IDENTITY, resolved at run time | Accepted |
| [0077](0077-browser-extensions-are-a-project-shape-not-a-runtime.md) | Browser extensions are a project shape gjsify builds (`gjsify webext`), not a new runtime or `--app` target (amended: the two store APIs as documented, and their own credential table) | Accepted |
| [0078](0078-the-desktop-appearance-reaches-a-web-page-through-a-handoff.md) | The desktop's accent reaches a web page through a server handoff, snapped the way libadwaita snaps it | Accepted |
| [0085](0085-gi-namespaces-are-acquired-after-the-prologue.md) | A `--app gjs` bundle acquires its GI namespaces AFTER the prologue, by lowering the static `gi://` imports to awaited dynamic ones | Proposed |
| [0086](0086-a-format-derives-its-runtime-from-the-packages-that-exist.md) | A format's runtime capability is DERIVED from the runtime packages that exist, and a project may override it per (OS, format) — amends ADR 0024 § 4 | Proposed |
| [0087](0087-an-optional-gi-namespace-is-declared-on-the-import.md) | An optional GI namespace is declared on the import: `gi://Ns?version=X&optional` | Accepted |
| [0088](0088-a-blp-exports-its-ids-as-typed-names.md) | A `.blp` exports its ids as TYPED names, and the types travel in a committed sidecar | Accepted |
| [0089](0089-win32-arm64-gtk-is-built-from-source-by-our-msvc-gvsbuild-fork.md) | win32-arm64 GTK is built from source by our MSVC gvsbuild fork | Accepted |
| [0090](0090-platform-design-languages-on-top-of-adwaita.md) | Platform design languages sit on top of Adwaita, in three layers: tokens, platform integration, and widgets with no Adwaita equivalent | Proposed |
| [0092](0092-layout-placement-becomes-a-node-field.md) | A `layout { }` block becomes a `layout` field, and a renderer places the child or refuses it | Proposed |
| [0093](0093-template-constructs-are-carried-and-each-renderer-declares-what-it-builds.md) | Template constructs are carried as fields, and each renderer declares which it builds or refuses | Accepted |
| [0094](0094-gtksource-is-a-headless-core-and-a-nativescript-package.md) | GtkSourceView is a headless core plus a NativeScript package, with named gaps | Accepted |
| [0095](0095-system-accounts-are-asked-by-capability.md) | System accounts are asked by capability, not by GNOME Online Accounts | Proposed |
| [0096](0096-a-gobject-subset-runs-on-the-browser-and-nativescript.md) | A GObject subset runs on the browser and NativeScript, measured by the gap report | Accepted |
| [0097](0097-menus-and-actions-run-on-the-browser-and-nativescript.md) | A `.blp` menu and its actions run on the browser and NativeScript | Accepted |
| [0098](0098-a-minimal-application-runs-on-the-browser-and-nativescript.md) | A minimal `Gtk.Application` / `Adw.Application` runs on the browser and NativeScript, as a strict subset of GIO/GTK | Accepted |
| [0099](0099-gio-settings-runs-on-the-browser-and-nativescript.md) | `Gio.Settings` runs on the browser and NativeScript, as `@gjsify/app-settings` | Accepted |
| [0100](0100-file-dialog-and-gio-file-run-on-the-browser-and-nativescript.md) | `Gtk.FileDialog` and `Gio.File` run on the browser and NativeScript, as `@gjsify/file-chooser` | Accepted |
| [0101](0101-portals-are-the-platform-seam-below-the-gtk-api.md) | xdg-desktop-portal interfaces are the platform seam below the GTK API | Accepted |
| [0102](0102-install-and-flatpak-sources-take-a-focus.md) | `install` and `flatpak sources` take `--focus`: a workspace closure, computed from the one full lockfile | Accepted |
| [0103](0103-a-gtksource-gutter-is-a-column-model-with-one-painter-per-platform.md) | A GtkSource gutter is a column model with one painter per platform | Accepted |
| [0104](0104-real-gtk-and-gi-on-android-are-opt-in-tracks-beside-the-nativescript-port.md) | Real GTK and GI on Android are opt-in tracks beside the NativeScript port | Accepted |
| [0105](0105-real-gobject-backs-the-nativescript-subset-on-android.md) | Real GObject can back the NativeScript subset on Android, and is its oracle there (amended) | Accepted |
| [0106](0106-mcp-tools-register-per-granted-capability.md) | MCP write tools register per granted capability, and the gate that registers them checks the call | Accepted |
| [0107](0107-canvas2d-bridge-is-the-portable-2d-surface.md) | `Canvas2DBridge` is the portable 2D surface; `Gtk.DrawingArea` keeps cairo | Proposed |
| [0108](0108-xeddsa-is-its-own-pure-typescript-package.md) | XEdDSA is its own pure-TypeScript package on @noble/curves | Accepted |
| [0109](0109-a-static-site-generator-reads-an-app-from-its-metainfo.md) | A static site generator reads an app from its metainfo, as `@gjsify/site` | Accepted |
| [0110](0110-real-gobject-becomes-the-android-default-and-the-subset-stays-tested-there.md) | Real GObject becomes the Android default, and the subset stays tested there | Accepted |
| [0111](0111-next-prerelease-channel.md) | A `next` prerelease channel publishes main nightly | Accepted |
| [0112](0112-gtk-properties-never-take-a-platform-member-name.md) | A GTK property never takes a platform member's name as a JS accessor | Proposed |
| [0113](0113-distribution-channel-gates-donation-ui.md) | A build-time distribution channel gates the donation UI | Proposed |
| [0114](0114-edition-badges.md) | Edition badges: open source for every build, purchased on top for store builds | Accepted |
| [0115](0115-web-full-colour-icons.md) | Full-colour icons on the web: one lookup in GThemedIcon order, a separate door (amended) | Proposed |
| [0116](0116-app-gresources-are-embedded-at-build-time-for-web-and-nativescript.md) | An app's GResources are embedded at build time, and a Gio subset answers them on the web and NativeScript | Accepted |
| [0117](0117-android-gi-namespaces-are-selected-at-build-time.md) | Which GI namespaces enter an Android APK is selected at build time | Accepted |
| [0118](0118-a-glib-variant-subset-runs-on-the-browser-and-nativescript.md) | A `GLib.Variant` subset runs on the browser and NativeScript, and `Gio.Settings` stores arrays with it | Accepted |
| [0119](0119-gtk-css-from-a-css-provider-applies-on-the-web.md) | GTK CSS loaded through `Gtk.CssProvider` applies on the web, translated through one node table per widget | Accepted |
| [0120](0120-a-developer-page-and-a-blog.md) | `@gjsify/site` renders a developer page and a blog, from files the developer already keeps | Accepted |
| [0121](0121-speech-synthesis-on-gjs-via-libspiel.md) | `speechSynthesis` on GJS runs on libspiel, with the system library first and no cloud voices | Accepted |
| [0122](0122-a-string-list-is-a-real-list-model.md) | A string list is a REAL list model, and `registerClass` learns `Implements` | Accepted |
| [0123](0123-node-sqlite-runs-on-libsqlite3-through-a-vala-bridge.md) | `node:sqlite` runs on libsqlite3 through a Vala bridge, not on libgda | Accepted |
| [0124](0124-ship-writes-a-release-record-per-artifact.md) | `gjsify ship` writes a release record beside every artifact, and the site reads signing from it | Accepted |
| [0125](0125-glib-gettext-is-the-translation-api-on-every-target.md) | GLib gettext is the translation API on every target | Accepted |
| [0126](0126-ship-credentials-and-a-jsign-windows-signer.md) | `gjsify ship credentials` owns the signing-credential procedure, and the Windows signer is jsign with a mandatory timestamp | Accepted |
| [0127](0127-speech-recognition-on-local-engines.md) | `SpeechRecognition` on GJS runs on local engines behind Vala bridges, with capture, VAD and machine fit as their own packages | Accepted |
| [0128](0128-a-menu-model-is-a-real-menu-model.md) | A menu model is a real `Gio.MenuModel`, and the abstract base is a class | Accepted |
| [0129](0129-a-status-icon-on-every-desktop.md) | A status icon on every desktop through `@gjsify/status-icon`; running in the background stays with `Gio.Application.hold()` and `Xdp` (ADR 0101) | Accepted |
| [0130](0130-credits-come-from-the-git-history.md) | `gjsify credits` derives contributor credits from the git history; an overrides file covers supporters and exclusions | Accepted |
| [0132](0132-ai-capabilities-share-one-shape.md) | AI capabilities share one shape: the web API where one exists, the built-in AI pattern where none does, a remote engine only when the app registers one | Accepted |
| [0133](0133-fork-and-worker-share-one-ipc-channel.md) | `child_process.fork` and `Worker` share one IPC channel, extracted from `worker_threads` into its own package | Accepted |
| [0134](0134-https-trusts-the-os-store-through-one-package.md) | HTTPS trusts the OS store on every target, through `@gjsify/tls-trust` and Node's `getCACertificates` vocabulary | Accepted |
| [0135](0135-store-listings-come-from-the-metainfo.md) | `gjsify webext listing` derives Chrome, Edge and Firefox store listings from the metainfo, the catalogues and the screenshots | Proposed |
| [0136](0136-machine-fit-checks-memory-and-finds-local-servers.md) | Machine fit rules a model out by memory before download, and local inference servers are found by their own package | Accepted |
| [0137](0137-image-generation-shape.md) | Image generation follows the shared AI shape: `ImageGenerator`, web types for the data, sd.cpp as an in-process engine | Accepted |
| [0138](0138-one-app-inside-and-outside-a-sandbox.md) | An app is one codebase inside and outside a sandbox: it asks for a capability, never a mechanism, and an own seam is shaped like a portal until an official one exists | Accepted |
| [0139](0139-support-and-purchase-in-stores.md) | One support path per channel, and store purchases behind one provider interface | Accepted |
| [0140](0140-models-are-shared-by-content-and-catalog.md) | Models are shared by content and by catalog: one entry list, one blob per SHA-256, the Hugging Face cache as a source | Accepted |
| [0141](0141-a-dock-click-reopens-the-application-on-macos.md) | A Dock click reopens the application on macOS: a tiny native bridge adds the missing delegate method | Accepted |
| [0142](0142-a-fifth-linux-container-the-tarball.md) | A fifth Linux container: `linux-tar`, and a Flatpak-optimised variant that adds `gschemas.compiled` | Accepted |
| [0143](0143-gjsify-flatpark-writes-a-flatpark-package.md) | `gjsify flatpark` writes a FlatPark package from a ship stage and a release record | Accepted |
| [0144](0144-background-and-autostart-have-one-driver-per-platform.md) | Background running and autostart join `@gjsify/xdp`, with one driver per platform | Accepted |
| [0145](0145-latest-publishes-exact-intra-repo-pins.md) | `latest` publishes intra-repo pins exactly, like `next` | Accepted |
| [0146](0146-machine-fit-splits-device-and-streamable-memory.md) | Machine fit tells device memory from streamable weights, and image generation sizes its compute by the request | Accepted |
| [0147](0147-node-sqlite-on-nativescript-binds-the-platform-sqlite.md) | `node:sqlite` on NativeScript binds the platform's SQLite, one driver per OS | Accepted |
| [0148](0148-webext-submit-reaches-amo-and-the-store-api-survey.md) | `webext submit` reaches AMO, and what every store's publishing API can do | Proposed |
| [0149](0149-snap-is-a-sixth-linux-container-snapcraft-packs-it.md) | Snap is a sixth Linux container, and snapcraft packs it | Proposed |
| [0150](0150-transcribe-decodes-a-finished-recording-on-an-offline-engine.md) | `transcribe()` decodes a finished recording on an offline engine | Proposed |
| [0151](0151-ship-stages-a-hand-written-metainfo-verbatim.md) | `ship` stages a hand-written metainfo verbatim | Proposed |
| [0152](0152-app-owned-secrets-get-their-own-seam.md) | App-owned secrets get their own seam, `@gjsify/secret-store`; `system-accounts` stays the user's accounts and answers empty on Android and iOS | Proposed |
| [0153](0153-an-app-declares-how-much-ai-built-it.md) | An app declares how much AI built it, in its metainfo (`gjsify::ai-involvement`), and the site and store listings show it (amended: `ship` emits it, xgettext extracts it) | Accepted |
| [0154](0154-a-host-can-deny-its-own-window-to-the-devtools-bridge.md) | A host can deny its own window to the devtools bridge (`GJSIFY_DEVTOOLS_DENY`), so an agent it started cannot approve its own requests | Accepted |
| [0155](0155-priel-reaches-every-platform-through-the-port.md) | Priel reaches Android, iOS and the web as re-created widgets in the port, measured against real libpriel; real GTK on Android is a switch made by criteria, Wasm GObject an option | Accepted |
| [0156](0156-gjsify-peer-connects-one-persons-devices.md) | `@gjsify/peer` connects one person's devices: Ed25519 self-signed identities, QR pairing with a MAC over both fingerprints, a signed beacon, a framed channel over mutual TLS, a path race | Accepted |
| [0157](0157-speech-recognition-may-use-a-local-provider-on-the-session-bus.md) | `SpeechRecognition` may use a local on-device provider on the session bus (`org.atollos.Speech.Recognizer`) when it covers the language; amends ADR 0127 decision 3; `processLocally` stays true | Accepted |
| [0158](0158-gjsify-peer-moves-blobs-between-devices.md) | `@gjsify/peer` moves blobs between devices: `sendBlob` / `onBlobOffer` / `onBlobDone` on the channel, 256 KiB chunks, SHA-256, caps, the receiver decides | Accepted |
| [0159](0159-a-main-loop-stall-is-measured-where-it-happens.md) | A main-loop stall is measured where it happens, and an app's responsiveness budget is a test | Accepted |
| [0160](0160-the-npm-installer-is-a-library.md) | The npm installer is a library, and an app's prefix is resolved as a whole | Accepted |
| [0161](0161-intel-macos-is-no-longer-a-target.md) | Intel macOS (`darwin-x64`) is no longer a target: Apple silicon keeps every leg, Intel stays on 0.64.75, and a removed native part fails by name | Accepted |
| [0162](0162-async-context-rides-on-the-await-protocol.md) | `AsyncLocalStorage` follows `await` through the read of `promise.constructor`, and the build makes every awaited operand a native promise | Accepted |

Source review: [docs/reports/2026-07-01-architecture-review.md](../reports/2026-07-01-architecture-review.md)
(condensed findings + prioritized backlog).
