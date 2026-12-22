// A runnable `gjsify` on PATH, for the two trees where the npm bin is not one.
//
// The CLI's npm bin (`node_modules/.bin/gjsify`) is a DISPATCHER written at install
// time: it prefers `packages/infra/cli/dist/cli.gjs.mjs` on a host with `gjs`, and
// otherwise execs the Node entry `packages/infra/cli/lib/index.js`. Orchestration
// goes through PATH to reach it — `gjsify workspace`/`foreach` spawn `<pm> run
// <script>` per package (under GJS the package manager is `gjsify` itself), and a
// compound script like `gjsify run a && gjsify run b` runs via `/bin/sh -c …`, whose
// shell resolves each `gjsify` from PATH.
//
// So: write a wrapper that re-invokes the RUNNING CLI and prepend its directory to
// `process.env.PATH`, so every child (and grandchild, via the inherited
// `GJSIFY_SHIM_DIR` marker) resolves `gjsify` to a CLI that exists.
//
// TWO HOSTS NEED IT, FOR TWO DIFFERENT REASONS
//
// GJS — always. The npm bin is the NODE entry, useless in a node-free environment
// (the Flatpak sandbox has no Node): the failures are `spawn npm ENOENT` and
// `gjsify: not found`.
//
// Node — only when the running CLI came from OUTSIDE the workspace, i.e. the
// cold-tree bootstrap (`npx @gjsify/cli@latest …`, or a global install). ADR 0002
// untracked BOTH bundles, so on an installed-but-unbuilt tree
// `node_modules/.bin/gjsify` exists and everything it dispatches to is missing: it
// resolves, then dies with `Cannot find module …/lib/index.js` on the FIRST nested
// `gjsify`. Reproducible on Linux in a cold worktree, nothing Windows-specific:
//
//   npx --yes @gjsify/cli@latest install --immutable   # ok
//   npx --yes @gjsify/cli@latest run build:infra       # Cannot find module …
//
// The bootstrap must therefore be ordered install-then-build, and the other order is
// not an alternative: `@gjsify/vite-plugin-blueprint` declares `"types": ["node"]`,
// so with no `node_modules` its `gjsify tsc` fails `TS2688: Cannot find type
// definition file for 'node'`. Linux CI never saw the gap because its bootstrap runs
// `gjs -m <published bundle> run build:infra` (`.github/actions/gjsify-setup`) and
// takes the GJS branch; Windows is the only leg with no `gjs` to fall back on.
//
// Scoped to an outside-the-workspace CLI ON PURPOSE: when the invocation already
// came through the workspace's own `node_modules/.bin/gjsify`, that shim IS the CLI
// the tree wants. Widening this to every Node invocation would silently move in-repo
// nested builds off the GJS bundle.

import { createHash } from 'node:crypto';
import {
    mkdtempSync,
    mkdirSync,
    writeFileSync,
    chmodSync,
    existsSync,
    readFileSync,
    renameSync,
    rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter, relative, isAbsolute, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isGjs } from '@gjsify/rolldown-plugin-gjsify/runtime';
import { buildLauncherShims, buildNativeEnvPreamble, buildShLauncher, shQuoteArg } from '@gjsify/install/bin-shim';
import { detectNativePackages } from '@gjsify/install/detect-native-packages';
import { gjsifyCacheRoot } from '@gjsify/install/install-cache-fs';
import { resolveBinOnPath } from './install-global.js';
import { findWorkspaceRoot } from './workspace-root.js';

let _ensured = false;
let _selfShimActive = false;

/**
 * True when nested `gjsify` calls in this process tree are being routed through
 * a self-shim rather than through the workspace's `node_modules/.bin/gjsify`.
 *
 * `detectPackageManager()` reads this: a bootstrap CLI must run package scripts
 * ITSELF, because npm re-prepends `node_modules/.bin` for every lifecycle script it
 * starts — putting the tree's dead shim back ahead of this module's shim dir and
 * undoing the repair one level down.
 */
export function usingSelfShim(): boolean {
    return _selfShimActive;
}

