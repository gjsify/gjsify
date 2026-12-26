// The runtime a self-contained `<App>.app` CARRIES — found, then staged with its
// tree intact (#1354 M2b, ADR 0024 stage 4).
//
// WHAT M2a LEFT. `gjsify ship darwin` produced a real bundle — `Info.plist`,
// `PkgInfo`, a compiled schema cache — whose launcher still `exec`ed the bare
// name `node` off `PATH` and whose GI namespaces still expected a GTK on the
// machine. macOS ships neither. So the artifact was an application in shape and
// not in behaviour, and `formats.ts`'s `macos-app` row says so in as many words:
// "whatever the bundle does not carry, it finds on the machine or it does not
// run — which is what makes M2b (staging a runtime) the milestone that matters".
// This module is that staging.
//
// FOUR PIECES, THREE OWNERS — `@gjsify/node-gi` supplies two of them — and none
// is a dependency of anything here:
//
//   * the interpreter — `@gjsify/node-runtime-<target>`, resolved by
//     {@link resolveNodeRuntime} in `node-runtime.ts`. This module is the caller
//     that module was written for, and #1354 M3 gave it a second layout to serve.
//   * the relocated GTK closure — `@gjsify/gtk-runtime-<target>`'s `gtk/`.
//   * the node-gi addon built against that closure —
//     `@gjsify/node-gi`'s `prebuilds/<target>/node_gi.node`, whose `@rpath` is
//     `@loader_path/gtk/lib`.
//   * node-gi's own JAVASCRIPT, which is a fourth piece and not an afterthought:
//     `@gjsify/node-gi/*` is EXTERNAL in every `--app node` bundle by design
//     (`rolldown-plugin-gjsify/src/app/node.ts`: the reverse-bridge modules
//     "must resolve at runtime against the consumer's node_modules"), so a
//     `gi://Gtk` import compiles to `require('@gjsify/node-gi/gi')` in the
//     shipped file. Measured on the `.app` fixture's own bundle. A `.app` has no
//     consumer node_modules, so the package is staged into one the bundle's
//     directory owns.
//
// THE LAYOUT IS NOT OURS TO CHOOSE. `resolveGtkRuntimeBundle()` in
// `packages/node-gi/node-gi/gtk-runtime.js` walks four candidates and probes each
// for `<dir>/lib` + `<dir>/girepository-1.0`; the addon's `@rpath` reaches its
// dylibs as `@loader_path/gtk/lib`; `loaders.cache` names each gdk-pixbuf loader
// `@loader_path/../../..`-relative; `GST_PLUGIN_SCANNER` is an executable under
// `libexec/gstreamer-1.0`. Every one of those relations is RELATIVE, so the whole
// tree survives a copy — as long as it is copied as a tree. Hence
// {@link appRuntimePaths}: the staged shape is node-gi's own sibling layout,
// `prebuilds/<target>/{node_gi.node, gtk/}`, the same one
// `.github/workflows/node-gi.yml`'s macOS legs assemble by hand before they run
// the conformance.
//
// AND THAT SPLIT IS WHY THE TWO ENVIRONMENT VARIABLES ARE LOAD-BEARING rather
// than belt-and-braces. Once node-gi's JS sits at
// `Contents/Resources/lib/node_modules/@gjsify/node-gi`, its `packageRoot` is
// THAT directory — so `prebuildAddonPath()` looks for
// `…/node_modules/@gjsify/node-gi/prebuilds/<target>/node_gi.node` and
// `resolveGtkRuntimeBundle()`'s candidate 2 for `…/prebuilds/<target>/gtk`, and
// neither is where a `.app` may keep loadable code: `Layout.dirs().native` is, and
// `utils/ship/signing.ts` re-signs every Mach-O in the payload by magic number
// (ADR 0024 § A4 — M6 landed), which is most of this closure. What `native` may NOT
// be is `Contents/Frameworks`: `codesign` reads a version-named DIRECTORY there as
// a nested bundle and refuses the seal, which is the whole reason this file's
// output went into `Contents/Resources/native` instead — see `layout.ts`'s darwin
// row for the measurement and `gjsify ship darwin --sign` for what it used to
// cost.
//
// WHY NOT `gjsify.ship.bundledTypelibs`. Because it FLATTENS. `plan.ts` stages
// each such file as `posix.join(libDir, 'gi', basename(file))`, and
// `discoverTypelibs` walks the directory recursively — so three inputs at three
// depths collapse into one directory. Measured on this tree, through the built
// planner:
//
//     gi/gdk-pixbuf-2.0/2.10.0/loaders/libpixbufloader-svg.so → lib/demo/gi/libpixbufloader-svg.so
//     gi/loaders.cache                                        → lib/demo/gi/loaders.cache
//     gi/Gtk-4.0.typelib                                      → lib/demo/gi/Gtk-4.0.typelib
//
// That destroys the loader paths `loaders.cache` records, and it leaves a
// directory with no `lib/` and no `girepository-1.0/` — so
// `resolveGtkRuntimeBundle()`'s existence probe rejects it and node-gi falls back
// to a GTK the machine does not have. `bundledTypelibs` stays what it is (a FLAT
// pair of a typelib and its backer, which is all it ever claimed to be); a
// relocated closure needs its own stager, and this is it.
//
// `null`-not-throw, like `node-runtime.ts`, and for the same reason: whether a
// missing piece is fatal depends on what the caller is building. `assemble` in
// `commands/ship.ts` stages what was found, names what was not, and keeps
// `Layout.runtimeGap` for exactly the case where the interpreter is still absent.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, posix, resolve, sep } from 'node:path';

