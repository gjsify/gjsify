# `gjsify ship` formats — how one is declared, and what Flatpak measured

Reference for [`packages/infra/cli/AGENTS.md`](../packages/infra/cli/AGENTS.md) § `gjsify ship`.
The decisions are [ADR 0024](adr/0024-ship-installable-artifacts.md); this file is the detail
behind them, kept out of an agent context file that is loaded on every turn.

## A format is a descriptor row

`utils/ship/formats.ts` holds `FORMATS: Record<FormatId, FormatDescriptor>`, and everything that
differs between formats outside the archive container is a field on it: the install `prefix`, where
the licence goes and in what shape, the architecture spelling, the artifact filename, the
dependency key, and the host requirement. ADR 0024 § 2 predicted "the whole difference between a
Flatpak and an `.rpm` is a four-line prefix map". Measured: `prefix: '/app'`, an arch table with no
`noarch` in it, and one filename.

Three consumers are bound to the vocabulary by the compiler — `FORMATS` is a total record, the
packer dispatch in `ship.ts` is a `switch` with a `never` guard, and `FORMAT_IDS` is read back off
the table. One cannot be: `manifest-conformance`'s `TARGETS`, which lives in a different package
that must not import the CLI (the rule is `portable` on purpose). `scripts/check-ship-format-vocabulary.mjs`
compares the two textually, and its header records why a stale `TARGETS` matters in the direction
that is easy to miss: `auditShip` REFUSES an unknown target, so the failure is `gjsify audit`
rejecting the first CORRECT declaration of a newly supported format, in someone else's tree.

## Host-boundness is data (ADR 0024 § A3)

`FormatDescriptor.host` is a `HostRequirement` with three fields, and they are three because the
measurements split three ways:

| field | what it answers | why not derived |
|---|---|---|
| `finishOn` | which OSes can pack this | not the LAYOUT — a `<App>.app` tree assembles anywhere while the `.dmg` around it needs macOS |
| `requiredTools` | what the packer EXECS | not implied by `finishOn` — `.deb` and `.rpm` are written by this tree and exec nothing at all |
| `installHint` | how to install those tools | the refusal is one generic function; hardcoded there the hint said `dnf install flatpak flatpak-builder` for every format that will ever need a tool |
| `oracle` | who reads the artifact back, and where | derivable from neither; a format built by the platform's own tool forfeits independence unless a reader from another implementation family exists |

`oracle.selfReading: true` is the honest confession that a format has no independent discriminator
yet. ADR 0024 § A3 calls it legal to declare and illegal to release; `utils/ship/flatpak.spec.ts`
is what turns that sentence into a red test, so flipping the field is a decision somebody makes
rather than a value nobody reads.

`deb` and `rpm` are `finishOn: 'any'` with `requiredTools: []` — this tree writes both formats, and
that is exactly what made `rpm` available as an independent oracle and caught the dpkg-`$1`
convention in the very first artifact (§ Implementation status). `flatpak` is
`finishOn: ['linux']`, `requiredTools: ['flatpak-builder', 'flatpak']`.