/**
 * `PATH` as the user's shell sees it: `process.env.PATH` without the self-shim dir.
 *
 * The shim is this PROCESS TREE's `gjsify`, never the one the user's next command
 * runs. `self-update` asked `resolveBinOnPath` who wins PATH and got its own shim
 * back, the temp copy of the version it had just replaced, so a successful update
 * inside a workspace reported "`gjsify` on PATH resolves to /tmp/gjsify-shim-…
 * (v0.51.1)" and exited 1.
 */
export function pathWithoutSelfShim(
    pathValue: string = process.env.PATH ?? '',
    shimDir: string | undefined = process.env.GJSIFY_SHIM_DIR,
    sep: string = delimiter,
): string {
    if (!shimDir) return pathValue;
    return pathValue
        .split(sep)
        .filter((entry) => entry !== shimDir)
        .join(sep);
}

/**
 * Does this invocation need its own `gjsify` on PATH, rather than the workspace's
 * npm bin?
 *
 * Host facts are PARAMETERS rather than read ambiently — the shape
 * `platform-check.ts` documents, and what lets the Windows branch be tested from
 * a Linux host.
 *
 * @param gjs           running under GJS (the npm bin is the Node entry there)
 * @param selfEntry     absolute path of the CLI entry currently executing
 * @param workspaceRoot absolute path of the workspace the command will act on
 */
export function needsSelfShim(opts: { gjs: boolean; selfEntry: string; workspaceRoot: string }): boolean {
    if (opts.gjs) return true;
    // Outside the workspace ⇒ a bootstrap CLI (npx / global install), whose tree's
    // own `.bin/gjsify` may point at build outputs that do not exist yet. Inside ⇒
    // the tree's CLI is the one running; leave PATH alone.
    const rel = relative(opts.workspaceRoot, opts.selfEntry);
    return rel === '' || rel.startsWith('..') || isAbsolute(rel);
}

/** Whether the shim in `dir` re-invokes the CLI at `selfEntry`: every shim names its target in full. */
export function shimInvokes(dir: string, selfEntry: string): boolean {
    try {
        return readFileSync(join(dir, 'gjsify'), 'utf8').includes(selfEntry);
    } catch {
        // No readable member: not a shim this process can reuse.
        return false;
    }
}

/**
 * Ensure a runnable `gjsify` is on `process.env.PATH` for child processes.
 * Idempotent per process; children inherit the shim via `GJSIFY_SHIM_DIR` and
 * reuse it instead of creating their own.
 */
