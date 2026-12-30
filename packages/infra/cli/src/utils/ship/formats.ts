// The per-format table. Everything that differs between the formats outside the
// archive container itself lives here as DATA, so a new format is a row rather
// than an edit across the stager, the overlay builder and the artifact namer.
//
// Flatpak is the row that proves the claim: ADR 0024 § 2 predicted "the whole
// difference between a Flatpak and an `.rpm` is a four-line prefix map", and
// this file is where that turned out to be one `prefix: '/app'`, one arch table
// and one filename. What it also proved is what the design did NOT predict —
// a format can be host-bound (§ A3), so `host` is a descriptor field now.

import { isOnPath } from '../check-system-deps.js';
import { APPIMAGE_TOOL } from './appimage.js';
import { SNAP_BASE, SNAP_TOOL } from './snap.js';
import { DMG_TOOL } from './dmg.js';
import { LAYOUTS, LAYOUT_NAMES, type Layout } from './layout.js';
import { SCHEMA_COMPILER, SCHEMA_COMPILER_HINT } from './schemas.js';
import { apkRelease, apkVersion } from './version.js';
import type { FormatDescriptor, FormatId, HostOs, PackSettings, RequiredTools } from './types.js';

// `process.arch` → the format's architecture name. Taken from dpkg's own
// `data/cputable` and rpm's arch table. `arm` cannot be told apart from
// `armel` by a running process, and Debian's hard-float port is what anything
// current actually runs, so `armhf` is the default rather than a guess.
const DEBIAN_ARCH: Record<string, string> = {
    x64: 'amd64',
    arm64: 'arm64',
    ia32: 'i386',
    arm: 'armhf',
    riscv64: 'riscv64',
    ppc64: 'ppc64el',
    s390x: 's390x',
};

const RPM_ARCH: Record<string, string> = {
    x64: 'x86_64',
    arm64: 'aarch64',
    ia32: 'i686',
    arm: 'armv7hl',
    riscv64: 'riscv64',
    ppc64: 'ppc64le',
    s390x: 's390x',
};

function lookupArch(table: Record<string, string>, arch: string, label: string): string {
    const mapped = table[arch];
    if (!mapped) {
        throw new Error(
            `gjsify ship: no ${label} architecture is known for \`process.arch\` "${arch}". ` +
                `Known: ${Object.keys(table).join(', ')}.`,
        );
    }
    return mapped;
}

// Flatpak's own vocabulary, which is ostree's: `flatpak --supported-arches` on
// x86_64 answers `x86_64` then `i386`, and a ref is `app/<id>/<arch>/<branch>`.
// Deliberately short — a name this table does not know is refused rather than
// guessed, because the arch is not a label here, it is part of the ref the
// bundle is exported under and installed from.
const FLATPAK_ARCH: Record<string, string> = {
    x64: 'x86_64',
    arm64: 'aarch64',
    ia32: 'i386',
    arm: 'arm',
};

function debArch(arch: string, archIndependent: boolean): string {
    return archIndependent ? 'all' : lookupArch(DEBIAN_ARCH, arch, 'Debian');
}

// Alpine's names are `uname -m`'s, like rpm's, but a TABLE OF ITS OWN: `arm` is `armv7`
// (armhf is the 32-bit hard-float port apk calls `armhf`), and `ia32` is `x86`.
const APK_ARCH: Record<string, string> = {
    x64: 'x86_64',
    arm64: 'aarch64',
    ia32: 'x86',
    arm: 'armv7',
    riscv64: 'riscv64',
    ppc64: 'ppc64le',
    s390x: 's390x',
};

function apkArch(arch: string, archIndependent: boolean): string {
    return archIndependent ? 'noarch' : lookupArch(APK_ARCH, arch, 'Alpine');
}

function rpmArch(arch: string, archIndependent: boolean): string {
    return archIndependent ? 'noarch' : lookupArch(RPM_ARCH, arch, 'RPM');
}

/**
 * Flatpak has no `noarch`, so `archIndependent` is ignored — and that is a
 * measured difference, not an oversight.
 *
 * `all`/`noarch` exist because apt and dnf REFUSE a package whose architecture
 * is not the machine's. Flatpak asks the opposite question: every ref names an
 * arch, `flatpak install` resolves the one matching the host, and an app with no
 * arch is not installable at all. So a payload of pure JavaScript still ships as
 * `app/<id>/x86_64/stable` — which is also what Flathub does for every
 * interpreted app it hosts.
 */
function flatpakArch(arch: string, _archIndependent: boolean): string {
    return lookupArch(FLATPAK_ARCH, arch, 'Flatpak');
}

/**
 * `process.arch` → the name appimagetool uses, which is `uname -m`'s.
 *
 * A TABLE OF ITS OWN even though it currently equals `RPM_ARCH` on every row it
 * has, and the reason is that the two answer different questions: rpm's is a
 * package-manager namespace with `noarch`, `i686` and `ppc64le` in it, while this
 * one is the string appimagetool puts in `$ARCH` and matches against the runtimes
 * it can embed. Sharing the table would make an rpm row addition silently claim
 * an AppImage architecture that has no runtime — `ppc64le` is exactly that case
 * today. So the short list is the honest one, and an arch not in it is REFUSED
 * rather than guessed, which is `FLATPAK_ARCH`'s rule for `FLATPAK_ARCH`'s reason:
 * the value ends up in a filename a user is asked to download.
 *
 * `archIndependent` is IGNORED, like Flatpak's and unlike deb's and rpm's. There
 * is no `noarch` AppImage: the file BEGINS with an ELF runtime, so a payload of
 * pure JavaScript still ships in an x86-64 executable and labelling it otherwise
 * would name a file nothing can run.
 */
const APPIMAGE_ARCH: Record<string, string> = {
    x64: 'x86_64',
    arm64: 'aarch64',
    ia32: 'i686',
    arm: 'armhf',
};

function appImageArch(arch: string, _archIndependent: boolean): string {
    return lookupArch(APPIMAGE_ARCH, arch, 'AppImage');
}

/**
 * `process.arch` → the name snapd and the store use. Its own table for the AppImage's reason:
 * `amd64` is Debian's spelling and happens to match, but this one is the store's vocabulary
 * and gains rows (`armhf`, `s390x`) on the store's schedule, not apt's.
 */
const SNAP_ARCH: Record<string, string> = { x64: 'amd64', arm64: 'arm64' };

function snapArch(arch: string, _archIndependent: boolean): string {
    return lookupArch(SNAP_ARCH, arch, 'Snap');
}

/**
 * `process.arch` → the `uname -m` spelling a tarball name carries (and the
 * Flatpak arch the `-flatpak` variant is consumed under). `archIndependent` is
 * IGNORED: the name is a download label and Flatpak has no `noarch`.
 */
const LINUX_TAR_ARCH: Record<string, string> = { x64: 'x86_64', arm64: 'aarch64' };

function linuxTarArch(arch: string, _archIndependent: boolean): string {
    return lookupArch(LINUX_TAR_ARCH, arch, 'Linux tarball');
}

/**
 * `process.arch` → the name Apple's tools use.
 *
 * Two rows, because two architectures exist: `x86_64` and `arm64` are what
 * `uname -m`, `lipo -archs` and a Mach-O `cputype` all report on the machines
 * macOS runs on. Anything else is REFUSED rather than passed through, for the
 * reason the Flatpak table gives: an unknown value would end up in a filename a
 * user is asked to download, labelling an artifact for a machine that does not
 * exist. Note this is not `arm64` verbatim from `process.arch` by coincidence —
 * it happens to agree, and the day `process.arch` gains a spelling Apple does
 * not use, this table is where it is caught.
 */
const MACOS_ARCH: Record<string, string> = { x64: 'x86_64', arm64: 'arm64' };

/**
 * A `.app` carries no `noarch`, and unlike Flatpak that is not because the
 * format forbids one — it is because `archIndependent` answers the wrong
 * question here.
 *
 * `all`/`noarch` exist so apt and dnf do not refuse a pure-JavaScript package on
 * a machine of another architecture. Nothing gatekeeps a `.app`: it is dragged
 * into `/Applications` and run. What the label is FOR is the download a user
 * picks between, and that is a claim about which Mac the bundle runs on — which,
 * once M2b stages a runtime, is architecture-specific whatever the JavaScript is.
 * Naming the arch on a payload that happens to be portable is honest; naming
 * `noarch` on one that will not be is not.
 */
function macosArch(arch: string, _archIndependent: boolean): string {
    return lookupArch(MACOS_ARCH, arch, 'macOS');
}

/**
 * `process.arch` → the name Windows and everything that targets it use.
 *
 * TWO ROWS now. `wingtk/gvsbuild` still publishes x64 assets only, but ADR 0089
 * builds the arm64 GTK prefix from our `gjsify/gvsbuild` fork in CI, and
 * `@gjsify/gtk-runtime-win32-arm64` + `@gjsify/node-runtime-win32-arm64` exist —
 * the two packages a Windows/ARM artifact stages (#1117, closed by this row).
 *
 * `x64` and `arm64` map to themselves, and unlike the macOS table that is not a
 * coincidence to be caught later: both are the spelling Node's own release
 * archives use (`node-v24.20.0-win-{x64,arm64}.zip`), the spelling a
 * `windows-11-arm` runner's architecture is, and the spelling `--arch` already
 * accepts everywhere else in this command. `%PROCESSOR_ARCHITECTURE%` says
 * `AMD64`/`ARM64` and nothing a user downloads is named after that spelling.
 */
