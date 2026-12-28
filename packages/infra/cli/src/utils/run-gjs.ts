// Shared utility for running a GJS bundle with native package env vars.
// Used by `gjsify run`, `gjsify dlx`, and the showcase command (via dlx).
//
// Detection runs `detectNativePackages` from two starting points and merges by package name
// (CWD shadows bundle): `process.cwd()` for native deps in the user's project, and
// `dirname(bundlePath)` for those in whatever node_modules the bundle lives in — critical for
// `gjsify dlx`, where the bundle sits under `~/.cache/gjsify/dlx/<sha>/…` and the user's CWD
// is unrelated. The bundle-side walk also catches transitive deps' typelibs.
//
// Env composition is split out as the pure `computeNativeEnvForBundle()` so the e2e tests can
// assert the env without spawning gjs.

import { accessSync, appendFileSync, constants, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix, resolve } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { isGjs } from '@gjsify/rolldown-plugin-gjsify/runtime';
import { detectNativePackages, buildNativeEnv, type NativeEnv } from '@gjsify/install/detect-native-packages';
import { EXEC_FD_ENV, execHandoff } from '@gjsify/install/bin-shim';
import { type SpawnCompletionContract, describeExit, spawnToCompletion } from './spawn.js';
import {
    captureNativeBacktrace,
    createHangWatchdog,
    formatHangReport,
    hangGraceMs,
    heartbeatEnv,
} from './hang-watchdog.js';

/**
 * Pure env computation: the typelib + shared-library search paths {@link runGjsBundle} would
 * inject into the spawned `gjs`, plus the formatted prefix for the `$ …` echo. Which library
 * variable is set is host-dependent (`LD_LIBRARY_PATH` / `DYLD_LIBRARY_PATH` / `PATH`) — see
 * `buildNativeEnv`.
 */
export function computeNativeEnvForBundle(
    bundlePath: string,
    cwd: string = process.cwd(),
    inherited: Record<string, string | undefined> = process.env,
    extraRoots: readonly string[] = [],
): { env: NativeEnv; envPrefix: string } {
    const resolvedBundle = resolve(bundlePath);

    // First root wins per package name: the project, then the bundle's own tree, then
    // whatever the caller adds (see `RunGjsBundleOptions.nativeRoots`).
    const nativePackages: ReturnType<typeof detectNativePackages> = [];
    const seen = new Set<string>();
    for (const root of [cwd, dirname(resolvedBundle), ...extraRoots]) {
        for (const pkg of detectNativePackages(root)) {
            if (seen.has(pkg.name)) continue;
            seen.add(pkg.name);
            nativePackages.push(pkg);
        }
    }

    // `inherited` feeds BOTH halves — composition and comparison. Split them and the win32
    // branch disagrees with itself: `buildNativeEnv` writes the library variable back under
    // the host's own spelling (`Path` in a stock env block), so a comparison keyed on the
    // canonical `PATH` would look up a key that is not there and call every run a change.
    const env = buildNativeEnv(nativePackages, { env: inherited });
    // Show only what this CLI actually CHANGED: `buildNativeEnv` prepends to the inherited
    // value unconditionally, so with no native packages it hands back the host's own variable
    // verbatim. Harmless on Linux, where `LD_LIBRARY_PATH` is usually unset; on Windows the
    // library variable IS `PATH`, never empty, so every run printed a ~2 kB dump of the host
    // PATH in front of a command the user is invited to copy.
    const envPrefix = Object.entries(env)
        .filter(([key, value]) => value !== undefined && value !== '' && value !== inherited[key])
        .map(([key, value]) => `${key}=${value}`)
        .join(' ');

    return { env, envPrefix };
}

/**
 * Options for {@link runGjsBundle}, which runs a GJS bundle with `GI_TYPELIB_PATH` and the
 * host's library variable set for any native gjsify packages discoverable from the CWD or the
 * bundle's own node_modules tree.
 */