export function ensureGjsifyShimOnPath(): void {
    if (_ensured) return;
    _ensured = true;

    const gjs = isGjs();
    // Under GJS the whole CLI collapses into one `cli.gjs.mjs` bundle, so
    // `import.meta.url` IS the entry. Under Node this module is
    // `lib/utils/gjsify-shim.js` and the npm bin is `lib/index.js`, one hop up.
    const selfEntry = gjs ? fileURLToPath(import.meta.url) : fileURLToPath(new URL('../index.js', import.meta.url));

    // A parent gjsify already created the shim — reuse it so nested orchestration
    // doesn't pile up temp dirs / PATH entries. The extension-less member is
    // written on every host, so it stays the probe.
    const inherited = process.env.GJSIFY_SHIM_DIR;
    if (inherited && shimInvokes(inherited, selfEntry)) {
        _selfShimActive = true;
        if (!(process.env.PATH ?? '').split(delimiter).includes(inherited)) {
            process.env.PATH = inherited + delimiter + (process.env.PATH ?? '');
        }
        return;
    }
    // A shim for a DIFFERENT CLI is not a parent's: it leaked in from an unrelated
    // ancestor. Measured: an app started by the global `gjsify run` (0.64.61) passed
    // its shim to every descendant, so a project's own CLI (0.64.65) ran its scripts'
    // nested `gjsify` on the global one and failed `Unknown argument: profile`.
    if (inherited) {
        process.env.PATH = pathWithoutSelfShim(process.env.PATH, inherited);
        delete process.env.GJSIFY_SHIM_DIR;
    }

    const workspaceRoot = findWorkspaceRoot(process.cwd()) ?? process.cwd();
    if (!needsSelfShim({ gjs, selfEntry, workspaceRoot })) return;

    // The interpreter is NAMED, not pathed, matching `buildShLauncher` and
    // `buildLauncherShims`, so a missing one fails the same way on every OS. Not
    // `process.execPath`: the batch member cannot quote an interpreter argument
    // (`<interpreter> "<target>" %*`), so `C:\Program Files\nodejs\node.exe` splits.
    const interpreter = gjs ? process.env.GJS_CONSOLE || 'gjs' : 'node';

    // Under GJS the shim is the SAME launcher `gjsify install` writes, preamble
    // included (`selfShimPreamble`). A bare `exec gjs -m` is not enough on a Mac:
    // it runs behind `/bin/sh`, and SIP strips every `DYLD_*` from a protected
    // binary's environment, so a nested `gjsify` found its typelibs through the
    // surviving GI_TYPELIB_PATH and none of their libraries. Reported by the
    // beifahrer consumer on macOS: `gjsify workspace <pkg> build` died in
    // `get columns` with "Unsupported type void".
    const envPreamble = gjs ? selfShimPreamble(selfEntry) : '';
    const files: Record<string, string> = {
        gjsify: gjs
            ? buildShLauncher(selfEntry, { isGjsBundle: true, envPreamble, gjs: interpreter, endGjsOptions: true })
            : `#!/bin/sh\nexec "${interpreter}" "${selfEntry}" "$@"\n`,
    };

    // cmd.exe and pwsh cannot run the extension-less member: not on PATHEXT, and
    // Windows has no shebang handling. `buildLauncherShims` ports npm's
    // three-sibling answer, including the IF/ELSE ERRORLEVEL handling that
    // `&&`/`||` chaining gets wrong.
    if (!gjs && process.platform === 'win32') {
        const { cmd, ps1 } = buildLauncherShims({ interpreter, interpreterArgs: [], target: selfEntry });
        files['gjsify.cmd'] = cmd;
        files['gjsify.ps1'] = ps1;
    }

    const nodeShim = buildNodeShim(gjs, selfEntry, envPreamble);
    if (nodeShim) files[`${NODE_SHIM_SUBDIR}/node`] = nodeShim;

    const dir = materializeShimDir(files);

    _selfShimActive = true;
    process.env.GJSIFY_SHIM_DIR = dir;
    process.env.PATH = dir + delimiter + (process.env.PATH ?? '');
}

/**
 * Write `files` (relative path → content) into a directory NAMED BY THEIR HASH and
 * return it. Same content, same directory: a run finds what the last one wrote and
 * writes nothing, so shim dirs no longer pile up one per invocation (5930 in a
 * `/tmp`, none ever removed).
 *
 * A reused dir, rather than one removed on exit, is what lets a child outlive its
 * parent: a detached grandchild keeps resolving `gjsify` through the inherited PATH
 * after the CLI that made the shim is gone, and a dir that is deleted at exit
 * breaks it. Content-addressed means a file in it never changes, so a running
 * process can never see a different shim than the one it was started with; each
 * member lands by tmp+`rename`, so a concurrent run sees it whole or not at all.
 *
 * Lives under `$XDG_CACHE_HOME/gjsify/shim` — a `/tmp` path is world-writable, and
 * a PATH entry there lets another local user plant a `gjsify`. A cache dir that
 * cannot be written (read-only HOME) falls back to a private `mkdtemp` dir.
 */
export function materializeShimDir(
    files: Record<string, string>,
    root: string = gjsifyCacheRoot('shim', 'v1'),
): string {
    const names = Object.keys(files).sort();
    const hash = createHash('sha256');
    for (const name of names) hash.update(`${name}\0${files[name]}\0`);
    const key = hash.digest('hex').slice(0, 16);
    try {
        return writeShimDir(join(root, key), files, names);
    } catch {
        // Unwritable cache (read-only HOME, full disk): the shim is still needed
        // for this run, so take the per-run dir this function exists to avoid.
        return writeShimDir(mkdtempSync(join(tmpdir(), 'gjsify-shim-')), files, names);
    }
}