import { listFilesRecursive } from './discover.js';
import { assertUsableAsHelperName, type Layout, type LayoutIdentity } from './layout.js';
import { nodeRuntimeBinaryName } from './node-runtime.js';
import { isExecutableAsset } from './plan.js';
import { resolveInstalledPackage, type ResolveInstalledPackageOptions } from '../resolve-npm-package.js';
import type { ShipGiCompanion, ShipGiCompanions } from '../../types/config-data.js';
import type { StagedFile } from './types.js';

/**
 * The targets a relocated GTK closure is published for.
 *
 * The same `@gjsify/gtk-runtime-*` packages node-gi resolves, and
 * deliberately NOT derived from {@link NODE_RUNTIME_TARGETS}: the two lists agree
 * today by coincidence of which platforms lack a dependable system stack, and
 * deriving one from the other would make a future Linux GTK bundle silently imply
 * a bundled Linux interpreter (which `node-runtime.ts` refuses on purpose).
 */
export const GTK_RUNTIME_TARGETS = ['darwin-arm64', 'win32-x64', 'win32-arm64'] as const;

export type GtkRuntimeTarget = (typeof GTK_RUNTIME_TARGETS)[number];

/** Is this `<platform>-<arch>` one of the published GTK-closure targets? */
export function isGtkRuntimeTarget(target: string): target is GtkRuntimeTarget {
    return (GTK_RUNTIME_TARGETS as readonly string[]).includes(target);
}

/** The npm name carrying the relocated closure for a target. One spelling, derived. */
export function gtkRuntimePackageName(target: GtkRuntimeTarget): string {
    return `@gjsify/gtk-runtime-${target}`;
}

/** The addon's filename, node-gi's `ADDON_FILENAME`. Identical in every prebuild. */
export const NODE_GI_ADDON_FILENAME = 'node_gi.node';

/** The package whose `prebuilds/<target>/` holds the addon and, in CI, the closure beside it. */
export const NODE_GI_PACKAGE = '@gjsify/node-gi';

/** Where the relocated GTK closure is, once found. */
export interface ResolvedGtkRuntime {
    /** What produced the hit — an env var name, or the npm name it was resolved from. */
    source: string;
    /** The bundle directory: the one holding `lib/`, `girepository-1.0/`, `share/`. */
    dir: string;
    /** `<dir>/lib` on darwin, `<dir>/bin` on win32 — the loadable-code directory. */
    libDir: string;
    /** `<dir>/girepository-1.0`. */
    typelibDir: string;
}

/** Where the node-gi addon is, once found. */
export interface ResolvedNodeGiAddon {
    /** The npm name it was resolved from. */
    source: string;
    /** Absolute path to `node_gi.node`. */
    addonPath: string;
}

export interface ResolveRuntimeOptions {
    /** Project directory to resolve from — the consumer's, not gjsify's. */
    cwd?: string;
    /** Environment to read the overrides from. Injected so it is testable. */
    env?: Record<string, string | undefined>;
    /**
     * TEST SEAM, passed through to {@link resolveInstalledPackage} — resolve a
     * specifier from one anchor. A fake answering the SAME path for both anchors
     * is Bun's global-cache behaviour, which is otherwise unreachable from Node.
     */
    resolve?: ResolveInstalledPackageOptions['resolve'];
    /**
     * The directory of a `@gjsify/gtk-runtime-<target>` package that
     * {@link acquireGtkRuntime} fetched for THIS run — the last candidate, after
     * everything the author installed or pointed at. See `gtk-runtime-acquire.ts`
     * for why it is fetched rather than installed.
     */
    fetchedGtkRuntimeDir?: string;
}

/**
 * Locate the relocated GTK closure for `target`, or `null`.
 *
 * The search order MIRRORS `resolveGtkRuntimeBundle()` rather than inventing a
 * second one, because the two have to agree: this function decides what gets
 * copied into the bundle, and that function decides what the bundle finds at
 * runtime. Four candidates, first complete hit wins:
 *
 *  1. `GJSIFY_GTK_RUNTIME` — an explicit bundle directory, for a maintainer
 *     holding an unpublished or patched closure. The same variable the launcher
 *     later EXPORTS, and the same precedence it has there.
 *  2. `@gjsify/node-gi`'s own `prebuilds/<target>/gtk`. This is the layout the
 *     macOS CI legs stage by hand (`node-gi.yml`: download the bundle artifact
 *     into `prebuilds/darwin-<arch>/gtk`, the addon beside it), so a job that has
 *     prepared node-gi for a conformance run has, by that act alone, prepared it
 *     for a ship run.
 *  3. the sibling monorepo directory `../gtk-runtime-<target>/gtk`, which is what
 *     an in-repo `npm run build:bundle` writes.
 *  4. the published `@gjsify/gtk-runtime-<target>` package's `gtk/`, when the
 *     author installed it.
 *  5. the same package fetched for this run (`fetchedGtkRuntimeDir`) — NOT in
 *     node-gi's probe, because node-gi never fetches: it finds the closure inside
 *     the `.app` this function put it in, and the layout there is the same.
 *
 * A candidate counts only when it holds BOTH the loadable-code directory and the
 * typelib directory — node-gi's own probe, restated here rather than weakened,
 * because a directory that passes here and fails there is a `.app` that ships
 * 200 MB and still cannot open a window.
 */
