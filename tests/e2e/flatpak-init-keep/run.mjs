// E2E: `gjsify flatpak init --force` regenerates the desktop entry and the MetaInfo without
// losing what the config has no field for (#2852). The merge rules are unit-tested; this drives
// the command over real files, and `desktop-file-validate` / `appstreamcli` read the result
// where they are installed.

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { hasCommand } from '../helpers.mjs';

const CLI_ENTRY = fileURLToPath(new URL('../../../packages/infra/cli/lib/index.js', import.meta.url));
const APP_ID = 'org.example.Renamed';
const REPLACES = '  <replaces>\n    <id>org.example.Former</id>\n  </replaces>\n';

describe('gjsify flatpak init --force keeps hand-written parts', () => {
    let dir;
    let desktop;
    let metainfo;
    const init = (...flags) =>
        spawnSync(process.execPath, [CLI_ENTRY, 'flatpak', 'init', ...flags], { cwd: dir, encoding: 'utf-8' });
    const configure = (summary) =>
        writeFileSync(
            join(dir, 'package.json'),
            JSON.stringify({
                name: 'renamed',
                version: '1.0.0',
                gjsify: {
                    flatpak: {
                        appId: APP_ID,
                        name: 'Renamed',
                        command: 'renamed',
                        summary,
                        description: 'An app that had another ID before.',
                        developer: { id: 'org.example', name: 'Example' },
                        license: { project: 'MIT' },
                        homepageUrl: 'https://example.org',
                    },
                },
            }),
        );

    before(() => {
        dir = mkdtempSync(join(tmpdir(), 'gjsify-flatpak-init-keep-'));
        desktop = join(dir, 'data', `${APP_ID}.desktop.in`);
        metainfo = join(dir, 'data', `${APP_ID}.metainfo.xml.in`);
        configure('First summary');
        const first = init();
        assert.equal(first.status, 0, first.stderr);
        writeFileSync(desktop, `${readFileSync(desktop, 'utf-8')}X-Phone-Keyboard=fit\n`);
        writeFileSync(
            metainfo,
            readFileSync(metainfo, 'utf-8')
                .replace('  </provides>\n', '    <id>org.example.Former</id>\n  </provides>\n')
                .replace('</component>', `${REPLACES}</component>`),
        );
    });

    after(() => {
        if (dir) rmSync(dir, { recursive: true, force: true });
    });

    it('updates what the config sets, keeps the rest and reports it', () => {
        configure('Second summary');
        const { status, stdout, stderr } = init('--force');
        assert.equal(status, 0, stderr);
        assert.match(stdout, /kept in desktop, no config field covers it: X-Phone-Keyboard/);
        assert.match(stdout, /kept in metainfo, no config field covers it: <provides><id>, <replaces>/);

        const entry = readFileSync(desktop, 'utf-8');
        assert.match(entry, /^Comment=Second summary$/m);
        assert.match(entry, /^X-Phone-Keyboard=fit$/m);
        const xml = readFileSync(metainfo, 'utf-8');
        assert.match(xml, /<summary>Second summary<\/summary>/);
        assert.ok(xml.includes(REPLACES), xml);
        assert.match(xml, /<binary>renamed<\/binary>\n {4}<id>org\.example\.Former<\/id>\n {2}<\/provides>/);
    });

    it('writes the same bytes on the next run', () => {
        const before = [desktop, metainfo].map((f) => readFileSync(f, 'utf-8'));
        assert.equal(init('--force').status, 0);
        assert.deepEqual(
            [desktop, metainfo].map((f) => readFileSync(f, 'utf-8')),
            before,
        );
    });

    it('leaves a desktop entry other tools accept', { skip: !hasCommand('desktop-file-validate') }, () => {
        const file = join(dir, `${APP_ID}.desktop`);
        writeFileSync(file, readFileSync(desktop));
        execFileSync('desktop-file-validate', [file], { stdio: 'pipe' });
    });

    it('leaves MetaInfo other tools accept', { skip: !hasCommand('appstreamcli') }, () => {
        const res = spawnSync('appstreamcli', ['validate', '--no-net', metainfo], { encoding: 'utf-8' });
        assert.equal(res.status, 0, `${res.stdout}${res.stderr}`);
    });

    it('stops at a MetaInfo file it cannot read instead of overwriting it', () => {
        const broken = '<component><id></component>\n';
        writeFileSync(metainfo, broken);
        const { status, stderr } = init('--force');
        assert.equal(status, 1);
        assert.match(stderr, /cannot tell what is hand-written/);
        assert.equal(readFileSync(metainfo, 'utf-8'), broken);
    });
});