function writeShimDir(dir: string, files: Record<string, string>, names: string[]): string {
    for (const name of names) {
        const path = join(dir, name);
        if (existsSync(path) && readFileSync(path, 'utf8') === files[name]) continue;
        mkdirSync(dirname(path), { recursive: true });
        const tmp = `${path}.tmp.${process.pid}`;
        try {
            writeFileSync(tmp, files[name], { mode: 0o755 });
            chmodSync(tmp, 0o755);
            renameSync(tmp, path);
        } catch (err) {
            rmSync(tmp, { force: true });
            throw err;
        }
    }
    return dir;
}

/**
 * The tree whose `node_modules` holds the running CLI and its prebuilds: the
 * install prefix above the first `node_modules` segment, or the workspace root
 * for an in-repo CLI (`packages/infra/cli/dist/cli.gjs.mjs`).
 */
export function selfShimScanRoot(selfEntry: string): string {
    // Both separators: the entry is a HOST path, and win32 spells it with a backslash.
    const at = selfEntry.search(/[\\/]node_modules[\\/]/);
    if (at > 0) return selfEntry.slice(0, at);
    return findWorkspaceRoot(dirname(selfEntry)) ?? dirname(selfEntry);
}

/**
 * The env preamble for a shim re-invoking `selfEntry` — {@link buildNativeEnvPreamble}
 * with the inputs `gjsify install -g` gives it: the prefix to glob at launch, and
 * the prebuild dirs the walk finds above it (a hoisted ancestor's `node_modules`).
 */
export function selfShimPreamble(selfEntry: string): string {
    let baked: string[] = [];
    try {
        baked = detectNativePackages(dirname(selfEntry)).map((p) => p.prebuildsDir);
    } catch {
        // The walk is filesystem I/O (EACCES on an unreadable node_modules). The
        // launch-time glob of the scan root still runs; only ancestors go unseen.
    }
    return buildNativeEnvPreamble(selfShimScanRoot(selfEntry), baked);
}

/**
 * The POSIX `sh` body of the self-shim: re-invoke `target` under `interpreter`.
 *
 * On darwin it RE-EXPORTS the running CLI's `DYLD_*` values first. SIP strips every
 * `DYLD_*` variable when a protected binary is exec'd, and `/bin/sh` — this shim —
 * is one, so the child `gjs` otherwise starts without the loader path the install
 * launcher gave the parent (see `buildNativeEnvPreamble`). `GI_TYPELIB_PATH` is not a
 * `DYLD_*` name and survives, so the child finds a prebuild's typelib and then fails
 * the bare-leaf `dlopen` it names: `gjsify workspace <pkg> build` died with
 * `Failed to load shared library 'libgjsifyterminal.dylib'` while the same script run
 * through the tree's own launcher worked.
 *
 * Baking the values is not the snapshot `buildNativeEnvPreamble` warns about: this
 * shim lives in a temp dir for ONE process tree and carries exactly the environment
 * that tree's root was started with.
 */
export function buildSelfShimScript(opts: {
    interpreter: string;
    interpreterArgs: readonly string[];
    target: string;
    platform?: string;
    env?: Record<string, string | undefined>;
}): string {
    const argv = opts.interpreterArgs.length > 0 ? `${opts.interpreterArgs.join(' ')} ` : '';
    const preamble = dyldCarryPreamble(opts.platform ?? process.platform, opts.env ?? process.env);
    return `#!/bin/sh\n${preamble}exec "${opts.interpreter}" ${argv}"${opts.target}" "$@"\n`;
}

/** `export` lines restoring each set `DYLD_*` variable on darwin; `''` elsewhere. */
export function dyldCarryPreamble(platform: string, env: Record<string, string | undefined>): string {
    if (platform !== 'darwin') return '';
    return Object.keys(env)
        .filter((name) => /^DYLD_[A-Z_]+$/.test(name) && env[name])
        .sort()
        .map((name) => `${name}=${shQuoteArg(env[name] as string)}\nexport ${name}\n`)
        .join('');
}

