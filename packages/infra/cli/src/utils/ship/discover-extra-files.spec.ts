// SPDX-License-Identifier: MIT
// What `gjsify.ship.extraFiles` resolves to: a directory source is a TREE, an executable source
// stays executable, and a per-target table reaches only its own layout. Each case is a helper that
// used to be unshippable — a prebuilt binary lost its bit (staged 0644, so `spawn` failed with
// EACCES on the installed package) and a data directory could not be named at all.

import { describe, expect, it } from '@gjsify/unit';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { discoverExtraFiles } from './discover.js';
import type { ConfigDataShip } from '../../types/config-data.js';

function helperProject(): string {
    const root = mkdtempSync(join(tmpdir(), 'gjsify-ship-extra-'));
    const dir = join(root, 'helper-arm64');
    mkdirSync(join(dir, 'data', 'lang'), { recursive: true });
    writeFileSync(join(dir, 'tool'), 'x');
    chmodSync(join(dir, 'tool'), 0o755);
    writeFileSync(join(dir, 'libdep.so'), 'x');
    writeFileSync(join(dir, 'data', 'lang', 'de'), 'x');
    mkdirSync(join(root, 'helper-x64'), { recursive: true });
    writeFileSync(join(root, 'helper-x64', 'tool'), 'x');
    return root;
}

function run(root: string, declared: ConfigDataShip['extraFiles'], os?: 'linux' | 'darwin', arch?: string) {
    return discoverExtraFiles(root, declared, os, arch);
}

export default async () => {
    await describe('extraFiles discovery', async () => {
        await it('expands a directory into a tree and records the executable bit', () => {
            const root = helperProject();
            try {
                const out = run(root, { 'lib/app/helper': 'helper-arm64' }, 'linux', 'arm64');
                expect(Object.keys(out.extraFiles).sort()).toStrictEqual([
                    'lib/app/helper/data/lang/de',
                    'lib/app/helper/libdep.so',
                    'lib/app/helper/tool',
                ]);
                // The exec bit is POSIX-only: a Windows file has none to record.
                expect(out.extraExecutables).toStrictEqual(
                    process.platform === 'win32' ? [] : ['lib/app/helper/tool'],
                );
            } finally {
                rmSync(root, { recursive: true, force: true });
            }
        });

        await it('stages a per-target table only for its own layout', () => {
            const root = helperProject();
            try {
                const declared = {
                    'linux-arm64': { 'lib/app/helper': 'helper-arm64' },
                    'linux-x64': { 'lib/app/helper': 'helper-x64' },
                };
                expect(Object.keys(run(root, declared, 'linux', 'x64').extraFiles)).toStrictEqual([
                    'lib/app/helper/tool',
                ]);
                expect(Object.keys(run(root, declared, 'linux', 'arm64').extraFiles).length).toBe(3);
                expect(Object.keys(run(root, declared, 'darwin', 'arm64').extraFiles).length).toBe(0);
            } finally {
                rmSync(root, { recursive: true, force: true });
            }
        });

        await it('refuses a missing source and an unknown table key', () => {
            const root = helperProject();
            try {
                expect(() => run(root, { 'lib/x': 'nope' }, 'linux', 'x64')).toThrow('does not exist');
                expect(() => run(root, { 'plan9-x64': { a: 'helper-x64' } }, 'linux', 'x64')).toThrow(
                    'per-target table',
                );
            } finally {
                rmSync(root, { recursive: true, force: true });
            }
        });
    });
};
