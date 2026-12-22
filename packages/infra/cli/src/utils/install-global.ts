// Global-install helpers for `gjsify install -g <pkg>`.
//
// Layout (XDG-compliant, ~ = $HOME):
//
//   ~/.local/share/gjsify/global/
//     node_modules/<pkg>/                  ← extracted package contents
//       package.json
//       bin/<pkg>                          ← original npm bin
//       bin/<pkg>-gjs                      ← GJS bundle (declared via `gjsify.bin`)
//       <pkg-data-files>                   ← e.g. `dist-templates/` for ts-for-gir
//   ~/.local/bin/<bin-name>                ← symlink to the matching bin under node_modules
//
// Unlike the project install path (`gjsify install <pkg>` without -g), this
// mode installs the requested top-level packages plus their runtime deps into
// a user-owned XDG location, never mutates a project package.json, and links
// bins into the user's PATH so the package is invocable as `<bin-name>` from
// anywhere — the closest GJS equivalent of `npm i -g`.
//
// `gjsify.bin` (when declared) wins over the standard npm `bin` field on this
// path because the user explicitly asked for the GJS-runnable artifact: e.g.
// `ts-for-gir` (npm bin = bin/ts-for-gir Node script) becomes a symlink to
// `bin/ts-for-gir-gjs` (the self-contained GJS bundle) instead.

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { linkPackageBins, type BinLayout } from '@gjsify/install/bin-links';
import {
    detectHostLibc,
    detectNativePackages,
    hostPlatformTokens,
    platformPackageName,
} from '@gjsify/install/detect-native-packages';

/** The user-global prefix and bin directory. */
export type GlobalLayout = BinLayout;
export { linkPackageBins as linkGlobalBins };

/**
 * Compute the canonical global install layout for the current user. Honours
 * `XDG_DATA_HOME` (per the XDG Base Directory Spec) plus
 * `GJSIFY_GLOBAL_PREFIX` and `GJSIFY_GLOBAL_BIN_DIR` escape hatches for tests.
 */
export function defaultGlobalLayout(): GlobalLayout {
    const prefixOverride = process.env.GJSIFY_GLOBAL_PREFIX;
    const binOverride = process.env.GJSIFY_GLOBAL_BIN_DIR;
    const home = os.homedir();
    const xdgData = process.env.XDG_DATA_HOME ?? path.join(home, '.local', 'share');
    return {
        prefix: prefixOverride ?? path.join(xdgData, 'gjsify', 'global'),
        binDir: binOverride ?? path.join(home, '.local', 'bin'),
    };
}

/**
 * The GJS-native tooling bridges the global CLI needs to run a build under GJS.
 *
 * These are declared OPTIONAL peer dependencies of `@gjsify/cli` (so a plain
 * `npm install @gjsify/cli` on Node — where the npm `rolldown` / `lightningcss`
 * / `oxfmt` crates work — does not force a linux prebuild fetch). But a *global
 * GJS install* exists precisely to run the GJS CLI, where there is NO npm
 * fallback: `@gjsify/rolldown-native` is the only bundler engine (`gjsify build`
 * hard-fails without it), `@gjsify/lightningcss-native` backs CSS lowering, and
 * `@gjsify/oxfmt-native` backs `gjsify format`/`fix`. So the global installer
 * lays them down explicitly, on top of the cli's resolved runtime deps.
 *
 * `@gjsify/rolldown-native` is the load-bearing one (build is dead without it);
 * the other two degrade gracefully at runtime (CSS / format fall back), so all
 * three are installed best-effort: a platform with no published prebuild for
 * the engine just gets a warning + continue, mirroring how the optional-peer
 * story already degrades on Node.
 */
export const GJS_ENGINE_PACKAGES = [
    '@gjsify/rolldown-native',
    '@gjsify/lightningcss-native',
    '@gjsify/oxfmt-native',
] as const;

/**
 * The one engine whose absence is fatal rather than degrading: `gjsify build`
 * has no fallback under GJS. Named separately because two different questions
 * ("what do we install") and ("is a build possible") want different sets.
 */
export const BUNDLER_ENGINE_PACKAGE = '@gjsify/rolldown-native';