export interface RunGjsBundleOptions {
    /**
     * The teardown contract of the command that will end this process — the same field,
     * and the same reason, `spawnToCompletion` demands. Required rather than defaulted:
     * absent, a caller silently inherited the side that ARMS the GJS main loop.
     *
     * Distinct from {@link exitOnSuccess}, which asks WHO performs the exit. `gjsify test`
     * is `'exit'` — its handler exits at the end of `commands/test.ts` — while leaving
     * `exitOnSuccess` off, because an exit HERE would truncate its multi-runtime loop.
     */
    completion: SpawnCompletionContract;
    /**
     * Exit this process with code 0 once the child succeeds. Under GJS, `ensureMainLoop()`
     * (armed by spawn) keeps the parent's GLib loop alive after the child exits, so a TERMINAL
     * caller (`gjsify run <file>`, `dlx`) must opt in or it parks forever — this gap hung CI's
     * WebGL conformance job for 83 min on a suite that finished in 1.35 s. Callers that
     * continue after the bundle (`gjsify test`'s multi-runtime loop) MUST leave this false; an
     * unconditional exit truncated `gjsify test` after the first gjs bundle.
     */
    exitOnSuccess?: boolean;
    /**
     * Suppress the `$ <env> gjs -m …` echo. Worth its ~2 kB of env prefix for a one-shot
     * `gjsify run <bundle>`; pure noise for a build script invoked a dozen times per chain
     * (`utils/node-script.ts`).
     */
    quiet?: boolean;
    /**
     * Do not add `gjs exited with code N` to a failing child's own output. For a
     * transparent runner (`gjsify exec`) a non-zero exit is often an ANSWER — `semver
     * -r '>2' 1.0.0` exits 1 to say "no match" — and the child's code is re-raised
     * either way.
     */
    quietExit?: boolean;
    /**
     * More directories to look for native `@gjsify/*` prebuilds in, after the cwd and the
     * bundle's own tree. `gjsify exec` passes the running CLI's: a rebuilt bin takes its
     * polyfills from beside the CLI, so their typelibs live there too — web-ext's rebuild
     * died at load with `Typelib file for namespace 'GjsifyHttpSoupBridge' … not found`.
     */
    nativeRoots?: readonly string[];
    /**
     * Replace this process with `gjs` (execve) instead of supervising it as a child. A
     * supervising parent stays resident for the app's whole lifetime — ~120 MB RSS of Node
     * behind a desktop app, measured on an aarch64 phone — and does not forward a `kill` to
     * the child either. After the exec, the exit code, signals and stdio are the bundle's own.
     * What is given up is the hang watchdog, which only ever armed for unit runs. Under GJS the
     * `gjsify` launcher does the exec (`gjsCliExec` in `@gjsify/install/bin-shim`). Where neither
     * it nor {@link hostExecve} can, the bundle runs supervised and stderr says so.
     */
    exec?: boolean;
}

type Execve = (file: string, args: readonly string[], env: NodeJS.ProcessEnv) => never;

/**
 * The `execve` this host can replace itself with, or `undefined`. Node ships `process.execve`
 * from 22.15 / 23.11 on POSIX only; GJS has none, because GLib binds no exec (its launcher
 * execs instead, see {@link RunGjsBundleOptions.exec}). Windows has no
 * exec semantics at all (its CRT `_execv` spawns and exits, which loses the exit code).
 */
export function hostExecve(proc: { execve?: unknown; platform: string } = process): Execve | undefined {
    if (proc.platform === 'win32' || typeof proc.execve !== 'function') return undefined;
    return (proc.execve as Execve).bind(proc);
}

/**
 * `cmd` resolved against `PATH` the way execvp(3) would. `process.execve` is execve(2): it
 * searches nothing, so a bare `gjs` would fail with ENOENT where the spawn path finds it.
 * POSIX spelling on every host: it only runs where {@link hostExecve} found an execve.
 */
