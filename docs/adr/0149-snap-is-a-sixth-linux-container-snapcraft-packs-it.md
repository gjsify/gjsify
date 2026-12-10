# 149. A sixth Linux container: `snap`, packed by the host's `snapcraft`

- Status: **Proposed** (2026-11-20)
- Date: 2026-11-20
- Deciders: Pascal Garber
- Related: [ADR 0024](0024-ship-installable-artifacts.md) (the formats; § A6 the filesystem-writer
  refusal, § A24 the AppImage's host-tool rule), [ADR 0142](0142-a-fifth-linux-container-the-tarball.md)
  (the `gschemas.compiled` precedent), [ADR 0124](0124-ship-writes-a-release-record-per-artifact.md),
  [ADR 0148](0148-webext-submit-reaches-amo-and-the-store-api-survey.md) (the store-helper command
  group); `packages/infra/cli/src/utils/ship/{formats,flatpak,appimage}.ts`

## Context

`gjsify ship` on Linux has five containers over one payload: `deb`, `rpm`, `flatpak`, `appimage` and
the `linux-tar` pair. The Snap Store is the one Linux store with a large GNOME audience that none of
them reaches. A GJS app maps onto Snap cleanly, because the `gnome-core26` platform snap (measured
from the published revision, 2026-11-20) already carries `gjs` 1.88, GTK 4, libadwaita, libsoup 3 and
the typelibs, exactly as `org.gnome.Platform` does for a Flatpak. Nothing has to be bundled.

What the platform snap does NOT carry is the launcher glue. `desktop-launch` (fonts, XDG dirs,
`GSETTINGS`, the GPU wrapper) is copied into the app snap by `snapcraft`'s `gnome` extension at build
time from `snapcraft`'s own tree. It is GPL-3 code in a moving upstream, and the extension rewrites
plugs, layouts and environment per base (`core22`, `core24`, `core26`).

## Decision

One row in `FORMATS`, `layoutOs: 'linux'`, `prefix: '/usr'` (the AppImage layout: the staged launcher
computes its own prefix), `host.finishOn: ['linux']`, not in the default set.

**The packer generates a `snap/snapcraft.yaml` and runs the host's `snapcraft pack`.** It is the
Flatpak shape (a manifest handed to `flatpak-builder`), not the `.deb` shape (a container written
in-tree):

- `base: core26`, `confinement: strict`, `extensions: [gnome]`, one part with `plugin: dump` over the
  staged payload (`organize` to `usr/`), `apps.<binary>.command: usr/bin/<binary>`, `desktop:` and
  `common-id: <appId>` from the staged `.desktop` and metainfo. Name, version, summary and description
  come from the same package manifest the `.deb` reads.
- A top-level `slots.dbus-app-id` (`interface: dbus`, `bus: session`, `name: <appId>`) that the app
  lists in its own `slots:`. A GApplication owns its id on the session bus, and without the slot
  AppArmor denies `dbus_bind` and the app aborts at start with "not allowed to own the service"
  (measured on Ubuntu 24.04 with a core26 snap). The `gnome` extension does not declare it. The
  store may review a `dbus` slot by hand when the snap is first published.
- `gjsify.ship.snap` carries only what differs per app: `base`, `grade`, `confinement`, extra `plugs`,
  `name` (the store name, when it is not the binary name). `strict` plus the extension's plugs is the
  default, and an app that needs more says so by name (`home`, `removable-media`), the way
  `finishArgs` works for Flatpak.
- Like `linux-tar-flatpak`, the pack compiles `gschemas.compiled` into the payload when the extension
  does not (to be measured, see below).
- The `snapcraft` binary is required on PATH. The install hint names `snap install snapcraft
  --classic`. `--destructive-mode` is used when `GJSIFY_SNAP_DESTRUCTIVE=1`, otherwise snapcraft
  builds in LXD. The stage-only flow (`ship --stage`, then `--from-stage` elsewhere) lets a Fedora
  workstation assemble and an Ubuntu CI job finish.
- Artifact: `<binary>_<version>_<arch>.snap` plus the usual release record.

**Store helpers** go in a `gjsify snap` command group, modelled on `gjsify webext` (ADR 0148), in a
second step: `snap register <name>`, `snap upload <file.snap> [--release <channel>[,<channel>]]`
(credentials from `SNAPCRAFT_STORE_CREDENTIALS`, never from a file in the tree) and `snap status
<name>`. They wrap `snapcraft`; they add the refusal messages, not a second client.

*Step 2 done (2026-11-20):* the group is implemented in `commands/snap/` and `utils/snap/store.ts`.
The name is a required argument (webext resolves none from `gjsify.ship` either); the file, channels
and the presence of the credential are checked before `snapcraft` starts; the credential is only
inherited by the child, never read. The release-record lookup is not built.

## Rejected

- **Writing `snap.yaml` and the squashfs ourselves** (`mksquashfs`, no `snapcraft`). It would need a
  port of `desktop-launch` and the GPU wrapper, which is a GPL-3 copy tracking an upstream that changes
  per base, and it makes gjsify a squashfs-writer, which ADR 0024 § A6 rejects by name.
- **Bundling GTK/GJS in the snap** (a self-contained `core26` snap). No relocatable Linux closure exists
  (ADR 0024 § A24); the platform snap is the closure.
- **`classic` confinement as the default.** It needs a store review per snap and removes the point of
  the format. An app may declare it; gjsify does not choose it.
- **Vendoring or downloading `snapcraft`.** Same lines as `appimagetool`: not ours to license and
  audit, and a pack step must not fetch.

## Consequences

- Verification needs `snapcraft`, which this tree's Fedora workstation does not have. The e2e
  (`tests/e2e/ship-snap`) skips when it is absent, the way `ship-appimage` does; the unit tests cover
  the manifest generator without it, and the CI job that really packs runs on an Ubuntu runner.
- Open measurements, to be recorded in the packer header when taken: whether `gschemas.compiled` is
  needed in the payload; the strict-confinement plugs a typical gjsify app needs; arm64.
- **Measured 2026-11-21** (`ship-pack-snap`, run 44885398599, Ubuntu 26.04, snapcraft 9.2.1, fixture
  `tests/e2e/ship-snap/fixtures/snap-app`): `snapcraft pack --destructive-mode` packs the stage;
  `meta/snap.yaml` says `base: core26`, `confinement: strict`. `snap install --dangerous` works.
  Every plug the `gnome` extension declares auto-connects (content `gnome-core26`, `gpu-2604`,
  the three theme contents, `desktop`, `desktop-legacy`, `opengl`, `wayland`, `x11`); the platform
  snaps `gnome-core26` and `mesa-2604` arrive with it. The launcher reaches the platform's `gjs`,
  but the first `gi://Gtk` threw: `GjsPrivate-1.0.typelib` lives in
  `usr/lib/<triplet>/gjs/girepository-1.0`, and the extension's `desktop-launch` prepends only
  `usr/lib/gjs/girepository-1.0`. The packer now sets that directory as the app's
  `GI_TYPELIB_PATH` (snap.ts, `GJS_PRIVATE_TYPELIB_DIR`); the CI readback asserts the expanded path.
  With it (run 44892880591) the snap starts `gjs` 1.90.0 (`system.version` 19000) with GTK 4.24.0
  and GLib 2.90 from the platform, and stops only at "Failed to open display". Under Xvfb through
  the `x11` plug (run 44898254712, Ubuntu 26.04.1) the window is presented and the app exits 0;
  the only noise is the runner's missing session bus (`dbus-launch` not found) and DRI3 falling
  back to software rendering, neither of which a desktop session has.
- **Implemented 2026-11-22:** extra `plugs` (`gjsify.ship.snap.plugs`) land on the app, where
  snapcraft merges them with the extension's; the stage manifest carries them as `snapPlugs`, only
  when declared. The other per-app keys (`base`, `grade`, `confinement`, `name`) wait for an app
  that needs them. First consumer: Beifahrer, whose bridge listens on loopback (`network-bind`).
- The vocabulary check, the conformance rules (`TARGETS`) and `docs/ship-formats.md` learn the new
  id in the same change.