/**
 * True when a bundler engine `gjsify build` can actually LOAD is reachable from
 * `dir`.
 *
 * This used to `existsSync` the bridge's own `package.json` and stop there. That
 * answer was correct before ADR 0017 and is wrong after it: the bridge is now
 * pure TypeScript (`files: ["lib", "meson.build", "src/rust", "src/vala"]`) and
 * the binary lives in a per-target child (`@gjsify/rolldown-native-<os>-<arch>`).
 * So "bridge present, child missing" reported `true` — which is why
 * `self-update`'s repair gate could say "Already up to date" about a prefix whose
 * engine cannot load. A live defect, not a hypothetical one.
 *
 * Asks `detectNativePackages` instead, which is the same walk-up
 * `findRolldownNativeDir` performs at BUILD time. That matters more than the
 * shortcut it replaces: an installer that disagrees with the builder about
 * whether the engine is present is worse than one that is merely slow. It also
 * makes the gjsify monorepo a no-op — the workspace symlink resolves — which is
 * what keeps ADR 0001's non-destructive invariant safe from a registry copy
 * landing on top of `packages/infra/rolldown-native`.
 *
 * `dir` is a prefix for a global install and a project root for a project one;
 * the walk handles both.
 */
export function hasBundlerEngineInstalled(dir: string): boolean {
    const names = new Set(detectNativePackages(dir).map((p) => p.name));
    if (names.has(BUNDLER_ENGINE_PACKAGE)) return true;
    // The per-target child is the thing that actually carries the binary, so its
    // presence is the honest positive answer even when the umbrella is absent.
    const libc = detectHostLibc(process.platform);
    return hostPlatformTokens(process.platform, process.arch, libc).some((token) =>
        names.has(platformPackageName(BUNDLER_ENGINE_PACKAGE, token)),
    );
}

/**
 * Best-effort install of the GJS-native engine packages into a global prefix.
 *
 * Each engine is installed in its own `installPackages` call so one engine that
 * has no published prebuild for the current platform (the resolver throws "No
 * version of … satisfies …", or the registry 404s) does NOT abort the others —
 * it warns and continues. The bundler engine (`@gjsify/rolldown-native`) is the
 * one a build truly needs; the failure surfaces a clear, actionable message.
 *
 * `version` is the dist-tag / version the top-level `@gjsify/cli` resolved to,
 * so the engines move in lockstep with the bundle. It may be a concrete version
 * (`0.11.0`) or a dist-tag (`latest`, `next`); both are valid spec suffixes.
 *
 * @param installFn Injected to keep this unit-testable without a real registry —
 *   defaults to the production `installPackages` backend.
 */
export async function installGjsEnginePackages(
    prefix: string,
    version: string,
    opts: {
        verbose?: boolean;
        installFn?: (spec: string) => Promise<void>;
    } = {},
): Promise<void> {
    const verbose = opts.verbose ?? false;
    const installOne =
        opts.installFn ??
        (async (spec: string) => {
            // Lazy import to avoid a static cycle (install-backend → … → here)
            // and to keep this module importable from the lighter unit tests.
            const { installPackages } = await import('./install-backend.js');
            await installPackages({ prefix, specs: [spec], verbose });
        });

    for (const name of GJS_ENGINE_PACKAGES) {
        const spec = version ? `${name}@${version}` : name;
        try {
            await installOne(spec);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            // `@gjsify/rolldown-native` is the bundler engine — its absence
            // means `gjsify build` (and storybook / anything that builds) will
            // hard-fail under GJS. Make that one loud; the other two degrade
            // gracefully so a plain note suffices.
            if (name === '@gjsify/rolldown-native') {
                console.warn(
                    `\nWarning: could not install the GJS bundler engine ${name}@${version} — ${msg}\n` +
                        `  \`gjsify build\` (and storybook / flatpak) will fail under GJS until it is present.\n` +
                        `  This usually means no prebuild is published for this platform (${process.platform}/${process.arch}).`,
                );
            } else if (verbose) {
                console.warn(`gjsify install: optional GJS engine ${name}@${version} not installed — ${msg}`);
            }
        }
    }
}

/**
 * Is the global layout the user's own, or has a caller redirected it?
 *
 * `GJSIFY_GLOBAL_PREFIX` / `GJSIFY_GLOBAL_BIN_DIR` are the escape hatches
 * {@link defaultGlobalLayout} documents for tests, and a caller that sets them
 * has taken over placement — so "which `gjsify` will PATH resolve next" stops
 * being a question about THEIR intent. `self-update` gates its fatal PATH check
 * on this: without it, every harness installing into a temp prefix it never put
 * on PATH is told its update did not take effect, which is true and useless.
 * Caught by `tests/e2e/global-install-engine`.
 *
 * @param env injectable so both answers are testable without mutating the real
 *   environment mid-suite.
 */
export function globalLayoutIsDefault(env: NodeJS.ProcessEnv = process.env): boolean {
    return !env.GJSIFY_GLOBAL_PREFIX && !env.GJSIFY_GLOBAL_BIN_DIR;
}