export function resolveOnPath(
    cmd: string,
    pathVar: string | undefined,
    isExecutable: (file: string) => boolean = isExecutableFile,
): string | undefined {
    if (cmd.includes('/')) return isExecutable(cmd) ? cmd : undefined;
    for (const dir of (pathVar ?? '').split(':')) {
        // An empty PATH entry means the current directory, as in execvp(3).
        const candidate = posix.join(dir === '' ? '.' : dir, cmd);
        if (isExecutable(candidate)) return posix.isAbsolute(candidate) ? candidate : posix.resolve(candidate);
    }
    return undefined;
}

function isExecutableFile(file: string): boolean {
    try {
        accessSync(file, constants.X_OK);
        return statSync(file).isFile();
    } catch (_e) {
        /* absent or not executable — the next PATH entry may have it */
        return false;
    }
}

/**
 * A private directory for the heartbeat file. Returns `undefined` when `/tmp` refuses —
 * a read-only or full temp dir is a reason to run without the watchdog, never to fail the run
 * the watchdog only watches.
 */
function safeMkdtemp(): string | undefined {
    try {
        return mkdtempSync(join(tmpdir(), 'gjsify-hb-'));
    } catch (_e) {
        /* no writable temp dir — run unwatched rather than not at all */
        return undefined;
    }
}

/**
 * The first of `args` that `gjs` would eat as ITS OWN flag instead of handing it to the script:
 * `gjs -m app.mjs --profile development` starts the GJS profiler and writes a file named
 * `development` into the cwd, and the app never sees the flag. `--` does not help — it reaches
 * the app as a literal `--`. So the only safe spelling is no such flag; for the build profile
 * that is `GJSIFY_PROFILE=development` (what `gjsify ship` already sets).
 */
export function gjsSwallowedFlag(args: readonly string[]): string | undefined {
    for (const arg of args) {
        if (arg === '--') return undefined;
        if (arg === '--profile' || arg.startsWith('--profile=')) return arg;
    }
    return undefined;
}