export function resolveGtkRuntime(
    target: GtkRuntimeTarget,
    options: ResolveRuntimeOptions = {},
): ResolvedGtkRuntime | null {
    const env = options.env ?? process.env;
    // `bin` on win32, `lib` everywhere else — the NAME differs, the ROLE does not
    // (`gtk-runtime.js`'s `nativeSubdir`). Read off the TARGET and never
    // `process.platform`: assembling a win32 tree from Linux is a supported path.
    const nativeSubdir = target.startsWith('win32-') ? 'bin' : 'lib';
    const candidates: { source: string; dir: string }[] = [];

    const override = env['GJSIFY_GTK_RUNTIME'];
    if (override) candidates.push({ source: 'GJSIFY_GTK_RUNTIME', dir: override });

    const nodeGiRoot = resolveNodeGiRoot(options);
    if (nodeGiRoot !== null) {
        candidates.push({
            source: `${NODE_GI_PACKAGE}/prebuilds/${target}`,
            dir: join(nodeGiRoot, 'prebuilds', target, 'gtk'),
        });
        candidates.push({
            source: `${NODE_GI_PACKAGE} sibling`,
            dir: join(nodeGiRoot, '..', `gtk-runtime-${target}`, 'gtk'),
        });
    }

    const packageName = gtkRuntimePackageName(target);
    const entry = resolveStagedPackage(packageName, options);
    if (entry !== null) candidates.push({ source: packageName, dir: join(dirname(entry), 'gtk') });

    if (options.fetchedGtkRuntimeDir !== undefined) {
        candidates.push({
            source: `${packageName} (fetched for this ship run)`,
            dir: join(options.fetchedGtkRuntimeDir, 'gtk'),
        });
    }

    for (const candidate of candidates) {
        const libDir = join(candidate.dir, nativeSubdir);
        const typelibDir = join(candidate.dir, 'girepository-1.0');
        if (!existsSync(libDir) || !existsSync(typelibDir)) continue;
        return { source: candidate.source, dir: candidate.dir, libDir, typelibDir };
    }
    return null;
}

/**
 * Locate the node-gi addon built for `target`, or `null`.
 *
 * ONE source, and no override. The addon and the closure ship as a matched pair —
 * the addon's `@rpath` is `@loader_path/gtk/lib`, so it names the very directory
 * the closure occupies — and `@gjsify/node-gi` publishes `prebuilds/` for all five
 * of its platforms in ONE package, so resolving the package by name is already
 * enough to reach a foreign target's binary from a Linux host. A second
 * environment knob here would be a way to pair an addon with a closure it was not
 * built against, which is #910's failure shape wearing a convenience.
 */
export function resolveNodeGiAddon(
    target: GtkRuntimeTarget,
    options: ResolveRuntimeOptions = {},
): ResolvedNodeGiAddon | null {
    const root = resolveNodeGiRoot(options);
    if (root === null) return null;
    const addonPath = join(root, 'prebuilds', target, NODE_GI_ADDON_FILENAME);
    // A package resolved but not POPULATED is `null`, not a path — `prebuilds/` is
    // gitignored, so an in-repo checkout is exactly what that looks like, and a
    // path to a file that is not there fails later, in a copy, with the target's
    // name nowhere in the message. Same rule as `node-runtime.ts`'s `complete()`.
    return existsSync(addonPath) ? { source: NODE_GI_PACKAGE, addonPath } : null;
}

/** `@gjsify/node-gi`'s package root, or `null` when it is not resolvable from here. */
function resolveNodeGiRoot(options: ResolveRuntimeOptions): string | null {
    const entry = resolveStagedPackage(NODE_GI_PACKAGE, options);
    return entry === null ? null : dirname(entry);
}

/**
 * Resolve a package whose BYTES this module stages into a redistributed artifact.
 *
 * `resolveInstalledPackage`, never `resolveNpmPackage`: under Bun the latter
 * answers from the runtime's global install cache for a project that merely has a
 * `package.json` and no `node_modules`, which would put files the author never
 * declared inside a `.app`. See that function for the measurement.
 *
 * `fromCli: false` drops the fallback to the CLI's own install: the Dock bridge is
 * optional, so only the project (or adwaita-app inside it) may declare it. Else a
 * CLI running from this monorepo, or a global install, stages it into every app.
 */
function resolveStagedPackage(
    specifier: string,
    options: ResolveRuntimeOptions,
    { fromCli = true }: { fromCli?: boolean } = {},
): string | null {
    const opts: ResolveInstalledPackageOptions = fromCli ? { bundleUrl: import.meta.url } : {};
    if (options.cwd !== undefined) opts.cwd = options.cwd;
    if (options.resolve !== undefined) opts.resolve = options.resolve;
    return resolveInstalledPackage(specifier, opts);
}

/** The facade `@gjsify/adwaita-app` lists as an optionalDependency (ADR 0141). */
export const QUARTZ_BRIDGE_FACADE = '@gjsify/gtk-quartz-native';

/** The bridge's GI typelib and library, as both per-target companions name them. */
export const QUARTZ_BRIDGE_TYPELIB = 'GjsifyQuartz-1.0.typelib';
export const QUARTZ_BRIDGE_LIBRARY = 'libgjsifyquartz.dylib';

/** The per-target companion carrying the bridge's prebuild. Only darwin targets have one. */
export function quartzBridgePackageName(target: GtkRuntimeTarget): string {
    return `${QUARTZ_BRIDGE_FACADE}-${target}`;
}

/** The Dock-reopen bridge's prebuild, once found. */
export interface ResolvedQuartzBridge {
    source: string;
    typelibPath: string;
    libraryPath: string;
}