const WINDOWS_ARCH: Record<string, string> = { x64: 'x64', arm64: 'arm64' };

function windowsArch(arch: string, _archIndependent: boolean): string {
    return lookupArch(WINDOWS_ARCH, arch, 'Windows');
}

/**
 * What a Windows program-directory name may not be.
 *
 * THREE RULES, not one, because Win32 forbids three different things and an
 * earlier draft called the character class "the Win32 reserved set" while
 * `windowsProgramDirName('CON')`, `'Demo.'` and `'Demo '` all sailed through —
 * each of them producing exactly the failure this check exists to prevent:
 *
 *  * the reserved CHARACTERS, plus the control range (a `*` or a `?` cannot be
 *    created or extracted at all);
 *  * the reserved DEVICE names, with or without an extension — `CON`, `PRN`,
 *    `AUX`, `NUL`, `COM1`-`COM9`, `LPT1`-`LPT9` are devices at every path, so
 *    `CON\app\app.node.mjs` is not a path;
 *  * a trailing dot or space, which the Win32 API silently STRIPS — so the
 *    directory an installer creates is not the one the launcher's `%~dp0`
 *    resolves against.
 *
 * Refused HERE rather than on the Windows machine, because that machine is on the
 * other side of a download: the artifact assembles at exit 0 on Linux, uploads,
 * and fails on a stranger's box. Same shape and same reason as `layout.ts`'s
 * `BUNDLE_NAME_FORBIDDEN`, one OS over — and a wider rule, because Windows
 * reserves more than HFS+ does.
 */
