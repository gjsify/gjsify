// The cut-time guard of #2813: `scripts/check-release-cut-ready.mjs`.

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import {
    emptyPrebuildPackages,
    newestCommittingRun,
    prebuildRunFinding,
} from '../../../scripts/check-release-cut-ready.mjs';

const root = mkdtempSync(join(tmpdir(), 'gjsify-release-cut-ready-'));
after(() => rmSync(root, { recursive: true, force: true }));
writeFileSync(join(root, 'package.json'), JSON.stringify({ workspaces: ['packages/node/*', 'website'] }));

function plant(name, manifest, files = []) {
    const dir = join(root, 'packages', 'node', name);
    mkdirSync(join(dir, 'prebuilds', 'linux-x64'), { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, ...manifest }));
    for (const file of files) writeFileSync(join(dir, 'prebuilds', 'linux-x64', file), 'x');
}

const perTarget = { os: ['linux'], cpu: ['x64'], gjsify: { prebuilds: 'prebuilds' } };

describe('emptyPrebuildPackages', () => {
    it('names only the public per-target package without a binary', () => {
        plant('empty', perTarget);
        plant('full', perTarget, ['lib.so']);
        plant('unpublished', { ...perTarget, private: true });
        plant('parent', { gjsify: { prebuilds: 'prebuilds' } });

        const findings = emptyPrebuildPackages(root);
        assert.equal(findings.length, 1, findings.join('\n'));
        assert.match(findings[0], /^empty: /);
    });
});

describe('prebuildRunFinding', () => {
    const run = (status, conclusion) => ({ status, conclusion, html_url: 'https://example.invalid/run' });

    it('accepts a completed, successful run', () => {
        assert.equal(prebuildRunFinding(run('completed', 'success')), null);
    });

    it('refuses a red, cancelled or still running one, and none at all', () => {
        assert.match(prebuildRunFinding(run('completed', 'failure')), /"failure"/);
        assert.match(prebuildRunFinding(run('completed', 'cancelled')), /"cancelled"/);
        assert.match(prebuildRunFinding(run('in_progress', null)), /"in_progress"/);
        assert.match(prebuildRunFinding(undefined), /no prebuilds\.yml run/);
    });
});

describe('newestCommittingRun', () => {
    const run = (event, full_name) => ({ event, head_repository: { full_name } });

    it('skips pull requests and forks that call their branch main', () => {
        const ours = run('workflow_dispatch', 'gjsify/gjsify');
        const runs = [run('pull_request', 'someone/gjsify'), run('push', 'someone/gjsify'), ours];
        assert.equal(newestCommittingRun(runs, 'gjsify/gjsify'), ours);
    });
});
