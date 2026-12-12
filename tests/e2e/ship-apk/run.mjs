// E2E test for `gjsify ship --target apk` (#2660).
//
// The independent reader is Alpine's own `apk`, run in a podman container: it is the only thing that
// enforces the two quirks the packer writes by hand (control tar without a trailer, the PAX
// `APK-TOOLS.checksum.SHA1` record per file). Skipped, and PRINTED, when podman is absent.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runCliSync } from '../mock-registry.mjs';
import { CLI_ENTRY, scaffold } from '../ship/fixture.mjs';

process.env.GJSIFY_GTK_RUNTIME_FETCH = '0';
// These suites pack containers around a small fixture on purpose; see assertRuntimeComplete.
process.env.GJSIFY_SHIP_ALLOW_MISSING_RUNTIME = '1';

const hasPodman = (() => {
    try {
        execFileSync('podman', ['--version'], { stdio: 'ignore' });
        return true;
    } catch {
        return false;
    }
})();

describe('CLI ship apk E2E', { timeout: 10 * 60 * 1000, skip: !hasPodman && 'podman not on PATH' }, () => {
    let tmpDir;
    let projectDir;

    before(() => {
        if (!existsSync(CLI_ENTRY)) throw new Error(`CLI entry not built: ${CLI_ENTRY}`);
        tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-e2e-ship-apk-'));
        projectDir = scaffold(join(tmpDir, 'app'));
        runCliSync(CLI_ENTRY, ['ship', '--target', 'apk', '--skip-build'], { cwd: projectDir });
    });

    after(() => {
        if (!process.env.GJSIFY_E2E_KEEP_TEMP) rmSync(tmpDir, { recursive: true, force: true });
    });

    it('writes the apk when asked by --target', () => {
        const names = readdirSync(join(projectDir, 'ship', 'out'));
        assert.ok(names.some((n) => n.endsWith('.apk')));
    });

    it('installs with apk and lists its files', () => {
        const dir = join(projectDir, 'ship', 'out');
        const apk = readdirSync(dir).find((n) => n.endsWith('.apk'));
        const out = execFileSync(
            'podman',
            [
                'run',
                '--rm',
                '-v',
                `${dir}:/t:ro,z`,
                'docker.io/library/alpine:edge',
                'sh',
                '-c',
                `apk add --allow-untrusted /t/${apk} >/dev/null && apk info -L ship-demo`,
            ],
            { encoding: 'utf8' },
        );
        assert.match(out, /usr\/bin\/ship-demo/);
    });
});