const WINDOWS_NAME_FORBIDDEN = /[<>:"/\\|?*]/;

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/**
 * Does this name break one of the three rules?
 *
 * The control range is a code-point test rather than a fourth character class:
 * `no-control-regex` refuses `\u0000-\u001f` inside a literal — correctly, since a
 * control character in a regex is almost always a typo — and the exception here is
 * that the characters ARE the subject. Saying so in code costs one comparison and
 * spends no lint suppression.
 */
function windowsNameIsUnusable(name: string): boolean {
    if (WINDOWS_NAME_FORBIDDEN.test(name) || WINDOWS_RESERVED_NAMES.test(name)) return true;
    if (/[. ]$/.test(name)) return true;
    return [...name].some((char) => (char.codePointAt(0) ?? 0) < 0x20);
}

/**
 * The directory `windows-dir` produces, and the top level `windows-dir-zip` puts
 * its entries under.
 *
 * ONE function with TWO readers, deliberately: the zip has to expand to the same
 * directory the other row writes, and two literals would be two names a user is
 * asked to believe are one.
 */
export function windowsProgramDirName(settings: PackSettings): string {
    const name = settings.name;
    // EMPTY FIRST, and it is not defensive: `resolveShipSettings` derives the name
    // as `metadata.name ?? titleCase(binaryName)`, and `??` passes `''` straight
    // through. An empty name makes `windows-dir` write into the output root itself
    // and gives the zip no top level at all — which is precisely the scattering
    // `windows-dir-zip` synthesises one to prevent, reproduced at exit 0 by the
    // function that prevents it. Neither oracle catches it either: `verify-app-zip.sh`
    // takes `basename` of the directory it is handed and would compare the archive
    // against the output root.
    if (name.trim() === '') {
        throw new Error(
            'gjsify ship: the windows layout has no name to call the program directory — ' +
                '`gjsify.ship.name` (or the package name it is derived from) is empty. The artifact IS a ' +
                'directory and its zip expands into one, so an empty name would unpack `app\\`, `share\\` and ' +
                'the launcher loose into whatever folder the user was in.',
        );
    }
    if (windowsNameIsUnusable(name)) {
        throw new Error(
            `gjsify ship: the windows layout would put this app in a directory called "${name}", and Windows ` +
                'cannot hold it: it reserves < > : " / \\ | ? * and the control characters, reserves CON, PRN, ' +
                'AUX, NUL, COM1-9 and LPT1-9 as device names at every path, and silently strips a trailing dot ' +
                'or space.\n' +
                '    The artifact would assemble here and be unextractable — or extract under a different name ' +
                'than\n' +
                '    the launcher resolves against. Set `gjsify.ship.name` to the display name you want on disk.',
        );
    }
    return name;
}

/**
 * The tools ONE host needs for a format, whichever shape the row declares.
 *
 * The one place the union in {@link RequiredTools} is opened, so a caller cannot
 * read the map and get `undefined.filter` or read the array on a row that has a
 * map. An OS the map does not name answers `[]` — not because nothing is needed
 * there, but because {@link assertHostCanFinish} has already refused that host by
 * the time this is asked, and inventing a tool list for a host that cannot finish
 * the format would answer a question nobody may ask.
 */
export function requiredToolsOn(tools: RequiredTools, host: string): readonly string[] {
    if (Array.isArray(tools)) return tools as readonly string[];
    return (tools as Readonly<Partial<Record<HostOs, readonly string[]>>>)[host as HostOs] ?? [];
}

/**
 * Every tool any host could need for a format — the question `installHint`'s
 * presence is gated on.
 *
 * Deliberately NOT what {@link assertToolsInstalled} checks. "Does this row need a
 * hint at all" is a property of the ROW; "is this tool here" is a question about
 * one machine, and answering the first with the second would let a row declare a
 * Windows-only tool and no hint, because the gate happened to run on Linux.
 */
export function allRequiredTools(tools: RequiredTools): readonly string[] {
    if (Array.isArray(tools)) return tools as readonly string[];
    return Object.values(tools as Readonly<Partial<Record<HostOs, readonly string[]>>>).flat();
}

/**
 * Why a format's runtime provides the interpreters it does — one string per
 * RUNTIME STORY, three stories under nine rows.
 *
 * These are PRINTED: `assertFormatCanRunInterpreter` puts the row's own sentence
 * in front of an author whose project cannot ship this way. Per row they were
 * five redundant copies of one paragraph, so a correction on one row would have
 * left the two beside it telling that author something else about the same fact.
 */
// Neither interpreter is restricted on `deb`/`rpm`: `Depends: gjs` and
// `Depends: nodejs` are both satisfiable from any distribution's own archive, so
// the artifact's runtime is the machine's.
const DISTRO_INTERPRETER_GAP =
    'a distro package declares its interpreter as a dependency instead of carrying one, and every ' +
    'distribution ships both';

const MACOS_INTERPRETER_GAP =
    'a `.app` a stranger downloads has to CARRY its interpreter, and there is no relocatable GJS to ' +
    'put in one — `packages/node-gi/scripts/build-gtk-runtime-darwin.mjs` records "GJS ships no ' +
    'relocation", which is why ADR 0024 § 4 derives Node on macOS and stage 7 is what would change it';

const WINDOWS_INTERPRETER_GAP =
    'there is no GJS host on Windows at all (ADR 0024 § 4) — not a system one to depend on and not a ' +
    'relocatable one to carry — so a `--app gjs` payload cannot be shipped this way. That is why ' +
    '§ 4 derives Node here, and why `@gjsify/node-runtime-win32-x64` exists';

/**
 * rpm's `share/licenses/<name>/LICENSE` — eight of the nine rows.
 *
 * `deb` is the one that does not, and the one with a POLICY: Debian § 12.5 puts
 * the copyright at `share/doc/<package>/copyright` and lintian errors without it.
 * Nothing dictates a location for the other eight, so they share one shape and
 * the layout map does the rest.
 */
const SHARE_LICENSE_DEST = (binaryName: string): string => `share/licenses/${binaryName}/LICENSE`;

/** `.deb` and `.rpm` are written by this tree, so they exec nothing and read back with GNU tools. */
const WRITTEN_HERE = (readWith: readonly string[]): FormatDescriptor['host'] => ({
    finishOn: 'any',
    requiredTools: [],
    oracle: { readWith, readOn: ['linux'], selfReading: false },
});

export const FORMATS: Record<FormatId, FormatDescriptor> = {
    deb: {
        id: 'deb',
        layoutOs: 'linux',
        prefix: '/usr',
        host: WRITTEN_HERE(['ar', 'tar', 'dpkg-deb', 'lintian']),
        depends: 'deb',
        interpreters: ['gjs', 'node'],
        interpreterGap: DISTRO_INTERPRETER_GAP,
        // Debian policy § 12.5: every package ships its copyright in
        // /usr/share/doc/<package>/copyright, and lintian errors without it.
        licenseDest: (binaryName) => `share/doc/${binaryName}/copyright`,
        licenseKind: 'debian-copyright',
        // Debian Policy § 4.4. `.Debian` and not plain `changelog` because
        // `deb.ts` writes `Version: <version>-<release>`, i.e. a Debian
        // revision, i.e. a non-native package — which is the half of lintian's
        // `no-changelog … (non-native package)` that names the FILE.
        changelogDest: (binaryName) => `share/doc/${binaryName}/changelog.Debian.gz`,
        archName: debArch,
        fileName: (s: PackSettings, archLabel: string) => `${s.binaryName}_${s.version}-${s.release}_${archLabel}.deb`,
        artifactKind: 'file',
    },
    rpm: {
        id: 'rpm',
        layoutOs: 'linux',
        prefix: '/usr',
        host: WRITTEN_HERE(['rpm', 'rpm2cpio', 'cpio']),
        depends: 'rpm',
        interpreters: ['gjs', 'node'],
        interpreterGap: DISTRO_INTERPRETER_GAP,
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: rpmArch,
        fileName: (s: PackSettings, archLabel: string) => `${s.binaryName}-${s.version}-${s.release}.${archLabel}.rpm`,
        artifactKind: 'file',
    },
    apk: {
        id: 'apk',
        layoutOs: 'linux',
        prefix: '/usr',
        // Written here like deb and rpm, but OPT-IN: a bare `gjsify ship` on Linux keeps emitting
        // deb + rpm, and an `.apk` is asked for by name (`gjsify ship --target apk`).
        host: {
            finishOn: ['linux'],
            requiredTools: [],
            oracle: { readWith: ['tar', 'apk'], readOn: ['linux'], selfReading: false },
        },
        depends: 'apk',
        interpreters: ['gjs', 'node'],
        interpreterGap: DISTRO_INTERPRETER_GAP,
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: apkArch,
        fileName: (s: PackSettings, archLabel: string) =>
            `${s.binaryName}-${apkVersion(s.version)}-r${apkRelease(s.release)}.${archLabel}.apk`,
        artifactKind: 'file',
    },
    flatpak: {
        id: 'flatpak',
        layoutOs: 'linux',
        // The one-line difference ADR 0024 § 2 promised. Nothing in the payload
        // changes: the launcher derives its prefix at runtime (§ 3), so the same
        // staged `bin/<name>` works under /usr and under /app.
        prefix: '/app',
        host: {
            // A single-file bundle is an OSTree static delta, and the only writer
            // of one is `flatpak build-bundle`. Unlike the `.dmg` (§ A6) that is
            // not an OS restriction: flatpak runs on Linux, so the format is
            // Linux-bound the way the app itself is.
            finishOn: ['linux'],
            requiredTools: ['flatpak-builder', 'flatpak'],
            installHint:
                'Fedora: `sudo dnf install flatpak flatpak-builder`, Debian/Ubuntu: ' +
                '`sudo apt install flatpak flatpak-builder`',
            oracle: {
                // `flatpak build-import-bundle` into a FRESH repo, then
                // `ostree ls -R`: ostree parses the delta this tree never wrote,
                // and prints a path + mode + size per file. Measured on this
                // workstation — that listing is what the e2e suite compares
                // against the staged payload.
                readWith: ['flatpak', 'ostree'],
                readOn: ['linux'],
                selfReading: false,
            },
        },
        // A Flatpak's one dependency is its runtime, named in the manifest. See
        // `DistroFormatId`: there is no `Depends:` field here to under-declare,
        // which also means the unmapped-namespace refusal ADR 0024 § 6 built for
        // deb and rpm has nothing to say about this format.
        depends: null,
        // GJS ONLY. `org.gnome.Platform` ships `gjs`; Node is a build-time SDK
        // extension, not a runtime — see the field's doc on `FormatDescriptor`.
        interpreters: ['gjs'],
        interpreterGap:
            'a Flatpak runs against `org.gnome.Platform`, which ships `gjs` and no `node`. Node exists only ' +
            'as `org.freedesktop.Sdk.Extension.node2x`, and that extension puts node on the BUILD path, not ' +
            'in the runtime — so the artifact would install and then fail at `exec node`',
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: flatpakArch,
        // Named after the APP ID, not the binary: the id is the ref the file
        // installs as, and it is what `flatpak install ./file.flatpak` prints.
        fileName: (s: PackSettings, archLabel: string) => `${s.appId}-${s.version}-${s.release}.${archLabel}.flatpak`,
        artifactKind: 'file',
    },
    // THE FOURTH CONTAINER OVER THE LINUX TREE, and the first row added to this
    // table that needed NOTHING staged: `deb`, `rpm` and `flatpak` already wrap
    // this exact payload, so ADR 0024 § 2's "one payload, a handful of layouts"
    // is here a row plus a packer and no change to `plan.ts` at all. ADR 0024
    // § 9 deferred it and § A24 lifts the deferral; `appimage.ts`'s header
    // carries the argument, and the short form is that the two promises an
    // AppImage can keep with no relocatable Linux closure — no install, no root
    // — are the two nothing else in this table offers, and the third is
    // DECLARED rather than implied.
    appimage: {
        id: 'appimage',
        layoutOs: 'linux',
        // `/usr`, exactly as the `.deb` — and that is the whole layout difference
        // between the two formats. An AppImage mounts its squashfs and the AppDir's
        // `usr/` becomes the prefix, which the staged launcher computes for itself
        // (ADR 0024 § 3): `readlink -f "$0"` then two `dirname`s, measured inside a
        // mount as `/tmp/.mount_xxxx/usr`. So the same `bin/<name>` works under
        // `/usr`, under `/app` and under a mountpoint nobody chose.
        prefix: '/usr',
        host: {
            // Linux-bound the way the Flatpak row is, and NOT the way the `.dmg`
            // is: the container is an ELF runtime for Linux with a Linux filesystem
            // behind it, so the format is bound the way the application is.
            finishOn: ['linux'],
            // THE SCHEMA COMPILER IS DECLARED HERE, and this row is the one place
            // in the table where it sits on a PACK path. It used to be absent, on
            // an argument that read well and was false: "this layout has an install
            // step in every other format, and `compileSchemasForStage` has already
            // run at assembly time, so declaring the compiler here would refuse a
            // `--from-stage` pack that works." The second clause never held.
            // `compileSchemasForStage` is skipped for `layout.os === 'linux'` —
            // deliberately, because the Linux stage is SHARED with the `.deb` and
            // the `.rpm`, whose `share/glib-2.0/schemas` is the SYSTEM directory
            // that a postinst compiles and that our cache must never be installed
            // over. So no Linux stage carries `gschemas.compiled`, a `--from-stage`
            // AppImage pack has to produce it, and this row needs the tool.
            //
            // MEASURED, not reasoned: Learn6502 0.8.0's first CI-built AppImage
            // shipped `eu.jumplink.Learn6502.gschema.xml` with nothing beside it
            // and died at `Gio.Settings.new()` on the first line it ran.
            //
            // AND ONLY THIS ONE OF THE FOUR, which is the question the fix had to
            // answer next and which is measured rather than argued.
            // `cacheRefreshCommands` (`scripts.ts`) names four install-time steps,
            // and an AppImage runs none of them. Three DEGRADE and one ABORTS:
            //
            //   * `glib-compile-schemas` — ABORTS. GSettings refuses a schema
            //     directory holding a source with no cache; there is no fallback.
            //   * `gtk-update-icon-cache` — does not. Measured against the rebuilt
            //     0.8.0 image on GTK 4 / glib 2.88.3: with `XDG_DATA_DIRS` pointing
            //     at the mounted `usr/share` and no `icon-theme.cache` anywhere,
            //     `Gtk.IconTheme.has_icon('eu.jumplink.Learn6502')` is `true` — and
            //     `false` for a name that is not there, so the probe discriminates.
            //     GTK scans the directory; the cache is a lookup optimisation.
            //   * `update-desktop-database`, `update-mime-database` — about a
            //     SYSTEM database an install writes into. An AppImage is not
            //     installed, so there is nothing for them to update: what a desktop
            //     reads is the entry at the AppDir root, via the runtime's own
            //     integration.
            //
            // `share/locale` needs no step on any layout — the launcher exports
            // `GJSIFY_LOCALE_DIR` and gettext reads the `.mo` directly.
            requiredTools: [APPIMAGE_TOOL, SCHEMA_COMPILER],
            // A URL AND NOT A PACKAGE NAME, and it is the first hint in this table
            // that has to be. `flatpak-builder` and `msitools` are in Fedora and in
            // Debian; `appimagetool` is in neither, so pointing at a distro would
            // send the reader to an `E: Unable to locate package`. The `--stage`
            // half is repeated here because it is the answer for a CI image that is
            // not going to grow a hand-installed binary. The compiler IS packaged,
            // so its half of the hint is the ordinary one.
            installHint:
                'no distribution packages appimagetool — take the release from ' +
                'https://github.com/AppImage/appimagetool/releases, `chmod +x` it and put it on PATH as ' +
                '`appimagetool`; or assemble here with `gjsify ship linux --stage` and pack where it is. ' +
                `The schema compiler is packaged: ${SCHEMA_COMPILER_HINT}`,
            oracle: {
                // TWO READERS, NEITHER OF THEM appimagetool AND NEITHER OF THEM THE
                // ARTIFACT'S OWN RUNTIME — which is what `--appimage-offset` and
                // `--appimage-extract` would be, the format reading what the format
                // wrote (ADR 0024 § A3).
                //
                //   * CPython reads the ELF SECTION-HEADER TABLE for the offset the
                //     filesystem starts at — `e_shoff + e_shnum * e_shentsize`,
                //     twelve bytes of `struct.unpack_from`, straight out of the ELF
                //     specification. Measured against `--appimage-offset` on a real
                //     artifact: 944632 both ways. That agreement is the
                //     discriminator for the whole container, because a truncated or
                //     empty image has no squashfs superblock there. `python3` and
                //     NOT `readelf`, which the first draft of this row declared and
                //     `verify-appimage.py` never execs — the field names the tools
                //     the oracle RUNS, and binutils is not one of them here. Same
                //     reader family the two `macos-app` rows already declare.
                //   * `unsquashfs` (squashfs-tools) then lists the filesystem at
                //     that offset with names, modes and sizes, which
                //     `.github/ship-oracle/verify-appimage.py` compares against the
                //     stage manifest. A different PROGRAM from the bundled
                //     mksquashfs appimagetool packs with, and the leg that runs it
                //     is the Linux one that already reads the `.deb`.
                readWith: ['python3', 'unsquashfs'],
                readOn: ['linux'],
                selfReading: false,
            },
        },
        // No `Depends:` FIELD — which is not the same as no dependencies, and this
        // row is the one place in the table where that distinction has teeth. A
        // `.deb` declares `gir1.2-gtk-4.0` and apt refuses to install without it;
        // an AppImage has nowhere to write that down, so `appImageHostRequirements`
        // derives the same set from the same scan and `ship` PRINTS it while
        // `AppRun` carries the interpreter half as a refusal. See `depends.ts`'s
        // `DistroFormatId`: this is `null` because there is no field, never because
        // there is nothing to say.
        depends: null,
        // BOTH, like `deb` and `rpm` and for the same reason: the interpreter comes
        // from the machine. The difference from those two is that nothing declares
        // it — see the `depends` note above and `interpreterGap` below.
        interpreters: ['gjs', 'node'],
        interpreterGap:
            'an AppImage carries the application and takes its interpreter from the host, exactly as a distro ' +
            'package does — but with no dependency field to declare it in, so the requirement is printed at ' +
            'pack time and checked by `AppRun` at launch instead',
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: appImageArch,
        // The BINARY name, like the `.dmg` and the two zips and for their reason:
        // this artifact is a DOWNLOAD that lands in a browser's folder beside other
        // files, so it carries the version and the architecture and avoids the
        // spaces a display name may contain. Not the app id, which is the Flatpak's
        // convention because a Flatpak ref IS the id; an AppImage installs as
        // nothing and is addressed by its path.
        fileName: (s: PackSettings, archLabel: string) =>
            `${s.binaryName}-${s.version}-${s.release}.${archLabel}.AppImage`,
        artifactKind: 'file',
        // THE ONLY ROW THAT SETS IT. appimagetool refuses an AppDir with no
        // `.desktop` at its root, and `kind: 'cli'` stages none by design — a
        // refusal `gjsify.ship.kind` decides on its own, so it belongs before the
        // build beside the tool gate rather than after it inside the packer.
        requiresDesktopEntry: true,
    },
    // THE SIXTH CONTAINER OVER THE LINUX TREE (ADR 0149). Unlike the AppImage it
    // bundles no runtime: `gnome-core26` is the closure, as `org.gnome.Platform` is
    // for the Flatpak. Unlike `deb`/`rpm` it is written by a host tool, so the oracle
    // reads it with `unsquashfs` — a program this tree did not write and snapcraft
    // does not run. The file-level comparison script is not written yet (ADR 0149).
    snap: {
        id: 'snap',
        layoutOs: 'linux',
        // `/usr` inside the snap, the AppImage's layout and for its reason: the staged
        // launcher computes its own prefix from `readlink -f "$0"`.
        prefix: '/usr',
        host: {
            finishOn: ['linux'],
            // The compiler is on the pack path for the AppImage's reason: no Linux stage
            // carries `gschemas.compiled`, and GSettings aborts without it.
            requiredTools: [SNAP_TOOL, SCHEMA_COMPILER],
            installHint:
                `\`sudo snap install ${SNAP_TOOL} --classic\` (snapcraft is a snap; ${SNAP_BASE} builds need ` +
                'Ubuntu 26.04 with `GJSIFY_SNAP_DESTRUCTIVE=1`, or LXD without it); or assemble here with ' +
                `\`gjsify ship linux --stage\` and pack where snapcraft is. The schema compiler is packaged: ${SCHEMA_COMPILER_HINT}`,
            oracle: { readWith: ['unsquashfs'], readOn: ['linux'], selfReading: false },
        },
        depends: null,
        // GJS ONLY: `gnome-core26` ships `gjs` and no `node`.
        interpreters: ['gjs'],
        interpreterGap:
            'a snap runs against the `gnome-core26` platform snap, which ships `gjs` and no `node`, and the ' +
            'payload bundles no interpreter',
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: snapArch,
        fileName: (s: PackSettings, archLabel: string) => `${s.binaryName}_${s.version}_${archLabel}.snap`,
        artifactKind: 'file',
    },
    // THE FIFTH CONTAINER OVER THE LINUX TREE, and the first with no install
    // step and no prefix at all: a gzip'd tar whose single top directory is
    // `<binaryName>-<version>-linux-<arch>/`. It is a download to unpack anywhere,
    // and the launcher computes its own prefix, so the same `bin/<name>` works.
    // It is NOT a replacement for `.deb`/`.rpm` and NOT self-contained: it takes
    // its interpreter from the machine, like them, with no field to declare it.
    //
    // No install step also means no postinst to compile the schemas, so the packer
    // does it. The compiler is not in `requiredTools`: only a payload WITH schemas
    // needs it, and `runSchemaCompiler` names it when it is missing.
    //
    // `finishOn: ['linux']` and not `'any'` although nothing is exec'd, and the
    // reason is `defaultFormatIds`: `'any'` is what makes a bare `gjsify ship` on
    // Linux build a row, and that set is exactly `deb` + `rpm` today. Opt-in
    // through `--target` or `gjsify.ship.targets`, like `appimage` and `flatpak`.
    'linux-tar': {
        id: 'linux-tar',
        layoutOs: 'linux',
        // No install prefix: the packer names the top directory. Unused by it.
        prefix: '',
        host: {
            finishOn: ['linux'],
            requiredTools: [],
            oracle: {
                // This tree's own `parseTar` reads the artifact back in the unit
                // suite; the e2e suite reads it with GNU `tar`, which shares no code
                // with the writer (ADR 0024 § A3).
                readWith: ['tar'],
                readOn: ['linux'],
                selfReading: false,
            },
        },
        depends: null,
        interpreters: ['gjs', 'node'],
        interpreterGap:
            'a tarball carries the application and takes its interpreter from the host, exactly as a distro ' +
            'package does — but with no dependency field to declare it in',
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: linuxTarArch,
        fileName: (s: PackSettings, archLabel: string) => `${s.binaryName}-${s.version}-linux-${archLabel}.tar.gz`,
        artifactKind: 'file',
    },
    // THE FLATPAK-OPTIMISED VARIANT, a second row and not a flag. The files are
    // identical; what differs is the CONTRACT: this archive is meant to be an `extra-data` source under
    // `org.gnome.Platform`, which provides gjs and GTK, so nothing is bundled.
    // A row keeps `defaultFormatIds`, `--target`, the closed vocabulary and
    // `TARGETS` table-driven; a flag would need a second axis in all four.
    'linux-tar-flatpak': {
        id: 'linux-tar-flatpak',
        layoutOs: 'linux',
        prefix: '',
        host: {
            finishOn: ['linux'],
            requiredTools: [SCHEMA_COMPILER],
            installHint: `The schema compiler is packaged: ${SCHEMA_COMPILER_HINT}`,
            oracle: { readWith: ['tar'], readOn: ['linux'], selfReading: false },
        },
        depends: null,
        // GJS ONLY, like the Flatpak row: the runtime ships `gjs`, not `node`.
        interpreters: ['gjs'],
        interpreterGap:
            'the archive is meant to run under `org.gnome.Platform`, which ships `gjs` and no `node`, and it ' +
            'bundles no interpreter',
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: linuxTarArch,
        // A name of its own: both variants of one build must be able to sit in one
        // `out/` directory.
        fileName: (s: PackSettings, archLabel: string) =>
            `${s.binaryName}-${s.version}-linux-${archLabel}-flatpak.tar.gz`,
        artifactKind: 'file',
    },
    // ── macOS (#1354 M2a) ────────────────────────────────────────────────
    //
    // TWO ROWS FOR ONE TREE, and the pair is what `layoutOs` was added for. The
    // bundle and the zip around it wrap the same staged `<App>.app`; they differ
    // only in whether the artifact is a directory a user drags or a file a user
    // downloads. Both are `finishOn: 'any'` — the `.dmg` that is not is the third
    // row below (ADR 0024 § A6, #1354 M4).
    //
    // NEITHER IS SIGNED BY DEFAULT, and unsigned is a deliverable rather than an
    // omission this table hides: `codesign` is macOS-only, so a bundle assembled
    // on Linux is unsigned by construction and Gatekeeper quarantines it on a
    // stranger's Mac. M6 has since landed and holds the other half — `gjsify ship
    // --from-stage --sign <identity>` on a macOS host re-signs the whole Mach-O
    // closure inside the stage (`utils/ship/signing.ts`, § A4). `SIGNERS` is keyed
    // by LAYOUT, so these two rows cannot disagree about their signature.
    'macos-app': {
        id: 'macos-app',
        layoutOs: 'darwin',
        // The bundle IS the prefix. `Contents/` hangs directly off the artifact,
        // so unlike `/usr` or `/app` there is nothing above it — and unlike those
        // two, the launcher does not derive this at runtime: it walks up from
        // `Contents/MacOS` (see `renderAppBundleLauncher`), because a `.app` can
        // be anywhere and `/Applications` is a convention, not a path.
        prefix: '',
        host: {
            // Assembled anywhere, packed anywhere: everything here is a file copy.
            finishOn: 'any',
            // …with ONE exception, and it is the honest one. A non-Linux layout
            // has no install step, so `gschemas.compiled` has to be produced while
            // the tree is being assembled or the bundle aborts at its first
            // `Gio.Settings.new()` (`utils/ship/schemas.ts`). `glib-compile-schemas`
            // is GLib's own and runs on all three OSes, so declaring it does NOT
            // make the format host-bound — `assertToolsInstalled` is deliberately
            // separate from `assertHostCanFinish` for exactly this shape.
            requiredTools: [SCHEMA_COMPILER],
            installHint: SCHEMA_COMPILER_HINT,
            oracle: {
                // CPython's `plistlib` — a DIFFERENT implementation family from
                // the XML this tree writes, and already precedent here
                // (`.github/ship-oracle/verify-modes.py`). Measured on this
                // workstation against a plist with a `<key>` and no value:
                // `plistlib.load` exits 1 naming the line, `plistutil -i` exits 0
                // and prints `<dict/>`, and `xmllint --noout` exits 0 because
                // well-formedness is a weaker question. So `plistlib` is the
                // oracle and the other two are not.
                readWith: ['python3'],
                readOn: ['linux', 'darwin'],
                selfReading: false,
            },
        },
        // No package list. macOS resolves nothing for an app: whatever the bundle
        // does not carry, it finds on the machine or it does not run — which is
        // what makes M2b (staging a runtime) the milestone that matters, not a
        // dependency field.
        depends: null,
        // NODE ONLY, and it is a measured limit rather than caution.
        // `packages/node-gi/scripts/build-gtk-runtime-darwin.mjs` records that GJS
        // ships no relocation, so there is no relocatable GJS to put inside a
        // bundle a stranger downloads (ADR 0024 § 4, stage 7). A `--app gjs`
        // payload therefore cannot be shipped this way, and
        // `assertFormatCanRunInterpreter` says so by name instead of producing a
        // bundle that dies at `exec gjs`.
        interpreters: ['node'],
        interpreterGap: MACOS_INTERPRETER_GAP,
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: macosArch,
        // The DISPLAY name, not the binary: this artifact is the thing a user
        // drags into `/Applications`, and its name is what the Finder shows.
        fileName: (s: PackSettings) => `${s.name}.app`,
        artifactKind: 'directory',
    },
    'macos-app-zip': {
        id: 'macos-app-zip',
        layoutOs: 'darwin',
        prefix: '',
        host: {
            finishOn: 'any',
            // The ZIP is written by this tree (`utils/ship/zip.ts`), so the only
            // tool here is the schema compiler the layout needs — see the row
            // above. Writing the archive ourselves is what keeps `zipinfo` an
            // INDEPENDENT reader rather than the other half of a `zip`/`unzip`
            // round trip; same argument ADR 0024 § A3 makes for the deb and rpm.
            requiredTools: [SCHEMA_COMPILER],
            installHint: SCHEMA_COMPILER_HINT,
            oracle: {
                // `zipinfo -l`, not `unzip -Z1`. The failure that matters for a
                // distributed `.app` is a launcher extracted 0644 that will not
                // run, and `-Z1` prints NAMES ONLY — it is structurally blind to
                // it. `zipinfo` prints the Unix mode (`-rwxr-xr-x`) and ships in
                // the same `unzip` package, which is already in the CI image.
                readWith: ['zipinfo'],
                readOn: ['linux', 'darwin'],
                selfReading: false,
            },
        },
        depends: null,
        interpreters: ['node'],
        interpreterGap: MACOS_INTERPRETER_GAP,
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: macosArch,
        // The BINARY name here and the display name above, deliberately. This one
        // is a download: it lands in a browser's downloads folder beside other
        // files, so it carries the version and the arch, and it avoids the spaces
        // a display name may contain.
        //
        // AND THE OPERATING SYSTEM, which the extension does not name. Every other
        // row's suffix names exactly one platform — `.deb`, `.rpm`, `.flatpak`,
        // `.dmg`, `.msi` — and `.zip` names none, so this row and `windows-dir-zip`
        // are the only two artifacts in the table a user cannot tell apart by
        // looking at them. Before this token they were separated by nothing but a
        // coincidence between two unrelated arch tables (`MACOS_ARCH` maps x64 to
        // `x86_64`, `WINDOWS_ARCH` to `x64`), which put a bare `…-1.arm64.zip` on a
        // release page beside a Windows zip with no way to choose — and would have
        // had the two formats silently overwrite each other in `ship/out/` the day
        // a Windows/arm64 row became possible, an upstream blocker (#1117) being
        // all that stood in the way. `macos`, not `darwin`, for the same reason
        // `MACOS_ARCH` writes `x86_64` rather than `x64`: this label is read by
        // whoever downloads the file, never by `process.platform`.
        fileName: (s: PackSettings, archLabel: string) =>
            `${s.binaryName}-${s.version}-${s.release}.macos.${archLabel}.zip`,
        artifactKind: 'file',
    },
    // ── macOS (#1354 M4) ─────────────────────────────────────────────────
    //
    // THE THIRD CONTAINER OVER THE SAME TREE, and the first row in this table
    // whose `finishOn` is a real restriction rather than a statement about where
    // the application runs. The two rows above wrap the `<App>.app` in nothing
    // and in a zip, both of which this tree writes; this one wraps it in a UDIF
    // image over an HFS+ volume, which nothing in this tree can write and which
    // `hdiutil` — macOS-only — can. ADR 0024 § A1 is that sentence; § A6 is why
    // writing one ourselves stays rejected.
    'macos-app-dmg': {
        id: 'macos-app-dmg',
        layoutOs: 'darwin',
        // The BUNDLE is still the prefix. A `.dmg` is a volume around the same
        // `<App>.app` the two rows above produce, so nothing in the payload moves
        // — which is the whole claim ADR 0024 § 2 makes about a new format, and
        // the third macOS row is where it stops being a prediction.
        prefix: '',
        host: {
            // THE FIRST `finishOn` THAT IS NOT ABOUT THE APPLICATION. Flatpak is
            // Linux-bound because flatpak runs on Linux; this is darwin-bound
            // because the only UDIF writer in existence is on darwin. A stage
            // assembled on Linux crosses with `--stage` / `--from-stage`, and
            // `assertHostCanFinish`'s refusal names that route.
            finishOn: ['darwin'],
            // `hdiutil` ALONE, and the omission is the decision: the two rows
            // above also declare `glib-compile-schemas`, which is an ASSEMBLY
            // tool — `schemas.ts` runs it while the tree is staged, because a
            // non-Linux layout has no install step to run it later. This is the
            // first row whose pack phase is separated from its assembly by a HOST
            // boundary, and `assertToolsInstalled` fires on the pack path only. So
            // declaring the compiler here would refuse a `--from-stage` pack on a
            // Mac with no GLib — a pack that works, because `gschemas.compiled` is
            // already in the stage that arrived. The assembly-time absence is
            // still caught, by `compileSchemasForStage`'s own ENOENT refusal, on
            // the host that can act on it.
            requiredTools: [DMG_TOOL],
            // Not a package name, because there is none: `hdiutil` ships with
            // macOS and exists nowhere else. `assertHostCanFinish` has already
            // refused every non-darwin host by the time this can fire, so the only
            // reader of this hint is on a Mac whose `/usr/bin` is broken.
            installHint:
                '`hdiutil` is part of macOS and cannot be installed elsewhere — on a Mac it is /usr/bin/hdiutil, ' +
                'so an absent one means a broken installation rather than a missing package',
            oracle: {
                // NOT `hdiutil verify`, which is hdiutil reading what hdiutil
                // wrote (ADR 0024 § A3 names this format as the case). THREE
                // readers, all on Linux, none of them Apple's and none of them
                // ours:
                //
                //   * `7z l` — 7-Zip's own `Dmg` handler over the UDIF container,
                //     then its `HFS` handler over the volume inside. Measured on
                //     ubuntu-24.04's 7-Zip 23.01: `Dmg`, `HFS` and `APFS` are all
                //     in `7z i`.
                //   * `dmg2img` — an independent UDIF decoder that writes the raw
                //     volume out, so the next reader gets a filesystem rather than
                //     an archive listing.
                //   * `fsck.hfsplus` (hfsprogs) — Apple's fsck_hfs sources built
                //     for Linux, which walks the catalog, the extents overflow
                //     file and the volume bitmap. This is the reader that
                //     distinguishes "a file is listed" from "the volume is
                //     structurally sound".
                //
                // `readOn: ['linux']` and not darwin, deliberately: a reader on
                // the packing host is worth less, and the leg that runs these is
                // the bare `ubuntu-latest` one that already reads the `.deb`.
                readWith: ['7z', 'dmg2img', 'fsck.hfsplus'],
                readOn: ['linux'],
                selfReading: false,
            },
        },
        // No package list — macOS resolves nothing for an app, exactly as the two
        // rows above record.
        depends: null,
        // NODE ONLY, inherited from the tree this wraps rather than decided here:
        // the image carries the same bundle, and there is no relocatable GJS to
        // put in one.
        interpreters: ['node'],
        interpreterGap: MACOS_INTERPRETER_GAP,
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: macosArch,
        // The BINARY name, version and arch — the zip's convention and not the
        // bundle's, because this artifact is a DOWNLOAD: it lands in a browser's
        // folder beside other files. The display name is what the VOLUME carries
        // (`dmgVolumeName`), which is the name a user actually reads, in the
        // Finder window the image mounts into.
        fileName: (s: PackSettings, archLabel: string) => `${s.binaryName}-${s.version}-${s.release}.${archLabel}.dmg`,
        artifactKind: 'file',
    },
    // ── Windows (#1354 M3) ───────────────────────────────────────────────
    //
    // THE SAME PAIR ONE OS OVER, and the differences from the macOS pair are all
    // the OS's rather than ours:
    //
    //   * the DIRECTORY is not the stage root. A `<App>.app` is dragged to
    //     `/Applications` as one object, so `Layout.root` puts it in the stage; a
    //     Windows program directory is laid INTO `C:\Program Files\<Publisher>\<App>`
    //     by an installer that picks the parent, so the stage IS its contents
    //     (`layout.ts` records that asymmetry). Which means the ZIP has to
    //     SYNTHESISE the top level the `.app` zip inherits — without it the archive
    //     expands to a bare `app\`, `share\` and `<name>.cmd` scattered into
    //     whatever directory the user was in.
    //   * there is no `Info.plist` and no metadata file at all: what a Windows
    //     installer says about an application lives in the `.msi`'s own tables
    //     (#1354 M5), which is why `Layout.metadata` answers `[]` here.
    //   * `x64` alone, and the blocker is a package of ours we have not built —
    //     see `WINDOWS_ARCH`.
    //
    // NEITHER IS SIGNED BY DEFAULT, and Windows is the softer of the two asymmetries
    // ADR 0024 § A5 records: Gatekeeper BLOCKS an unsigned `.app`, while SmartScreen
    // only WARNS until per-file download reputation accrues. So an unsigned program
    // directory is a usable artifact in a way an unsigned `.app` is not. `--sign`
    // reaches these rows through `SIGNERS.win32` (signtool — argv unit-tested, the
    // invocation itself UNVERIFIED, since no run here has ever held a certificate);
    // the `.msi` around this tree is the third row below.
    'windows-dir': {
        id: 'windows-dir',
        layoutOs: 'win32',
        // The program directory IS the prefix, and — unlike `/usr` or `/app` — the
        // launcher derives it at run time from `%~dp0` rather than having it baked,
        // because an installer, a portable unzip and a build tree put it in three
        // different places.
        prefix: '',
        host: {
            // Assembled anywhere, packed anywhere: everything here is a file copy.
            // Windows enters at the RUNNING proof, not at the packing.
            finishOn: 'any',
            // The same one exception the `.app` has, for the same reason: a non-Linux
            // layout has no install step, so `gschemas.compiled` is produced while
            // the tree is assembled or the app aborts at its first `Gio.Settings.new()`.
            requiredTools: [SCHEMA_COMPILER],
            installHint: SCHEMA_COMPILER_HINT,
            oracle: {
                // TWO READERS, because the artifact has two halves and no single
                // reader covers both.
                //
                // `cmd` is the authoritative one and it runs on exactly one OS:
                // `cmd.exe` is the only thing that reads a batch launcher, and
                // nothing on Linux parses one. That is why M3's proof is a
                // `windows-latest` leg that unzips this directory and starts the
                // app — assert-the-toolkit-is-absent-first, like
                // `windows-batteries-included`.
                //
                // `python3` is the Linux-runnable half: CPython reads the PE
                // headers of everything the directory CARRIES (`node.exe`, the
                // gvsbuild DLL closure), which is a different implementation
                // family from both PE readers in this repository — the CLI's
                // `readBinaryArch` and `manifest-conformance/lib/binary.mjs`. It
                // reads what the staging DID; it cannot read what the launcher
                // MEANS.
                readWith: ['cmd', 'python3'],
                readOn: ['linux', 'win32'],
                selfReading: false,
            },
        },
        // No package list. Windows resolves nothing for an application: whatever
        // the directory does not carry, it finds on the machine or it does not run
        // — and on Windows "on the machine" is emptier than on macOS, since there
        // is no Homebrew and no system GTK at all.
        depends: null,
        // NODE ONLY, and here it is not even a relocation question: there is NO GJS
        // host on Windows at all (ADR 0024 § 4), so a `--app gjs` payload has
        // nothing anywhere that could run it.
        interpreters: ['node'],
        interpreterGap: WINDOWS_INTERPRETER_GAP,
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: windowsArch,
        // The DISPLAY name: this artifact is the directory an installer lays down
        // and a user browses to, so it is named the way the application is.
        fileName: (s: PackSettings) => windowsProgramDirName(s),
        artifactKind: 'directory',
    },
    'windows-dir-zip': {
        id: 'windows-dir-zip',
        layoutOs: 'win32',
        prefix: '',
        host: {
            finishOn: 'any',
            requiredTools: [SCHEMA_COMPILER],
            installHint: SCHEMA_COMPILER_HINT,
            oracle: {
                // `zipinfo -l`, the same independent reader the `.app` zip uses and
                // for the same reason: this tree WRITES the archive
                // (`utils/ship/zip.ts`), so a `zip`/`unzip` round trip would be the
                // two halves of one package agreeing with each other.
                //
                // What it is asked here is a DIFFERENT question, though, and the
                // difference is the OS's: a POSIX mode means nothing to Windows,
                // which decides executability from the extension. What can go wrong
                // with THIS archive is the top level — entries written at the root
                // expand into whatever directory the user was in — so the reader is
                // pointed at the names first and the modes second (the modes still
                // matter to anyone unzipping the artifact on Linux or macOS to
                // inspect it).
                readWith: ['zipinfo'],
                readOn: ['linux', 'darwin'],
                selfReading: false,
            },
        },
        depends: null,
        interpreters: ['node'],
        interpreterGap: WINDOWS_INTERPRETER_GAP,
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: windowsArch,
        // The BINARY name here and the display name above, exactly as the macOS
        // pair splits them: this one is a download that lands in a browser's
        // folder beside other files, so it carries the version and the arch and
        // avoids the spaces a display name may contain.
        //
        // …and the OS, for the reason spelled out on the `macos-app-zip` row it was
        // copied from: `.zip` is the one container this table puts on more than one
        // operating system, so it is the one name that has to say which. `windows`
        // rather than `win32` — the spelling is the user's, like the `x64` this row
        // keeps because Node's own archives, gvsbuild's assets and the runner label
        // all use it.
        fileName: (s: PackSettings, archLabel: string) =>
            `${s.binaryName}-${s.version}-${s.release}.windows.${archLabel}.zip`,
        artifactKind: 'file',
    },
    // ── The Windows installer (#1354 M5) ─────────────────────────────────
    //
    // The THIRD row over the windows layout, and the first in this table whose
    // producer is not this tree. It wraps the same program directory the two rows
    // above wrap; what it adds is the three things a directory cannot do — put
    // itself somewhere, give a user something to click, and come off again.
    //
    // ONE AUTHORED `.wxs`, TWO COMPILERS, and that pair is the whole design (ADR
    // 0024 § A6). `msitools` ships `wixl` AND `msiinfo`, so a wixl-only path would
    // be our writer read back by its own package — `selfReading` with extra steps.
    // Instead the document `utils/ship/msi.ts` renders is compiled by `wixl` on
    // Linux and by WiX v3 on Windows, and each backend's output is read by the
    // OTHER family: `msiexec` (Microsoft's own installer service) installs and RUNS
    // the wixl-built file, `msiinfo` reads back the WiX-built one. Neither leg is a
    // package agreeing with itself.
    //
    // A HAND-WRITTEN MSI STAYS REJECTED, and the reason is specific rather than
    // effort. The three constraints that forced the hand-written `.deb`/`.rpm`
    // writers — must run under GJS, must run offline, the CI image is Fedora — have
    // no subject here: § 4 records that there is NO GJS host on Windows at all, so
    // there is no sandbox in which an `.msi` would have to be produced without
    // distro packages. ≈1 300 lines for nothing this milestone can spend.
    //
    // MSIX STAYS REJECTED until a certificate exists. An unsigned one cannot be
    // installed at all, and a self-signed cert dropped into `TrustedPeople` buys a
    // green leg that proves the leg trusts itself.
    msi: {
        id: 'msi',
        layoutOs: 'win32',
        // Same empty prefix as the directory it wraps, and for a sharper reason
        // here: the install location is a RUNTIME decision. `INSTALLDIR` resolves
        // to `%ProgramFiles%\<App>` by default and to whatever `msiexec
        // INSTALLDIR=…` names otherwise, so a prefix baked at pack time would be a
        // claim the installer is free to contradict. The launcher never needed one
        // anyway — it derives its own from `%~dp0`.
        prefix: '',
        host: {
            // BOTH, and that is the measured answer rather than the ADR's
            // either/or. § A5 wrote "`.msi` is `'any'` if we write it and
            // `['win32']` if WiX does", which was the choice between a hand-written
            // writer and a WiX-only one. The third option is the one that gets an
            // independent reader on both legs: two backends over one document, so
            // the format is finishable on Linux AND on Windows and neither host has
            // to send its stage to the other. `darwin` is deliberately absent —
            // Homebrew does package `msitools`, but nothing in this repository has
            // ever run it there, and a row that claims a host no leg exercises is
            // the shape a `--target msi` on a Mac fails at pack time for.
            finishOn: ['linux', 'win32'],
            // A MAP, not a list, and `RequiredTools` exists for this row alone. The
            // schema compiler is on both sides because it is the LAYOUT's, exactly
            // as on the two rows above — a windows stage has no install step, so
            // `gschemas.compiled` is produced while the tree is assembled or the app
            // aborts at its first `Gio.Settings.new()`.
            //
            // `candle.exe`/`light.exe` carry their extension because `isOnPath` does
            // an `existsSync(join(dir, cmd))` and appends nothing: on Windows the
            // bare word `candle` is not a file, so a row spelling it that way would
            // refuse a host that has WiX installed.
            requiredTools: {
                linux: [SCHEMA_COMPILER, 'wixl'],
                win32: [SCHEMA_COMPILER, 'candle.exe', 'light.exe'],
            },
            installHint:
                `${SCHEMA_COMPILER_HINT}; the MSI compiler is Fedora: \`sudo dnf install msitools\`, ` +
                'Debian/Ubuntu: `sudo apt install msitools`, Windows: WiX Toolset v3.14 ' +
                '(https://github.com/wixtoolset/wix3/releases) with its `bin` directory on PATH',
            oracle: {
                // TWO READERS, ONE PER BACKEND, and each reads the file the OTHER
                // backend wrote — which is what makes `selfReading: false` true here
                // rather than merely declared.
                //
                // `msiexec` is Windows Installer itself: it INSTALLS the wixl-built
                // file into a prefix and the leg then runs the installed launcher.
                // Installing without running would prove the database parses, not
                // that it laid down something that works — and the artifact's whole
                // claim is the second one.
                //
                // `msiinfo` reads back the WiX-built file on Linux — `tables`,
                // `streams`, `export <table>`, `suminfo`. `suminfo` is what makes
                // the cross-check checkable rather than assumed: it prints the
                // producer (`Application: msitools 0.106.58-a155` on a wixl file),
                // so a leg can assert the file in front of it was NOT written by the
                // package reading it.
                readWith: ['msiexec', 'msiinfo'],
                readOn: ['win32', 'linux'],
                selfReading: false,
            },
        },
        // Windows resolves nothing for an application — see `windows-dir`. An
        // installer does not change that; it moves the same self-contained tree.
        depends: null,
        interpreters: ['node'],
        interpreterGap: WINDOWS_INTERPRETER_GAP,
        licenseDest: SHARE_LICENSE_DEST,
        licenseKind: 'plain',
        archName: windowsArch,
        // The BINARY name, like the zip beside it and for the same reason: this is a
        // download that lands in a browser's folder next to other files, so it
        // carries the version and the arch and avoids the spaces a display name may
        // contain. The DISPLAY name is what the installer lays down INSIDE — see
        // `windowsProgramDirName`, which both this row and `windows-dir` call.
        fileName: (s: PackSettings, archLabel: string) => `${s.binaryName}-${s.version}-${s.release}.${archLabel}.msi`,
        artifactKind: 'file',
    },
};

// DERIVED, never a second list. `FORMATS` is `Record<FormatId, …>`, so the
// compiler already refuses a `FormatId` with no descriptor — reading the keys
// back inherits that guarantee for free. Written out by hand this was the one
// unbound copy of the vocabulary: adding a format to `FormatId` and `FORMATS`
// compiled fine and left this list short, which would have made the new format
// missing from `--help` and REFUSED by `readStage` as an unknown id.
// Insertion order is stable for string keys, and `resolveFormats` sorts anyway.
export const FORMAT_IDS: FormatId[] = Object.keys(FORMATS) as FormatId[];

/**
 * What `gjsify ship <os>` builds when nothing said otherwise — every format that
 * wraps THAT OS's layout and needs no tool and no particular host.
 *
 * A SECOND derivation from the same table, and it has to be one: `FORMAT_IDS`
 * used to be both "every format that exists" and "every format to build by
 * default", which was the same list only while every format was `finishOn:
 * 'any'`. Adding Flatpak to `FORMAT_IDS` alone would have made a bare
 * `gjsify ship` demand `flatpak-builder` of every project that ever packaged a
 * `.deb` — and on a host without it, of every `release-cut.yml` run, which
 * packs `@gjsify/cli` itself on a bare ubuntu runner. A host-bound format is
 * opt-in through `--target` or `gjsify.ship.targets`; `--help` still lists all
 * of them.
 *
 * `layoutOs` is the SECOND criterion, and it is what the layout axis needed: a
 * `.app` and its zip and a Windows program directory are all `finishOn: 'any'`,
 * so on the one criterion a bare `gjsify ship` on Linux would start emitting
 * five artifacts (ADR 0024 issue #1354, open question 3). Answered with § A2's
 * positional rather than instead of it — the positional picks the layout, this
 * picks the formats that wrap it, and `gjsify ship` on Linux keeps emitting
 * exactly `deb` and `rpm`.
 *
 * An EMPTY answer is legal and is what darwin and windows give today: their
 * layouts assemble (`--stage`) and no format wraps them yet. `assemble` refuses
 * a pack with nothing to pack rather than exiting 0 having produced no artifact.
 */
export function defaultFormatIds(layoutOs: HostOs): FormatId[] {
    return FORMAT_IDS.filter((id) => FORMATS[id].layoutOs === layoutOs && FORMATS[id].host.finishOn === 'any');
}

/** `process.platform` token → the positional that selects it, so a message says `windows`, not `win32`. */
const LAYOUT_NAME_BY_OS: Record<string, string> = Object.fromEntries(
    LAYOUT_NAMES.map((name) => [LAYOUTS[name].os, name]),
);

/** Every format that wraps one OS's layout, tool-bound ones included. */
export function formatIdsFor(layoutOs: HostOs): FormatId[] {
    return FORMAT_IDS.filter((id) => FORMATS[id].layoutOs === layoutOs);
}

/**
 * Refuse a format this host cannot finish, BEFORE anything is built or written.
 *
 * `host` is injected so both branches are unit-testable from any machine — the
 * same reason `resolvePrebuildDirName` and `checkTypeSkew`'s readers are pure.
 * The message names the two-phase split rather than just saying no: the answer
 * to "I am on macOS and want a Flatpak" is `--stage` here and `--from-stage` on
 * a Linux runner, and a refusal that does not say so reads as "unsupported".
 */
export function assertHostCanFinish(format: FormatDescriptor, host: string = process.platform): void {
    const { finishOn } = format.host;
    if (finishOn === 'any' || (finishOn as readonly string[]).includes(host)) return;
    throw new Error(
        `gjsify ship: a ${format.id} artifact is packed on ${(finishOn as readonly HostOs[]).join(' or ')} and ` +
            `this host is ${host} (ADR 0024 § A1: a container is produced where its format's tool lives). ` +
            'Assembly is not host-bound, so the way across is the two-phase split: run ' +
            '`gjsify ship --stage` here, move `ship/stage/` to a ' +
            `${(finishOn as readonly HostOs[]).join('/')} runner, and finish with ` +
            `\`gjsify ship --from-stage <dir> --target ${format.id}\`.`,
    );
}

/**
 * Refuse a format whose tools are not installed, with the tool named.
 *
 * Separate from {@link assertHostCanFinish} because the two failures have
 * different fixes — one needs a different machine, the other needs a package —
 * and separate from the packer's own `notFound` handler because it fires BEFORE
 * a build: `gjsify ship` runs the project's `build` script first, and finding
 * out afterwards that `flatpak-builder` is absent costs the whole build.
 */
export function assertToolsInstalled(
    format: FormatDescriptor,
    present: (cmd: string) => boolean = isOnPath,
    host: string = process.platform,
): void {
    const tools = requiredToolsOn(format.host.requiredTools, host);
    const missing = tools.filter((tool) => !present(tool));
    if (missing.length === 0) return;
    // The install instruction is the DESCRIPTOR's, not this function's: hardcoded
    // here it was `dnf install flatpak flatpak-builder` for every format that
    // will ever need a tool, which is the branch this table exists to avoid.
    const hint = format.host.installHint;
    throw new Error(
        `gjsify ship: packing a ${format.id} on ${host} needs ${tools.join(' and ')}, and ` +
            `${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not on PATH. ` +
            `${hint === undefined ? 'Install it' : `Install it (${hint})`}, or drop this target — the other ` +
            `formats need no tools at all. \`gjsify ship --stage\` also works without ${missing.join('/')}: ` +
            'the payload is assembled by this CLI and only the container needs them.',
    );
}

/**
 * The shared half: names in, `FormatId`s out, with the two refusals that hold for
 * every caller.
 */
function parseFormatNames(raw: readonly string[], source: string): FormatId[] {
    const names = raw
        .flatMap((entry) => entry.split(','))
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0);
    // `Object.hasOwn`, not `in`: `in` walks the prototype chain, so
    // `--target constructor` resolved to `Object` and the refusal below never
    // fired — the run then died somewhere unrelated.
    const unknown = names.filter((name) => !Object.hasOwn(FORMATS, name));
    if (unknown.length > 0) {
        throw new Error(
            `gjsify ship: unknown target${unknown.length > 1 ? 's' : ''} ${unknown.join(', ')} in ${source}. ` +
                `Known targets: ${FORMAT_IDS.join(', ')}.`,
        );
    }
    const unique = [...new Set(names as FormatId[])].sort();
    // An empty list would otherwise stage the payload and pack nothing, exit 0,
    // and print no artifact line — a success that produced no artifact.
    if (unique.length === 0) {
        throw new Error(`gjsify ship: ${source} named no format. Known targets: ${FORMAT_IDS.join(', ')}.`);
    }
    return unique;
}