/**
 * Locate the Dock-reopen bridge (`GjsifyQuartz`, ADR 0141) for `target`.
 *
 * `null` = the app does not have the dependency, and the bundle stays as it was.
 * `{ unpopulated }` = the app has it but this target's companion is not installed
 * (npm installs the optionalDependency of the HOST's arch only) or holds no
 * prebuild — reported, never fatal: the bridge is an optional fix.
 *
 * Found from the project, else through `@gjsify/adwaita-app` (the package that
 * declares it) — the companion is an optionalDependency of the facade, which is
 * an optionalDependency of adwaita-app, so a strict layout (pnpm) hides it from
 * the project root but not from its parent.
 */
export function resolveQuartzBridge(
    target: GtkRuntimeTarget,
    options: ResolveRuntimeOptions = {},
): ResolvedQuartzBridge | { unpopulated: string } | null {
    if (!target.startsWith('darwin-')) return null;
    const companion = quartzBridgePackageName(target);
    const dirOf = (specifier: string, from: ResolveRuntimeOptions): string | null => {
        const entry = resolveStagedPackage(`${specifier}/package.json`, from, { fromCli: false });
        return entry === null ? null : dirname(entry);
    };

    let companionDir = dirOf(companion, options);
    let facadeDir: string | null = null;
    if (companionDir === null) {
        facadeDir = dirOf(QUARTZ_BRIDGE_FACADE, options);
        if (facadeDir === null) {
            const adwaitaEntry = resolveStagedPackage('@gjsify/adwaita-app', options, { fromCli: false });
            const adwaitaDir = adwaitaEntry === null ? null : packageRootOf(adwaitaEntry);
            if (adwaitaDir !== null) facadeDir = dirOf(QUARTZ_BRIDGE_FACADE, { ...options, cwd: adwaitaDir });
        }
        if (facadeDir !== null) companionDir = dirOf(companion, { ...options, cwd: facadeDir });
    }
    if (companionDir === null) {
        return facadeDir === null ? null : { unpopulated: `${companion} is not installed` };
    }
    const prebuilds = join(companionDir, 'prebuilds', target);
    const typelibPath = join(prebuilds, QUARTZ_BRIDGE_TYPELIB);
    const libraryPath = join(prebuilds, QUARTZ_BRIDGE_LIBRARY);
    if (!existsSync(typelibPath) || !existsSync(libraryPath)) {
        return {
            unpopulated: `${companion} holds no prebuilds/${target}/{${QUARTZ_BRIDGE_TYPELIB},${QUARTZ_BRIDGE_LIBRARY}}`,
        };
    }
    return { source: companion, typelibPath, libraryPath };
}

/** `gjsify.ship.giCompanions` as `stageAppRuntime` takes it. */
export type GiCompanionTable = ShipGiCompanions;

/** A declared companion whose two files exist. */
interface ResolvedGiCompanion {
    dir: string;
    typelibPath: string;
    libraryPath: string;
}

/**
 * The companions `gjsify.ship.giCompanions` declares for `target`, checked on disk.
 *
 * Throws, as `discoverTypelibs` does for `bundledTypelibs`: a declared companion that is not
 * there would ship an app that fails at its first `gi://` import, and the Dock bridge's
 * "report and carry on" does not apply — that one is an optional fix, this one is declared.
 */
export function resolveGiCompanions(
    table: GiCompanionTable | undefined,
    target: GtkRuntimeTarget,
    projectDir: string,
): ResolvedGiCompanion[] {
    if (table === undefined) return [];
    for (const key of Object.keys(table)) {
        if (!isGtkRuntimeTarget(key) || key.startsWith('win32-')) {
            throw new Error(
                `gjsify ship: \`gjsify.ship.giCompanions.${key}\` is not a target with a staged GTK closure. ` +
                    `Known: ${GTK_RUNTIME_TARGETS.filter((t) => t.startsWith('darwin-')).join(', ')}.` +
                    (key === 'darwin-x64' ? ' Intel macOS is no longer a gjsify target (ADR 0161).' : ''),
            );
        }
    }
    const entries: ShipGiCompanion[] = (table as Record<string, ShipGiCompanion[] | undefined>)[target] ?? [];
    return entries.map((entry) => {
        const where = `\`gjsify.ship.giCompanions.${target}\``;
        for (const name of [entry.typelib, entry.library]) {
            if (name === '' || isAbsolute(name) || basename(name) !== name || name === '..') {
                throw new Error(
                    `gjsify ship: ${where} names "${name}", which is not a file name inside its directory.`,
                );
            }
        }
        const dir = resolve(projectDir, entry.dir);
        if (!existsSync(dir)) {
            throw new Error(
                `gjsify ship: ${where} names ${entry.dir}, which does not exist. ` +
                    'A missing directory here means the app would ship without the typelib it promises.',
            );
        }
        const typelibPath = join(dir, entry.typelib);
        const libraryPath = join(dir, entry.library);
        for (const file of [typelibPath, libraryPath]) {
            if (!existsSync(file)) {
                throw new Error(`gjsify ship: ${where} names ${entry.dir}, which holds no ${basename(file)}.`);
            }
        }
        return { dir: entry.dir, typelibPath, libraryPath };
    });
}

/** Typelib into the closure's `girepository-1.0/`, library into its native directory. */
function stageGiCompanion(
    files: StagedFile[],
    gtkDir: string,
    target: GtkRuntimeTarget,
    typelibPath: string,
    libraryPath: string,
): void {
    files.push({
        path: posix.join(gtkDir, 'girepository-1.0', basename(typelibPath)),
        mode: 0o644,
        source: { kind: 'file', path: typelibPath },
    });
    files.push({
        path: posix.join(gtkDir, nativeSubdirOf(target), basename(libraryPath)),
        mode: 0o755,
        source: { kind: 'file', path: libraryPath },
    });
}

