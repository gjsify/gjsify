// SPDX-License-Identifier: MIT
// Bin launchers for the packages of a prefix, written into a directory the CALLER
// chooses — `~/.local/bin` for `gjsify install -g`, an app's own directory for an
// app that manages a prefix. `node_modules/.bin/` is the backend's (`writeBinEntry`).

import * as fs from 'node:fs';
import * as path from 'node:path';

import {
    buildLauncherShims,
    buildNativeEnvPreamble,
    buildShLauncher,
    isGjsBundlePath,
    launcherEndsGjsOptions,
    parseShebang,
    pickBinMap,
    type Shebang,
} from './bin-shim.js';
import { detectNativePackages } from './detect-native-packages.js';

export interface BinLayout {
    /** Where extracted package trees live: `<prefix>/node_modules/<pkg>/`. */
    prefix: string;
    /** Where the bin launchers land. */
    binDir: string;
}

export interface LinkedBin {
    /** The bin-name (key from `bin` / `gjsify.bin`). */
    name: string;
    /** Absolute path to the file the symlink points at. */
    target: string;
    /** Absolute path to the symlink (under `binDir`). */
    link: string;
}

/**
 * Install each top-level package's bin entries into `binDir` as small POSIX
 * `sh` launchers that exec the real bin. Reads each package's installed
 * `package.json` to discover bins; prefers `gjsify.bin` (GJS-bundled bins)
 * over the npm `bin` field, falling back to npm `bin` when no GJS map is
 * declared. Stale launchers are replaced (latest install wins).
 *
 * Why launchers instead of symlinks:
 *
 *   When a GJS bundle is invoked via a symlink in $PATH, the kernel follows
 *   the symlink to find the executable but passes the original (symlink)
 *   path to it. The bundle's shebang then runs as `gjs -m <symlink-path>`,
 *   which makes `import.meta.url` resolve to the symlink directory — so any
 *   path computation relative to `import.meta.url` (e.g. ts-for-gir's
 *   `findTemplatesRoot()`, version-discovery `readFileSync`s, gjsify's own
 *   `import.meta.url` rewrites) looks for assets in the wrong place.
 *
 *   A `sh` launcher invokes the real path explicitly, so the bundle sees its
 *   real install location in `import.meta.url` and every relative read works.
 *   This costs ~50 bytes per bin and one extra `exec` per launch — both
 *   negligible compared to `gjs -m` cold-start time.
 *
 *   Plain Node bins are unaffected by either approach (Node defaults to
 *   resolving symlinks in ESM module URLs); launchers are uniform for
 *   simplicity and so we don't need to discriminate by runtime here.
 */
