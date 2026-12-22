import { describe, expect, it } from '@gjsify/unit';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readLockfile, removeDroppedPackages } from './install-backend-native.js';
import { isInstallPath, isPackageName } from './install-path.js';

const OUTSIDE = [
    '',
    '.',
    '..',
    '../x',
    'a/b',
    'a/../../b',
    '@a',
    '@a/..',
    '@../a',
    '@a/b/c',
    '/a',
    'a\\b',
    'C:x',
    '.bin',
];

async function withDir(run: (dir: string) => void): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-install-path-'));
    try {
        run(dir);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

export default async () => {
    await describe('what may name a place under a prefix', async () => {
        await it('accepts package names and refuses every way out of node_modules/', () => {
            for (const name of ['a', 'a.b', '@s/a', 'JSONStream', '_x']) {
                expect(isPackageName(name)).toBe(true);
                expect(isInstallPath(`node_modules/${name}/node_modules/${name}`)).toBe(true);
            }
            for (const name of [...OUTSIDE, 'node_modules']) {
                expect(isPackageName(name)).toBe(false);
                expect(isInstallPath(`node_modules/${name}`)).toBe(false);
            }
            expect(isInstallPath('src')).toBe(false);
        });

        await it('refuses a lockfile that places a package elsewhere', async () => {
            await withDir((dir) => {
                const file = join(dir, 'gjsify-lock.json');
                const entry = { version: '1.0.0', resolved: '', integrity: '' };
                const write = (at: string) =>
                    writeFileSync(
                        file,
                        JSON.stringify({ lockfileVersion: 4, requested: [], packages: { [at]: entry } }),
                    );
                write('node_modules/a');
                expect(readLockfile(file)?.packages['node_modules/a']?.version).toBe('1.0.0');
                write('node_modules/../../victim');
                expect(() => readLockfile(file)).toThrow();
            });
        });

        await it('does not delete below a linked checkout', async () => {
            await withDir((dir) => {
                const inCheckout = join(dir, 'checkout', 'node_modules', 'dep');
                mkdirSync(inCheckout, { recursive: true });
                mkdirSync(join(dir, 'prefix', 'node_modules', 'gone'), { recursive: true });
                symlinkSync(join(dir, 'checkout'), join(dir, 'prefix', 'node_modules', 'linked'), 'junction');
                const removed = removeDroppedPackages(
                    join(dir, 'prefix'),
                    ['node_modules/gone', 'node_modules/linked/node_modules/dep'],
                    new Set(),
                    () => {},
                );
                expect(removed).toStrictEqual(['node_modules/gone']);
                expect(existsSync(inCheckout)).toBe(true);
            });
        });
    });
};
