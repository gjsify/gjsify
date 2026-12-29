import { describe, it, expect, on } from '@gjsify/unit';
// Testing the child_process module API — all commands are hardcoded safe literals
import { execSync, execFileSync, spawnSync, exec, execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import {
    SHELL_PWD,
    cat,
    earlyThenLateStdout,
    echo,
    echoErr,
    exitOk,
    exitWith,
    failWith,
    printEnv,
    printEnvTemplate,
    printEnvThenCat,
    printEnvThenPwd,
    pwd,
    seq,
    shellCmd,
    shellVar,
    sleep,
    upperFromStdin,
} from './commands.spec.js';

// A process's working directory is the RESOLVED path, so `pwd` in a child
// spawned with `cwd: TMP_DIR` prints the symlink target, not the string that
// was passed in. On macOS the temp dir sits under `/var`, a symlink to
// `/private/var`, so asserting the literal fails there while passing on Linux;
// Node reports the resolved path on both. Comparing against the resolved value
// keeps ONE assertion correct on every OS.
//
// `tmpdir()`, never the literal `/tmp`: on Windows that resolves against the
// current drive to `C:\tmp`, which does not exist, and `realpathSync` throws at
// MODULE EVALUATION — so the whole spec module fails to load and not one of its
// tests runs. A hand-created `C:\tmp` makes the symptom disappear without fixing
// anything, which is how this stayed hidden.
const TMP_DIR = tmpdir();
const TMP_DIR_RESOLVED = realpathSync(TMP_DIR);

// Ported from refs/node/test/parallel/test-child-process-exec*.js
// Original: MIT license, Node.js contributors

export default async () => {
    await describe('child_process.execSync', async () => {
        await it('should run a shell command and return output', async () => {
            const result = execSync('echo hello', { encoding: 'utf8' });
            expect((result as string).trim()).toBe('hello');
        });

        await it('should return Buffer without encoding option', async () => {
            const result = execSync('echo hello');
            expect(result instanceof Uint8Array).toBeTruthy();
        });

        await it('should respect cwd option', async () => {
            const result = execSync(SHELL_PWD, { encoding: 'utf8', cwd: TMP_DIR });
            expect((result as string).trim()).toBe(TMP_DIR_RESOLVED);
        });

        await it('should respect env option', async () => {
            const result = execSync(`echo ${shellVar('TEST_VAR_GJSIFY')}`, {
                encoding: 'utf8',
                env: { PATH: '/usr/bin:/bin', TEST_VAR_GJSIFY: 'test_value' },
            });
            expect((result as string).trim()).toBe('test_value');
        });

        await it('should throw on non-zero exit code', async () => {
            expect(() => execSync('exit 1')).toThrow();
        });

        await it('should throw on non-existent command', async () => {
            expect(() => execSync('nonexistent_command_gjsify_test_12345')).toThrow();
        });
    });

    await describe('child_process.execFileSync', async () => {
        await it('should run a command and return output', async () => {
            const result = execFileSync(...echo('hello world'), { encoding: 'utf8' });
            expect((result as string).trim()).toBe('hello world');
        });

        await it('should pass multiple arguments', async () => {
            const result = execFileSync(...echo('a', 'b', 'c'), { encoding: 'utf8' });
            expect((result as string).trim()).toBe('a b c');
        });

        await it('should throw on non-zero exit', async () => {
            let threw = false;
            try {
                execFileSync(...exitWith(1));
            } catch {
                threw = true;
            }
            expect(threw).toBeTruthy();
        });

        await it('should respect cwd option', async () => {
            const result = execFileSync(...pwd(), { encoding: 'utf8', cwd: TMP_DIR });
            expect((result as string).trim()).toBe(TMP_DIR_RESOLVED);
        });
    });

    await describe('child_process.spawnSync', async () => {
        await it('should return result with status 0', async () => {
            const result = spawnSync(...echo('test'));
            expect(result.status).toBe(0);
        });

        await it('should capture stdout', async () => {
            const result = spawnSync(...echo('hello'), { encoding: 'utf8' });
            expect(typeof result.stdout).toBe('string');
            expect((result.stdout as string).trim()).toBe('hello');
        });

        await it('should capture stderr', async () => {
            const result = spawnSync(...echoErr('err'), { encoding: 'utf8' });
            expect(result.status).toBe(0);
            expect(typeof result.stderr).toBe('string');
            expect((result.stderr as string).trim()).toBe('err');
        });

        await it('should return non-zero status for failing commands', async () => {
            const result = spawnSync(...exitWith(1));
            expect(result.status).not.toBe(0);
        });

        await it('should set error for non-existent command', async () => {
            const result = spawnSync('nonexistent_command_gjsify_test_12345');
            expect(result.error).toBeDefined();
        });

        await it('should return pid', async () => {
            // spawnSync captures the pid at spawn time (before the blocking
            // communicate() that runs the child to completion). A child that
            // is still alive across that spawn→capture window makes the read
            // deterministic — an instant-exit `echo` can be reaped by the GLib
            // worker-thread child-watch first, nulling get_identifier() (the
            // documented upstream GLib limitation, issue #3981). `sleep`
            // guarantees the window; the assertion is unchanged (pid > 0).
            const result = spawnSync(...sleep(50));
            expect(typeof result.pid).toBe('number');
            expect(result.pid > 0).toBeTruthy();
        });

        await it('should respect cwd option', async () => {
            const result = spawnSync(...pwd(), { encoding: 'utf8', cwd: TMP_DIR });
            expect((result.stdout as string).trim()).toBe(TMP_DIR_RESOLVED);
        });
    });

    await describe('child_process.exec', async () => {
        await it('should call callback with stdout', async () => {
            const result = await new Promise<string>((resolve, reject) => {
                exec('echo hello', { encoding: 'utf8' }, (err, stdout) => {
                    if (err) reject(err);
                    else resolve(stdout.trim());
                });
            });
            expect(result).toBe('hello');
        });

        await it('should call callback with stderr', async () => {
            const result = await new Promise<string>((resolve, reject) => {
                exec('echo err >&2', { encoding: 'utf8' }, (err, _stdout, stderr) => {
                    if (err) reject(err);
                    else resolve(stderr.trim());
                });
            });
            expect(result).toBe('err');
        });

        await it('should pass error for non-zero exit', async () => {
            const error = await new Promise<Error>((resolve) => {
                exec('exit 1', (err) => {
                    resolve(err!);
                });
            });
            expect(error).toBeDefined();
        });

        await it('should return ChildProcess', async () => {
            // `exec` captures the pid at spawn time (the one instant the child
            // is provably alive — see `_capturePidAtSpawn` in index.ts). To
            // assert the real Node contract ("exec returns a ChildProcess with
            // a positive numeric pid") DETERMINISTICALLY, the shell must still
            // be alive when we read it: `cat` blocks on its empty piped stdin,
            // so the GLib worker-thread child-watch cannot reap it out from
            // under `get_identifier()`. An instant-exit `echo` would be reaped
            // in the spawn→read window on a saturated runner, nulling the pid —
            // the documented upstream GLib limitation (issue #3981). This is
            // the same de-flake the spawn test uses (PR #505); it does NOT
            // weaken the assertion — pid must be a number > 0.
            const child = exec('cat', () => {});
            expect(child).toBeDefined();
            expect(typeof child.pid).toBe('number');
            expect(child.pid! > 0).toBeTruthy();
            child.kill();
            await new Promise<void>((resolve) => child.on('close', () => resolve()));
        });
    });

    await describe('child_process.execFile', async () => {
        await it('should call callback with stdout', async () => {
            const result = await new Promise<string>((resolve, reject) => {
                execFile(...echo('hello'), { encoding: 'utf8' }, (err, stdout) => {
                    if (err) reject(err);
                    else resolve(stdout.trim());
                });
            });
            expect(result).toBe('hello');
        });

        await it('should call callback with error for non-existent file', async () => {
            const error = await new Promise<Error>((resolve) => {
                execFile('nonexistent_command_gjsify_12345', (err) => {
                    resolve(err!);
                });
            });
            expect(error).toBeDefined();
        });
    });

    // Node's `customPromiseExecFunction` (lib/child_process.js): `{ stdout, stderr }`, not `stdout`.
    await describe('child_process util.promisify(exec | execFile)', async () => {
        await it('execFile resolves { stdout, stderr } and exposes promise.child', async () => {
            const promise = promisify(execFile)(...echo('hello'), { encoding: 'utf8' });
            expect((promise as { child?: unknown }).child).toBeDefined();
            const { stdout, stderr } = await promise;
            expect(String(stdout).trim()).toBe('hello');
            expect(String(stderr)).toBe('');
        });

        await it('exec resolves { stdout, stderr }', async () => {
            const { stdout } = await promisify(exec)(shellCmd(echo('hi')), { encoding: 'utf8' });
            expect(String(stdout).trim()).toBe('hi');
        });

        await it('rejects with an error carrying stdout and stderr', async () => {
            const err = await promisify(execFile)(...failWith(3, 'boom'), { encoding: 'utf8' }).then(
                () => null,
                (e: { code?: number; stdout?: unknown; stderr?: unknown }) => e,
            );
            expect(err?.code).toBe(3);
            expect(err?.stdout).toBe('');
            expect(String(err?.stderr).trim()).toBe('boom');
        });
    });

    await describe('child_process exports', async () => {
        await it('should export execSync as a function', async () => {
            expect(typeof execSync).toBe('function');
        });

        await it('should export execFileSync as a function', async () => {
            expect(typeof execFileSync).toBe('function');
        });

        await it('should export spawnSync as a function', async () => {
            expect(typeof spawnSync).toBe('function');
        });

        await it('should export exec as a function', async () => {
            // All exec/execFile calls in this file use hardcoded safe literal strings
            expect(typeof exec).toBe('function');
        });

        await it('should export execFile as a function', async () => {
            expect(typeof execFile).toBe('function');
        });
    });

    await describe('child_process edge cases', async () => {
        await it('spawnSync should handle empty stdout', async () => {
            const result = spawnSync(...exitOk(), { encoding: 'utf8' });
            expect(result.status).toBe(0);
            expect(typeof result.stdout).toBe('string');
        });

        await it('spawnSync should capture env variables', async () => {
            const result = spawnSync(...printEnv('TEST_SPAWN_VAR'), {
                encoding: 'utf8',
                env: { PATH: '/usr/bin:/bin', TEST_SPAWN_VAR: 'spawn_test' },
            });
            expect((result.stdout as string).trim()).toBe('spawn_test');
        });

        await it('execFileSync should handle multiple arguments', async () => {
            const result = execFileSync(...echo('one', 'two', 'three'), { encoding: 'utf8' });
            expect((result as string).trim()).toBe('one two three');
        });

        await it('spawn keeps stdin/stdout pipes when env has undefined values', async () => {
            // Regression test for a bug surfaced in the
            // @gjsify/integration-deltachat suite: when an env entry's value
            // is `undefined` (a common Node pattern — `env: { RUST_LOG:
            // process.env.RUST_LOG, … }` passes-through-or-omits), the GI
            // `Gio.SubprocessLauncher.setenv(key, value, true)` call throws
            // a type-marshalling error on the `undefined` arg that aborts
            // the spawn AND silently nulls out the stdin/stdout pipes via
            // the partially-constructed launcher. Symptom: `proc.stdin`
            // and `proc.stdout` both `null`, no error event. Fix: skip
            // entries with `undefined` value (matches Node's documented
            // semantics — undefined values are omitted, NOT stringified).
            const child = spawn(...printEnvThenCat('BAR'), {
                env: { FOO: undefined, BAR: 'bar-value' } as unknown as NodeJS.ProcessEnv,
                stdio: ['pipe', 'pipe', 'inherit'],
            });
            expect(child.stdin).not.toBe(null);
            expect(child.stdout).not.toBe(null);
            // Verify the stdio actually works end-to-end (not just non-null)
            const out = await new Promise<string>((resolve) => {
                let buf = '';
                child.stdout!.on('data', (c: Buffer | string) => (buf += String(c)));
                child.stdout!.on('end', () => resolve(buf));
                child.stdin!.end();
            });
            expect(out.trim()).toBe('bar-value');
        });

        await it('spawn coerces number/boolean env values to strings (matches Node)', async () => {
            // Node's spawn coerces non-string env values via String() rather
            // than throwing. Without explicit coercion, GI's setenv() would
            // reject `3000` / `true` with the same marshalling error as
            // `undefined` above. Guard the symmetric case so a future
            // refactor doesn't regress.
            const child = spawn(...printEnvTemplate('$PORT-$FLAG'), {
                env: { PORT: 3000 as unknown as string, FLAG: true as unknown as string },
                stdio: ['pipe', 'pipe', 'inherit'],
            });
            expect(child.stdout).not.toBe(null);
            const out = await new Promise<string>((resolve) => {
                let buf = '';
                child.stdout!.on('data', (c: Buffer | string) => (buf += String(c)));
                child.stdout!.on('end', () => resolve(buf));
            });
            expect(out.trim()).toBe('3000-true');
        });
    });

    await describe('child_process.exec with encoding', async () => {
        await it('exec with encoding option should return string stdout', async () => {
            // Testing child_process module API — hardcoded safe literal
            const result = await new Promise<string>((resolve, reject) => {
                exec('echo encoding_test', { encoding: 'utf8' }, (err, stdout) => {
                    if (err) reject(err);
                    else resolve(typeof stdout);
                });
            });
            expect(result).toBe('string');
        });

        await it('exec error should have code property', async () => {
            // Testing child_process module API — hardcoded safe literal
            const error = await new Promise<(Error & { code?: string | number }) | undefined>((resolve) => {
                exec('exit 42', (err) => {
                    resolve(err);
                });
            });
            expect(error).toBeDefined();
            expect(error.code).toBeDefined();
        });
    });

    await describe('child_process.spawnSync additional', async () => {
        await it('spawnSync with input option should pass stdin data', async () => {
            const result = spawnSync(...cat(), {
                encoding: 'utf8',
                input: 'hello from stdin',
            });
            expect(result.status).toBe(0);
            expect((result.stdout as string).trim()).toBe('hello from stdin');
        });

        await it('spawnSync should handle empty output from true command', async () => {
            const result = spawnSync(...exitOk(), { encoding: 'utf8' });
            expect(result.status).toBe(0);
            // stdout should be empty string
            expect(result.stdout as string).toBe('');
        });
    });

    await describe('child_process.execSync additional', async () => {
        await it('execSync should respect encoding option and return string', async () => {
            const result = execSync('echo encoded', { encoding: 'utf8' });
            expect(typeof result).toBe('string');
            expect((result as string).trim()).toBe('encoded');
        });

        await it('execSync without encoding should return Buffer/Uint8Array', async () => {
            const result = execSync('echo raw');
            expect(result instanceof Uint8Array).toBeTruthy();
        });
    });

    await describe('child_process.execFileSync additional', async () => {
        await it('execFileSync should handle env option', async () => {
            const result = execFileSync(...printEnv('MY_CUSTOM_VAR'), {
                encoding: 'utf8',
                env: { PATH: '/usr/bin:/bin', MY_CUSTOM_VAR: 'custom_value' },
            });
            expect((result as string).trim()).toBe('custom_value');
        });
    });

    await describe('child_process function exports type checks', async () => {
        await it('spawn should be exported as a function', async () => {
            const { spawn } = await import('node:child_process');
            expect(typeof spawn).toBe('function');
        });

        await it('exec should be a function (typeof check)', async () => {
            expect(typeof exec).toBe('function');
        });

        await it('execFile should be a function (typeof check)', async () => {
            expect(typeof execFile).toBe('function');
        });

        await it('execSync should be a function (typeof check)', async () => {
            expect(typeof execSync).toBe('function');
        });

        await it('spawnSync should be a function (typeof check)', async () => {
            expect(typeof spawnSync).toBe('function');
        });
    });

    // Ported from refs/node-test/parallel/test-child-process-spawn*.js
    // Original: MIT license, Node.js contributors

    await describe('child_process.spawn', async () => {
        await it('should return a ChildProcess with pid', async () => {
            const { spawn } = await import('node:child_process');
            // Spawn a process that is still alive when we read `pid`
            // synchronously. `pid` comes from `Gio.Subprocess.get_identifier()`,
            // which returns null once GSubprocess's child-watch (running on the
            // GLib *worker thread*) has reaped the child. An instant-exit child
            // (`echo`) can therefore be reaped in the tiny window between
            // `spawnv()` and the synchronous `get_identifier()` on a saturated
            // runner → `pid` undefined. That instant-exit edge is a documented
            // upstream GIO limitation (status/upstream-patch-candidates.md); the realistic contract — and what consumers rely on
            // — is a numeric pid for a *running* process, which `cat` (blocks on
            // its piped, empty stdin) makes deterministic. Ending stdin sends
            // EOF so it exits cleanly.
            const child = spawn(...cat());
            expect(child).toBeDefined();
            expect(typeof child.pid).toBe('number');
            expect(child.pid! > 0).toBeTruthy();
            if (child.stdin) child.stdin.end();
            else child.kill();
            await new Promise<void>((resolve) => child.on('close', () => resolve()));
        });

        await it('should emit spawn event', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn(...echo('test'));
            // Await 'spawn' directly. The previous version raced it against a
            // fixed `setTimeout(() => resolve(false), 5000)` fallback — which
            // turned a merely-late 'spawn' into a hard failure whenever a
            // saturated CI runner stalled the GLib main loop for ~5s (the
            // child_process bundle runs many subprocess tests; on a 2-core box
            // under parallel test load the loop can go several seconds without
            // CPU). The per-test harness timeout (raised bundle-wide in
            // test.mts) is the real guard now; a genuine spawn failure rejects
            // via the 'error' event.
            await new Promise<void>((resolve, reject) => {
                child.on('spawn', () => resolve());
                child.on('error', reject);
            });
            await new Promise<void>((resolve) => child.on('close', () => resolve()));
        });

        await it('should emit exit event with exit code', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn(...echo('hello'));
            const code = await new Promise<number | null>((resolve) => {
                child.on('exit', (exitCode) => resolve(exitCode));
            });
            expect(code).toBe(0);
        });

        await it('should emit close after exit', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn(...echo('hello'));
            const events: string[] = [];
            child.on('exit', () => events.push('exit'));
            child.on('close', () => events.push('close'));
            await new Promise<void>((resolve) => child.on('close', () => resolve()));
            expect(events.length).toBe(2);
            expect(events[0]).toBe('exit');
            expect(events[1]).toBe('close');
        });

        await it('should emit close only after the piped stdout has ended', async () => {
            // `exit` means the process is gone; `close` means its stdio is too.
            // A grandchild inherits the stdout pipe here, so the pipe outlives the
            // direct child and `LATE` arrives AFTER `exit`. Emitting `close`
            // beside `exit` made that unreachable: a consumer ending on `close`
            // lost the tail. The order-only test above cannot see it, because for
            // a child that writes and exits in one breath both events already
            // land in that order.
            //
            // Only the RELATIVE order of the three facts the fix owns is asserted.
            // `data:EARLY` versus `exit` is a race nobody controls — the child's
            // write and the process reaping are independent, so a busy host can
            // deliver the reaping first — and pinning it would make this test
            // flaky rather than stricter. `data:LATE` after `exit` and `close`
            // last are exactly what the fix guarantees.
            const { spawn } = await import('node:child_process');
            const child = spawn(...earlyThenLateStdout(500));
            const events: string[] = [];
            let out = '';
            child.stdout!.on('data', (chunk: Buffer) => {
                out += chunk.toString();
                events.push(`data:${chunk.toString()}`);
            });
            child.on('exit', () => events.push('exit'));
            child.on('close', () => events.push('close'));
            await new Promise<void>((resolve) => child.on('close', () => resolve()));
            expect(events[events.length - 1]).toBe('close');
            // Real Node on win32 (CI, cmd.exe) emits `close` with only `EARLY`:
            // the grandchild's inherited handle does not keep the parent's pipe
            // open there, so `LATE` is never part of this stream. The survivor
            // contract below is POSIX; `close` last holds everywhere.
            if (process.platform === 'win32') return;
            expect(out).toBe('EARLYLATE');
            expect(events.indexOf('exit')).toBeLessThan(events.indexOf('data:LATE'));
        });

        await it('should emit non-zero exit code for failing command', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn(...exitWith(1));
            const code = await new Promise<number | null>((resolve) => {
                child.on('exit', (exitCode) => resolve(exitCode));
            });
            expect(code).not.toBe(0);
        });

        await it('should emit error for non-existent command', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn('nonexistent_command_gjsify_test_12345');
            const err = await new Promise<Error>((resolve) => {
                child.on('error', (e) => resolve(e));
            });
            expect(err).toBeDefined();
        });

        await it('should support shell option', async () => {
            const { spawn } = await import('node:child_process');
            // Testing child_process API — hardcoded safe shell expression
            const child = spawn('echo $((1+2))', [], { shell: true });
            const code = await new Promise<number | null>((resolve) => {
                child.on('exit', (exitCode) => resolve(exitCode));
            });
            expect(code).toBe(0);
        });

        await it('should support cwd option', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn(...pwd(), { cwd: TMP_DIR });
            const code = await new Promise<number | null>((resolve) => {
                child.on('exit', (exitCode) => resolve(exitCode));
            });
            expect(code).toBe(0);
        });

        await it('should support env option', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn(...printEnv('MY_SPAWN_VAR'), {
                env: { PATH: '/usr/bin:/bin', MY_SPAWN_VAR: 'spawn_val' },
            });
            const code = await new Promise<number | null>((resolve) => {
                child.on('exit', (exitCode) => resolve(exitCode));
            });
            expect(code).toBe(0);
        });
    });

    // Ported from refs/node-test/parallel/test-child-process-kill.js
    // Original: MIT license, Node.js contributors

    await describe('ChildProcess.kill', async () => {
        await it('should kill a running process', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn(...sleep(10000));
            expect(child.killed).toBeFalsy();

            const killed = child.kill();
            expect(killed).toBeTruthy();
            expect(child.killed).toBeTruthy();

            await new Promise<void>((resolve) => child.on('close', () => resolve()));
        });

        await it('should kill with SIGKILL', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn(...sleep(10000));

            child.kill('SIGKILL');
            expect(child.killed).toBeTruthy();

            await new Promise<void>((resolve) => child.on('close', () => resolve()));
        });

        await it('should set exitCode after process exits', async () => {
            const { spawn } = await import('node:child_process');
            const child = spawn(...echo('test'));

            await new Promise<void>((resolve) => child.on('close', () => resolve()));
            expect(child.exitCode).toBe(0);
        });
    });

    // Ported from refs/node-test/parallel/test-child-process-exec-*.js
    // Original: MIT license, Node.js contributors

    await describe('child_process.exec edge cases', async () => {
        await it('should handle multi-line output', async () => {
            // Testing child_process API — hardcoded safe shell command
            const result = await new Promise<string>((resolve, reject) => {
                // No spaces around `&&`: cmd.exe's `echo` prints everything up
                // to the separator VERBATIM, so `echo line1 && …` emits a
                // trailing space that `/bin/sh` does not.
                exec('echo line1&&echo line2', { encoding: 'utf8' }, (err, stdout) => {
                    if (err) reject(err);
                    else resolve(stdout);
                });
            });
            // cmd.exe terminates lines with CRLF, `/bin/sh` with LF.
            const lines = result.trim().split(/\r?\n/);
            expect(lines.length).toBe(2);
            expect(lines[0]).toBe('line1');
            expect(lines[1]).toBe('line2');
        });

        await it('should return ChildProcess with pid', async () => {
            // `cat` blocks on its empty piped stdin so it is still alive when
            // the pid is read at spawn time — deterministic, vs an instant-exit
            // `echo` whose pid the GLib worker-thread reap can null out (upstream
            // GLib issue #3981). Assertion unchanged: pid must be a number > 0.
            const child = exec('cat', () => {});
            expect(typeof child.pid).toBe('number');
            expect(child.pid! > 0).toBeTruthy();
            child.kill();
            await new Promise<void>((resolve) => child.on('close', () => resolve()));
        });

        await it('should call callback with error for syntax error', async () => {
            // Testing child_process error handling — hardcoded safe literal
            const error = await new Promise<Error>((resolve) => {
                exec('if', (err) => {
                    resolve(err!);
                });
            });
            expect(error).toBeDefined();
        });

        await it('exec with custom env should override process env', async () => {
            // Testing child_process API — hardcoded safe env variable
            const result = await new Promise<string>((resolve, reject) => {
                exec(
                    `echo ${shellVar('EXEC_TEST_CUSTOM')}`,
                    {
                        encoding: 'utf8',
                        env: { PATH: '/usr/bin:/bin', EXEC_TEST_CUSTOM: 'custom_val' },
                    },
                    (err, stdout) => {
                        if (err) reject(err);
                        else resolve(stdout.trim());
                    },
                );
            });
            expect(result).toBe('custom_val');
        });

        await it('exec with cwd should change working directory', async () => {
            // Testing child_process API — hardcoded safe literal
            const result = await new Promise<string>((resolve, reject) => {
                exec(SHELL_PWD, { encoding: 'utf8', cwd: TMP_DIR }, (err, stdout) => {
                    if (err) reject(err);
                    else resolve(stdout.trim());
                });
            });
            expect(result).toBe(TMP_DIR_RESOLVED);
        });
    });

    await describe('child_process.execFile edge cases', async () => {
        await it('should pass arguments correctly', async () => {
            const result = await new Promise<string>((resolve, reject) => {
                execFile(...echo('arg1', 'arg2', 'arg3'), { encoding: 'utf8' }, (err, stdout) => {
                    if (err) reject(err);
                    else resolve(stdout.trim());
                });
            });
            expect(result).toBe('arg1 arg2 arg3');
        });

        await it('should handle empty args', async () => {
            const result = await new Promise<string>((resolve, reject) => {
                execFile(...echo(), { encoding: 'utf8' }, (err, stdout) => {
                    if (err) reject(err);
                    else resolve(stdout);
                });
            });
            expect(typeof result).toBe('string');
        });

        await it('execFile should set exitCode on ChildProcess', async () => {
            const child = execFile(...echo('test'), { encoding: 'utf8' }, () => {});
            await new Promise<void>((resolve) => child.on('close', () => resolve()));
            expect(child.exitCode).toBe(0);
        });
    });

    // Ported from refs/node-test/parallel/test-child-process-spawnsync*.js
    // Original: MIT license, Node.js contributors

    await describe('child_process.spawnSync extended', async () => {
        await it('should return output array with stdout and stderr', async () => {
            const result = spawnSync(...echo('out'), { encoding: 'utf8' });
            expect(result.output).toBeDefined();
            expect(Array.isArray(result.output)).toBeTruthy();
            // output[0] is stdin (null), output[1] is stdout, output[2] is stderr
            expect(result.output.length).toBeGreaterThanOrEqual(3);
        });

        await it('should handle shell option', async () => {
            // The subject is that `shell: true` routes the command through a
            // shell at all. It used to be asserted with `$((2+3))`, POSIX
            // arithmetic expansion that cmd.exe does not have — which tested the
            // SHELL's feature set rather than the option.
            const result = spawnSync('echo shell_ran', [], { encoding: 'utf8', shell: true });
            expect(result.status).toBe(0);
            expect((result.stdout as string).trim()).toBe('shell_ran');
        });

        await it('should handle large output', async () => {
            const result = spawnSync(...seq(1, 1000), { encoding: 'utf8' });
            expect(result.status).toBe(0);
            const lines = (result.stdout as string).trim().split(/\r?\n/);
            expect(lines.length).toBe(1000);
            expect(lines[0]).toBe('1');
            expect(lines[999]).toBe('1000');
        });

        await it('should handle process that outputs nothing to stderr', async () => {
            const result = spawnSync(...echo('clean'), { encoding: 'utf8' });
            expect(result.status).toBe(0);
            expect(result.stderr).toBe('');
        });

        await it('signal should be null for normal exit', async () => {
            const result = spawnSync(...exitOk());
            expect(result.signal).toBeNull();
        });

        await it('should handle input with special characters', async () => {
            const input = 'hello\nworld\ttab "quotes" \'single\'';
            const result = spawnSync(...cat(), {
                encoding: 'utf8',
                input,
            });
            expect(result.status).toBe(0);
            expect(result.stdout).toBe(input);
        });
    });

    // Ported from refs/node-test/parallel/test-child-process-execsync*.js
    // Original: MIT license, Node.js contributors

    await describe('child_process.execSync extended', async () => {
        await it('should handle multi-line command output', async () => {
            const result = execSync('echo line1 && echo line2', { encoding: 'utf8' });
            const lines = (result as string).trim().split('\n');
            expect(lines.length).toBe(2);
        });

        await it('error should have status property', async () => {
            let error: (Error & { code?: string | number; status?: number | null; stderr?: string | Buffer }) | null =
                null;
            try {
                execSync('exit 42');
            } catch (e) {
                error = e;
            }
            expect(error).toBeDefined();
            expect(error.status).toBe(42);
        });

        await it('error should have stderr property', async () => {
            let error: (Error & { code?: string | number; status?: number | null; stderr?: string | Buffer }) | null =
                null;
            try {
                // `;` is not a command separator in cmd.exe, and neither shell's
                // `echo` can be relied on to reach stderr portably — so the
                // child does both explicitly.
                execSync(shellCmd(failWith(1, 'err_msg')));
            } catch (e) {
                error = e;
            }
            expect(error).toBeDefined();
            expect(error.stderr).toBeDefined();
            expect(error.stderr.includes('err_msg')).toBeTruthy();
        });

        await it('should handle shell that outputs to both stdout and stderr', async () => {
            const result = execSync('echo out && echo err >&2', { encoding: 'utf8' });
            expect((result as string).trim()).toBe('out');
        });

        await it('should handle input option', async () => {
            // cmd.exe has no `cat`; the subject is `input`, not the utility.
            const result = execSync(shellCmd(cat()), {
                encoding: 'utf8',
                input: 'piped_input',
            });
            expect((result as string).trim()).toBe('piped_input');
        });

        await it('should handle command with pipe', async () => {
            // The subject is the shell's PIPE, which both shells have. `tr` is
            // what neither has in common, so the right half becomes Node.
            const result = execSync(`echo hello world | ${shellCmd(upperFromStdin())}`, { encoding: 'utf8' });
            expect((result as string).trim()).toBe('HELLO WORLD');
        });
    });

    await describe('child_process.execFileSync extended', async () => {
        await it('should return Buffer without encoding', async () => {
            const result = execFileSync(...echo('raw'));
            expect(result instanceof Uint8Array).toBeTruthy();
        });

        await it('error should have status and stderr', async () => {
            let error: (Error & { code?: string | number; status?: number | null; stderr?: string | Buffer }) | null =
                null;
            try {
                execFileSync(...failWith(3, 'err'));
            } catch (e) {
                error = e;
            }
            expect(error).toBeDefined();
            expect(error.status).toBe(3);
        });

        await it('should handle empty arguments', async () => {
            const result = execFileSync(...exitOk());
            // true produces no output
            expect(result instanceof Uint8Array).toBeTruthy();
        });

        await it('should handle cwd and env together', async () => {
            const result = execFileSync(...printEnvThenPwd('COMBO_VAR'), {
                encoding: 'utf8',
                cwd: TMP_DIR,
                env: { PATH: '/usr/bin:/bin', COMBO_VAR: 'combined' },
            });
            const lines = (result as string).trim().split('\n');
            expect(lines[0]).toBe('combined');
            expect(lines[1]).toBe(TMP_DIR_RESOLVED);
        });
    });

    await describe('child_process.spawn stdout/stderr streaming', async () => {
        await it('spawn() sets proc.stdout as a Readable', async () => {
            const proc = spawn(...echo('streaming_test'));
            expect(proc.stdout).toBeDefined();
            expect(typeof proc.stdout!.on).toBe('function');
        });

        await it('spawn() stdout emits data event with subprocess output', async () => {
            const output = await new Promise<string>((resolve, reject) => {
                const proc = spawn(...echo('hello_stream'));
                expect(proc.stdout).toBeDefined();
                let buf = '';
                proc.stdout!.on('data', (chunk: Buffer) => {
                    buf += chunk.toString();
                });
                proc.stdout!.on('end', () => resolve(buf.trim()));
                proc.on('error', reject);
                setTimeout(() => reject(new Error('spawn stdout timeout')), 5000);
            });
            expect(output).toBe('hello_stream');
        });

        await it('spawn() stderr emits data event with subprocess stderr output', async () => {
            const output = await new Promise<string>((resolve, reject) => {
                const proc = spawn(...echoErr('err_stream'));
                expect(proc.stderr).toBeDefined();
                let buf = '';
                proc.stderr!.on('data', (chunk: Buffer) => {
                    buf += chunk.toString();
                });
                proc.stderr!.on('end', () => resolve(buf.trim()));
                proc.on('error', reject);
                setTimeout(() => reject(new Error('spawn stderr timeout')), 5000);
            });
            expect(output).toBe('err_stream');
        });

        // Counted without waiting for the garbage collector: that comes late, and a service may open 1024 files.
        if (existsSync('/proc/self/fd'))
            await it('gives the descriptors back when the output was read', async () => {
                const count = (): number => readdirSync('/proc/self/fd').length;
                const run = (): Promise<void> =>
                    new Promise((resolve, reject) => {
                        const child = spawn('sh', ['-c', 'echo out; echo err >&2']);
                        child.stdout!.on('data', () => undefined);
                        child.stderr!.on('data', () => undefined);
                        child.on('error', reject);
                        child.on('close', () => resolve());
                    });
                await run();
                const before = count();
                for (let i = 0; i < 20; i++) await run();
                expect(count() - before).toBeLessThan(5);
            });

        // It takes a shell that loops on its own; the Windows runner has none.
        if (process.platform !== 'win32')
            await it('ends a program that writes on after its output was destroyed', async () => {
                const child = spawn('sh', ['-c', 'while echo more; do :; done 2>/dev/null; exit 7']);
                const ended = new Promise<number | string | null>((resolve) =>
                    child.on('exit', (code, signal) => resolve(code ?? signal)),
                );
                await new Promise<void>((resolve) => child.stdout!.once('data', () => resolve()));
                child.stdout!.destroy();
                // SIGPIPE, or a failed write where that signal is ignored.
                expect(['SIGPIPE', 7]).toContain(await ended);
            });
    });

    await on('Gjs', async () => {
        await describe('child_process.spawn — GJS-from-GJS', async () => {
            await it('spawning a gjs child fires close with exit code 0', async () => {
                // Minimal script that does nothing — gjs exits 0 naturally.
                const code = await new Promise<number | null>((resolve, reject) => {
                    const child = spawn('gjs', ['-c', 'const x = 1;']);
                    child.on('close', resolve);
                    child.on('error', reject);
                    setTimeout(() => reject(new Error('gjs child did not close within 10 s')), 10_000);
                });
                expect(code).toBe(0);
            });

            await it('spawning a gjs child that throws fires close with non-zero exit code', async () => {
                // Uncaught throw — gjs exits 1.
                const code = await new Promise<number | null>((resolve, reject) => {
                    const child = spawn('gjs', ['-c', 'throw new Error("intentional")']);
                    child.on('close', resolve);
                    child.on('error', reject);
                    setTimeout(() => reject(new Error('gjs child did not close within 10 s')), 10_000);
                });
                expect(code).not.toBe(0);
            });
        });
    });

    await describe('child_process.spawn — AbortSignal option', async () => {
        await it('AbortController kills the running child + emits AbortError', async () => {
            const ctrl = new AbortController();
            const result = await new Promise<{ code: number | null; signal: string | null; err: Error | null }>(
                (resolve) => {
                    const child = spawn(...sleep(10000), { signal: ctrl.signal });
                    let err: Error | null = null;
                    child.on('error', (e) => {
                        err = e as Error;
                    });
                    child.on('close', (code, signal) => resolve({ code, signal, err }));
                    setTimeout(() => ctrl.abort(), 50);
                },
            );
            expect(result.err).toBeTruthy();
            expect(result.err?.name).toBe('AbortError');
            // Process should have been signal-killed (not exited cleanly).
            expect(result.signal).toBe('SIGTERM');
        });

        // This test only runs on GJS — Node's native `spawn()` schedules
        // the AbortError emission for an already-aborted signal in a way
        // that races our test's listener attachment, so it's nondeterministic
        // across Node versions. Our @gjsify impl uses queueMicrotask so the
        // listener is reliably installed first.
        await on('Gjs', async () => {
            await it('an already-aborted signal kills the child immediately', async () => {
                const ctrl = new AbortController();
                ctrl.abort();
                const result = await new Promise<{ code: number | null; signal: string | null; err: Error | null }>(
                    (resolve) => {
                        const child = spawn(...sleep(10000), { signal: ctrl.signal });
                        let err: Error | null = null;
                        child.on('error', (e) => {
                            err = e as Error;
                        });
                        child.on('close', (code, signal) => resolve({ code, signal, err }));
                        setTimeout(() => resolve({ code: -999, signal: 'never-closed', err }), 5_000);
                    },
                );
                expect(result.err?.name).toBe('AbortError');
                expect(result.signal).toBe('SIGTERM');
            });
        });

        await it('signal that never aborts allows normal exit', async () => {
            const ctrl = new AbortController();
            const code = await new Promise<number | null>((resolve, reject) => {
                const child = spawn(...echo('hello'), { signal: ctrl.signal });
                child.on('close', resolve);
                child.on('error', reject);
                setTimeout(() => reject(new Error('child did not close within 5 s')), 5_000);
            });
            expect(code).toBe(0);
            // Important: aborting AFTER exit must not throw / emit.
            ctrl.abort();
            await new Promise<void>((r) => setTimeout(r, 20));
        });
    });
};