export function linkPackageBins(packageNames: readonly string[], layout: BinLayout): LinkedBin[] {
    fs.mkdirSync(layout.binDir, { recursive: true });
    const created: LinkedBin[] = [];

    // The launcher exports GI_TYPELIB_PATH / <loader path> for the @gjsify/*
    // native prebuilds (Vala/GObject typelibs + shared libs) installed in this
    // prefix, so `imports.gi.X` resolves at CLI startup — required for the
    // bundler engine `@gjsify/rolldown-native` (without which `gjsify build`
    // hard-fails under GJS) and for e.g. `@gjsify/terminal-native`, without
    // which isTTY / columns / colors fall back to conservative defaults.
    //
    // `runGjsBundle()` does the same dance for `gjsify run <bundle>` at runtime;
    // here it has to be the launcher, because the typelib lookup happens inside
    // the GJS runtime before the bundle's first line runs.
    //
    // The preamble SCANS the prefix at launch time rather than embedding what
    // was there at install time — see `buildNativeEnvPreamble` for why a
    // snapshot is the wrong shape. `nativePrebuildDirs` is still computed: the
    // Windows `.cmd`/`.ps1` shims take the baked list, and a hit in an
    // ANCESTOR's node_modules (which the walk finds and a single-root scan
    // cannot) is embedded verbatim.
    const nativePrebuildDirs = detectNativePackages(layout.prefix).map((p) => p.prebuildsDir);
    const envPreamble = buildNativeEnvPreamble(layout.prefix, nativePrebuildDirs);

    for (const pkgName of packageNames) {
        const pkgDir = path.join(layout.prefix, 'node_modules', pkgName);
        const pkgJsonPath = path.join(pkgDir, 'package.json');
        if (!fs.existsSync(pkgJsonPath)) continue;

        const pkgJson = readJson(pkgJsonPath);
        const picked = pickBinMap(pkgName, pkgJson);
        if (picked === null || picked.map.size === 0) continue;

        for (const [binName, binTarget] of picked.map) {
            const targetAbs = path.join(pkgDir, binTarget);
            if (!fs.existsSync(targetAbs)) continue;
            try {
                fs.chmodSync(targetAbs, 0o755);
            } catch {
                /* best effort */
            }
            const linkPath = path.join(layout.binDir, binName);
            for (const stale of [linkPath, `${linkPath}.cmd`, `${linkPath}.ps1`]) {
                fs.rmSync(stale, { force: true, maxRetries: 10, retryDelay: 100 });
            }
            // Inline `${target}` directly — this file is rewritten on every
            // install, paths are user-owned, and POSIX `sh` quoting via
            // single-quotes plus `'\''` for embedded quotes is well-defined.
            //
            // `.gjs.mjs` and `.mjs` bins are GJS-runnable bundles; we wrap them
            // with `gjs -m` rather than direct-exec because not every published
            // bundle ships a `#!/usr/bin/env -S gjs -m` shebang (the CLI's
            // build:gjs-bundle script gained the `--shebang` flag late in
            // Phase F, but published <=0.4.x tarballs predate it). Direct-
            // exec'ing a shebang-less .mjs file falls back to /bin/sh which
            // then tries to parse JavaScript as shell. Plain Node scripts
            // with shebangs (lib/index.js) keep the direct-exec path.
            const isGjsBundle = isGjsBundlePath(targetAbs);
            // A global install extracts the WHOLE package, so when it declares
            // an npm `bin` beside its `gjsify.bin` that entry is on disk here
            // too and the launcher can fall back to it on a host without `gjs`
            // — the same fix as the project-local backend. Guarded on existence
            // rather than assumed: naming a missing Node entry would only trade
            // one exit 127 for another. See `pickBinMap`.
            const fallbackRel = picked.nodeFallback?.get(binName);
            const fallbackCandidate = fallbackRel === undefined ? undefined : path.join(pkgDir, fallbackRel);
            const nodeFallbackAbs =
                fallbackCandidate !== undefined && fs.existsSync(fallbackCandidate) ? fallbackCandidate : undefined;
            // Only GJS bundles need the GI typelib search path. Plain Node
            // scripts ignore GI_TYPELIB_PATH, so skipping the preamble there
            // keeps the launcher minimal.
            const endGjsOptions = launcherEndsGjsOptions(pkgName, (pkgJson as { version?: string }).version);
            fs.writeFileSync(
                linkPath,
                buildShLauncher(targetAbs, { envPreamble, isGjsBundle, nodeFallbackAbs, endGjsOptions }),
            );
            fs.chmodSync(linkPath, 0o755);
            // Windows runs neither an extension-less file nor a `#!` line, so
            // the `sh` launcher above is only reachable from git-bash/MSYS/WSL.
            // Write the `.cmd`/`.ps1` companions cmd.exe and pwsh need — the
            // same three-file layout npm's cmd-shim produces.
            if (process.platform === 'win32') {
                const joined = nativePrebuildDirs.join(';');
                // No dedicated DLL-search variable on Windows: LoadLibrary
                // searches PATH, and GLib's search-path separator is `;` there
                // too — so both variables take the same `;`-joined value.
                const prependEnv: Record<string, string> =
                    isGjsBundle && nativePrebuildDirs.length > 0 ? { GI_TYPELIB_PATH: joined, PATH: joined } : {};
                // A non-bundle bin is exec'd directly by the sh launcher, which
                // relies on its `#!` line; batch/pwsh have no shebang support,
                // so read the interpreter out of it the way cmd-shim does
                // (defaulting to `node`, what every npm bin declares).
                const shebang = isGjsBundle ? null : readShebangOf(targetAbs);
                const shims = isGjsBundle
                    ? buildLauncherShims({
                          interpreter: 'gjs',
                          interpreterArgs: ['-m'],
                          target: targetAbs,
                          prependEnv,
                          fallback:
                              nodeFallbackAbs === undefined
                                  ? undefined
                                  : { interpreter: 'node', target: nodeFallbackAbs },
                      })
                    : buildLauncherShims({
                          interpreter: shebang?.prog || 'node',
                          interpreterArgs: shebang?.args.trim() ? shebang.args.trim().split(/\s+/) : [],
                          target: targetAbs,
                      });
                fs.writeFileSync(`${linkPath}.cmd`, shims.cmd);
                fs.writeFileSync(`${linkPath}.ps1`, shims.ps1);
            }
            created.push({ name: binName, target: targetAbs, link: linkPath });
        }
    }

    return created;
}