`macos-app` and `macos-app-zip` (#1354 M2a) are the pair that shows the three fields really are
three. Both are `finishOn: 'any'` — a `<App>.app` tree and a zip around it are file copying, and a
Linux workstation does all of it — and both nonetheless declare
`requiredTools: ['glib-compile-schemas']`, because a layout with no install step has to compile
`gschemas.compiled` while the tree is being assembled or the bundle aborts at its first
`Gio.Settings.new()`. That is a tool requirement without host-boundness, which is the case
`assertToolsInstalled` is separate from `assertHostCanFinish` for. `glib-compile-schemas` is GLib's
own and runs on all three OSes, so declaring it does not make the format host-bound.

`macos-app-dmg` (#1354 M4) is the FIRST row that is host-bound by its container rather than by its
application. Flatpak is `finishOn: ['linux']` because flatpak runs on Linux — the format is bound
the way the app is. A `.dmg` is a UDIF image over a real HFS+/APFS volume, no HFS+/APFS writer
exists anywhere in this tree, and `hdiutil` is macOS-only — while the `<App>.app` it wraps
assembles anywhere. So `assertHostCanFinish` refuses it off darwin and names the two-phase route,
and that route is the whole point of § A2 rather than a consolation.

Two things about the row read as inconsistencies and are not:

- **`requiredTools: ['hdiutil']` and NOT `glib-compile-schemas`**, which its two siblings declare.
  The compiler is an ASSEMBLY tool — `utils/ship/schemas.ts` runs it while the tree is staged —
  and `assertToolsInstalled` fires on the PACK path. This is the first row whose pack phase is
  separated from its assembly by a host boundary, so declaring it would refuse a `--from-stage`
  pack on a Mac with no GLib: a pack that works, because `gschemas.compiled` is already in the
  stage that arrived. The assembly-time absence is still caught, by `compileSchemasForStage`'s own
  `ENOENT` refusal, on the host that can act on it.
- **The `installHint` names no package.** `hdiutil` ships with macOS and exists nowhere else, and
  `assertHostCanFinish` has already refused every non-darwin host by the time the tool check can
  fire — so the only reader of that hint is somebody on a Mac whose `/usr/bin` is broken, and a
  hint sending them to `brew` would be worse than none.

`windows-dir` and `windows-dir-zip` (#1354 M3) are the `macos-app`/`macos-app-zip` pair one OS
over and carry the same `requiredTools` for the same reason. The one row-level difference is the ARTIFACT: a `<App>.app`
carries its own directory in the stage (`Layout.root`), because it is dragged to `/Applications` as
one object, while a Windows program directory does not — an installer chooses
`C:\Program Files\<Publisher>\<App>` and lays the stage's CONTENTS into it. So `windows-dir` writes
the payload with no rebase, and `windows-dir-zip` SYNTHESISES the top level the `.app` zip inherits.
Without that synthesis the archive expands into whatever directory the user was in, scattering
`app\`, `share\` and a loose `.cmd` across it — and every entry would be individually correct, so
no listing of names reads as wrong.

### `appimage`: the row with no distro to name, and a tool that edits the tree

`appimage` (ADR 0024 § A24-§ A27) is `finishOn: ['linux']` for flatpak's reason and not the
`.dmg`'s — the container is an ELF runtime for Linux, so the format is bound the way the
application is — and `requiredTools: ['appimagetool', 'glib-compile-schemas']`. It is the first row
whose `installHint` cannot name a package: neither Fedora nor Debian ships `appimagetool`, so the
hint names the GitHub release and the `--stage` route for a CI image that will not grow a
hand-installed binary. Writing the format ourselves stays refused by § A6's rule (a squashfs writer
is a project, not a target) and vendoring the binary by licence (GPL-3.0 into an MIT tree,
ADR 0023's argument).

**The schema compiler is the second tool, and it is on the PACK path — the only row where it is.**
An AppImage takes the Linux layout and has no install step, which is the entire point of the
format. Those two facts were never both true before, so the compile was written as "every layout
but Linux" (`commands/ship.ts`) and the AppImage inherited a skip meant for a `.deb`'s postinst.
Learn6502 0.8.0's first CI-built AppImage shipped `eu.jumplink.Learn6502.gschema.xml` with no
`gschemas.compiled` beside it and died on its first line with `GSettings schema … not found`.

The compile cannot move up into the stage: one Linux stage serves `deb`, `rpm` and `appimage`, and
for the first two `share/glib-2.0/schemas` is the SYSTEM directory — a cache staged there is this
app's ~700 bytes installed over every other package's schemas, and taken away again by `rpm -e`. So
`compileSchemasForPayload` runs on the AppImage's own pack path, from the PAYLOAD (which is what
keeps `--from-stage` working), and `appDirPayload` REFUSES to assemble an AppDir that stages schema
sources without one.

**Only one of the four install-time refreshes matters here, and that is measured.**
`cacheRefreshCommands` names four; an AppImage runs none. `glib-compile-schemas` ABORTS the
application — GSettings has no fallback for a source-only schema directory. `gtk-update-icon-cache`
does not: measured against the rebuilt 0.8.0 image (GTK 4, glib 2.88.3), with the mounted
`usr/share` on `XDG_DATA_DIRS` and no `icon-theme.cache` anywhere,
`Gtk.IconTheme.has_icon('eu.jumplink.Learn6502')` is `true` — and `false` for a name that is not
there, so the probe discriminates. `update-desktop-database` and `update-mime-database` write into a
SYSTEM database an install owns; an AppImage is not installed, and what a desktop reads is the entry
at the AppDir root. `share/locale` needs no step on any layout.

**The oracle must not be the artifact.** `--appimage-offset` and `--appimage-extract` are the
embedded runtime answering questions about the file it is embedded in — `selfReading` with extra
steps. `.github/ship-oracle/verify-appimage.py` derives the filesystem offset from the ELF
section-header table (`e_shoff + e_shnum * e_shentsize`, checked against `--appimage-offset` on a
real artifact: 944 632 both ways) and lists the tree with `unsquashfs`. That chain is what catches
the failure this format has and the `.deb` does not: an executable ELF of plausible size with
nothing behind it, which mounts an empty directory at exit 0.

**Three measurements about appimagetool 1.9.1, one of which was a defect.** It FETCHES its runtime
from `type2-runtime`'s rolling `continuous` tag rather than embedding one — the host's own
architecture included, with no cache — so the ~940 KB of ELF a user executes was pinned by nothing
here until the runtime was pinned beside the tool (ADR 0024 § A26.1). With a pinned
`runtime-<arch>` the pack is offline and byte-reproducible; without one it is announced as neither.
It cannot guess the architecture of a JavaScript payload, so
`ARCH` is required in the environment rather than optional. And it CREATES `.DirIcon` when the
AppDir has none — a symlink, with the wall clock, after the packer has stamped every path, which
also moves the AppDir root's mtime. mksquashfs stores both, so two packs of one build differed in
sha256 with every listing, mode, size and content byte identical; four packs over the SAME AppDir
were byte-identical, which is what separated "nondeterministic tool" from "the tool edits the
tree". `appDirPayload` writes `.DirIcon` itself now.

**`APPIMAGE_EXTRACT_AND_RUN=1` is set unconditionally on the child, and TWO container failures
were measured on `fedora:44` rather than guessed.** appimagetool is itself an AppImage and mounts
itself through libfuse to start, so without that variable it exits **127** pointing at the
AppImageKit FUSE wiki; a native build ignores the variable, so there is no host for which setting
it is wrong and no flag a CI author has to discover. The second failure is the one a minimal image
really hits: without `file(1)` it exits **1** with *"file command is missing but required"*, EVEN
with `ARCH` set — which is why `.docker/ci-fedora.Dockerfile` installs `file` beside
`squashfs-tools` and the pinned `appimagetool`. `buildAppImage`'s failure message names both, plus
the third thing an exit after "Embedding ELF" can be: a full work directory.

The artifact mounts itself the same way at RUN time, which nothing here can remove — measured in
the same container, a bare run fails and `--appimage-extract-and-run` works. So
`tests/e2e/ship-appimage` asserts the extract path on every host and the mount path only where
`/dev/fuse` exists.

**And `depends: null` here means there is no FIELD, not that there is nothing to say.** An
AppImage has nowhere to write `Depends: gir1.2-gtk-4.0`, so `appImageHostRequirements` derives the
same set through the same `hostProvidedNamespaces` the `.deb` uses, `ship` prints it on every pack,
and `AppRun` checks the interpreter half at launch. Two artifacts from one payload cannot disagree
about what the host provides, and the version this one prints is distro-neutral because there is no
distribution to name package names in.

### `snap`: the Flatpak shape on a `.deb` payload (ADR 0149)

`snap` is the sixth Linux container and opt-in like `appimage`: `finishOn: ['linux']`,
`prefix: '/usr'`, `depends: null`, `interpreters: ['gjs']`. The packer writes the INPUT of a build
tool — `snap/snapcraft.yaml` (base `core26`, strict confinement, `extensions: [gnome]`, one `dump`
part over the staged payload) — and the host's `snapcraft pack` writes the container. Nothing is
bundled: the `gnome-core26` platform snap carries `gjs`, GTK 4, libadwaita and the typelibs, as
`org.gnome.Platform` does for a Flatpak. Writing the squashfs ourselves is rejected by ADR 0024
§ A6. `GJSIFY_SNAP_DESTRUCTIVE=1` builds on the host instead of in LXD. The app's
`GI_TYPELIB_PATH` adds the platform's `usr/lib/<triplet>/gjs/girepository-1.0`, which the
extension's launcher leaves out and without which no GJS override of Gio or Gtk loads. A capability
beyond the extension's plugs is named in `gjsify.ship.snap.plugs` (`network-bind` for a loopback
server), the way `finishArgs` names it for a Flatpak. Measured
in CI (`ship-pack-snap`, Ubuntu 26.04): the pack, the strict readback, the install and the
auto-connection of every plug the extension declares, and a window presented under Xvfb. Not yet
measured, and listed as such in the ADR: whether `gschemas.compiled` is needed in the payload,
arm64, and a launch in a real desktop session.
`tests/e2e/ship-snap` asserts the structure everywhere and the real build only where `snapcraft`
is installed.

The store half is `gjsify snap register <name>`, `gjsify snap upload <file.snap> [--release
<channel>[,<channel>]]` and `gjsify snap status <name>`, thin wrappers over the same `snapcraft`.
`upload` authenticates through `$SNAPCRAFT_STORE_CREDENTIALS` only (create it with `snapcraft
export-login`); gjsify checks it is set, never reads, logs or prints it. The name is always passed
explicitly — `gjsify webext submit` takes no name default from `gjsify.ship` either.

### An artifact name must identify its format on its own

`fileName` is a row's field, and the two zip rows are why it is worth a rule rather than a
convention. `windows-dir-zip` was written to `macos-app-zip`'s pattern —
`<binary>-<version>-<release>.<arch>.zip`, the second row copied from the first — and what kept the
two apart in one `ship/out/` was a coincidence between two unrelated arch tables: `MACOS_ARCH` maps
`x64` to `x86_64`, `WINDOWS_ARCH` maps it to `x64`. That is not a separation, it is a gap: until
`@gjsify/gtk-runtime-win32-arm64` existed ([#1117](https://github.com/gjsify/gjsify/issues/1117)),
`WINDOWS_ARCH` had a single row and the collision was latent — the day a Windows/arm64 row landed,
both formats would have written `…-1.arm64.zip` to the same directory and the second would have
overwritten the first at exit 0. It was already costing something before that: a lone
`My App-0.7.0-1.arm64.zip` on a GitHub release page beside a Windows zip does not say which operating
system it is for, and the name is the only thing a user has to choose by.

So every zip row carries its OS (`macos`, `windows`), and the spelling is the USER's rather than
`process.platform`'s — the same call `MACOS_ARCH` makes when it labels an artifact `x86_64` instead
of `x64`. `.deb`, `.rpm`, `.flatpak`, `.dmg` and `.msi` each name one platform by extension and need
no token; `.zip` names none and is the only container this table puts on more than one OS.

The rule is held by a test over the WHOLE table rather than by these two rows
(`flatpak.spec.ts` § *format descriptors*): every row is asked for its filename with the SAME arch
label, and the set must be unique. Holding the label fixed is the point — it measures whether a row
is distinguishable BY ITSELF or only by an arch table that may grow a value tomorrow, and it was what
made the latent Windows/arm64 collision observable long before the blocker lifted. A row added by
copying its neighbour reds there.

`windows-dir` had exactly one `archName` value for the same reason: `wingtk/gvsbuild` hardcodes
`self.platform = "x64"` and publishes no arm64 GTK, so until `@gjsify/gtk-runtime-win32-arm64` and
`@gjsify/node-runtime-win32-arm64` existed there was nothing for `windows-dir` to stage on arm64
([#1117](https://github.com/gjsify/gjsify/issues/1117)). The prefix itself stopped being the
obstacle with ADR 0089, which builds it from our `gjsify/gvsbuild` fork in CI rather than downloading
it; the two runtime packages are what closed the rest. `Layout.arches` now allows `['x64', 'arm64']`;
`--stage` warns rather than refuses on a foreign arch, because assembling a foreign-arch layout is
what `tests/e2e/ship-layout` does on purpose — it proves the layout MAP over one payload, and that
payload's native file has an architecture.

Their oracles are `python3` and `zipinfo`, and each was chosen against a plausible alternative that
measures nothing — the reason this field is a required one rather than prose:

| format | the reader that looks right | what it actually does | the reader used |
|---|---|---|---|
| `macos-app` | `plutil -lint` | macOS-only, absent here and in the CI image | CPython `plistlib` |
| `macos-app` | `plistutil -i` | accepts a `<dict>` whose `<key>` has no value and prints `<dict/>` at **exit 0** | " |
| `macos-app` | `xmllint --noout --valid --nonet` | **exit 4 on a CORRECT plist** — the DTD is a remote URL, so it is a constant, not a reader | " |
| `macos-app-zip` | `unzip -Z1` | prints names only; blind to a launcher extracted 0644, which is the only failure this format has | `zipinfo -l` |
| `windows-dir` | `file(1)` | not baked into the CI image, and a job using a tool the image never carries trips `scripts/check-ci-image-packages.mjs` | CPython `struct` + `cmd.exe` |
| `windows-dir` | our own `binary.mjs` | it is the reader under test — a PE read by the same family that staged it is not an oracle | " |
| `windows-dir-zip` | `unzip -Z1` | as above; and here it is also blind to the archive's own failure, entries written at the ROOT | `zipinfo -l` |
| `appimage` | `--appimage-offset` | the artifact's own embedded runtime answering where its filesystem starts — § A3's `selfReading`, with extra steps | CPython `struct` over the ELF section headers + `unsquashfs` |
| `appimage` | `--appimage-extract` | the same runtime unpacking what it was concatenated onto — it reproduces names, modes and mtimes faithfully (measured), which is exactly why it is not a second opinion about them | " |
| `linux-tar` / `linux-tar-flatpak` | `parseTar` (unit suite) | our own reader of our own writer | GNU `tar -tzf` / `-tvzf` in `tests/e2e/ship-linux-tar` |
| `macos-app-dmg` | `hdiutil verify` / `hdiutil imageinfo` | hdiutil reading what hdiutil wrote — ADR 0024 § A3 names this format as the case the field exists for | `7z l` + `7z t` + `dmg2img` + `fsck.hfsplus -f -n`, on **Linux** |
| `macos-app-dmg` | `7z l` alone | it decodes only what its nested HFS listing needs — measured blind to a byte flipped at offset 16000 of a real image, which `7z t` and `dmg2img` both refuse | " |
| `macos-app-dmg` | `dmg2img in.dmg out.img` | writes the whole GPT-partitioned DISK (measured: eight partitions), so the HFS+ volume header is not at offset 1024 and `fsck.hfsplus` exits 8 on a correct image | `dmg2img -l` to find the `Apple_HFS` partition, then `dmg2img -p <n>` |

`bsdtar` was the other zip candidate and is absent here and in the CI image; adding it would trip
`scripts/check-ci-image-packages.mjs`. `zipinfo` ships in the `unzip` package that is already
baked.

**No single reader in the `.dmg` chain covers everything, and roughly a quarter of the file is
covered by none of them.** One byte flipped at each offset of the real 31715-byte artifact (data
fork 0-22939, XML plist 22939-31203, koly trailer 31203-31715), exit codes:

| offset | `7z l` | `7z t` | `dmg2img -p 4` |
|---|---|---|---|
| 0 · 256 · 512 · 1024 · 2048 · 4096 | 0 | 0 | 0 |
| 8192 · 12288 · 15000 | 2 | 2 | 1 |
| 16000 · 20000 | **0** | 2 | 1 |
| 24000 | 2 | 2 | **0** |
| 28000 · 31000 | 0 | 0 | 0 |

The leading kilobytes are the `Zero0`/`Zero2` runs of the GPT header and table partitions, which
store nothing and checksum nothing; the trailing ones are plist and trailer padding. That is why
`verify-dmg.py --mutate payload` reads `dataForkOffset`/`dataForkLength` out of the koly trailer and
flips the fork's MIDDLE — its first version used the constant 512, landed in padding, and reported
"the readers are not doing their job" about a chain that was working.

The `.dmg` chain is the one set of readers that is NOT in the CI image, and deliberately so.
`build-ci-image.yml` publishes `ghcr.io/gjsify/ci-fedora` only on a push to `main`, so a PR that
adds a package to the image AND a test hard-requiring it can never go green. The reader leg is
therefore a bare `ubuntu-latest` job with no `container:` — the shape `ship-pack-linux` already
has — and the three tools arrive by `apt-get install -y 7zip dmg2img hfsprogs`. Measured on
`ubuntu:24.04`: 7zip `23.01+dfsg-11` (whose `7z i` lists `Dmg`, `HFS` and `APFS`), dmg2img
`1.6.7-1build4`, hfsprogs `540.1.linux3-5build3` providing `/usr/sbin/fsck.hfsplus`. Note that
`scripts/check-ci-image-packages.mjs` would not have caught the alternative: its
"does a job use a tool the image lacks" question covers `NODE_TOOLS` only, and it skips a job with
no `container:` outright.

**A measurement taken on a stand-in is a measurement about the stand-in.** The first cut of this
section said the `.dmg` chain was blind to POSIX modes, because `7z l -slt` reports
`Mode = 0---------` on an empty `mkfs.hfsplus` volume. That did not survive a real artifact: on the
`hdiutil` image the same reader printed `Mode = -rwxr-xr-x` for `Contents/MacOS/<binary>` and
`-rw-r--r--` for the other seven (run 33283043393). So the oracle compares modes against the
sidecar's `staged[].mode` too — which matters more here than anywhere else, since the artifact
upload flattens every staged file to 0644 and the sidecar is the only surviving record. Kept as the
record rather than deleted, because the wrong claim was the kind that removes an assertion: a doc
saying "this cannot be checked" is how a checkable thing stops being checked.

### `msi`: the row where `requiredTools` stopped being one list (#1354 M5)

`msi` is the third format over the windows layout and the first one this tree does not write. It
renders an authored `.wxs` (`utils/ship/msi.ts`) and hands it to a compiler, which is exactly the
independence the hand-written `.deb`/`.rpm` writers bought and this format cannot. ADR 0024 § A6
records the shape that buys it back instead: **one document, two compilers, and each one's output
read by the other's family.**

| | Linux | Windows |
|---|---|---|
| compiler | `wixl` (`msitools`) | WiX Toolset v3.14 (`candle.exe` + `light.exe`) |
| what reads its output | `msiexec` on the `windows-msi-install` leg — it INSTALLS the file and the leg then RUNS the installed launcher and REMOVES it | `msiinfo` on the `windows-msi-crossread` leg, over the file WiX built |

So `finishOn: ['linux', 'win32']` — and that is not § A5's either/or ("`'any'` if we write it and
`['win32']` if WiX does") but the third option, which is what makes both legs possible. `darwin` is
absent deliberately: Homebrew packages `msitools`, but nothing in this repository has ever run it
there, and a row claiming a host no leg exercises fails at pack time on somebody's Mac.

WiX **v3** and not v4/v5, and it is forced: `wixl` implements a subset of the 2006 schema
(`http://schemas.microsoft.com/wix/2006/wi`) while WiX v4 moved to
`http://wixtoolset.org/schemas/v4/wxs` with renamed elements. One document cannot be in two
namespaces. v3.14.1.8722 is what `windows-latest` ships.

**`requiredTools` became a union for this row and this row only.** Five of the eight formats exec
one tool or none, so a per-OS map everywhere would make five rows say three times over what one row
says once; but a flat list here is wrong in both directions — the union of both backends demands
`wixl` of a Windows host that will never run it, and either half alone claims the other OS needs
nothing. `requiredToolsOn(tools, host)` is the one resolver and `assertToolsInstalled` takes the
host it resolves for, so both branches are testable from either OS.

```ts
requiredTools: {
    linux: [SCHEMA_COMPILER, 'wixl'],
    win32: [SCHEMA_COMPILER, 'candle.exe', 'light.exe'],
},
```

`candle.exe`/`light.exe` carry their extension because `isOnPath` does `existsSync(join(dir, cmd))`
and appends nothing: on Windows the bare word `candle` is not a file, so a row spelling it that way
would refuse a host that has WiX installed.

**What the installer does, and the one thing it does not.** It lays the program directory under
`%ProgramFiles%\<App>` (overridable with `msiexec INSTALLDIR=…`, which is how the CI leg installs
into a prefix it owns), writes one advertised Start-Menu shortcut aimed at the same `.exe` the zip's
user double-clicks, and removes all three on `msiexec /x`. There is deliberately no publisher level:
the installed tree is then byte-for-byte the tree `windows-dir-zip` expands to, which is what lets
the two artifacts be compared against each other at all.

**The console-window gap is closed, and the `.msi` is one half of it** (ADR 0040). `node.exe` is a
CONSOLE-subsystem image, the Node release ships no `nodew.exe`, and `cmd.exe` is a console image
too — so a shortcut to the `.cmd` used to pop a console behind the GUI exactly as a double-click
did. The windows LAYOUT now stages a GUI-subsystem launcher of its own beside the batch one
(`utils/ship/pe-launcher.ts`), and this shortcut points at that. Still no CI leg can observe the
difference: every Windows leg starts the app from a shell and already has a console. It was measured
by hand on `win11-gjsify` in session 1 — the `.cmd` adds two visible console-host windows, the
`.exe` adds none, and both exit with the app's own status.

**Five things were measured against `msitools 0.106.58-1.fc44` before the renderer was written**,
each with a plausible wrong answer: `wixl -a x64` sets `msidbComponentAttributes64bit` (256) by
itself so no row needs `Win64="yes"`; an absolute `Source=` resolves (and the renderer writes
RELATIVE ones anyway, because the same document is compiled on a second machine); an explicit
`Product/@Id` GUID is honoured, so the artifact is deterministic where `Id="*"` would reroll the
`ProductCode` every build; a `<Shortcut Advertise="yes">` nested inside `<File>` compiles, which
keeps the shortcut in the launcher's own per-machine component instead of a second one with an HKCU
key path; and `Property/@Secure` is accepted and IGNORED by wixl, so the renderer emits none rather
than diverge between backends for nothing.

**The GUIDs are derived, not random.** `UpgradeCode` = UUIDv5 over the app id alone, so it is the
same for every version — that is what `MajorUpgrade` compares, and one that moved would leave every
old version installed beside the new one. `ProductCode` = UUIDv5 over app id + version + release +
arch, because Windows Installer refuses a second package carrying a code it already has, so one that
did not move would make an upgrade a no-op. Component GUIDs are UUIDv5 over the app id and the
file's path.

**A prerelease version is REFUSED rather than truncated.** `normaliseVersion` produces `1.2.0~rc.1`
for dpkg and rpm; MSI's `ProductVersion` is `major.minor.build` and has no spelling for it. Dropping
the suffix would make `1.2.0~rc.1` and `1.2.0` the same version — indistinguishable to
`MajorUpgrade`, so installing the release over the candidate leaves both on the machine.

**A hand-written MSI stays rejected** (§ A6), and the reason is specific rather than effort: the
three constraints that forced the hand-written `.deb`/`.rpm` writers — must run under GJS, must run
offline, the CI image is Fedora — have no subject here, because § 4 records there is no GJS host on
Windows at all. **MSIX stays rejected** until a certificate exists: an unsigned one cannot be
installed, and a self-signed cert in `TrustedPeople` buys a green leg that proves the leg trusts
itself.

Both gates (`assertHostCanFinish`, `assertToolsInstalled`) run BEFORE the project's `build` script,
because discovering an absent `flatpak-builder` afterwards costs the whole build. They are two
messages on purpose: the wrong OS needs another machine, a missing tool needs a package. Both are
skipped under `--stage`, which is precisely the phase that needs neither — the asymmetry is the
point of the two-phase split.

Two consequences of a host-bound format existing at all:

- **`defaultFormatIds(os)` is a second derivation from the same table.** `FORMAT_IDS` used to be
  both "every format that exists" and "every format built by default", which was one list only
  while every format was `'any'`. Putting `flatpak` in `FORMAT_IDS` alone would have made a bare
  `gjsify ship` demand `flatpak-builder` of every project that ever packaged a `.deb` — including
  `release-cut.yml`, which packs `@gjsify/cli` itself on a bare `ubuntu-latest` runner. It gained a
  SECOND criterion — `layoutOs` — when the layout axis landed; see below.
- **`packOne`'s dispatch branches WRITE the artifact** instead of returning bytes. Returning bytes
  is the right shape only while every packer is a byte writer: a Flatpak's bytes exist as a file
  before this process could hold them, and reading a bundle back into memory to hand it to one
  `writeFileSync` would be a copy for the sake of a signature.

### Signing is NOT a `HostRequirement` field (ADR 0024 § A14)

**Unlike everything else on this page, this section is a DECISION and not a description.** Nothing
in the CLI signs anything yet: `grep -rniE 'codesign|notariz' packages/infra/cli/src` returns 2
hits, both comments in `utils/ship/layout.ts` and its spec, and neither `--sign` nor
`gjsify.ship.sign` exists. It is written down here because the shape of the descriptor is decided
by it — a field not added is as much a design as a field added, and the reason has to survive until
#1354 M6 implements it.

ADR 0024 § A1 phrased the rule as *"a container is produced where its format's tool lives, and a
signature where its credentials live — a format declares which of the three it needs"*. Measured,
a format declares TWO of the three, and the third should not join them:

| question | who answers it | scope | today |
|---|---|---|---|
| can this host run the packer's tools? | `finishOn` + `requiredTools` | per FORMAT | implemented |
| does this run hold an identity to sign with? | `--sign <identity>`, defaulting to `gjsify.ship.sign.<os>.identity` | per RUN | decided, not built |

Same shape as the two existing gates being two messages: the wrong OS needs another machine, a
missing tool needs a package — and a missing identity will need neither, because **no identity is
not an error**: it will skip, say so on stderr, and exit 0 (ADR 0024 § A13). `gjsify ship` will
never receive a certificate at all — it will exec `codesign` with a NAME, and the private key stays
on the signing host (ADR 0024 § A12 records what is measured about that and what is Apple's
documented behaviour). That is what lets an external developer ship under their own Developer ID
with no fork and no fixture.

## `linux-tar` and `linux-tar-flatpak`: a download, and an `extra-data` source (ADR 0142)

Two rows, both `layoutOs: 'linux'` and `finishOn: ['linux']`, so `defaultFormatIds('linux')` stays
exactly `['deb', 'rpm']` (`'any'` would add them to every bare `gjsify ship`). The archive is
`<binary>-<version>-linux-<arch>[-flatpak].tar.gz` with one top directory of the same name, written
in-tree by `utils/ship/tarball.ts` (no `tar` on the packing host). It holds the PAYLOAD and nothing
else: the stage sidecar is not in it, and `assertTarballHygiene` refuses `.env`, `.git`, `*.log` and,
for a non-Node app, `node_modules`. The `-flatpak` variant adds `gschemas.compiled`, compiled on the
pack path as for `appimage`, because an `extra-data` tree has no postinst. Neither bundles an
interpreter: it is not self-contained and not a replacement for `.deb`.

## More than one executable per package (`gjsify.ship.executables`)

```json
{ "gjsify": { "main": "dist/app.mjs",
    "ship": { "executables": [{ "name": "hello-bridge", "entry": "dist/bridge.mjs", "gui": false }] } } }
```

Each entry is a further LAUNCHER over the ONE bundle directory `gjsify.main` lives in: `entry` must be
inside that directory (only it is staged), `name` is lower-case (`[a-z0-9][a-z0-9._+-]*`), unique and
not the `binaryName`, unknown keys are refused. No key = one executable, as before. The stage
manifest records `{name, gui}` per entry (optional on read, no schema bump).

|linux (deb, rpm, AppImage) |`bin/<name>` beside the primary one; the packers already carry all of `bin/`
|flatpak |no manifest change: `/app/bin/<name>`, reached with `flatpak run --command=<name> <app-id>`
|macOS |`Contents/MacOS/<name>`; the primary stays `CFBundleExecutable`. **UNVERIFIED on a Mac**: that
`codesign` seals the second script launcher; the macOS CI job is the cover
|windows (dir, zip, msi) |`<name>.cmd` in the program directory. With `gui: true` also a GUI-subsystem
`<name>.exe` stub (own `<name>.launch.log`, arch-exempt like the primary's). A non-gui entry gets the
`.cmd` ONLY: there is no console-subsystem stub, so a double-click needs `gui: true`

## MSI: "add to PATH" is an opt-in feature

The `.msi` carries a second feature, `AddToPath`, that appends the install directory to the MACHINE
`PATH` (`Environment`, `Permanent="no"`, so uninstall removes it). It is OFF by default (feature level
2 against install level 1). Silent opt-in: `msiexec /i app.msi ADDTOPATH=1` or
`ADDLOCAL=Main,AddToPath`. There is NO interactive checkbox: the MSI has no UI sequence, and `wixl`
ships no feature-selection dialog. Verified with `wixl` + `msiinfo` (Environment, Condition and Feature
tables); NOT verified: a WiX v3 compile, and a run of `msiexec` on Windows.

## The layout axis: a format wraps ONE OS's tree

`gjsify ship <os>` (ADR 0024 § A2) chooses which operating system's LAYOUT to assemble;
`utils/ship/layout.ts` holds the three rows, and `place()` is the map from the prefix-relative plan
to a stage-relative path. `planStage` still produces exactly one plan, in the Linux/XDG shape, and
that split is what makes ADR 0024 § 2's claim checkable rather than rhetorical:
`tests/e2e/ship-layout` assembles one project three ways and asserts the file SET and every file's
BYTES agree modulo a map written out in the suite itself. Exactly one planned entry is
layout-derived — the launcher, rendered before the plan is built — and the suite asserts that one
DIFFERS between layouts, which is what keeps "one payload" from being a claim about nothing.

`Contents/MacOS` is the first layout that is not a `prefix` substitution. The carried GI files
(`gjsify.ship.bundledTypelibs`, a flat list or a `{linux,darwin,win32}` table resolved by the layout
like `gjsify.ship.bundle` — a prebuild is per-OS, so a linux-x64 `.so` must not reach a `.app`) sit inside `lib/<name>/` on Linux and leave the bundle directory
entirely on macOS for `Contents/Resources/native` — deliberately NOT Apple's
`Contents/Frameworks`, whose nested-code scan reads a version-named directory as a versioned bundle
and refuses the bundle seal, and which the relocated GTK closure fills with three — and the
launcher's own NAME changes on Windows (`<binaryName>.cmd`). What is the OS's and what is the app's:

`bundledTypelibs` keys are `<os>` or `<os>-<arch>` (`linux-arm64`, `process.arch` spelling). An
architecture key ADDS to its OS key for the leg assembled with that `--arch`, so one `package.json`
carries `linux-x64` and `linux-arm64` prebuild directories and each package gets only the `.so`
its own architecture can load. A package that stages a native file is labelled `amd64`/`arm64`,
never `all`.

`gjsify.ship.giCompanions` is the macOS-closure twin of `bundledTypelibs`: a table keyed
`darwin-arm64` / `darwin-x64`, each a list of `{ dir, typelib, library }`. A companion is one typelib
plus its library from one directory, staged INTO the relocated GTK closure (`girepository-1.0/` and
`lib/`) instead of the flattened `lib/<name>/gi/`, because the library finds GTK by `@loader_path`
from there and node-gi already searches those two directories. gjsify's own Dock-reopen bridge
(`GjsifyQuartz`, ADR 0141) is the built-in first entry; declared entries follow it. The library must
already be relocatable — `ship` copies, it does not rewrite. Unlike the optional bridge, a declared
companion whose directory or file is missing fails the run, the way `bundledTypelibs` does. An app
without the key stages exactly what it did before. Windows is not a key yet.

```json
{ "gjsify": { "ship": { "giCompanions": {
  "darwin-arm64": [{ "dir": "../node_modules/@atoll-os/priel-darwin-arm64/prebuilds/darwin-arm64",
                     "typelib": "Priel-0.typelib", "library": "libpriel-0.0.dylib" }],
  "darwin-x64":   [{ "dir": "../node_modules/@atoll-os/priel-darwin-x64/prebuilds/darwin-x64",
                     "typelib": "Priel-0.typelib", "library": "libpriel-0.0.dylib" }]
} } } }
```

`gjsify.ship.formats.<deb|rpm|appimage>` (`bundledTypelibs`, `extraFiles`) is the same payload for ONE
format: its files join that format's overlay, typelibs flattened into `lib/<name>/gi/`, and the shared
launcher adds the GI paths behind `if [ -d "$prefix"/lib/<name>/gi ]`. It exists for a library built
against one distro's sonames (an Ubuntu-built library may need `libxml2.so.16`, Fedora has `.so.2`), which
the other format must not carry. A namespace staged this way is host-provided for that format only, so
only that format's derived `Depends` drops the `gir1.2-…` package.

**The key is `FormatFilesId`, not `DistroFormatId`, and the AppImage is why the two are different
types.** "Has a `Depends:` field" and "has an overlay to put a file in" read as one question while
only `.deb` and `.rpm` answer yes to both. The AppImage answers no and yes: `depends` is `null` —
there is nowhere to write a package name, so `gjsify.ship.depends.appimage` stays an error — while
`planOverlay` runs for it like for every other format and `appDirPayload` maps the result under the
AppDir's `usr/`, so a `formats.appimage` file lands at `usr/lib/<name>/gi/` with no staging
mechanism of its own. That is the direction a distro package cannot serve: an AppImage carries its
libraries unconditionally, so a library the `.deb` and `.rpm` should take from the system belongs in
`formats.appimage` and in neither package. **Flatpak reads no `formats`** — `flatpak-builder`
assembles its payload from the manifest, not from this overlay, so the key is refused there rather
than dropped in silence (`Known: deb, rpm, appimage.`, checked twice: `discoverFormatFiles` at pack
time and `manifest-conformance`'s `ship` rule on the package.json).

A `*-native` bridge's own SHARED LIBRARY dependency is not derived: `Gjsify*` typelibs are dropped from
`Depends`, and nothing maps the system library they link. `node:sqlite` links the system `libsqlite3`,
so a `.deb`/`.rpm` of an app using it declares neither `libsqlite3-0` nor `sqlite-libs` on its own.
Add it through `gjsify.ship.depends` (`{ "deb": ["libsqlite3-0"], "rpm": ["sqlite-libs"] }`); a derived
mapping is open work (#2427).

| | fixed by the OS | from the consumer's `gjsify.ship` |
|---|---|---|
| macOS | `Contents/{MacOS,Resources,Frameworks}`, the `.app` suffix | the bundle directory's name (`name`), the executable inside it (`binaryName`), everything the data tree is keyed on (`appId`) |
| Windows | `%~dp0`, CRLF, `.cmd`, `PATH` as the loader's path | `binaryName`, and the same data tree |

### The refusals, and the two lists that are NOT the same question

- **`FormatDescriptor.layoutOs` is not `host.finishOn`.** One says which staged tree a format wraps,
  the other where the container can be produced. They look like one field while only Linux formats
  exist; the `.app` zip (`finishOn: 'any'`) beside the `.dmg` (`['darwin']`) is the pair that
  separates them. `defaultFormatIds(os)` filters on BOTH, which is why adding layouts did not make
  a bare `gjsify ship` on Linux emit anything new.
- **`--target deb` under `gjsify ship darwin` is an error**, not a silent empty build. Filtering it
  away would stage the tree, pack nothing and exit 0 — the shape the empty-`--target` refusal
  already exists to prevent, arriving through a different door.
- **`gjsify.ship.targets` is FILTERED, not refused**, and the two are different questions. A flag is
  a claim about this run; a configured list is a project-level default written once, and refusing it
  the same way makes the positional unusable in any project that has the key. The filtering is not
  silent: `configuredFormats` returns what it dropped and `gjsify ship` prints it, because the
  `--target` path names a foreign format and this one used to just produce a shorter list. Measured: with
  `targets: ["deb", "rpm"]` — which `packages/infra/cli/package.json` declares — the strict path
  made `gjsify ship darwin --stage` exit 1 telling the author to run `gjsify ship darwin --stage`,
  and no `--target` value got a darwin stage out of such a project at all. `configuredFormats` is
  the filtered half; the empty result it can produce is safe because `assertPackable` refuses a PACK
  with nothing to pack.
- **`layoutForOs` is strict where `resolveLayout` is not.** The positional accepts `windows` beside
  `win32`, because the ADR writes one and `--expect-target` prints the other. The stage manifest's
  `target.os` accepts only the `process.platform` spelling: it is a cross-host wire format, and
  routing it through the lenient resolver would mean two files with different bytes in the one field
  `--expect-target` exists to compare both matched it.
- **A bare `gjsify ship` on a macOS or Windows host now assembles THAT host's layout**, where the
  old host-independent default emitted `.deb` + `.rpm` everywhere. Deliberate — the positional means
  what it says — and `assertPackable` names the one-word replacement (`gjsify ship linux`) rather
  than leaving it as a regression.

### The launcher has three forms, and two questions about the interpreter

Two of the differences are measured rather than stylistic: `readlink -f` is GNU coreutils' and the
BSD `readlink` macOS ships has no `-f` (so under `set -e` the first line would end the launcher),
and the macOS launcher exports no `DYLD_*` — a rule whose stated reason was corrected in #1354 M2a
rather than the rule. It used to read "SIP strips an inherited `DYLD_*` at the `/bin/sh` exec, so a
wrapper structurally cannot hand the loader a library path", which is stronger than what was
measured, and this repository depends on the difference in two places green on the darwin legs
today (`@gjsify/install`'s `bin-shim.ts` `dyldFallbackPreamble`, `node-gi`'s `maybeReexecForGtkRuntime`): an
INHERITED `DYLD_*` is stripped when a PROTECTED binary is exec'd, while what a shim exports itself
survives into an unprotected child. The reason that holds points the same way and is one milestone
out — a hardened-runtime, Developer-ID-signed main executable IS restricted, so a launcher depending
on `DYLD_*` works unsigned and breaks the day the bundle is signed. ADR 0024 § 3 puts that half
in-process instead.

All three exec THIS TARGET's runtime — `gjs -m`, or `node`. That runtime is resolved once, by
`resolveShipApp` (`utils/ship/settings.ts`), out of `gjsify.ship.app.<os>` falling back to
`gjsify.app`, and it is the same function that guarantees the answer is `gjs` or `node` rather than
`browser` or `nativescript`. ADR 0024 § 4 derives Node for macOS and Windows, and that answer lives
on `Layout.shippedRuntime` as DATA: it describes the runtime a SHIPPED ARTIFACT carries, which
#1354 M0 implements by bundling one and **#1354 M2b stages** — the macOS launcher execs
`"$here/node"` when the stage carries one, and the bare name when it does not. The only interpreter
that can read the payload is still the one it was BUILT for.

**PER TARGET, and the project field is only its default** (#1486, ADR 0024 § A22). One field
answered two questions — which runtime the app needs, and which formats a target can build — so
§ 4's own table was unstatable: `gjsify ship darwin --stage` reported `formats (none — macos-app and
macos-app-zip need gjsify.app: "node")`, and setting that field flipped the LINUX `.deb` from
`Depends: gjs (>= 1.86)` to `Depends: nodejs (>= 24)`, which apt refuses on trixie, Ubuntu 24.04 and
Ubuntu 26.04. Every generator now reads the runtime of ITS OWN target — the launcher,
`deriveDepends`, `resolveCarriedRuntime`, the format filter — and `resolveShipSettings` takes the
already-resolved value, typed `'gjs' | 'node'`, so handing it the project field does not compile.
There is deliberately no per-LAYOUT default: an absent override means `gjsify.app` and never
`Layout.shippedRuntime`, which is the mirror-image defect two paragraphs down. A key outside
`{linux,darwin,win32}` is refused by NAME, by `resolveShipApp` on every `gjsify ship` run and by
`manifest-conformance`'s `ship` rule in a tree nobody has shipped from yet — `gjsify.ship.sign`'s
reason: `gjsify.ship.app.windows` resolves to nothing and would leave that target silently on the
project-wide answer.

**AND SO IS THE ENTRY** (#1545, ADR 0024 § A23). The runtime a target execs and the bundle it hands
that runtime are one decision, and declaring only the first is what produced a `.app` that could not
start: `gjsify.ship.app.darwin: "node"` moved the launcher, the payload stayed on `gjsify.main` — a
`--app gjs` bundle, because Linux was that project's primary target — and node's ESM loader refused
`gi:` before a line of application code ran. `gjsify.ship.bundle` therefore takes the same
`{linux,darwin,win32}` table beside its scalar form, resolved by `resolveShipBundle`,
`resolveShipApp`'s twin in every respect including the refusal of a key nothing reads. A target with
no key keeps `gjsify.main`.

Two things follow that are worth stating because neither is obvious. `assertEntryRunsUnder`
(`utils/ship/entry-interpreter.ts`) reads the entry's module SCHEMES and refuses the pair that
cannot work — `gi://` under `node`, `node:` under `gjs` — on evidence for the wrong host and never
on its absence, so a bundle naming neither passes. And a bundle declared for one OS is dropped from
every OTHER OS's payload: `discoverPayload` stages the whole directory the entry lives in, so
without that the `.app` carries the Linux bundle inside its signed tree. Only the declared entries
are dropped, never a guess at which sibling chunks belong to them.

`utils/ship/payload.ts`'s `readLauncherInterpreters` strips a surrounding shell quote before taking
the basename, and that is not tidiness: without it `"$here/node"` read back as `node"`, which is
neither known interpreter, so `assertLauncherMatchesInterpreter` took its "a program that is
neither" branch and passed. A vacuous green, on exactly the layout that made the check matter.

**`cmd.exe` is a third dialect, and it was vacuous three ways at once** (#1354 M3). Reading the
`.cmd` with the POSIX rules found nothing, and each of the three reasons is on its own enough to
make the check pass over a launcher that runs the wrong interpreter:

1. batch has no `exec` to anchor on — the LAST command a batch file runs is what it runs, and its
   exit status is the script's — so the `\nexec ` scan matched nothing and the reader returned `[]`,
   which `assertLauncherMatchesInterpreter` treats as "nothing to check";
2. `%~dp0` already ends in a separator, so the renderer concatenates with none and `%HERE%node.exe`
   has no `/` or `\` to take a basename at;
3. the file is `node.exe` and the declared vocabulary is `node`.

So the reader has a `cmd` branch: rule the batch built-ins OUT (there is no keyword to rule in),
strip one leading `%NAME%`, strip a trailing `.exe` — and only `.exe`, since a `.cmd` or `.bat` is a
batch file whose contents this reader has not read. Measured before the branch existed: a `.cmd`
running `gjs -m` under `gjsify.app: "node"` passed.

**And ruling lines out is not the same as ruling KEYWORDS out**, which is how the same hole reopened
one round later. The first cut put `if`, `else` and `for` in the built-in list on the grounds that
they "take no program"; they take a whole command, and batch is routinely written on one line:

```
IF defined X (node x)        → []      ← the whole reader
for %f in (*) do node %f     → []
```

`[]` is the value `assertLauncherMatchesInterpreter` treats as "nothing to check", so
`if exist "%HERE%gjs.exe" ("%HERE%gjs.exe" -m …)` under `gjsify.app: "node"` passed — the POSIX
form's un-indented-`exec` incident, in the dialect batch actually uses. Those three REDUCE now, to
the command they carry, both arms of an `if`/`else` included; the `if` conditions are enumerated
(three unary forms, `a==b`, six comparison operators) rather than guessed, because the failure mode
of guessing is not silence but naming whichever token landed in the program position. `call` and
`start` stay unhandled and stay silent for exactly that reason.

**And that is where the FORMAT's answer differs from the LAYOUT's** (#1354 M2a). `macos-app` and
`macos-app-zip` are `interpreters: ['node']`, because a bundle a stranger downloads must carry its
interpreter and there is no relocatable GJS to put in one. The two windows rows say the same thing
for a harder reason (#1354 M3): there is no GJS host on Windows AT ALL — not a system one to depend
on and not a relocatable one to carry — so a `--app gjs` payload has nothing anywhere that could run
it. So the two questions are asked in two places and give two different answers for one project: the
launcher execs what the payload was built for, and the FORMAT says what its runtime can provide. A
project whose darwin target resolves to `gjs` therefore stages the darwin layout and cannot pack it
— and the distinction between those is load-bearing rather than pedantic. Since #1486 that is a
statement the author can change for darwin ALONE (`gjsify.ship.app.darwin`), which is what the
refusal now names. A DERIVED default set is filtered by the interpreter, with the dropped formats
and the reason printed; a typed `--target macos-app` is refused by name. The first cut refused both,
which made `gjsify ship darwin --stage` exit 1 for every project this command has.

That is the SECOND time this pair of questions has been collapsed into one, and the first is worth
keeping beside it because the two failures are mirror images. The first cut of the LAYOUT axis read
§ 4 as a per-layout requirement and got both halves wrong at once: `gjsify.app: "gjs"` was refused
for the macOS layout, while a project declaring nothing staged `exec node …/gjs.js` in front of a
bundle whose first line is `import Gtk from 'gi://Gtk?version=4.0'`. `Layout.runtimeGap` is the
honest remainder: one sentence per OS saying why the launcher cannot name `shippedRuntime` yet,
printed on every non-Linux stage.

### What a self-contained artifact carries, and who declares it (#1354 M2b, M3)

`utils/ship/app-runtime.ts` stages four things into a non-Linux layout, each resolved BY NAME from
the project being shipped and each `null`-not-throw. The paths come from `Layout.dirs`, so the two
rows below are one table read through two maps rather than two stagers:

| Piece | Package | `.app` (M2b) | program directory (M3) |
|---|---|---|---|
| the interpreter | `@gjsify/node-runtime-<target>` | `Contents/Helpers/<display name>` | `node.exe` at the root |
| its licence | " | `Contents/Resources/share/licenses/node/LICENSE` | `share\licenses\node\LICENSE` |
| the relocated GTK closure | `@gjsify/gtk-runtime-<target>` | `Contents/Frameworks/node-gi/prebuilds/<target>/gtk/**` | `lib\node-gi\prebuilds\<target>\gtk\**` |
| the node-gi addon | `@gjsify/node-gi` (`prebuilds/<target>/node_gi.node`) | beside that closure, as its SIBLING | same |
| node-gi's JavaScript | `@gjsify/node-gi` | `Contents/Resources/lib/node_modules/@gjsify/node-gi/` | `app\node_modules\@gjsify\node-gi\` |

**The GTK closure is fetched for the TARGET, not for the host** (`utils/ship/gtk-runtime-acquire.ts`):
when nothing in the project provides it, ship installs `@gjsify/gtk-runtime-<target>@<cli version>`
into the dlx cache with the target's `os`/`cpu` in place of the host's. Up to 0.64.10 that install
checked the host, refused every foreign target as EBADPLATFORM, and ship wrote the macOS and Windows
artifacts of a Linux build without GTK: they started only where Homebrew had GTK installed.
`GJSIFY_GTK_RUNTIME_FETCH=0` turns the fetch off for an offline build or a hermetic suite, and the
"no GTK closure" line names that as the reason.

**A stage may lack the runtime; an artifact may not leave without it.** `--stage` only warns about
what the stage does not carry (the interpreter, the GTK closure, node-gi's JavaScript and addon),
because a stage is a build intermediate. Packing refuses (`assertRuntimeComplete`, first thing in
`packOne`), on the one-process path and on `--from-stage` alike — the gaps travel in the stage
manifest as `runtimeGaps` (schema 7). All four are blocking: each is a hard `require`/`dlopen` at
first launch. Only the Dock-reopen bridge stays a warning. Incident: JumpLink/curlew#597, a
`.zip` and `.dmg` without GTK packed at exit 0 after the closure's fetch failed, and only the
app-start smoke test on a clean Mac caught it. The way out is `GJSIFY_GTK_RUNTIME` / publishing the
runtime; a suite that packs a runtime-less fixture on purpose sets `GJSIFY_SHIP_ALLOW_MISSING_RUNTIME=1`,
which turns the refusal into a warning.

The interpreter's FILENAME comes from `nodeRuntimeBinaryName(target)` on win32 — the same function
that decided the source file's name — so `node.exe` stays `node.exe` across the copy. A stage that
renamed it would be a launcher execing a file nothing wrote, and nothing else in the pipeline
compares the two. **On darwin the leaf is `identity.name`, not `node`**: Activity Monitor and
System Events read a Mach-O process's name off the FILE NAME of the binary that is running, not
off argv or `exec -a`, so a bundle whose carried interpreter stays named `node` is listed as `node`
everywhere a user looks for it. `Contents/MacOS` already holds the launcher at `binaryName`, and
APFS is case-insensitive by default — `stamped` and `Stamped` are the same file there — so the
interpreter cannot share that directory under any capitalisation; `Contents/Helpers` is one of
Apple's own nested-code locations (`codesign(1)`'s bundle format, beside `Frameworks`, `PlugIns`,
`XPCServices`) and is where `assertUsableAsHelperName` refuses a display name that cannot be a file
name (empty, `.`, `..`, or containing `/`, `:`, `\` or a NUL byte).

**All three `@gjsify/node-runtime-*` targets are published** — `darwin-arm64`, `darwin-x64`
and `win32-x64` all went live at `0.44.0` on 2026-08-30 and track the train since. (The
2026-08-30 measurement this paragraph used to report, with `@gjsify/cli@0.44.0` as the
control, caught `win32-x64` at 404 mid-bootstrap.) For every target the payload is gitignored, so an in-repo checkout resolves the package and finds no binary
(`resolveNodeRuntime` answers `null` for exactly that, by design). `packages/node-runtime/scripts/fetch-node-runtime.mjs`
populates one from a pinned Node release, verifying its SHA-256, and that is what
`node-gi.yml`'s two assemble legs run. `@gjsify/gtk-runtime-win32-x64` IS published (0.44.0,
81 250 039 B unpacked over 1 027 files), as are both darwin siblings.

What a publish would upload, per target — `npm pack --dry-run --json` in each package
directory after the fetcher has run, 8 files each:

| Package | packed | unpacked | interpreter | Node's `LICENSE` |
|---|---|---|---|---|
| `@gjsify/node-runtime-darwin-arm64` | 40 292 475 B | 122 082 467 B | `bin/node` 121 911 744 B | `bin/LICENSE` 157 609 B |
| `@gjsify/node-runtime-darwin-x64` | 41 287 805 B | 124 456 499 B | `bin/node` 124 285 824 B | `bin/LICENSE` 157 609 B |
| `@gjsify/node-runtime-win32-x64` | 35 796 451 B | 93 554 864 B | `bin/node.exe` 93 381 448 B | `bin/LICENSE` 160 555 B |

The licence TRAVELS, and that is a `files:` property rather than a good intention:
`files: ["index.js", "index.d.ts", "bin"]` ships the whole `bin/`, so Node's own
`LICENSE` is in the tarball beside the binary it covers — measured in the pack listing
above, and digest-recorded in `bin/manifest.json`. The package's own 1 556 B `LICENSE`
is MIT and says in its own text that it covers the SOURCE only, so the two cannot be
read as one claim. Node is redistributable and its terms are the only obligation the
fetcher takes on: it copies `LICENSE` and nothing else from the distribution,
deliberately leaving the 149 further licence files that belong to npm's bundled
`node_modules`, which this package does not ship.

`scripts/check-shipped-runtime-packages.mjs` keeps that resolvable-by-name claim honest — while a name
is in its `PENDING_BOOTSTRAP` ledger, every file declaring a dependency on it must say
it is not published, and the entry itself fails once the package goes live.

**Not one of them is an `optionalDependencies` edge**, which is `docs/publishing.md`'s rule (#910,
reverted in #920): whoever SHIPS an app declares the runtime, never the library that uses it. So the
list above is what a third-party author adds to their own `package.json` — the first two as
`devDependencies` (the packaging host needs them, the app does not), `@gjsify/node-gi` as a
`dependency`. `website/src/content/docs/ship/index.mdx` carries the copy-pasteable block, and
`tests/e2e/ship-macos` proves it: every fixture installs those packages into a throwaway project's
own `node_modules` and nothing of gjsify's, so a resolution that only worked from inside this
monorepo would fail there.

**The closure is staged TREE-PRESERVING, and it cannot go through `gjsify.ship.bundledTypelibs`.**
`plan.ts` stages a bundled typelib as `posix.join(libDir, 'gi', basename(file))` — the basename —
while `discoverTypelibs` walks its directory recursively, so three inputs at three depths collapse
into one directory. Measured through the built planner:

```
gtk/lib/gdk-pixbuf-2.0/2.10.0/loaders/libpixbufloader-svg.so → lib/<name>/gi/libpixbufloader-svg.so
gtk/lib/gdk-pixbuf-2.0/2.10.0/loaders.cache                  → lib/<name>/gi/loaders.cache
gtk/girepository-1.0/Gtk-4.0.typelib                         → lib/<name>/gi/Gtk-4.0.typelib
```

Every relation inside a relocated closure is relative — `@loader_path/<leaf>` install names,
`@loader_path/../../..` in `loaders.cache`, `@loader_path/gtk/lib` on the addon — so flattening
breaks all three at once, and the result has neither a `lib/` nor a `girepository-1.0/` for
`resolveGtkRuntimeBundle()`'s existence probe. `placeStage` therefore takes the staged runtime as
already-stage-relative files, through the same uniqueness check `Layout.metadata` goes through.

**The launcher exports two locators and still no `DYLD_*`.** `GJSIFY_GTK_RUNTIME` is candidate 1 of
`resolveGtkRuntimeBundle()`'s four (candidates 2–4 walk node-gi's package directory or
`node_modules`, and in a shipped `.app` node-gi's package root is
`Contents/Resources/lib/node_modules/@gjsify/node-gi`, so every probed path lands under `Resources`
rather than in `Frameworks`); `NODE_GI_NATIVE` is the absolute-path form `nativeCandidates()`
accepts, and it returns a pinned path ALONE, so the bundle's addon is not merely preferred.
`GJSIFY_GI_LIBRARY_PATH` joins them when the app carries GI libraries of its own — #1410 shipped
that reader with no writer anywhere in this pipeline, and this launcher is it. All three are read by
node-gi in JS and handed to GI through the binding; dyld never sees one, which is why the rule above
survives signing.

**The `.cmd` exports the same two locators and deliberately no `PATH`** (#1354 M3), which is the
Windows counterpart of that rule with the opposite reason — so it is written down rather than
inferred. Windows has no rpath: a DLL is found on `PATH`, in the directory of the image that loaded
it, or not at all. But node-gi puts the closure there ITSELF, in-process, before it `require`s the
addon — `maybePrependGtkRuntimeDllPath()` runs at `packages/node-gi/node-gi/index.js` top level,
above `loadNative()`, "because Windows re-reads the DLL search path at every LoadLibrary (unlike
dyld's launch-time capture)". What that function needs from the launcher is the LOCATOR, and a
launcher-set `PATH` would be a second copy of a directory node-gi already derives from it: two
truths, and the stale one wins the day the layout moves. `GJSIFY_GI_LIBRARY_PATH` has no Windows
half either — `PATH` is what reaches a typelib's bare-leaf backer there, and the launcher already
prepends `lib\` when `gjsify.ship.bundledTypelibs` put a typelib in it.

### What the file-set equality cannot see

The equality is a real check and it is blind to one whole class, because **sameness is the defect**:
the Linux tree carries `share/glib-2.0/schemas/*.gschema.xml`, `share/mime/packages/*.xml` and
`share/icons/hicolor/**`, and all three are only correct there because a `.deb`/`.rpm` scriptlet
compiles or reindexes them at install time (`utils/ship/scripts.ts`). An uncompiled schema makes
GSettings abort at runtime. Two more — the `.desktop` entry and the AppStream component — are
freedesktop metadata neither other OS reads at all.

**A hand-written AppStream file** (ADR 0151). `gjsify.ship.metainfo` (fallback `gjsify.site.metainfo`
while `ship.releases` is empty) makes `ship` stage that file as the component, unchanged and not
re-translated; the `.desktop` entry is still rendered and translated. `<id>` and
`<launchable type="desktop-id">` must match `appId` / `<appId>.desktop` or `ship` refuses before staging;
a `releases` in the config next to an explicit `ship.metainfo` is refused. `tests/e2e/ship` asserts the
bytes in the stage and after `--from-stage`.

**One of those five is now answered** (#1354 M2a): the schema directory. `utils/ship/schemas.ts`
runs `glib-compile-schemas --strict` at ASSEMBLY time for every non-Linux layout and adds
`share/glib-2.0/schemas/gschemas.compiled` to the prefix-relative plan, so it goes through the same
layout map as everything else. Linux still gets none — there the postinst compiles the SYSTEM
directory, where this app's schemas merge with every other package's, and a prebuilt cache would be
a file the install step overwrites. The rule did not become a comment: `SHARE_VERDICTS`'s schema row
is a FUNCTION of the payload, so a stage whose cache was removed classifies as `aborts` again, and
`tests/e2e/ship-layout` asserts both directions.

`linuxInstallDependent()` in `utils/ship/payload.ts` is that list. An earlier version of this
paragraph said the rules were "keyed on the same prefixes `cacheRefreshCommands` guards so the two
cannot drift" — which was PROSE, not a mechanism, and it was measured false: `share/glib-2.0/schemas`
existed as five independent string literals, and pointing one rule at a directory matching nothing
dropped a file from the printed warning with the whole suite green at exit 0. Three things replace
the sentence:

- **`utils/ship/share-dirs.ts` holds `SHARE`,** and `plan.ts`, `readPayloadFacts`,
  `cacheRefreshCommands` and `linuxInstallDependent` all import it, so the compiler is what keeps
  them together. `rpm.ts` derives the three entries that name a directory the planner stages into
  and keeps the rest literal, because "which directories does the distro own" is a different
  question — parents included, deliberately non-exhaustive.
- **The rule is EXHAUSTIVE, not an allow-list**, and that direction is the repair. A closed list of
  five reported "carries 5 file(s)" for a payload carrying six: a
  `share/dbus-1/services/*.service` added through `gjsify.ship.extraFiles` is meaningful on Linux
  only because the package installs it into a system prefix, and it went unnamed. Anything under
  `share/` that is neither classified nor known-portable (`share/locale` and `share/fonts`) comes
  back `unknown`.
- **`ShareVerdict` separates `aborts` from `inert`**, because they are not one severity. Every
  launcher exports `XDG_DATA_DIRS` at the staged `share/`, so a `.app` built from this stage points
  GSettings at a schema directory holding an `.xml` and no `gschemas.compiled` — `g_settings_new()`
  ABORTS. The other four merely do nothing. The aborting entry is printed first and marked.

`tests/e2e/ship-layout` now calls the function rather than re-deriving its own regex, and asserts
against the tree in both directions. What each entry BECOMES — a compiled `gschemas.compiled` in the
bundle, an `Info.plist` `CFBundleDocumentTypes`, a Windows registry association, or nothing — is ADR
0024 stages 4 and 5, because it needs the container that does not exist yet.

Flagged there and not measured here: a loose `.typelib` in `Contents/Frameworks` is the classic
codesign/notarization complaint (a bundle's `Frameworks` is expected to hold code, and a plain data
file there is what `codesign --deep` and notarization object to), so stage 4 may have to move it.
`LayoutDirs.other` already cites codesign as the reason nothing lands beside `Contents/`.

### Fonts: one directory, three mechanisms, and only one of them is this file's (ADR 0038)

`gjsify.ship.fonts` is another payload kind whose whole point is that something ELSE goes looking
for it — `bindtextdomain` for the catalogues, the hicolor spec for the icons, the freedesktop menu
for the desktop entry. It stages into `share/fonts/<appId>/` on the ONE prefix-relative plan, and
`place()` maps it per layout with no rule of its own. What differs is who reaches it, and the three
answers are not degrees of the same thing:

| layout | what reaches the payload's `share/fonts/<appId>` | evidence |
|---|---|---|
| linux, `/usr` | the stock `fonts.conf`'s unconditional `<dir>/usr/share/fonts</dir>` | measured, fontconfig 2.17.0 |
| linux, `/app` | `<dir prefix="xdg">fonts</dir>` expanded over `XDG_DATA_DIRS` — which `fonts-conf(5)` does not document | measured in eight fontconfig builds, 2.14.1 → 2.18.3; any list position, recursively, cold cache |
| darwin | `ATSApplicationFontsPath` in `Info.plist`, relative to `Contents/Resources`; macOS activates it for THIS app at launch | Apple's key reference; the ACTIVATION is unverified here |
| windows | **nothing declarative.** The launcher exports `GJSIFY_FONT_DIR` and the app calls `initFonts()` from `@gjsify/gtk-host/fonts`, which registers every staged face with `PangoCairo.FontMap.get_default().add_font_file()` | measured on Windows 11 / GTK 4.22.4: a `FONTCONFIG_FILE` naming the directory leaves the default font map unchanged even as the ONLY configuration, `add_font_file` on GTK's own map registers the family; what no leg here runs is a SHIPPED program directory |

`initFonts()` is safe to call on all three: it reads `GJSIFY_FONT_DIR` itself, does nothing when
the variable is unset (which is what the launcher leaves when the payload carries no face), and
treats the `G_IO_ERROR_NOT_SUPPORTED` a CoreText font map answers as "already activated" rather
than as a failure — so a consumer needs no OS branch around it.

**The same call also registers a face this table does not own.** `@gjsify/gtk-runtime-<target>`
carries the GNOME UI typeface (Adwaita Sans + Adwaita Mono) — off Linux nothing installs it, and a
shipped app on Windows measured `Adwaita Sans 11` resolving to Tahoma — and `@gjsify/node-gi`'s
loader publishes that directory as `GJSIFY_GTK_RUNTIME_FONT_DIR`. `initFonts()` reads BOTH, runtime
first. Two variables and not one, deliberately: an app that ships a brand face must never have to
choose between its face and the platform's. `gjsify ship` stages and names only the app's, which is
what every row above is about; `InitFontsResult.dir` likewise still means the app's directory alone.
The runtime half and the three-state UI-font SIZE policy that comes with it are ADR 0038
§ Amendment 2 and the `bundled-fonts` guide.

**The darwin and windows rows describe the map GTK resolves by DEFAULT, and the bundled runtime
selects a different one.** `pangocairo` builds the first backend compiled in
(coretext → win32 → fc), and neither platform map's script fallback reaches every face the system
installs — non-Latin text was tofu in every shipped app, so `@gjsify/node-gi`'s loader sets
`PANGOCAIRO_BACKEND=fc` for a windowing bundle (ADR 0038 § Amendment 3). Both bundles' pango can
honour it, so on both a `--app node` artifact carrying the bundle reads its faces through
fontconfig and `add_font_file` works on the resulting map. The declarative
`ATSApplicationFontsPath` route stays emitted and stays correct for a CoreText map, and the
`add_font_file` handover stays wired on both platforms: neither `gjsify ship` nor the loader can
know whether a given process ends up on the bundle's map or on the platform's.

Three things follow, each of which looks wrong until the reason is read:

- **`share/fonts` is in `SHARE_PORTABLE`, and that is a narrower claim than it looks.** The list
  means "no package install step makes this correct", which is true of a face on every layout —
  nothing compiles it, nothing reindexes it, and fontconfig caches lazily per user (measured: a cold
  `XDG_CACHE_HOME` resolves the face on the first call). It does NOT mean the face is FOUND on the
  other two. That question is `Layout.fontGap`, printed separately, because it is a fact about an OS
  rather than about a missing scriptlet.
- **`Layout.metadata` takes the PAYLOAD now.** A manifest key that names a directory is a statement
  about a tree, and emitting `ATSApplicationFontsPath` over a bundle carrying no face would point
  macOS at a path that is not there. `CFBundleDocumentTypes` will need the same seam.
- **No `fc-cache` row in `cacheRefreshCommands`, deliberately.** Measured unnecessary, and both
  distributions run it from their own fontconfig triggers. It is the one place this design DELETES
  a step the other five `share/` directories have. What the packers DO gain is one line:
  `/usr/share/fonts` in `rpm.ts`'s `SYSTEM_OWNED_DIRECTORIES`, because `fonts-filesystem` owns it
  (`rpm -qf`) and the package owns only its own `<appId>` subdirectory.

`.woff`/`.woff2`/`.eot` are refused by name rather than filtered away with the strays: FreeType's
WOFF support is a BUILD option (`FT_CONFIG_OPTION_USE_BROTLI` for woff2), so a wrapper resolves on
the packaging host — measured: `fc-query` reads one fine on Fedora 44 — and may not in the FreeType
inside `@gjsify/gtk-runtime-<target>`. A face that fails to open is not an error; it is Pango
substituting a different typeface at exit 0, which is the whole class this key exists against.

### The icon: one source, one raster step, a writer per OS (ADR 0024 § A26)

A GNOME app declares ONE icon, a scalable SVG under `hicolor/scalable/apps/`, and neither Windows
nor macOS reads an SVG. Until § A26 the Windows launcher had no resource directory and the `.app`
had no `.icns` and no `CFBundleIconFile`, so both platforms shipped with the generic icon and
nothing said so — measured on the released 0.8.0 of one app. Now `gjsify ship` converts:

| layout | `Layout.icon.sizes` | writer | where it lands | readers in CI | readers elsewhere |
|---|---|---|---|---|---|
| `linux` | none | none — the theme carries the SVG, GTK renders it | `share/icons/hicolor/…` | — | — |
| `windows` | 16/24/32/48/64/256 | `ico.ts` → `pe-launcher.ts` (`.rsrc`), `msi.ts` (Icon table = the launcher) | inside `<binaryName>.exe` | CPython `struct` walk + `objdump -p` | `wrestool`, `icotool`, Pillow, ImageMagick |
| `darwin` | 16/32/64/128/256/512/1024 | `icns.ts` → `plist.ts` (`CFBundleIconFile`) | `Contents/Resources/<binaryName>.icns` | CPython `struct` walk (ONE family) | Pillow (all ten elements), `icns2png` (three of ten — not relied on), `iconutil` on a Mac (authority) |

`utils/ship/icons.ts` is the seam. `resolveAppIcon` uses a project's own sized PNG at its size
(its IHDR decides, not its path) and renders every other size from the SVG through librsvg in a
child GJS — `gjs -c` with a script that is a string constant, `Rsvg.Handle` onto a cairo surface.
NOT gdk-pixbuf, whose SVG support is a loader module the CI image does not carry; NOT
`rsvg-convert` or ImageMagick, which are in neither the image nor on the workstation; a child
rather than an in-process `gi://` import because the CLI runs under Node in the leg that assembles
the Windows artifact. Byte-identical output on the workstation and in the CI image (librsvg
2.62.3 on both).

**Absence is a refusal, on both rows.** An `app` with no icon source, or with PNGs that leave a
declared size uncovered and no SVG to render it from, fails the STAGE naming the file to add. The
row itself checks again (`iconFor` in `layout.ts`), so no caller can stage an iconless
application quietly. A `kind: 'cli'` project is owed no icon and gets none — no `.rsrc`, no
`.icns`, no key.

Every arm is watched red from `tests/e2e/ship-windows`, `ship-macos` and `ship-msi`: an emptied
resource data directory, a corrupted `RT_ICON`, a group entry whose size lies, a deleted `.icns`,
a stripped `CFBundleIconFile`, a corrupted `ic07`, an emptied Icon table, a blanked `Icon_`, a
removed `ARPPRODUCTICON`.

### The label is checked against the payload at STAGE time

`assertPayloadMatchesArch` has always guarded the artifact, inside `packOne`. Darwin and windows
stages never reach a packer, and this is the first milestone in which the STAGE is the deliverable —
so the check now also runs in `assemble`, on the tree that was just written. Measured before it did:
`gjsify ship darwin --stage --arch x64` over an arm64 Mach-O exited 0, recorded `darwin-x64`, and
`--expect-target darwin-x64` accepted it. The cost is a second read of the payload on the one-shot
Linux path, which is the price of checking the tree that ships rather than the bytes in memory.

**What it does NOT cover, and the Windows row is the one to read carefully.** `readBinaryArch`
answers from ELF and Mach-O and returns `null` for PE by design — the COFF machine field is one this
tree has never parsed. So a Windows payload whose only native file is a `.dll` cannot trip this check
at all: the guard is silent there rather than wrong. The e2e's windows leg reuses the fixture's
Mach-O, so it proves the LAYOUT and the same Mach-O branch, not the PE case. Closing it means
teaching `readBinaryArch` the COFF field (`manifest-conformance`'s `binary.mjs` already reads it);
`status/open-todos/README.md` item 5 carries the gap.

## Signing is a payload MUTATION, and its proof needs no certificate (#1354 M6)

`--sign <identity>` is a flag on the FINISH phase, never a verb of its own
([ADR 0024 § A2](adr/0024-ship-installable-artifacts.md), § A12). What it takes is an IDENTITY —
the string `codesign` and `signtool` look a private key up by — and never a certificate: there is no
`--certificate`, no `--p12` and no `--password`, so nothing on this surface can leak. Getting a key
into a keychain is the signing HOST's job. `-` is the reserved ad-hoc value.

| | darwin | win32 | linux |
|---|---|---|---|
| tool | `codesign` | `signtool` | — |
| invocation | `--force --sign <identity> <file>` | `sign /n <identity> /fd sha256 <file>` | — |
| runs on | darwin | win32 | — |
| signs | every Mach-O image in the payload | every PE image in the payload | nothing |
| project default | `gjsify.ship.sign.darwin.identity` | `gjsify.ship.sign.win32.identity` | refused by name |
| proven | ad-hoc, end to end, in CI | flag + skip + refusals only — **UNVERIFIED** | n/a |

Linux has no row and `--sign` there is refused with the mechanism rather than a shrug: a `.deb` and
an `.rpm` ARE signed, by the repository that serves them (`debsigs`, `rpmsign`), with that
repository's key and not with a build-time identity.

**A non-ASCII display name needs an explicit `--identifier` on the images.** `codesign` derives an
image's identifier from its FILE NAME, and the darwin layout names the interpreter after the app
(`Contents/Helpers/<display name>`, `app-runtime.ts`), so "Steuererklärung" hands it NFD bytes
(`…61cc88…`). With a named identity the designated requirement pins that identifier, and
`codesign --verify --strict <App>.app` then fails with *"the sealed resource directory is invalid"*;
ad-hoc (a cdhash requirement, no identifier at all) and ASCII names are unaffected, and an NFC
spelling does not help — the value has to be plain ASCII. `asciiCodesignIdentifier` folds a
non-ASCII leaf (NFD, combining marks stripped, everything outside `[A-Za-z0-9.-]` collapsed to `-`,
`x-<hex>` when nothing Latin survives) and `signPayload` passes the result as `--identifier` for
IMAGES only: the bundle seal keeps `CFBundleIdentifier` from `Info.plist`, which is the identifier
the system reads. An ASCII leaf sends no flag, so codesign's default stays byte-for-byte what it
was. Measured on macOS 2026-10-30 — mini bundles, plus a named Developer ID run that signed and
notarised an ASCII app; reproduced in steuererklaerung CI 41050980433.

**Names inside a `.app` are staged NFD (`Layout.nameForm`).** The seal hashes BYTES of every name,
and the `.dmg` is an HFS+ volume (`dmg.ts`, kept for the Linux reader chain) that rewrites names
to NFD on the way in. A bundle sealed with a precomposed name (`Contents/Helpers/Steuererklärung`)
verified out of the zip and failed INSIDE the mounted image with *"a sealed resource is missing or
invalid / file added / file missing"* on that one path — while `spctl --context
context:primary-signature` and `stapler validate` on the image passed, so notarisation never saw
it. APFS keeps the bytes it is given, so `placeStage` puts every segment below `<App>.app` in NFD
(`nameFormBelowRoot`) and zip and image agree. The `.app` directory and the volume name keep the
display name's own spelling: no seal covers them, and the packers find the root by that string.
ASCII paths are unchanged byte for byte. Guard: `tests/e2e/ship-signing` mounts a non-ASCII
bundle's `.dmg` and runs `codesign --verify --deep --strict` on the app INSIDE the mounted volume.

**Absent identity ⇒ skip, loudly, exit 0.** Unsigned is the default path and a legitimate
deliverable; what ADR 0024 § 5 refuses is the other direction, claiming a signature that was not
made. The skip goes to stderr and names the step it skipped — the reference's own two scripts both
say "Skipping codesign" and one of them is skipping `productsign`.

**A payload with nothing signable is also a success, and it says so.** A `--app gjs` bundle is
JavaScript and a launcher, so there is nothing for the loader to validate; the run prints *"nothing
in this payload is a Mach-O image, so codesign signed 0 file(s). The artifact carries no
signature."* The consequence is worth knowing rather than discovering: an IDENTITY is only ever
validated by the tool that consumes it, so a run with nothing to sign cannot tell a real Developer
ID from a name nobody holds. `tests/e2e/ship-signing` therefore plants a signable image in both
identity refusals — measured, because without one they passed at exit 0 on macOS.

**Why the signer returns bytes rather than wrapping them.** Under hardened runtime a
Developer-ID-signed main executable will not load ad-hoc-signed dylibs, and § A4 measured **106 of
106** Mach-O images in the shipped darwin GTK closure already carrying an ad-hoc
`LC_CODE_SIGNATURE` — they must, because `install_name_tool` invalidates the original during
relocation. So the darwin leg re-signs the closure and the packers get new bytes.

**The order is structural (§ A17).** `readStage` compares each staged file's SIZE against
`.gjsify-ship-stage.json`, and a size is no more re-sign-proof than a digest would be. Both halves
are measured and they agree: append one byte to a staged file and `readStage` refuses with *"… is 6
bytes in the stage and 5 in its manifest"*, and an ad-hoc re-sign of one staged image took it from
34 816 to 34 848 bytes (+32, macos-latest/arm64, 2026-08-30). So `packOne` validates the PRE-sign
tree, `signPayload` takes that result and returns
the signed one, and the container is built from the return value. The signed bytes are computed
from the validated ones and therefore cannot exist before them; the arriving stage is never written
to, which is also what makes a `--from-stage --sign` run repeatable.

**The oracle.** `.github/ship-oracle/verify-signed-arrival.mjs` compares the staged tree with the
artifact: every non-Mach-O file byte-identical, every Mach-O identical outside `LC_CODE_SIGNATURE`,
`LC_UUID` and `__LINKEDIT`'s size fields (that last one is a consequence rather than a concession —
the signature blob lives inside that segment by construction). The Mach-O half is
`compareMachOAfterResign` in `packages/infra/manifest-conformance/lib/binary.mjs`, extended there
rather than reimplemented beside it because that file's header says so: *extend this file; never add
a second parser*. It is an independent reader despite being ours — the mutation is made by Apple's
`codesign`, which knows nothing about it.

**Ad-hoc signing needs no Apple Developer Program membership**, which is why the whole pipeline plus
its oracle is a green CI leg with no secret in it (`macos-suites.yml`, and
`GJSIFY_SHIP_SIGNING_REQUIRE_DARWIN_TOOLS=1` is what stops that leg passing on a host with no
`codesign`, no `ditto` or no `hdiutil`). A real Developer ID later is a different VALUE for the same
flag, not a different code path.

**Notarisation is a SECOND, unrelated credential** (§ A15). `--notarize <keychain-profile>` runs
`xcrun notarytool submit --keychain-profile <p> --wait <artifact>`, and the guard tests exactly the
value the next line reads — which is the trap `refs/node/tools/osx-notarize.sh` falls into, guarding
on three environment variables it never uses. It is **UNVERIFIED end to end**: notarisation needs an
Apple account, which is precisely the credential M6 does without. The App Store Connect API-key form
is not implemented — `status/open-todos/README.md` carries it, with what was measured.

**Stapling, the bundle seal and the hardened runtime landed with ADR 0040**, and they are not at the
same confidence level — which is the distinction worth keeping, because "no macOS host of its own"
was the reason given for all three and it is only true of the first two. The ad-hoc `macos-suites`
leg IS a macOS host: it has MEASURED that `codesign` accepts `--options runtime --entitlements` with
`--sign -`, that the seal lands in `Contents/_CodeSignature/` (four components on macos-26) and that
it changes nothing else in the payload, and that `codesign --verify --strict` accepts the BUNDLE on
both arches. The ZIP round trip with a seal in it is measured too (below); `notarytool` and `stapler`
need an Apple account. `status/open-todos/README.md` carries what is left with its measurements.

**BOTH CONTAINERS ARE READ BACK BY SOMETHING THAT IS NOT OURS**, and the round trip is what the seal
existed for. `tests/e2e/ship-signing`'s darwin half signs a payload and then, per format:
`ditto -x -k` extracts the archive this tree wrote and `codesign --verify --deep --strict` runs on
what came out (all four `_CodeSignature/` components intact, the launcher still `0755`); `hdiutil
attach -nobrowse -readonly` mounts the image this tree asked `hdiutil` to write and the same verify
runs on the bundle INSIDE it, with `mount` asserted to report `read-only, noowners`. The same three
rows were then run against a real GTK application on darwin-arm64 / macOS 27 — `gjsify ship darwin
--sign -`, 121 of 1252 payload files signed ad-hoc, the seal written — and the app OPENS A WINDOW
from both containers with `PATH=/usr/bin:/bin:/usr/sbin:/sbin` and every `DYLD_*`,
`GI_TYPELIB_PATH`, `GJSIFY_GTK_RUNTIME`, `NODE_GI_NATIVE`, `GJSIFY_GI_LIBRARY_PATH` and
`XDG_DATA_DIRS` unset (`interpreter:`/`gtk-runtime:` naming paths inside the extracted bundle,
`chrome: ok`, `render: 480x320 17207`, `done: 0`). Two defects surfaced on the way there and both
are fixed here: `dirs.native` moved OUT of Apple's `Contents/Frameworks`, whose nested-code scan
reads a version-named directory as a versioned bundle and refuses the seal; and the ad-hoc identity
is granted `disable-library-validation`, because library validation compares TEAM IDs and an ad-hoc
signature has none. Both are measured, with the numbers and the reproductions, in
[ADR 0040](adr/0040-gui-launcher-and-the-macos-seal.md)'s amendment of 2026-09-30.

|the `<App>.app` is SEALED after every Mach-O inside it is signed. The reason it was not is recorded
in ADR 0040 as a factual error rather than a deferral: Apple's extended-attribute rule is for a
LOOSE file, and TN3126 puts a *"bundle without a Mach-O image"* — which is what a script-launcher
`.app` is — in `Contents/_CodeSignature/`, as regular files a plain zip carries. `signPayload` now
permits exactly those additions and refuses every other one; `partitionSignedFileSet` is the pure
function that decides it, and the only half of the seal checkable without a Mac
|`--options runtime` and `--entitlements` on both identities, `--timestamp` on a named one only. The
hardened runtime is a code-directory bit, which an ad-hoc signature has; a timestamp is a CMS
countersignature over a certificate, which it has not. `entitlements` is a FUNCTION of the identity:
four of the reference's six on both, `disable-library-validation` on `-` alone, and `get-task-allow`
on neither — notarisation refuses it, and the library-validation one is § A4's premise measured FALSE
for ad-hoc, which has no team for the loader to match
|`xcrun stapler staple` runs after a successful notarisation on the formats whose container can hold
a ticket — `canCarryTicket` in `formats.ts`. The `.dmg` can; the `.zip` cannot, and Apple's own
remedy (staple the items that went into the archive, then re-create it) is printed instead of a
claim
|**the `.app` is notarised and stapled BEFORE the image is built from it** (#162). A ticket stapled
only to the `.dmg` stays behind when the user drags the `.app` out, which then asks Gatekeeper over
the network on every first launch. The order is `stapler(1)`'s: sign bundle → notarise a zip of it →
`stapler staple` the `.app` on disk → `hdiutil` → sign image → notarise image → staple image.
Stapling does not invalidate the bundle's signature and nothing signs the bundle afterwards.
`stapleBundleBeforeImage` (`dmg.ts`) owns the middle three as injected steps, so the ORDER is
unit-tested off macOS. Only `macos-app-dmg` changes; `macos-app` (a directory, never notarised) and
`macos-app-zip` (cannot carry a ticket) are as before. **UNVERIFIED on a Mac**: the real
`notarytool` / `stapler` run; the macOS CI job is the only cover
|the `.dmg` CONTAINER is signed with `codesign --force --sign <id>` (`--timestamp` on a named
identity), after `hdiutil` and before `notarytool`, because a stapled ticket does not survive a
later `codesign`. Without it the image is notarised and stapled and `spctl -a -t open` still rejects
it with "no usable signature" — measured, ADR 0024's amendment of 2026-10-29. The volume carries an
`Applications → /Applications` link beside the bundle, written on the packing host and checked by
`verify-dmg.py`

## Every file artifact gets a release record (ADR 0124)

`packOne` ends by writing `<artifact>.gjsify-release.json` beside each FILE artifact
(`utils/ship/release-record.ts`): the signature kind (`none`, `adhoc`, `identity` with its name),
whether notarisation and stapling FINISHED, the `sha256` and size of the bytes on disk after the last
step that wrote into them, the layout OS, the arch (`noarch` for a payload with no native code) and
the CLI version. A directory artifact gets none; it is never a release asset. A step that fails
throws first, so a record never claims what did not happen.

The record is for whoever publishes the artifact: upload it beside its file. `@gjsify/site` reads it
to decide whether a macOS or Windows download needs the "open anyway" hint, and believes it only when
its `sha256` equals the `digest` GitHub computed for the asset — a record anyone could have written
proves nothing about bytes it does not hash to. No record, a mismatch, or an ad-hoc signature all
read as unsigned; on macOS only `notarized` silences the hint, on Windows a named signature does.

## `DistroFormatId` is not `FormatId`

A `.deb` says `Depends: gir1.2-gtk-4.0`, an `.rpm` says `Requires: gtk4`, and both are package
names in a distribution's namespace. A Flatpak has no such field: it declares ONE dependency, its
runtime, in the manifest — and inside that runtime a typelib is either present or nothing on the
system provides it, so there is no package to name and no gap a name could close.

So `deriveDepends` and `warnAboutGjsFloor` take a `DistroFormatId`, the descriptor answers
`depends: DistroFormatId | null`, and the three `Record<DistroFormatId, …>` tables
(`SCHEMA_COMPILER_PACKAGE`, `GJS_FLOOR_IS_DEBIAN_NEWS`, `TYPELIB_PACKAGES`'s rows) stay total.
`DistroFormatId` is `Extract<FormatId, 'deb' | 'rpm'>` rather than a fresh union so it cannot
outlive `FormatId`; the other direction is covered by `depends` being a REQUIRED descriptor field.

This is the hazard `check-ship-format-vocabulary.mjs` records from the other side, and it was
already paid for once: two ternaries in `depends.ts` meant a third format silently took rpm's
package name into a Debian `Depends:`, at exit 0.

## What flatpak-builder actually does — measured, 1.4.10, 2026-08-26

Each of these had a plausible wrong answer and flatpak-builder reports none of them. Run against
`org.gnome.Platform//50` on Fedora 44.

1. **An absolute `path` on a `dir` source works.** The alternative — paths relative to the manifest
   — would have forced the manifest to live inside the output root and broken
   `--from-stage --out <elsewhere>`, where the stage and the artifacts have no common ancestor.
2. **`skip` on a `dir` source works**, and it is what keeps `.gjsify-ship-stage.json` out of
   `/app`. Without it the stage's own closure ships as payload: `cp -a stage/.` copies dotfiles,
   and nothing downstream would ever complain about one extra file.
3. **`cp -a` preserves the mode.** `ostree ls` reported `-00755` for `bin/<name>` and `-00644` for
   the rest, so the launcher stays executable — the same property `readStage` protects for the deb
   and rpm paths, arrived at by a completely different route.
4. **`flatpak-builder --show-manifest` is NOT a validator** and must not be used as one. It
   accepted an unknown source property (`skipp`) and `buildsystem: "nonsense"` at exit 0. It reads
   and normalises JSON; that is all it proves.
5. **flatpak-builder installs the dereferenced manifest at `/app/manifest.json` itself.** That file
   is its addition, not a leak from the payload, and `tests/e2e/ship-flatpak` asserts it so nobody
   removes it as one.
6. **Nothing compiles a settings schema by itself.** The module copies the stage, which carries
   `*.gschema.xml` only, and meson's `gnome.post_install()` left with meson. The installed app then
   finds no schema. So the module ends with `glib-compile-schemas --strict` when the stage holds one,
   in the sandbox, where the SDK always has the tool.

The real oracle is `flatpak build-import-bundle` into a FRESH ostree repo plus `ostree ls -R`,
which prints a path, a mode and a size per file — ostree parses a static delta this tree never
wrote. `tests/e2e/ship-flatpak` runs that tier where `flatpak-builder`, `flatpak`, `ostree` and the
GNOME runtime all exist (a workstation, not this project's Fedora CI image) and PRINTS the skip
where they do not. Two tiers always run: the structural one, and one that executes the module's own
`build-commands` under `sh` against a temp prefix, with two negative controls — dropping `skip`
must put the sidecar in `/app`, and `cp -a stage /app/` (no `/.`) must lose the launcher. A
comparison that cannot fail proves nothing.

## The `gjsify.flatpak` deprecation window

ADR 0024 § 8 makes it a condition of the migration: "`gjsify.flatpak` is a published config
contract, so the keys move with a deprecation window in which both spellings resolve and the old
one warns." `utils/ship/flatpak-config.ts` is that window, and only part of the block is in it.

| keys | status |
|---|---|
| `runtime`, `runtimeVersion`, `sdkExtensions`, `appendPath`, `finishArgs`, `cleanup` | MOVED to `gjsify.ship.flatpak.*`; the old spelling resolves and warns, removed in `LEGACY_FLATPAK_KEYS_REMOVED_IN` |
| `AppMetadata` (`name`, `summary`, `developer`, `categories`, `license`, …) | NOT deprecated. Both blocks extend `AppMetadata` by design — § 8's own words are "those files are not Flatpak's, they are the app's" — so this is an alias, not a legacy spelling. Warning on it would print for every project that has a `gjsify.flatpak` block at all |
| `lockfile`, `ciContainer`, `ciBranches`, `flathubRepo`, `modules`, `extraModules`, `command` | untouched: they belong to `gjsify flatpak <sub>`, whose own move to `gjsify ship flatpak <sub>` is a separate item in `status/open-todos/README.md`. Deprecating them now would warn on commands that have not moved |

**The window has TWO sides, and only building one is a trap.** The six build keys are read by
`gjsify flatpak init` and `flatpak ci` as well, and those commands have NOT moved. So a project that
did what the warning told it and moved the keys would have lost them there: `flatpak init` falls back
to its own defaults and writes a manifest against a different `org.gnome.Platform` version, with
different finish-args, into a file the project commits — at exit 0. Both command groups therefore
resolve through the same `pickFlatpakBuildKeys`, so "both spellings resolve" is true of every reader
of these keys and the advice is safe to follow.

Fallback is per-KEY, not per-block, so a project migrating one key at a time does not lose the five
it has not moved yet. It is also a LOOP over `MIGRATED_FLATPAK_KEYS` rather than six hand-written
picks: written out, the constant was the one unbound copy of this vocabulary — a key added to it with
nothing reading it compiled fine and was simply not in the window, and the only test that mentioned
the constant compared it to a literal copy of itself — and that is also what makes the warning actionable: it names the keys still
coming from the old block rather than telling the reader a block is deprecated and leaving them to
diff it by hand.

The precedent is `utils/normalize-bundler-options.ts`, the `esbuild` → `bundler` shim, and it is
followed including its DEFECT: that warning names a removal version (0.5.0) the tree is many minors
past, so its header now has to say "removing the shim means fixing that string too". Here the
version is one exported constant the message reads and a spec asserts, so the plan and the warning
cannot drift apart silently.

`gjsify.ship.flatpak` deliberately has NO `modules` / `extraModules`. Under `ship` the module list
IS the staged payload, and an escape hatch injecting arbitrary build modules would put a second
staging model back in the tree — which is the one thing ADR 0024 § 8 gates the whole migration on.
A project that has to BUILD something inside the sandbox still has `gjsify flatpak init` +
`gjsify flatpak build`, unchanged.

## `gjsify flatpark`: a FlatPark package from a stage

`gjsify ship --stage` then `ship --from-stage` produce a `linux-tar-flatpak` artifact and its release
record. `gjsify flatpark [project] --out <dir>` turns the stage plus that record into a complete
`registry/<app-id>/` directory (manifest with extra-data, `apply_extra.sh`, `resolve-update.sh`,
desktop, metainfo, icon, `flatpark.yml`). Flags: `--stage`, `--release-dir`, `--repo`, `--tag-prefix`
(default `v`). It writes files only, output is byte-identical across runs, and `url`/`sha256`/`size`
come from the record, never from the network. See [ADR 0143](adr/0143-gjsify-flatpark-writes-a-flatpark-package.md).

## Development profile

`gjsify build|ship --profile development` (env `GJSIFY_PROFILE`, set by `ship` for the project's own
build) builds the app as a second app, like GNOME's Meson `-Dprofile=development`:

- id `<id>.Devel`, name `<name> (Dev)`, version from `git describe` (`0.7.0-3-gabc1234`; `~` form in `.deb`/`.rpm`). Derived once in `resolveShipSettings`, so desktop file, metainfo, icon and schema file names follow (`utils/profile.ts`).
- icon: black-and-yellow diagonal stripe over the lower part, composed as SVG and clipped to the icon area; symbolic icons stay untouched, non-SVG icons warn (`utils/ship/devel-icon.ts`, `utils/ship/develop.ts`).
- GSettings schemas and a hand-written metainfo move to the Devel id (`id`, `path`, `<id>`, `<launchable>`, the component `<name>`; the developer name stays).
- defines `__GJSIFY_PROFILE__`, `__GJSIFY_APP_ID__`, `__GJSIFY_APP_NAME__`, `__GJSIFY_APP_VERSION__`; runtime half in `@gjsify/adwaita-app` (`profile.ts`); a platform-free package (app core, a store) imports it from `@gjsify/adwaita-app/profile`, which pulls in no `gi://`, instead of mirroring it.
- **Never pass `--profile` after a bundle** (`gjsify run x.gjs.mjs --profile development`): `gjs` takes it as its own profiler flag, writes a file named `development` into the cwd and never hands it to the app. `gjsify run` refuses it and names `GJSIFY_PROFILE=development`.

## `apk`: Alpine and postmarketOS (#2660)

Hand-written in `utils/ship/apk.ts`, like `.deb`/`.rpm`: no `abuild`, no `apk` on the packing host.
`layoutOs: 'linux'`, prefix `/usr`, `finishOn: ['linux']`, so `defaultFormatIds('linux')` stays
`['deb', 'rpm']`; ask for it with `gjsify ship --target apk`. Output: `<name>-<version>-r<release>.<arch>.apk`.

- **Layout**: two gzip members, control then data. No signature member: install with
  `apk add --allow-untrusted`. Signing needs a user-owned RSA key and is not done.
- **Control tar has no end-of-archive blocks** (apk would read them as the end of the package).
  `.PKGINFO` carries `datahash`, the sha256 of the data member's gzip bytes.
- **Every data file is preceded by a PAX header `APK-TOOLS.checksum.SHA1`**; without it apk 2.x
  refuses with "file format is obsolete (e.g. missing embedded checksum)".
- **Scripts**: `.post-install` and `.post-deinstall` run the same cache refresh as deb/rpm, only if the
  payload needs one.
- **Versions**: `-r<N>` must be numeric (`apkRelease`); a `~rc.1` prerelease becomes `_rc1`, and only
  `_alpha`, `_beta`, `_pre`, `_rc` exist (`apkVersion` refuses the rest). Bounds are `name>=ver`.
- **Arch**: `x64`→`x86_64`, `arm64`→`aarch64`, `arm`→`armv7`, `ia32`→`x86`, `ppc64`→`ppc64le`, archless → `noarch`.
- **Dependencies**: `TYPELIB_PACKAGES` gains an `apk` column (measured on Alpine edge; e.g. `Gtk-4.0`→`gtk4.0`,
  `WebKit-6.0`→`webkit2gtk-6.0`), plus the `GstApp-1.0` row for all three formats (#2764).
  `gjsify.ship.depends.apk` and `typelibPackages.<ns>.apk` are the project-side escape hatches; a row
  without `apk` is an unmapped namespace for this format.
- **Recommends are dropped**: apk has no soft dependency.