/** The nearest directory above `file` holding a `package.json`. */
function packageRootOf(file: string): string | null {
    let dir = dirname(file);
    for (;;) {
        if (existsSync(join(dir, 'package.json'))) return dir;
        const parent = dirname(dir);
        if (parent === dir) return null;
        dir = parent;
    }
}

/** node-gi's JavaScript, as package-relative paths. */
export interface ResolvedNodeGiPackage {
    source: string;
    /** The package root the files are relative to. */
    root: string;
    /** POSIX-separated, package-relative — `package.json`, the root `.js`, `overrides/**`. */
    files: string[];
}

/**
 * The files a SHIPPED `.app` needs from `@gjsify/node-gi`, or `null`.
 *
 * NOT the published tarball. `files` in node-gi's manifest also lists `src/`,
 * `binding.gyp` and `scripts/install.mjs` — the inputs to `node-gyp`, which a
 * `.app` never runs — and the `.d.ts` declarations, which nothing inside a bundle
 * compiles against. And it lists `prebuilds/`, which this module stages under
 * `Layout.dirs().native`, the directory a `.app` keeps loadable code in.
 *
 * So the rule is what `require('@gjsify/node-gi/<subpath>')` can REACH:
 * `package.json` (the `exports` map is what resolves every subpath, and itself an
 * `exports` target for bundler hook discovery), every `.js` at the package root
 * (every other `exports` target is one), and `overrides/`, which
 * `gi.js` loads at runtime. `tests/e2e/ship-macos` holds that rule against the
 * REAL package's `exports` map, so a node-gi release that adds an entry outside
 * this set fails there rather than in a `.app` a stranger downloaded.
 */
