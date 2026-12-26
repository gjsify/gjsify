// SPDX-License-Identifier: MIT
// The darwin re-exec waits for a child that does the real work. When that child
// crashed, the parent turned it into a silent exit 1: a segfault in an app's
// native library reached CI as no output at all.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const runtime = new URL('../gtk-runtime.js', import.meta.url).href;

const endAs = (child) => {
    const script = `import { endLikeChild } from ${JSON.stringify(runtime)};
        endLikeChild(${JSON.stringify(child)});`;
    return spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
};

describe('endLikeChild', () => {
    it('passes an exit status through', () => {
        const res = endAs({ status: 3, signal: null });
        assert.equal(res.status, 3);
        assert.equal(res.stderr, '');
    });

    it('names the signal and dies of it', { skip: process.platform === 'win32' && 'no POSIX signals' }, () => {
        const res = endAs({ status: null, signal: 'SIGKILL' });
        assert.equal(res.signal, 'SIGKILL');
        assert.match(res.stderr, /killed by SIGKILL/);
    });
});