/**
 * Parse an explicit `--target deb,rpm` into a sorted, deduplicated descriptor list.
 *
 * A format belonging to another layout is an ERROR here, not a filter:
 * `gjsify ship darwin --target deb` is a mistake worth naming, and dropping it
 * silently would stage the darwin layout, pack nothing and exit 0 — the shape
 * the empty-list refusal above already exists to prevent, arriving through a
 * different door.
 *
 * The FLAG is what makes that the right answer, and it is the whole difference
 * from {@link configuredFormats}: a value typed on this command line is a claim
 * about THIS run.
 */
export function resolveFormats(raw: readonly string[], layout: Layout): FormatDescriptor[] {
    const unique = parseFormatNames(raw, '--target');
    const foreign = unique.filter((name) => FORMATS[name].layoutOs !== layout.os);
    if (foreign.length > 0) {
        const wrap = formatIdsFor(layout.os);
        // Deduplicated: two formats wrapping the same layout read as
        // "the linux/linux layout" without it.
        const foreignLayouts = [...new Set(foreign.map((name) => FORMATS[name].layoutOs))];
        throw new Error(
            `gjsify ship: ${foreign.join(', ')} ${foreign.length > 1 ? 'wrap' : 'wraps'} the ` +
                `${foreignLayouts.join('/')} layout and this run assembles the ${layout.name} one. ` +
                // The empty branch is unreachable from the three layouts that exist
                // — all of them have formats as of #1354 M3 — and is kept for the
                // day a fourth is added before a `FORMATS` row wraps it, which is
                // the state windows was in between M1 and M3.
                (wrap.length === 0
                    ? `No format wraps the ${layout.name} layout — \`gjsify ship ${layout.name} --stage\` ` +
                      'assembles it and stops.'
                    : `Formats for this layout: ${wrap.join(', ')}.`) +
                // One suggestion PER foreign layout. `foreign[0]`'s layout was
                // being offered for all of them, two lines under the dedup that
                // exists precisely because several are anticipated — so a mixed
                // `--target` would have printed a command that fails the same way.
                ` To build ${foreign.join(', ')}, name the layout each wraps: ` +
                `${foreignLayouts
                    .map(
                        (os) =>
                            `\`gjsify ship ${LAYOUT_NAME_BY_OS[os] ?? os} --target ` +
                            `${foreign.filter((name) => FORMATS[name].layoutOs === os).join(',')}\``,
                    )
                    .join(', ')}.`,
        );
    }
    return unique.map((name) => FORMATS[name]);
}

/**
 * The same names from `gjsify.ship.targets`, FILTERED to the current layout.
 *
 * A configured list is a project-level DEFAULT — "when I ship this, build these"
 * — written once and read by every run, so it cannot be a claim about a layout
 * the author had not heard of when they wrote it. Refusing it the way
 * {@link resolveFormats} refuses a flag makes the new positional unusable in
 * every project that has the key, and this repository is the proof: with
 * `targets: ["deb", "rpm"]` in `packages/infra/cli/package.json`,
 * `gjsify ship darwin --stage` exited 1 telling the author to run
 * `gjsify ship darwin --stage`. There was no `--target` value that got a darwin
 * stage out of such a project at all.
 *
 * Filtering is safe HERE and only here, because an empty result is not a silent
 * success: `assemble` refuses a PACK with nothing to pack, and a `--stage` run
 * legitimately wants exactly this — assemble the layout, wrap nothing.
 */
export function configuredFormats(
    raw: readonly string[],
    layout: Layout,
): { formats: FormatDescriptor[]; dropped: FormatId[] } {
    const named = parseFormatNames(raw, '`gjsify.ship.targets`');
    const kept = named.filter((name) => FORMATS[name].layoutOs === layout.os);
    // The dropped names are RETURNED rather than swallowed. The `--target` path
    // refuses by name; this one silently produced a shorter list, so a project
    // whose configured formats all belong to another layout got a stage and no
    // explanation of why nothing was packed.
    return {
        formats: kept.map((name) => FORMATS[name]),
        dropped: named.filter((name) => FORMATS[name].layoutOs !== layout.os),
    };
}

/**
 * Can this format's container hold a notarisation ticket?
 *
 * A SWITCH WITH A `never` GUARD and not a field, deliberately — the difference
 * from `FormatDescriptor.host` is who owns the fact. Where a format can be PACKED
 * is a property of this project's toolchain and belongs on the descriptor; whether
 * `stapler` will write a ticket into it is Apple's list, unchanged by anything
 * here, and six of the nine rows are only "no" because notarisation is a macOS
 * concept they have nothing to do with. Putting it in a `switch` keeps the answer
 * beside its citation and still makes a tenth format a compile error.
 *
 * `stapler(1)`: *"stapler works only with UDIF disk images, signed \"flat\"
 * installer packages, and certain code-signed executable bundles such as
 * \".app\"."* And Apple's notarisation guide for the exception that decides the
 * zip: *"While you can notarize a ZIP archive, you can't staple to it directly.
 * Instead, run stapler against each item that you added to the archive. Then
 * create a new ZIP file containing the stapled items for distribution."*
 *
 * `macos-app` is `true` here even though `notarytool` cannot SUBMIT a directory:
 * the two questions are separate, and a `.app` is precisely the item Apple's
 * remedy above tells you to staple after submitting the archive around it.
 */
/**
 * Refuse a project whose `kind` no chosen container can hold.
 *
 * DERIVED FROM THE TABLE (`FormatDescriptor.requiresDesktopEntry`), never from a
 * list of format ids here — a fourth format that also needs an entry would
 * otherwise be refused by appimagetool's own "Desktop file not found, aborting"
 * after a full build, which is the message this replaced.
 */
export function assertKindCanPack(formats: readonly FormatDescriptor[], kind: 'app' | 'cli'): void {
    if (kind === 'app') return;
    const needsEntry = formats.filter((format) => format.requiresDesktopEntry);
    if (needsEntry.length === 0) return;
    throw new Error(
        `gjsify ship: ${needsEntry.map((format) => format.id).join(', ')} cannot package a ` +
            '`kind: "cli"` project — the container needs a desktop entry at its root and a CLI stages none ' +
            'by design. Set `gjsify.ship.kind` to "app" if this is a GUI application, or ship it as a `.deb`, ' +
            'an `.rpm` or a Flatpak, none of which need one.',
    );
}

export function canCarryTicket(id: FormatId): boolean {
    switch (id) {
        case 'macos-app':
        case 'macos-app-dmg':
            return true;
        case 'macos-app-zip':
        // Nothing outside darwin has a ticket to carry: `stapler` is Apple's tool
        // and no other OS pre-clears an artifact at all (§ A5 — Windows SmartScreen
        // accrues reputation per file hash instead).
        case 'deb':
        case 'rpm':
        case 'apk':
        case 'flatpak':
        case 'appimage':
        case 'snap':
        case 'linux-tar':
        case 'linux-tar-flatpak':
        case 'windows-dir':
        case 'windows-dir-zip':
        case 'msi':
            return false;
        default: {
            const unhandled: never = id;
            throw new Error(`gjsify ship: no ticket answer for format "${String(unhandled)}".`);
        }
    }
}