/** Parse a bin file's `#!` line; `null` when unreadable or not a shebang. */
function readShebangOf(file: string): Shebang | null {
    try {
        const head = fs.readFileSync(file, 'utf-8');
        return parseShebang(head.trimStart().split(/\r*\n/, 1)[0] ?? '');
    } catch {
        return null;
    }
}

function readJson(file: string): Record<string, unknown> {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, unknown>;
}

/**
 * Is `target` `dir` itself, or under it?
 *
 * Asked through `path.relative` rather than a string prefix, so it holds
 * whatever separator either side happens to be spelled with — the string form
 * was `\`-vs-`/` blind on Windows. It also stops `/opt/foo-backup` from reading
 * as inside `/opt/foo`, which a bare `startsWith(dir)` would have allowed.
 */
function isInside(dir: string, target: string): boolean {
    const rel = path.relative(dir, target);
    if (rel === '') return true;
    return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/**
 * Scan `binDir` for POSIX `sh` launchers whose `exec` target points into
 * `pkgDir`. The launcher shape is fixed by `linkPackageBins` — either:
 *
 *   #!/bin/sh
 *   exec '<absolute-path>' "$@"
 *
 * or (for `.gjs.mjs` / `.mjs` targets, with optional GI_TYPELIB_PATH /
 * LD_LIBRARY_PATH preamble for native @gjsify/* prebuilds):
 *
 *   #!/bin/sh
 *   GI_TYPELIB_PATH='<dirs>'${GI_TYPELIB_PATH:+":$GI_TYPELIB_PATH"}
 *   LD_LIBRARY_PATH='<dirs>'${LD_LIBRARY_PATH:+":$LD_LIBRARY_PATH"}
 *   export GI_TYPELIB_PATH LD_LIBRARY_PATH
 *   exec gjs -m '<absolute-path>' "$@"
 *
 * We extract the single-quoted path on the `exec` line (NOT the first quoted
 * string in the file, which with the preamble is the prebuild dir list) and
 * check whether it's under `pkgDir`. Non-shim files (e.g. unrelated binaries
 * the user installed via `npm install -g`) are skipped silently.
 *
 * WINDOWS
 *
 * `linkPackageBins` writes THREE files there — the `sh` launcher above plus the
 * `.cmd` and `.ps1` siblings cmd.exe and pwsh need, because Windows runs neither
 * an extension-less file nor a `#!` line. Two bugs stacked on that:
 *
 *   • the containment test was `target.startsWith(pkgDir + '/')`, while both
 *     `pkgDir` and the baked `targetAbs` use `\` there — so the sh launcher
 *     never matched either;
 *   • nothing looked for the `.cmd`/`.ps1` siblings at all — they do not begin
 *     `#!/bin/sh`, so the scan above skips them by construction.
 *
 * Net: `gjsify uninstall -g <pkg>` on Windows deleted the package and left all
 * three launchers pointing at a deleted path. The user then got a crash rather
 * than "command not found", and a later install of a different package with the
 * same bin name stayed shadowed by the stale `.cmd`.
 *
 * The sh launcher stays the ANCHOR — it is written on every platform, so it is
 * the one shape worth parsing — and its siblings are collected by name. That
 * avoids teaching this function to read batch and PowerShell as well.
 */
export function findPackageBins(
    binDir: string,
    pkgDir: string,
    onUnreadable?: (file: string, err: Error) => void,
): string[] {
    if (!fs.existsSync(binDir)) return [];
    const matches: string[] = [];
    let entries: string[];
    try {
        entries = fs.readdirSync(binDir);
    } catch {
        return [];
    }
    for (const name of entries) {
        const fullPath = path.join(binDir, name);
        try {
            const st = fs.statSync(fullPath);
            if (!st.isFile()) continue;
            const content = fs.readFileSync(fullPath, 'utf-8');
            if (!content.startsWith('#!/bin/sh')) continue;
            // Find the `exec [gjs -m] '<target>' "$@"` line; the path may
            // contain `:` from the optional prebuild preamble lines, which
            // is why we anchor to `exec ` rather than the first quoted run.
            const execLine = content.split('\n').find((line) => /^exec (?:gjs -m )?'/.test(line));
            if (!execLine) continue;
            const m = execLine.match(/'([^']+)'/);
            if (!m) continue;
            const target = m[1];
            if (isInside(pkgDir, target)) {
                matches.push(fullPath);
                // The Windows companions, when present. `existsSync` rather
                // than a platform check: what decides is whether they were
                // written, and a tree can be inspected from another OS.
                for (const ext of ['.cmd', '.ps1']) {
                    if (fs.existsSync(fullPath + ext)) matches.push(fullPath + ext);
                }
            }
        } catch (err) {
            onUnreadable?.(fullPath, err as Error);
        }
    }
    return matches;
}