/**
 * The path module for a TARGET platform, not for the host.
 *
 * Load-bearing for every function below that takes a `platform`. `path.resolve`
 * is host-bound: on Linux `path.resolve('C:\\tools')` returns
 * `<cwd>/C:\tools`, because posix has no notion of a drive letter. So a function
 * that accepts `platform` and then calls the host's `path` is only pretending to
 * be portable — it silently mangles Windows input everywhere except Windows,
 * which is exactly the class of bug an injected platform is supposed to expose.
 * Caught by `resolve-bin-on-path.spec.ts`, which asserts real `C:\…` semantics
 * from Linux.
 */
function pathFor(platform: NodeJS.Platform): typeof path.win32 {
    return platform === 'win32' ? path.win32 : path.posix;
}

/** PATH split into resolved directory entries, in search order. */
function searchPathEntries(pathValue: string, platform: NodeJS.Platform): string[] {
    const p = pathFor(platform);
    const sep = platform === 'win32' ? ';' : ':';
    return pathValue
        .split(sep)
        .filter(Boolean)
        .map((entry) => p.resolve(entry));
}

/** Returns `true` if `binDir` is on the user's PATH. */
export function binDirOnPath(binDir: string): boolean {
    const want = pathFor(process.platform).resolve(binDir);
    return searchPathEntries(process.env.PATH ?? '', process.platform).includes(want);
}

/** Injection points for {@link resolveBinOnPath} — see its `platform` note. */
export interface ResolveBinOnPathOptions {
    /** PATH to search. Defaults to `process.env.PATH`. */
    pathValue?: string;
    /** PATHEXT to honour on win32. Defaults to `process.env.PATHEXT` or cmd.exe's set. */
    pathExt?: string;
    /** Host platform. Defaults to `process.platform`. */
    platform?: NodeJS.Platform;
    /** File-existence probe. Defaults to a real `fs.existsSync`. */
    exists?: (file: string) => boolean;
}

/** cmd.exe's default when PATHEXT is unset. `.CMD` is the one npm-style shims need. */
const DEFAULT_PATHEXT = '.COM;.EXE;.BAT;.CMD;.VBS;.JS;.WS;.MSC';

/**
 * Resolve `binName` the way the user's shell will: the FIRST hit in PATH order.
 *
 * WHY THIS IS NOT `binDirOnPath`. That answers "is our dir on PATH", which is
 * necessary but not sufficient for anything that CHANGES which binary runs:
 * `~/.local/bin` can be on PATH and still lose to an npm-global `gjsify` earlier
 * in it. `self-update` reported "Updated to v0.31.0" on exactly that host while
 * the shell kept resolving a v0.26.0 install five releases behind — and the user
 * then re-hit a bug fixed three releases earlier and reported it as new (#1064).
 * "Which one wins" is the question, so this returns the winning PATH.
 *
 * WINDOWS. An extension-less name is not executable there; cmd.exe and pwsh
 * append each `PATHEXT` entry, which is how the `.cmd` shim `bin-shim.ts` writes
 * gets found. The bare name is probed LAST so a git-bash/MSYS `sh` shim is still
 * reported rather than missed. `platform`/`pathExt`/`exists` are injectable for
 * the same reason `dirLinkTarget` takes `linkType`: nothing in CI resolves a bin
 * on a Windows host, so an injected `'win32'` is the ONLY way that branch is ever
 * EXECUTED — and an unexecutable Windows branch is exactly how the `'dir'` bug in
 * `dir-link.ts` shipped.
 *
 * @returns the absolute path of the winning candidate, or `null` when PATH holds none.
 */
export function resolveBinOnPath(binName: string, opts: ResolveBinOnPathOptions = {}): string | null {
    const platform = opts.platform ?? process.platform;
    const pathValue = opts.pathValue ?? process.env.PATH ?? '';
    const exists = opts.exists ?? fs.existsSync;

    // On win32 the extensions come FIRST (what cmd.exe/pwsh actually launch) and
    // the bare name last (git-bash). Elsewhere there is only the bare name.
    const suffixes =
        platform === 'win32'
            ? [
                  ...(opts.pathExt ?? process.env.PATHEXT ?? DEFAULT_PATHEXT)
                      .split(';')
                      .filter(Boolean)
                      .map((ext) => (ext.startsWith('.') ? ext : `.${ext}`)),
                  '',
              ]
            : [''];

    const p = pathFor(platform);
    for (const dir of searchPathEntries(pathValue, platform)) {
        for (const suffix of suffixes) {
            const candidate = p.join(dir, `${binName}${suffix}`);
            if (exists(candidate)) return candidate;
        }
    }
    return null;
}
