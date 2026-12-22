import type { ProgressReporter } from './install-progress.js';
import type { PlatformTarget } from './platform-check.js';

export interface InstallOptions {
    /** Directory to install into (npm `--prefix`). Created by caller. */
    prefix: string;
    /**
     * Registry specs: `name`, `name@1.2.3`, `name@^1` or `name@tag`. No git, file or
     * tarball URL.
     */
    specs: string[];
    /** Verbose logging passes through `--loglevel verbose`. */
    verbose?: boolean;
    /** Default registry, over every `.npmrc`; a `@scope:registry` entry still wins for its scope. */
    registry?: string;
    /**
     * Native backend only: write `<prefix>/gjsify-lock.json` after a successful
     * resolve. When the file exists on next call AND `frozen: true`, the
     * resolver is skipped and downloads use the pinned tarball URL + integrity.
     */
    lockfile?: boolean;
    /** Use `<prefix>/gjsify-lock.json` as the source of truth — fail if missing. */
    frozen?: boolean;
    /**
     * Native backend only: force a fresh re-resolution that bumps every spec to the
     * newest version satisfying its range, rewriting the lockfile. Off, a resolve
     * that has to run PRESERVES the versions already pinned and only resolves the
     * genuinely new/changed deps, as `npm`/`yarn`/`pnpm install` do. Set it to
     * intentionally pick up in-range updates (≈ `npm update`).
     */
    refreshLockfile?: boolean;
    /**
     * Per-package version overrides — `<name> → <range>`, applied to every edge
     * during resolution irrespective of the requester. Mirrors npm's top-level
     * `overrides` and yarn's `resolutions` (name-only flavour; pattern keys like
     * `typescript@*` are normalised to bare `typescript` by the caller). Lets a
     * workspace root pin a transitive dep the deduplicated tree would otherwise
     * resolve differently.
     */
    overrides?: Record<string, string>;
    /**
     * Native backend only: install only the top-level requested packages, skipping
     * transitive resolution. For self-contained bundles whose declared
     * `dependencies` are either bundled into the artifact (e.g. `@gjsify/cli`'s GJS
     * bundle) or workspace-only and never published, where resolution would only
     * produce spurious packument fetches.
     *
     * No effect under `frozen: true` (the lockfile holds the full resolved tree and
     * is used verbatim) or `GJSIFY_INSTALL_BACKEND=npm` (npm resolves for itself).
     */
    skipDeps?: boolean;
    /**
     * Native backend only: overall wall-clock budget. On firing, in-flight packument
     * + tarball fetches abort via their AbortSignals (surfaced as a normal
     * AbortError), so a stall fails cleanly instead of hanging. Zero/undefined
     * disables the overall budget; per-request timeouts in @gjsify/npm-registry
     * still apply.
     */
    signal?: AbortSignal;
    /**
     * Native backend only: progress reporter for the resolve / download / extract /
     * link phases. Defaults to a TTY-aware reporter; pass a custom one (or the
     * `NOOP` from `makeProgressReporter({enabled:false})`) to override.
     */
    progress?: ProgressReporter;
    /**
     * Native backend only: the monorepo's own workspace package names. A name in
     * this set is materialised as a symlink to its workspace source by
     * `workspaceInstall` and never fetched, even when the lockfile or a transitive
     * edge references a same-named PUBLISHED version (e.g. a `types-dev/<lib>`
     * workspace that also exists on npm). Such names are dropped from `resolveDeps`
     * AND from the fetch/extract set, so `extractOne` never tries to `rm` +
     * overwrite a workspace source symlink — its data-loss guard would abort the
     * whole install. The `npm` backend ignores this and resolves workspaces itself.
     */
    workspaceNames?: Set<string>;
    /**
     * Native backend only: requester labels for top-level specs, keyed by the exact
     * `"<name>@<range>"` string, so the resolver's version-conflict warning can name
     * BOTH sides ("^1 requested by @scope/a, ^2 requested by @scope/b"). Optional —
     * flows without per-requester attribution (single-project installs, dlx) omit it
     * and the warning falls back to bare ranges.
     */
    specOrigins?: Map<string, string[]>;
    /**
     * The `os`/`cpu`/`libc` triple to install FOR, instead of the host's (and of
     * `npm_config_os`/`_cpu`/`_libc`). For a tree that is copied into an artifact
     * for another machine and never run here — `gjsify ship` assembling a darwin or
     * win32 bundle on Linux fetches that target's GTK closure, whose `os`/`cpu`
     * gate would otherwise refuse it as EBADPLATFORM (ADR 0024 § A1). The npm
     * backend passes it on as `--os`/`--cpu`/`--libc`.
     */
    platform?: PlatformTarget;
}