export async function runGjsBundle(
    bundlePath: string,
    extraArgs: string[] = [],
    options: RunGjsBundleOptions,
): Promise<void> {
    const { env: nativeEnv, envPrefix } = computeNativeEnvForBundle(
        bundlePath,
        process.cwd(),
        process.env,
        options.nativeRoots,
    );

    // The breadcrumb `@gjsify/unit` writes what it is running into, and this process polls —
    // the only way a bundle that has stopped turning its main loop can still say which test it
    // died in. Anything that is not a unit run never writes the file, so the watchdog stays
    // inert; see `utils/hang-watchdog.ts`. The path is fresh per spawn, and `heartbeatEnv`
    // REMOVES an inherited one when this spawn mints none, so two runs can never write into
    // one file. A bundle that spawns a unit run without going through this function still hands
    // it whatever it inherited; the pid in each line keeps the watchdog off that one's deadlines.
    const execve = options.exec ? hostExecve() : undefined;
    const execFd = options.exec && !execve ? process.env[EXEC_FD_ENV] : undefined;
    const replaces = execve !== undefined || execFd !== undefined;
    const graceMs = hangGraceMs(process.env);
    // Under exec nothing would be left to poll the heartbeat, and nothing to remove the dir.
    const heartbeatDir = graceMs > 0 && !replaces ? safeMkdtemp() : undefined;
    const heartbeatPath = heartbeatDir ? join(heartbeatDir, 'unit.heartbeat') : undefined;

    const env = heartbeatEnv({ ...process.env, ...nativeEnv }, heartbeatPath);

    const swallowed = gjsSwallowedFlag(extraArgs);
    if (swallowed !== undefined) {
        console.error(
            `gjsify run: gjs would take \`${swallowed}\` as its own profiler flag and never pass it to the app ` +
                '(and write a file into the cwd). For the build profile set GJSIFY_PROFILE=development instead.',
        );
        process.exitCode = 1;
        return process.exit(1);
    }

    const gjsArgs = ['-m', bundlePath, ...extraArgs];

    // Echo the exact command so users can copy-paste it and run gjs without the wrapper.
    // stderr, so children speaking a protocol on stdout (an MCP stdio server) keep a clean one.
    const gjsCommand = ['gjs', ...gjsArgs.map((a) => (a.includes(' ') ? `"${a}"` : a))].join(' ');
    if (!options.quiet) console.error(`$ ${envPrefix ? `${envPrefix} ` : ''}${gjsCommand}`);

    if (options.exec && !replaces) {
        console.error(
            'gjsify run: --exec cannot replace the CLI process on this host, so it stays resident beside the app.' +
                (isGjs() ? ' Start it through the `gjsify` launcher that `gjsify install` writes.' : ''),
        );
    }
    if (replaces) {
        const gjs = resolveOnPath('gjs', process.env.PATH);
        if (!gjs) {
            console.error('gjsify run: `gjs` not found on PATH.');
            process.exitCode = 1;
            return process.exit(1);
        }
        if (execve) return execve(gjs, ['gjs', ...gjsArgs], env);
        appendFileSync(`/dev/fd/${execFd}`, execHandoff([gjs, ...gjsArgs], nativeEnv, ['GJSIFY_UNIT_HEARTBEAT']));
        return process.exit(0);
    }

    // The CHILD's own exit code is re-raised verbatim; a spawn error (no `gjs` on PATH) has
    // none of its own and falls back to 1. Collapsing every failure to 1 lost information
    // callers act on — a chain reading `$?` to tell "tool failed" from "tool says no" saw 1
    // for both.
    const failed = (code: number): never => {
        // `process.exitCode` is set BEFORE exiting because `gjsify run <script>` dispatches a
        // nested `gjsify run <bundle>` IN PROCESS: the outer command reads `process.exitCode`
        // to propagate. Without it a failing `test:gjs` returned 0 through the `test` chain,
        // and through `gjsify foreach test` in CI. The `return` guards a fall-through exit.
        process.exitCode = code;
        return process.exit(code);
    };

    let child: ChildProcess | undefined;
    let hung = false;
    const watchdog = heartbeatPath
        ? createHangWatchdog({
              read: () => {
                  try {
                      return readFileSync(heartbeatPath, 'utf8');
                  } catch (_e) {
                      /* not written yet, or caught mid-rename — both mean "no claim yet" */
                      return null;
                  }
              },
              childPid: () => child?.pid,
              graceMs,
              onHang: (heartbeat, overdueMs) => {
                  const pid = child?.pid;
                  if (pid === undefined) return;
                  hung = true;
                  // The backtrace is taken BEFORE the kill: it is the only artefact that
                  // survives to say WHERE the wedge was, and a dead process has none.
                  console.error(
                      formatHangReport({
                          label: heartbeat.label,
                          overdueMs,
                          pid,
                          graceMs,
                          backtrace: captureNativeBacktrace(pid),
                      }),
                  );
                  // SIGABRT first so a GJS built with a fatal-signal handler still gets to
                  // dump what it knows; SIGKILL behind it because a process blocked in a
                  // native call may never run a handler at all.
                  child?.kill('SIGABRT');
                  setTimeout(() => child?.kill('SIGKILL'), 2_000);
              },
          })
        : undefined;

    let result;
    try {
        result = await spawnToCompletion('gjs', gjsArgs, {
            completion: options.completion,
            env,
            onSpawn: (c) => {
                child = c;
                watchdog?.start();
            },
        });
    } catch (err) {
        console.error((err as Error).message);
        return failed(1);
    } finally {
        watchdog?.stop();
        if (heartbeatDir) rmSync(heartbeatDir, { recursive: true, force: true });
    }
    // A killed child reports only its signal; without this the hang report above would be
    // followed by a bare "gjs exited with signal SIGABRT" and read as a crash.
    if (hung) return failed(result.code ?? 1);
    if (result.code !== 0) {
        if (!options.quietExit) console.error(`gjs exited with ${describeExit(result)}`);
        return failed(result.code ?? 1);
    }
    // See RunGjsBundleOptions.exitOnSuccess — terminal callers opt in,
    // mid-flow callers (test.ts's runtime loop) keep the process alive.
    if (options.exitOnSuccess) return process.exit(0);
}
