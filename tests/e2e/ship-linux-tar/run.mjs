// E2E test for the `linux-tar` / `linux-tar-flatpak` ship targets (ADR 0142).
//
// The artifacts are read back with GNU `tar`, which shares no code with the writer, and the
// packing phase runs `--from-stage` with the project DELETED, so a reach-back into the project
// fails here (same discriminator as tests/e2e/ship-from-stage).
//
// Asserted: the file list equals the staged payload (nothing else — no sidecar), the single top
// directory, the launcher's mode, and that `gsettings` finds the app's schema in both variants as
// unpacked. A foreign architecture packs the same cache.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { runCliSync } from '../mock-registry.mjs';
import { APP_ID, CLI_ENTRY, listPayload, probe, scaffold } from '../ship/fixture.mjs';

const STAMP = '1700000000';
const TOP = 'ship-demo-1.2.3-linux-x86_64';
const CACHE = 'share/glib-2.0/schemas/gschemas.compiled';

// The shared fixture's schema list is empty; this one has a key to look up.
const SCHEMA = `<schemalist>
  <schema id="${APP_ID}" path="/org/example/ShipDemo/">
    <key name="greeting" type="s"><default>'hello'</default></key>
  </schema>
</schemalist>
`;

describe('gjsify ship --target linux-tar,linux-tar-flatpak', { skip: process.platform !== 'linux' }, () => {
    let tmpDir;
    let outDir;
    let payload;

    before(() => {
        probe('tar');
        probe('glib-compile-schemas');
        probe('gsettings');
        tmpDir = mkdtempSync(join(tmpdir(), 'gjsify-ship-linux-tar-'));
        const projectDir = scaffold(join(tmpDir, 'project'));
        writeFileSync(join(projectDir, 'data', `${APP_ID}.gschema.xml`), SCHEMA);
        const env = { ...process.env, SOURCE_DATE_EPOCH: STAMP };
        runCliSync(
            CLI_ENTRY,
            ['ship', 'linux', '--skip-build', '--target', 'linux-tar', '--arch', 'arm64', '--out', join(tmpDir, 'arm')],
            { cwd: projectDir, env },
        );
        runCliSync(CLI_ENTRY, ['ship', '--skip-build', '--stage', '--target', 'linux-tar,linux-tar-flatpak'], {
            cwd: projectDir,
            env,
        });

        const stage = join(tmpDir, 'detached', 'stage');
        mkdirSync(dirname(stage), { recursive: true });
        renameSync(join(projectDir, 'ship', 'stage'), stage);
        payload = listPayload(stage);
        rmSync(projectDir, { recursive: true, force: true });

        const nowhere = join(tmpDir, 'nowhere');
        mkdirSync(nowhere, { recursive: true });
        outDir = join(tmpDir, 'out', 'out');
        runCliSync(
            CLI_ENTRY,
            ['ship', '--from-stage', stage, '--target', 'linux-tar,linux-tar-flatpak', '--out', join(tmpDir, 'out')],
            { cwd: nowhere, env },
        );
    });

    after(() => {
        if (!process.env.GJSIFY_KEEP_E2E_TMP && tmpDir) rmSync(tmpDir, { recursive: true, force: true });
    });

    const tarFiles = (name) =>
        execFileSync('tar', ['-tzf', join(outDir, name)], { encoding: 'utf8' })
            .split('\n')
            .filter((line) => line && !line.endsWith('/'))
            .sort();

    it('packs the payload and nothing else under one top directory', () => {
        const files = tarFiles(`${TOP}.tar.gz`);
        // The stage plus the licence overlay the packer renders (`licenseDest`), as for .rpm, plus
        // the schema cache no Linux stage carries.
        const expected = [...payload, 'share/licenses/ship-demo/LICENSE', CACHE].map((rel) => `${TOP}/${rel}`).sort();
        assert.deepEqual(files, expected);
        assert.ok(!files.some((f) => f.includes('.gjsify-ship-stage')), 'the stage sidecar is not payload');
    });

    it('keeps the launcher executable', () => {
        const listing = execFileSync('tar', ['-tvzf', join(outDir, `${TOP}.tar.gz`)], { encoding: 'utf8' });
        const line = listing.split('\n').find((l) => l.endsWith(`${TOP}/bin/ship-demo`));
        assert.ok(line, 'launcher entry present');
        assert.match(line, /^-rwxr-xr-x/);
    });

    it('carries schemas that GSettings finds as unpacked, in both variants', () => {
        assert.deepEqual(tarFiles(`${TOP}-flatpak.tar.gz`), tarFiles(`${TOP}.tar.gz`));
        for (const name of [`${TOP}.tar.gz`, `${TOP}-flatpak.tar.gz`]) {
            const dir = mkdtempSync(join(tmpDir, 'unpacked-'));
            execFileSync('tar', ['-xzf', join(outDir, name), '-C', dir]);
            const schemas = join(dir, TOP, 'share/glib-2.0/schemas');
            const keys = execFileSync('gsettings', ['--schemadir', schemas, 'list-keys', APP_ID], { encoding: 'utf8' });
            assert.equal(keys.trim(), 'greeting', name);
        }
    });

    it('packs the same schema cache for a foreign architecture', () => {
        const read = (archive, top) => execFileSync('tar', ['-xzOf', archive, `${top}/${CACHE}`]);
        const arm = 'ship-demo-1.2.3-linux-aarch64';
        const foreign = read(join(tmpDir, 'arm', 'out', `${arm}.tar.gz`), arm);
        assert.ok(foreign.length > 0);
        assert.deepEqual(foreign, read(join(outDir, `${TOP}.tar.gz`), TOP));
    });
});
