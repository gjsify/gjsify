// E2E: `gjsify run --exec <bundle>` leaves no CLI process behind the app.
//
// A supervising `gjsify run` stays resident as gjs's parent for the app's whole
// lifetime: ~120 MB RSS of Node behind a desktop app (measured on an aarch64 phone,
// Lotsman's dev launcher), and a `kill` aimed at it never reaches the app. `--exec`
// replaces the CLI with gjs, so the process the caller started IS the app.
//
// The probe prints the pid it runs as. Under `--exec` that is the pid the test
// spawned; supervised, it is a child's. Both arms run, so the suite also fails
// against an `--exec` that quietly supervised.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { e2eSkipReason, hasCommand } from '../helpers.mjs';

const CLI_NODE_ENTRY = fileURLToPath(new URL('../../../packages/infra/cli/lib/index.js', import.meta.url));

const PROBE = `import GLib from 'gi://GLib?version=2.0';
import system from 'system';
const [mode, code] = system.programArgs;
print('pid=' + GLib.file_read_link('/proc/self'));
print('typelib=' + (GLib.getenv('GI_TYPELIB_PATH') ?? ''));
if (mode === 'wait') new GLib.MainLoop(null, false).run();
else system.exit(Number(code ?? 0));
`;

const skip = e2eSkipReason('run-exec', [
    ['gjs on PATH', hasCommand('gjs')],
    ['a Node with process.execve (>= 22.15 / 23.11)', typeof process.execve === 'function'],
    ['a POSIX host', process.platform !== 'win32'],
]);

/** Start `gjsify run [--exec] probe <args>`; resolves once the probe has printed its pid. */
function startProbe(dir, { exec, args }) {
    const child = spawn(
        process.execPath,
        [CLI_NODE_ENTRY, 'run', ...(exec ? ['--exec'] : []), join(dir, 'probe.gjs.mjs'), ...args],
        { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf-8');
    child.stderr.setEncoding('utf-8');
    child.stderr.on('data', (c) => (stderr += c));
    const closed = new Promise((resolve) => {
        child.on('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
    });
    const started = new Promise((resolve, reject) => {
        child.stdout.on('data', (c) => {
            stdout += c;
            const m = /pid=(\d+)/.exec(stdout);
            if (m) resolve(Number(m[1]));
        });
        child.on('close', () => reject(new Error(`probe exited before printing its pid\n${stdout}\n${stderr}`)));
    });
    started.catch(() => {});
    return { child, started, closed };
}

describe('gjsify run --exec', { skip, timeout: 60_000 }, () => {
    let dir;
    let prebuilds;

    before(() => {
        dir = mkdtempSync(join(tmpdir(), 'gjsify-e2e-run-exec-'));
        writeFileSync(join(dir, 'probe.gjs.mjs'), PROBE);
        // One native prebuild in the project, so there is a search path for the exec to keep.
        const pkgDir = join(dir, 'node_modules', '@test', 'native');
        prebuilds = join(pkgDir, 'prebuilds', `${process.platform}-${process.arch}`);
        mkdirSync(prebuilds, { recursive: true });
        writeFileSync(join(prebuilds, 'placeholder'), '');
        writeFileSync(
            join(pkgDir, 'package.json'),
            JSON.stringify({ name: '@test/native', version: '1.0.0', gjsify: { prebuilds: 'prebuilds' } }),
        );
    });

    after(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
    });

    it('replaces the CLI: the app runs as the pid the caller started', async () => {
        const run = startProbe(dir, { exec: true, args: ['exit', '0'] });
        assert.equal(await run.started, run.child.pid);
        const { code } = await run.closed;
        assert.equal(code, 0);
    });

    it('supervised (no --exec), the app is a child of a resident CLI', async () => {
        const run = startProbe(dir, { exec: false, args: ['exit', '0'] });
        assert.notEqual(await run.started, run.child.pid);
        assert.equal((await run.closed).code, 0);
    });

    it("hands the caller the app's own exit code", async () => {
        const run = startProbe(dir, { exec: true, args: ['exit', '7'] });
        await run.started;
        assert.equal((await run.closed).code, 7);
    });

    it('a signal to the started pid reaches the app itself', async () => {
        const run = startProbe(dir, { exec: true, args: ['wait'] });
        await run.started;
        run.child.kill('SIGTERM');
        const { code, signal } = await run.closed;
        assert.deepEqual({ code, signal }, { code: null, signal: 'SIGTERM' });
    });

    it('refuses a script name instead of running it supervised', async () => {
        writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'exec-probe', scripts: { hi: 'echo hi' } }));
        const child = spawn(process.execPath, [CLI_NODE_ENTRY, 'run', '--exec', 'hi'], { cwd: dir, stdio: 'pipe' });
        let stderr = '';
        child.stderr.on('data', (c) => (stderr += c));
        const code = await new Promise((resolve) => child.on('close', resolve));
        rmSync(join(dir, 'package.json'));
        assert.equal(code, 1);
        assert.match(stderr, /--exec needs a gjs bundle FILE/);
    });

    it('keeps the native search paths a supervised run sets', async () => {
        const typelib = (r) => /typelib=(.*)/.exec(r.stdout)?.[1];
        const supervised = await startProbe(dir, { exec: false, args: ['exit', '0'] }).closed;
        const exec = await startProbe(dir, { exec: true, args: ['exit', '0'] }).closed;
        assert.ok(typelib(exec)?.split(':').includes(prebuilds), `no ${prebuilds} in ${typelib(exec)}`);
        assert.equal(typelib(exec), typelib(supervised));
    });
});
