// `gjsify check` — workspace TypeScript-check orchestrator.
//
// In a workspace root: runs `npm run check` across every workspace that
// declares a `check` script (filtered the same way `gjsify foreach` filters:
// excludes `@girs/*`, honours --include/--exclude). Parallel by default.
//
// In a single package (or anywhere a `package.json` with a `check` script
// is reachable from cwd): runs the local `check` script directly. This is
// the natural "tsc --noEmit on the current scope" invocation, analogous to
// `gjsify format` / `lint` / `fix` (which all wrap oxc workspace-wide).
//
// The legacy system-dep-check shape lives under `gjsify system-check` after
// PR #254. The `check` alias on `system-check` stays valid for one release
// — if both `system-check`-style flags (`--json`) and `check`-style scripts
// are reachable here, the `--json` flag routes through this command first
// (since the typescript-check binding is positional `[paths..]`).

import { prefixLines } from '../utils/prefixed-output.js';
import { spawnToCompletion } from '../utils/spawn.js';
import { readPackageJson } from '@gjsify/install/pkg-json';
import { join } from 'node:path';
import { cpus } from 'node:os';
import type { Command } from '../types/index.js';
import { discoverWorkspaces, filterWorkspaces, type Workspace } from '@gjsify/workspace';
import { findWorkspaceRoot } from '../utils/workspace-root.js';
import { detectPackageManager } from './workspace.js';

interface CheckOptions {
    include?: string[];
    exclude?: string[];
    parallel?: boolean;
    jobs?: number;
    verbose?: boolean;
}

/**
 * Run a single workspace's `check` script. Returns the exit code; non-zero
 * indicates failure. Output is forwarded to the parent's stdout/stderr,
 * line-prefixed with the workspace name when `prefix` is set.
 */
async function runCheck(ws: Workspace, prefix: string | null): Promise<number> {
    // `completion: 'exit'` — every path out of this command's handler ends in
    // `process.exit(…)`, which quits the GLib main loop `spawn()` arms under
    // GJS, so the STREAMING async path is safe here (and required: the
    // blocking one would serialize the parallel workers). See utils/spawn.ts.
    const flushers: Array<() => void> = [];
    // The RUNNER is detected, never hardcoded — `foreach` and `workspace` have
    // always done this and this site did not, which made `gjsify check` the one
    // orchestrator that still required Node. Under GJS `detectPackageManager()`
    // returns `gjsify` and the script goes through the shim on PATH.
    //
    // It failed in the worst possible shape: `spawnToCompletion` maps the
    // `spawn npm ENOENT` into the rejection the `catch` below turns into a bare
    // `exit 1`, so a Node-less host reported `✗ <pkg> (exit 1)` for a check
    // script that never ran — measured on postmarketOS/aarch64 against a
    // package whose `check` was literally `echo`.
    const runner = detectPackageManager();
    // `--if-present` is an npm/yarn flag with no `gjsify run` equivalent, so for
    // the GJS runner the absence test moves here rather than being dropped.
    if (runner === 'gjsify' && readPackageJson(join(ws.location, 'package.json'))?.scripts?.check === undefined) {
        return 0;
    }
    const argv = runner === 'gjsify' ? ['run', 'check'] : ['run', 'check', '--if-present'];
    try {
        const { code } = await spawnToCompletion(runner, argv, {
            completion: 'exit',
            cwd: ws.location,
            stdio: prefix === null ? 'inherit' : 'pipe',
            onSpawn: (child) => {
                // Shared with `foreach`: live line-prefixing on a tty, buffered
                // flush-on-close on a non-tty sink. The previous inline
                // forwarder wrote every line live — under GJS
                // `process.stdout.write` is a blocking `Gio.write_all`, so a
                // parallel check into a backpressuring CI pipe could stall the
                // GLib loop the same way the foreach examples build did. See
                // utils/prefixed-output.ts.
                const buffered = !process.stdout.isTTY;
                if (prefix !== null && child.stdout && child.stderr) {
                    const tag = `[${prefix}] `;
                    flushers.push(prefixLines(child.stdout, process.stdout, tag, buffered));
                    flushers.push(prefixLines(child.stderr, process.stderr, tag, buffered));
                }
            },
        });
        for (const flush of flushers) flush();
        return code ?? 1;
    } catch {
        // Spawn failure (npm not on PATH, …) reports as a failed check —
        // `gjsify check` aggregates codes rather than throwing per workspace.
        for (const flush of flushers) flush();
        return 1;
    }
}

