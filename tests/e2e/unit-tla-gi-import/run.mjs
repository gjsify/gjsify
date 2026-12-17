// E2E regression test: a GJS bundle whose entry awaits a `gi://` import at the
// top level still lets `@gjsify/unit`'s `run()` finish and exit.
//
// THE INCIDENT. Lotsman moved its optional Priel import to the sanctioned
// `gi://Ns?version=X&optional` form (ADR 0087), whose GJS shim is a top-level
// `await import('gi://…')`, and its whole GJS test bundle then hung forever.
//
// ROOT CAUSE, measured on gjs 1.90.2 with no gjsify involved. GJS resolves a
// `gi://` import asynchronously, so after `await import('gi://Gtk?version=4.0')`
// the entry module is resumed from a dispatched source: `GLib.main_depth()` is 1
// and every promise job is drained only when that dispatch returns.
// `run()` then did `mainloop.run()` and quit it from a promise continuation —
// a nested loop that never sees its own quit, so the process blocked. After
// `await Promise.resolve()` (depth 0) the same code returns. Fixed in
// `@gjsify/unit`: at depth > 0 `run()` parks on the main-loop hook
// (`holdMainLoop`) and ends through `process.exit()`; the exit path no longer
// waits on a stdout write callback the GJS process stub never fires.

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { hasCommand, e2eSkipReason, MONOREPO_ROOT } from '../helpers.mjs';

const CLI = join(MONOREPO_ROOT, 'packages', 'infra', 'cli', 'lib', 'index.js');
const UNIT_LIB = join(MONOREPO_ROOT, 'packages', 'gjs', 'unit', 'lib', 'esm', 'index.js');

const entry = (importLine) => `import { run, describe, it, expect } from '@gjsify/unit';
${importLine}
run({ x: async () => { await describe('x', async () => { await it('y', async () => { expect(1).toBe(1); }); }); } });
`;

const APPS = {
    'existing.mjs': entry(`await import('gi://Gtk?version=4.0');`),
    'missing-optional.mjs': entry(`await import('gi://Nonexistent?version=1&optional');`),
    'control.mjs': entry(`await Promise.resolve();`),
};

function build(projectDir, name) {
    const res = spawnSync('node', [CLI, 'build', `src/${name}`, '--app', 'gjs', '--outfile', `dist/${name}`], {
        cwd: projectDir,
        encoding: 'utf8',
        timeout: 5 * 60 * 1000,
        env: { ...process.env, GJSIFY_BUILD_CACHE: '0' },
    });
    return { status: res.status, output: `${res.stdout ?? ''}${res.stderr ?? ''}` };
}

/** SIGKILL backstop: a run that parks instead of exiting is the failure under test. */
function runBundle(file, cwd) {
    return new Promise((resolve, reject) => {
        const child = spawn('gjs', ['-m', file], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        child.stdout.on('data', (c) => (out += c));
        child.stderr.on('data', (c) => (out += c));
        let timedOut = false;
        const kill = setTimeout(() => {
            timedOut = true;
            child.kill('SIGKILL');
        }, 20_000);
        child.on('close', (code) => {
            clearTimeout(kill);
            resolve({ code, out, timedOut });
        });
        child.on('error', (e) => {
            clearTimeout(kill);
            reject(e);
        });
    });
}

let projectDir;

const skip = e2eSkipReason('unit-tla-gi-import', [
    ['gjs on PATH', hasCommand('gjs')],
    ['the built CLI node entry', existsSync(CLI)],
    ['the built @gjsify/unit lib', existsSync(UNIT_LIB)],
]);

describe('@gjsify/unit after a top-level gi:// await E2E', { timeout: 10 * 60 * 1000 }, () => {
    before(() => {
        if (skip) return;
        mkdirSync(join(MONOREPO_ROOT, '.gjsify-cache'), { recursive: true });
        projectDir = mkdtempSync(join(MONOREPO_ROOT, '.gjsify-cache', 'unit-tla-gi-import-tmp-'));
        mkdirSync(join(projectDir, 'src'));
        writeFileSync(
            join(projectDir, 'package.json'),
            JSON.stringify({ name: 'unit-tla-gi-import-fixture', version: '0.0.0', type: 'module', private: true }),
        );
        for (const [name, src] of Object.entries(APPS)) writeFileSync(join(projectDir, 'src', name), src);
    });

    after(() => {
        if (projectDir && !process.env.GJSIFY_E2E_KEEP_TEMP) rmSync(projectDir, { recursive: true, force: true });
    });

    for (const [name, label] of [
        ['control.mjs', 'control: no gi:// await'],
        ['existing.mjs', 'an existing namespace'],
        ['missing-optional.mjs', 'a missing namespace with &optional'],
    ]) {
        it(`finishes and exits 0 — ${label}`, { skip }, async () => {
            const built = build(projectDir, name);
            assert.equal(built.status, 0, built.output);
            const res = await runBundle(join('dist', name), projectDir);
            assert.equal(res.timedOut, false, `run() parked forever:\n${res.out}`);
            assert.equal(res.code, 0, res.out);
            assert.match(res.out, /1 test passed/);
        });
    }
});
