// Regression guard for release v0.64.63: `prepack` of @gjsify/sherpa-tts-linux-* probed the
// helper with X_OK, but CI-committed prebuilds are mode 100644 (artifact download drops the
// exec bit), so the guard failed on a fresh checkout and aborted the whole publish sweep.
// The guard must tolerate a missing exec bit (restoring it) and still refuse a missing file.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

for (const arch of ['x64', 'arm64']) {
    describe(`@gjsify/sherpa-tts-linux-${arch} prepack`, () => {
        const pkg = JSON.parse(readFileSync(join(ROOT, `packages/gjs/sherpa-tts-linux-${arch}/package.json`), 'utf8'));
        const run = (cwd) => spawnSync('sh', ['-c', pkg.scripts.prepack], { cwd, encoding: 'utf8' });

        it('accepts a non-executable helper and makes it executable', () => {
            const dir = mkdtempSync(join(tmpdir(), 'sherpa-prepack-'));
            try {
                mkdirSync(join(dir, `prebuilds/linux-${arch}`), { recursive: true });
                const bin = join(dir, `prebuilds/linux-${arch}/gjsify-sherpa-tts`);
                writeFileSync(bin, 'x');
                chmodSync(bin, 0o644);
                const r = run(dir);
                assert.equal(r.status, 0, r.stderr);
                assert.ok(statSync(bin).mode & 0o100, 'owner exec bit set');
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });

        it('refuses to pack without the helper', () => {
            const dir = mkdtempSync(join(tmpdir(), 'sherpa-prepack-'));
            try {
                const r = run(dir);
                assert.equal(r.status, 1);
                assert.match(r.stderr, /refusing to pack/);
            } finally {
                rmSync(dir, { recursive: true, force: true });
            }
        });
    });
}