export const checkCommand: Command<unknown, CheckOptions> = {
    command: 'check',
    description:
        'Run `npm run check` (TypeScript type-check) across the current workspace. In a workspace root: walks every package with a `check` script (excludes @girs/*; honours --include/--exclude). In a single package: runs the local `check` script directly. Symmetric peer of `gjsify format` / `lint` / `fix`. (Legacy system-dep `gjsify check` is now `gjsify system-check` — see #254.)',
    builder: (yargs) =>
        yargs
            .option('include', {
                description: 'Only run in workspaces matching these glob patterns (repeatable).',
                type: 'string',
                array: true,
            })
            .option('exclude', {
                description: 'Skip workspaces matching these glob patterns (repeatable). Always excludes @girs/*.',
                type: 'string',
                array: true,
            })
            .option('parallel', {
                description:
                    'Run workspace checks in parallel (default). Use --no-parallel to run them sequentially with full per-workspace output.',
                type: 'boolean',
                alias: 'p',
                default: true,
            })
            .option('jobs', {
                description: 'Max parallel workers (when --parallel). Default: os.cpus().length.',
                type: 'number',
                alias: 'j',
            })
            .option('verbose', {
                description: 'Log the per-workspace command before spawning.',
                type: 'boolean',
                default: false,
            }),
    handler: async (args) => {
        const cwd = process.cwd();
        const workspaceRoot = findWorkspaceRoot(cwd);

        // ---- Single-package mode ----
        // Run when we're inside a package that has a `check` script but is
        // NOT itself the workspace root. This is the "I want to tsc just
        // this package" path — equivalent to `npm run check` but spawned
        // through gjsify so the command surface stays uniform with format/
        // lint/fix.
        if (workspaceRoot && cwd !== workspaceRoot) {
            const pkg = readPackageJson(join(cwd, 'package.json'));
            if (pkg?.scripts?.check) {
                if (args.verbose) {
                    console.log(`[check] cwd=${cwd}  → npm run check`);
                }
                // Through `spawnToCompletion`, like workspace mode above and
                // like every other spawn in the CLI. This site kept a raw
                // `spawnSync('npm', …)` when the six wrappers were consolidated
                // (see utils/spawn.ts), and that made it the last place where
                // `npm` was handed to `spawn` as a bare name — ENOENT on
                // Windows, where npm is a `.cmd` shim `CreateProcess` never
                // finds. Reading only `r.status` then turned that into
                // `process.exit(1)` with NO diagnostic at all: `gjsify check`
                // inside any package failed silently on win32. Measured there
                // before the change; `--verbose` printed the command line and
                // nothing else.
                // Runner detected, not hardcoded — same reason as workspace mode
                // above. This branch already established that the package HAS a
                // check script, so there is no `--if-present` to translate.
                const { code } = await spawnToCompletion(detectPackageManager(), ['run', 'check'], {
                    cwd,
                    // The handler exits the process on every path below, so the
                    // streaming path is safe under GJS too.
                    completion: 'exit',
                });
                // `return` — a bare `process.exit()` is deferred under GJS (no
                // atexit), so execution fell through into workspace mode and
                // re-checked the whole monorepo after the single-package run.
                return process.exit(code ?? 1);
            }
            // Fall through to workspace mode when the local package has no
            // check script (cd'd into a non-package dir under the root).
        }

        // ---- Workspace mode ----
        if (!workspaceRoot) {
            console.error(
                'gjsify check: no workspace root found from cwd. Run inside a workspace (or a package within one) with `npm run check` defined.',
            );
            // `return` — the deferred GJS exit otherwise ran discoverWorkspaces
            // on a null root.
            return process.exit(1);
        }

        const allWorkspaces = discoverWorkspaces(workspaceRoot);
        // Always exclude @girs/* (type-only packages, no own tsc check).
        const exclude = ['@girs/*', ...(args.exclude ?? [])];
        const filtered = filterWorkspaces(allWorkspaces, {
            include: args.include,
            exclude,
            // noPrivate omitted → include private workspaces (test pkgs often have check).
        });

        // Skip workspaces without a `check` script (manifest.scripts.check).
        const targets = filtered.filter((ws) => {
            const scripts = ws.manifest.scripts as Record<string, string> | undefined;
            return scripts?.check !== undefined;
        });

        if (targets.length === 0) {
            console.error('gjsify check: no workspaces with a `check` script found.');
            return process.exit(1);
        }

        if (args.verbose) {
            console.log(
                `[check] root=${workspaceRoot}  workspaces=${targets.length}  parallel=${args.parallel ? 'yes' : 'no'}`,
            );
        }

        // ---- Sequential mode ----
        if (!args.parallel) {
            let firstFail = 0;
            let failCount = 0;
            for (const ws of targets) {
                if (args.verbose) console.log(`[check] → ${ws.name}`);
                const code = await runCheck(ws, null);
                if (code !== 0) {
                    failCount++;
                    if (firstFail === 0) firstFail = code;
                }
            }
            // Count failures from the loop above — the previous
            // `targets.filter(async …)` spelling RE-SPAWNED every workspace's
            // check (fire-and-forget) just to print a count, and its async
            // predicate is always truthy, so it counted ALL targets.
            if (firstFail !== 0) console.error(`gjsify check: failures in ${failCount} workspace(s)`);
            // `return` — a bare exit is deferred under GJS and fell through
            // into parallel mode, re-running every check.
            return process.exit(firstFail);
        }

        // ---- Parallel mode (default) ----
        const concurrency = args.jobs ?? Math.max(1, cpus().length);
        const failures: { name: string; code: number }[] = [];

        let cursor = 0;
        const workers: Promise<void>[] = [];
        for (let i = 0; i < concurrency; i++) {
            workers.push(
                (async () => {
                    while (true) {
                        const idx = cursor++;
                        if (idx >= targets.length) return;
                        const ws = targets[idx]!;
                        const code = await runCheck(ws, ws.name);
                        if (code !== 0) failures.push({ name: ws.name, code });
                    }
                })(),
            );
        }
        await Promise.all(workers);

        if (failures.length > 0) {
            console.error(`\ngjsify check: ${failures.length} of ${targets.length} workspace(s) failed:`);
            for (const f of failures) console.error(`  ✗ ${f.name} (exit ${f.code})`);
            // `return` — the deferred GJS exit otherwise fell through to the
            // success `process.exit(0)` below, clobbering the failure code.
            return process.exit(1);
        }
        if (args.verbose) console.log(`\ngjsify check: ${targets.length} workspace(s) green.`);
        process.exit(0);
    },
};