export function resolveNodeGiPackage(options: ResolveRuntimeOptions = {}): ResolvedNodeGiPackage | null {
    const root = resolveNodeGiRoot(options);
    if (root === null) return null;
    const files: string[] = ['package.json'];
    for (const entry of readdirSync(root, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        if (entry.isFile() && entry.name.endsWith('.js')) files.push(entry.name);
    }
    const overrides = join(root, 'overrides');
    if (existsSync(overrides)) {
        for (const rel of listFilesRecursive(overrides)) files.push(posix.join('overrides', rel));
    }
    // One `.js` is the floor: a package whose root holds only `package.json` is a
    // directory that resolved and a runtime that is not there, and staging it would
    // produce a `.app` failing at `require` with node-gi's name in the message and
    // nothing to act on.
    return files.length > 1 ? { source: NODE_GI_PACKAGE, root, files: files.sort() } : null;
}

/**
 * Where each piece of the runtime lands inside the bundle — STAGE-relative.
 *
 * PURE, and derived from `Layout.dirs` rather than from a second set of string
 * literals, so the paths the launcher exports and the paths the stager writes
 * cannot drift: they are computed here once and both callers read this result.
 *
 * `<dirs.native>/node-gi/prebuilds/<target>/` is node-gi's OWN sibling layout
 * reproduced verbatim inside `Layout.dirs().native` (`Contents/Resources/native`
 * on a `.app` — `layout.ts`'s darwin row carries why that is not
 * `Contents/Frameworks`). It is not a naming preference:
 * `resolveGtkRuntimeBundle()` probes `<dir>/lib` and `<dir>/girepository-1.0`,
 * the addon's `@rpath` is `@loader_path/gtk/lib`, and `loaders.cache` addresses
 * each pixbuf loader relative to the bundle toplevel. Reproducing the shape is
 * what makes every one of those relations still true after the copy.
 */
export interface AppRuntimePaths {
    /** `<App>.app/Contents/Resources/native/node-gi` — the package root the layout imitates. */
    nodeGiRoot: string;
    /**
     * `<App>.app/Contents/Resources/lib/node_modules/@gjsify/node-gi` — where
     * node-gi's JAVASCRIPT goes.
     *
     * Not a preference: `require('@gjsify/node-gi/gi')` from the staged bundle at
     * `Contents/Resources/lib/<bundle>.mjs` walks `node_modules` upward from that
     * file's own directory, and this is the FIRST directory that walk visits. Any
     * other location works only by accident of what sits above the bundle.
     */
    nodeGiPackageDir: string;
    /** `<nodeGiRoot>/prebuilds/<target>` — the addon and the closure, siblings. */
    prebuildDir: string;
    /** `<prebuildDir>/gtk` — what `GJSIFY_GTK_RUNTIME` names. */
    gtkDir: string;
    /** `<prebuildDir>/node_gi.node` — what `NODE_GI_NATIVE` pins. */
    addonPath: string;
    /**
     * `<App>.app/Contents/Helpers/<display name>`, or `<program dir>/node.exe`
     * beside the launcher — darwin names it after the app (`layout.ts`'s
     * `dirs.helpers`) so Activity Monitor and System Events show the app
     * instead of `node`; Windows keeps the interpreter's own release name
     * beside the `.cmd`, where nothing reads a process list by file name.
     */
    interpreterPath: string;
    /** Node's own LICENSE, under `Contents/Resources` (macOS) or `share/` (Windows). */
    interpreterLicensePath: string;
}

export function appRuntimePaths(layout: Layout, identity: LayoutIdentity, target: GtkRuntimeTarget): AppRuntimePaths {
    const dirs = layout.dirs(identity);
    const nodeGiRoot = posix.join(dirs.native, 'node-gi');
    const prebuildDir = posix.join(nodeGiRoot, 'prebuilds', target);
    return {
        nodeGiRoot,
        nodeGiPackageDir: posix.join(dirs.bundle, 'node_modules', NODE_GI_PACKAGE),
        prebuildDir,
        gtkDir: posix.join(prebuildDir, 'gtk'),
        addonPath: posix.join(prebuildDir, NODE_GI_ADDON_FILENAME),
        // ON DARWIN, `Contents/Helpers/<display name>` — NEVER `Contents/MacOS`,
        // because that directory already holds the launcher at `binaryName`, and
        // APFS is case-insensitive by default: `stamped` and `Stamped` are the
        // same file there, so no capitalisation of `binaryName` can share the
        // directory with it. `Contents/Helpers` is one of Apple's own
        // nested-code locations (`codesign(1)`'s bundle format, beside
        // `Frameworks`, `PlugIns`, `XPCServices`), and naming the leaf after
        // `identity.name` rather than `binaryName` is the whole point: Activity
        // Monitor and System Events read a Mach-O process's name off its own
        // FILE NAME, not off `exec -a` or any argv — measured by hand-editing a
        // released `.app`, moving its interpreter to `Contents/Helpers/<App>`
        // and rewriting the launcher's `exec` line, after which `ps -o comm` and
        // System Events both read the app's name instead of `node`.
        //
        // Derived from the LAYOUT (`dirs.helpers !== ''`) rather than from
        // `layout.name === 'darwin'`: only the darwin row sets `helpers` to a
        // real directory (`layout.ts`), so this branch is "does this layout have
        // a helpers seam", not a second darwin-specific fact typed out here.
        //
        // ON WINDOWS AND LINUX, unchanged: `dirs.launcher` and the leaf
        // `node-runtime.ts` already decided for the SOURCE file — `node.exe` on
        // win32, read off the TARGET and never `process.platform` (assembling a
        // Windows program directory on Linux is the supported path). A Windows
        // program directory has no launcher-collision to dodge in the first
        // place, so its interpreter stays beside the `.cmd`.
        interpreterPath:
            dirs.helpers === ''
                ? posix.join(dirs.launcher, nodeRuntimeBinaryName(target))
                : posix.join(dirs.helpers, assertUsableAsHelperName(identity.name)),
        // rpm's `share/licenses/<name>/LICENSE` shape, which the `macos-app` row
        // already uses for the app's own licence — one layout for a reader to learn,
        // and `node` is a name no `binaryName` can collide with silently: `placeStage`
        // refuses the collision by name.
        interpreterLicensePath: posix.join(dirs.data, 'licenses', 'node', 'LICENSE'),
    };
}

/** What the launcher must export and exec, once the runtime is staged. Absent member = not staged. */
export interface LauncherRuntime {
    /** Stage-relative path of the interpreter the bundle carries. */
    interpreter?: string;
    /** Stage-relative path of the GTK closure — `GJSIFY_GTK_RUNTIME`. */
    gtkRuntimeDir?: string;
    /** Stage-relative path of the node-gi addon — `NODE_GI_NATIVE`. */
    nodeGiAddon?: string;
}

/** The staged runtime, and an account of what was and was not found. */
export interface StagedAppRuntime {
    /** Stage-relative files, already placed — they never passed through the prefix-relative plan. */
    files: StagedFile[];
    /** What the launcher can now name. */
    launcher: LauncherRuntime;
    /** One line per piece that WAS found, naming where it came from. */
    found: string[];
    /** One line per piece that was not, naming the package to install. */
    missing: string[];
    /**
     * The subset of {@link missing} that keeps an ARTIFACT from starting: the interpreter, the
     * GTK closure, node-gi's JavaScript and its addon. Each one is a hard `require`/`dlopen` at
     * first launch, so the app dies with a loader error on a clean machine. The Dock-reopen
     * bridge is not in here — without it the app starts and only loses reopen-on-click.
     * `--stage` prints all of `missing`; packing refuses on these ({@link assertRuntimeComplete}).
     */
    blocking: string[];
}

/**
 * The one escape hatch: `GJSIFY_SHIP_ALLOW_MISSING_RUNTIME=1` packs an artifact whose stage lacks
 * part of the runtime, as a warning. For suites that pack a container on purpose with a small
 * fixture — never a release (JumpLink/curlew#597: a `.zip` and `.dmg` without GTK went out at
 * exit 0). Only the exact value `1` counts.
 */
export const ALLOW_MISSING_RUNTIME_ENV = 'GJSIFY_SHIP_ALLOW_MISSING_RUNTIME';

/**
 * Refuse to write an artifact from a stage that lacks what the app needs to start.
 *
 * A stage is a build intermediate and may be incomplete; an artifact may not leave that way, so
 * this runs where the artifact is about to be written, on both the one-process path and
 * `--from-stage` (which reads the gaps from the stage manifest). Returns a warning when the
 * escape hatch waived the refusal, `undefined` when nothing is missing.
 */
export function assertRuntimeComplete(
    gaps: readonly string[],
    formatId: string,
    env: Record<string, string | undefined> = process.env,
): string | undefined {
    if (gaps.length === 0) return undefined;
    if (env[ALLOW_MISSING_RUNTIME_ENV] === '1') {
        return (
            `packing ${formatId} although the stage lacks part of its runtime (${ALLOW_MISSING_RUNTIME_ENV}=1): ` +
            gaps.join('; ')
        );
    }
    throw new Error(
        `gjsify ship: refusing to pack ${formatId} — the stage lacks what the app needs to start, so the ` +
            `artifact would die at first launch on a machine without it:\n` +
            gaps.map((gap) => `  - ${gap}`).join('\n') +
            '\nProvide the runtime and re-run the `--stage` phase: point `GJSIFY_GTK_RUNTIME` (and ' +
            '`GJSIFY_NODE_RUNTIME`) at a local copy, or publish the missing `@gjsify/*-runtime-<target>` ' +
            `package at this CLI's version. A deliberate runtime-less container (a test fixture) sets ` +
            `${ALLOW_MISSING_RUNTIME_ENV}=1.`,
    );
}

export interface StageAppRuntimeInput {
    layout: Layout;
    identity: LayoutIdentity;
    /** `${layout.os}-${settings.arch}` — the target the payload was built for. */
    target: GtkRuntimeTarget;
    /** Project directory the three packages are resolved from. */
    cwd: string;
    /** Injected so the overrides are testable. */
    env?: Record<string, string | undefined>;
    /** Passed to every discovery below — see {@link ResolveRuntimeOptions.resolve}. */
    resolve?: ResolveRuntimeOptions['resolve'];
    /** The interpreter, already resolved — see `node-runtime.ts`. `null` when absent. */
    interpreter: { source: string; nodePath: string; licensePath: string } | null;
    /** See {@link ResolveRuntimeOptions.fetchedGtkRuntimeDir}. */
    fetchedGtkRuntimeDir?: string;
    /** `gjsify.ship.giCompanions` — what the app adds to the built-in Dock-reopen bridge. */
    giCompanions?: GiCompanionTable;
    /** Why the fetch produced nothing — named in the `missing` line, so the cause is not guessed at. */
    gtkFetchFailure?: string;
}

/**
 * Stage the interpreter, the GTK closure and the addon into one bundle.
 *
 * PARTIAL BY DESIGN, and reported. An all-or-nothing rule would drop a 200 MB
 * closure that IS present because an interpreter that is not shares the milestone
 * with it, and would do it at exit 0 — while a bundle carrying the closure and no
 * interpreter is a real, useful intermediate (it runs wherever a Node is on
 * `PATH`, which is every developer's machine and no stranger's). So each piece is
 * staged when found and named when not, and `commands/ship.ts` keeps
 * `Layout.runtimeGap` for precisely the case where the interpreter is still
 * missing.
 *
 * TREE-PRESERVING for the closure and FLAT for the other two, which is the whole
 * distinction this module exists to draw: `listFilesRecursive` walks the bundle
 * and every relative path is carried through unchanged, so
 * `lib/gdk-pixbuf-2.0/2.10.0/loaders/libpixbufloader-svg.so` is still four levels
 * under `gtk/` on the other side of the copy.
 */
export function stageAppRuntime(input: StageAppRuntimeInput): StagedAppRuntime {
    const paths = appRuntimePaths(input.layout, input.identity, input.target);
    const files: StagedFile[] = [];
    const launcher: LauncherRuntime = {};
    const found: string[] = [];
    const missing: string[] = [];
    // Each of these is a hard `require`/`dlopen` at first launch; the Dock bridge is the one gap
    // an app starts without, so it goes to `missing` only.
    const blocking: string[] = [];
    const block = (line: string): void => {
        missing.push(line);
        blocking.push(line);
    };

    if (input.interpreter !== null) {
        files.push({
            path: paths.interpreterPath,
            mode: 0o755,
            source: { kind: 'file', path: input.interpreter.nodePath },
        });
        // The licence travels with the binary or neither does — `ResolvedNodeRuntime`
        // makes that a property of the RESULT for this reason, and this is the caller
        // that would otherwise have been free to forget it.
        files.push({
            path: paths.interpreterLicensePath,
            mode: 0o644,
            source: { kind: 'file', path: input.interpreter.licensePath },
        });
        launcher.interpreter = paths.interpreterPath;
        found.push(`interpreter from ${input.interpreter.source}`);
    } else {
        block(
            `no bundled interpreter — install \`@gjsify/node-runtime-${input.target}\` (or point ` +
                '`GJSIFY_NODE_RUNTIME` at a `bin/` directory holding `node` and its `LICENSE`)',
        );
    }

    // Resolved BEFORE the closure, so a missing declared file fails even when the closure itself
    // is absent and reported: an app that declared a companion cannot run without it.
    const declared = resolveGiCompanions(input.giCompanions, input.target, input.cwd);

    const gtk = resolveGtkRuntime(input.target, discoveryOptions(input));
    if (gtk !== null) {
        for (const rel of listFilesRecursive(gtk.dir)) {
            const abs = join(gtk.dir, rel.split('/').join(sep));
            files.push({
                path: posix.join(paths.gtkDir, rel),
                mode: stagedMode(rel, abs),
                source: { kind: 'file', path: abs },
            });
        }
        launcher.gtkRuntimeDir = paths.gtkDir;
        found.push(`GTK closure from ${gtk.source}`);

        // GI companions go INTO the closure's own typelib and library directories
        // (ADR 0141 § Node hosts). node-gi already puts exactly those two on GI's
        // typelib and library search paths when the bundled GTK is the chosen one
        // (`activateBundledGtkRuntime`, `activateGiLibraryPath`), so the launcher needs
        // no new variable. The Dock-reopen bridge is the built-in entry; the app's
        // `gjsify.ship.giCompanions` follow it.
        const bridge = resolveQuartzBridge(input.target, discoveryOptions(input));
        if (bridge !== null && 'unpopulated' in bridge) {
            missing.push(`Dock-click reopen bridge not carried — ${bridge.unpopulated}`);
        } else if (bridge !== null) {
            stageGiCompanion(files, paths.gtkDir, input.target, bridge.typelibPath, bridge.libraryPath);
            found.push(`Dock-click reopen bridge from ${bridge.source}`);
        }
        for (const companion of declared) {
            stageGiCompanion(files, paths.gtkDir, input.target, companion.typelibPath, companion.libraryPath);
            found.push(`GI companion ${basename(companion.typelibPath)} from ${companion.dir}`);
        }
    } else {
        // The native subdirectory is `bin` on win32 and `lib` everywhere else,
        // exactly as `resolveGtkRuntimeBundle()` probes for it. Naming `lib/`
        // unconditionally sent a Windows reader to build a directory this very
        // resolver then refuses -- a hint that is wrong is worse than none,
        // because it costs the reader the time to follow it first.
        const nativeSubdir = input.target.startsWith('win32-') ? 'bin' : 'lib';
        const why = input.gtkFetchFailure === undefined ? '' : ` — fetching it failed: ${input.gtkFetchFailure}`;
        block(
            `no GTK closure${why} — point \`GJSIFY_GTK_RUNTIME\` at a bundle directory holding ` +
                `\`${nativeSubdir}/\` and \`girepository-1.0/\`, or install \`${gtkRuntimePackageName(input.target)}\` ` +
                'where the build can reach it',
        );
    }

    // node-gi's JavaScript, which the bundle `require`s by name. Staged whenever
    // the package is resolvable and reported separately from the addon: a bundle
    // that carries the JS and no addon fails with node-gi's own diagnosis
    // (`load-diagnostics.js`), while one that carries the addon and no JS fails at
    // `require` before anything of node-gi's has run.
    const js = resolveNodeGiPackage(discoveryOptions(input));
    if (js !== null) {
        for (const rel of js.files) {
            files.push({
                path: posix.join(paths.nodeGiPackageDir, rel),
                mode: 0o644,
                source: { kind: 'file', path: join(js.root, rel.split('/').join(sep)) },
            });
        }
        found.push(`node-gi runtime (${js.files.length} file(s)) from ${js.source}`);
    } else {
        block(
            `no node-gi JavaScript — install \`${NODE_GI_PACKAGE}\`; a \`--app node\` bundle keeps ` +
                '`@gjsify/node-gi/*` external, so the staged bundle would `require` a package the artifact ' +
                'does not carry',
        );
    }

    const addon = resolveNodeGiAddon(input.target, discoveryOptions(input));
    if (addon !== null) {
        files.push({ path: paths.addonPath, mode: 0o755, source: { kind: 'file', path: addon.addonPath } });
        launcher.nodeGiAddon = paths.addonPath;
        found.push(`node-gi addon from ${addon.source}`);
    } else {
        block(
            `no node-gi addon — install \`${NODE_GI_PACKAGE}\`, whose \`prebuilds/${input.target}/` +
                `${NODE_GI_ADDON_FILENAME}\` is the binary built against that closure`,
        );
    }

    return { files, launcher, found, missing, blocking };
}

function nativeSubdirOf(target: GtkRuntimeTarget): string {
    return target.startsWith('win32-') ? 'bin' : 'lib';
}

/**
 * The discovery options every piece is looked up with.
 *
 * ONE function, so a field added to {@link StageAppRuntimeInput} cannot reach two
 * of the three lookups and miss the third. It missed all three once already:
 * `resolve` was declared on the input, spelled correctly at the call site in the
 * spec, and silently dropped here — `packages/infra/cli/tsconfig.json` excludes
 * `src/**` + `.spec.ts`, so no excess-property check ever ran on it and the test
 * that was supposed to red the global-cache guard passed with the guard removed.
 */
function discoveryOptions(input: StageAppRuntimeInput): ResolveRuntimeOptions {
    const options: ResolveRuntimeOptions = {};
    if (input.cwd !== undefined) options.cwd = input.cwd;
    if (input.env !== undefined) options.env = input.env;
    if (input.resolve !== undefined) options.resolve = input.resolve;
    if (input.fetchedGtkRuntimeDir !== undefined) options.fetchedGtkRuntimeDir = input.fetchedGtkRuntimeDir;
    return options;
}

/**
 * The mode one staged closure file gets.
 *
 * THREE tests, and each covers a case the others do not:
 *
 *  * the source's own execute bit — the truth when the closure came off a real
 *    filesystem, and the ONLY thing that knows `libexec/gstreamer-1.0/gst-plugin-scanner`
 *    is a program (it has no extension, and GStreamer forks it out-of-process so a
 *    plugin that crashes on load cannot take the app down with it);
 *  * the shared-library spelling, shared with `plan.ts` rather than restated —
 *    load-bearing because `actions/upload-artifact` stores NO POSIX mode, so a
 *    closure that arrived through a CI artifact has 0644 on every file and the
 *    source-mode test above is blind on exactly the path this milestone's own CI
 *    leg takes;
 *  * `libexec/` and `bin/`, for the same reason applied to the extensionless
 *    programs the artifact round trip flattened.
 *
 * A dylib does not need the execute bit to be `dlopen`'d, so this is not about
 * making the closure loadable — it is about the two files that are EXEC'd.
 */
export function stagedMode(rel: string, abs: string): number {
    if (isExecutableAsset(rel)) return 0o755;
    if (rel.startsWith('libexec/') || rel.startsWith('bin/')) return 0o755;
    try {
        if ((statSync(abs).mode & 0o111) !== 0) return 0o755;
    } catch {
        // Unreadable here means unreadable in the copy too, and `writeStage` is
        // where that gets reported against the path it happened on.
    }
    return 0o644;
}