/** Deliberately NOT the shim dir itself — see {@link nodeShimDir}. */
const NODE_SHIM_SUBDIR = 'node-shim';

/**
 * Directory carrying a `node` that runs the file through
 * `gjsify run --node-script`, or null when this host needs none.
 *
 * **It is NOT on `process.env.PATH`, and that is the whole point.** Only
 * `runScript` puts it on the PATH of a PACKAGE SCRIPT's child (`commands/run.ts`).
 * Prepending it globally breaks the CLI's ability to SEE a missing Node: `gjsify
 * tsc`'s Node fallback spawns a real `node` for typescript's CJS entry, and
 * `tests/e2e/tsc-node-fallback` asserts that on a PATH without one it fails loudly
 * naming the missing interpreter — an assertion that exists because a silent exit
 * 0 there once let `set-bin-mode.mjs` run against a `lib/index.js` tsc never wrote.
 *
 * The line the subdirectory draws: a PACKAGE SCRIPT saying `node x.mjs` means "run
 * this script", which gjsify can serve; the CLI's own internals asking for `node`
 * mean "I need a real Node", and lying to them turns an honest diagnosis into a
 * confusing one two layers down.
 */
export function nodeShimDir(): string | null {
    const dir = process.env.GJSIFY_SHIM_DIR;
    if (!dir) return null;
    const sub = join(dir, NODE_SHIM_SUBDIR);
    return existsSync(join(sub, 'node')) ? sub : null;
}

/**
 * Write a `node` that runs the file through `gjsify run --node-script`, when the
 * host is GJS and there is NO REAL `node`.
 *
 * A SHIM AND NOT A MANIFEST REWRITE. Every `node scripts/*.mjs` in this build chain
 * imports only polyfilled `node:` builtins, so the sole blocker on a Node-less host
 * is GJS's ESM loader being unable to resolve `node:` for a file on disk — which
 * `--node-script` solves. Spelling that flag in `package.json` cannot work: CI
 * bootstraps a cold tree with `gjs -m "$GJSIFY_BOOTSTRAP" run build:infra` where
 * `$GJSIFY_BOOTSTRAP` is the PREVIOUS RELEASE's CLI
 * (`.github/workflows/release-cut.yml` hits the same trap), so a manifest using a
 * flag the last release does not know reds every cold-cache run until a release
 * ships — and the release runs that chain to build itself.
 *
 * The shim leaves manifests saying `node scripts/x.mjs`, so an older CLI is
 * unaffected, and covers what a per-script rewrite cannot: COMPOUND scripts go
 * through `/bin/sh`, which resolves `node` from PATH, as does anything they spawn.
 *
 * Two things keep it from shadowing a real Node: it is written only when `node`
 * resolves NOWHERE, and it is reachable only from a package script's PATH (see
 * {@link nodeShimDir}).
 */
function buildNodeShim(gjs: boolean, selfEntry: string, envPreamble: string): string | null {
    if (!gjs) return null;
    if (resolveBinOnPath('node')) return null; // a real Node is present — leave it alone

    const interpreter = process.env.GJS_CONSOLE || 'gjs';
    // A leading FLAG is refused rather than forwarded: `node --test x.mjs` wants
    // Node's own test runner and `node -e '…'` an eval, neither of which
    // `--node-script` can honour, and yargs would take `--test` FOR the script
    // path (`unknown-options-as-args` turns an unknown flag into a positional).
    return (
        '#!/bin/sh\n' +
        // Same SIP hop as the self-shim — see `buildSelfShimScript`.
        dyldCarryPreamble(process.platform, process.env) +
        'case "$1" in\n' +
        '  -*) echo "gjsify: this host has no node; the gjsify shim runs a SCRIPT FILE only" >&2\n' +
        '      echo "gjsify: got: node $*" >&2\n' +
        '      exit 127 ;;\n' +
        'esac\n' +
        // The same hop as the `gjsify` shim, so the same preamble.
        envPreamble +
        `exec "${interpreter}" -m "${selfEntry}" run --node-script "$@"\n`
    );
}
