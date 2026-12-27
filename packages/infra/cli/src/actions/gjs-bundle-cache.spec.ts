// SPDX-License-Identifier: MIT
// `BuildAction.bundleFileForGjsCached` — when a cached config or plugin bundle may
// be reused. The entry file is one input of many: a `gjsify.config.js` that imports
// a helper kept its old settings until somebody touched the config itself.
//
// Host-agnostic: the cache is reached on GJS only, but nothing in it asks the host.

import { describe, it, expect } from '@gjsify/unit';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { BuildAction } from './build.js';
import { bundleInputsPath } from '../utils/bundle-inputs.js';

const HOUR = 3_600;

interface Fixture {
    /** Writes a file whose timestamp is `at` seconds from now. */
    write(rel: string, body: string, at?: number): void;
    remove(rel: string): void;
    /** Bundles `gjsify.config.js` through the cache; `rebuilt` = the artifact was written again. */
    load(): Promise<{ code: string; outfile: string; rebuilt: boolean }>;
}

/** A project of its own, with every file older than the first bundle. */
async function inProject(files: Record<string, string>, body: (project: Fixture) => Promise<void>): Promise<void> {
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-config-cache-'));
    const previous = process.cwd();
    const write = (rel: string, text: string, at = -HOUR): void => {
        const abs = join(dir, rel);
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, text, 'utf-8');
        const when = Date.now() / 1000 + at;
        utimesSync(abs, when, when);
    };
    write('package.json', JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }));
    for (const [rel, text] of Object.entries(files)) write(rel, text);
    try {
        process.chdir(dir);
        await body({
            write,
            remove: (rel) => rmSync(join(dir, rel)),
            async load() {
                const options = { cacheSubdir: 'config', label: 'gjsify.config.js' };
                const outfile = await BuildAction.bundleFileForGjsCached(join(dir, 'gjsify.config.js'), options);
                // A marked artifact that keeps its mark was not written again.
                const code = readFileSync(outfile, 'utf-8');
                const rebuilt = !code.endsWith('// seen\n');
                if (rebuilt) {
                    const { atime, mtime } = statSync(outfile);
                    writeFileSync(outfile, `${code}// seen\n`, 'utf-8');
                    utimesSync(outfile, atime, mtime);
                }
                return { code, outfile, rebuilt };
            },
        });
    } finally {
        process.chdir(previous);
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
}

const CONFIG = "import { value } from './scripts/helper.mjs';\nexport default { value };\n";
const helper = (value: string) => `export const value = '${value}';\n`;

export default async () => {
    await describe('the cache of config and plugin bundles for GJS', async () => {
        await it('reuses the bundle while nothing changed', async () => {
            await inProject({ 'gjsify.config.js': CONFIG, 'scripts/helper.mjs': helper('one') }, async ({ load }) => {
                expect((await load()).rebuilt).toBe(true);
                expect((await load()).rebuilt).toBe(false);
            });
        });

        await it('sees a change of a file the config imports', async () => {
            await inProject(
                { 'gjsify.config.js': CONFIG, 'scripts/helper.mjs': helper('one') },
                async ({ load, write }) => {
                    expect((await load()).code.includes('one')).toBe(true);
                    write('scripts/helper.mjs', helper('two'), HOUR);
                    expect((await load()).code.includes('two')).toBe(true);
                },
            );
        });

        await it('sees one two steps away, a .ts and a .json file', async () => {
            const files = {
                'gjsify.config.js': CONFIG,
                'scripts/helper.mjs':
                    "import { far } from './far.ts';\nimport data from './data.json' with { type: 'json' };\n" +
                    'export const value = [far, data.name];\n',
                'scripts/far.ts': "export const far: string = 'far-one';\n",
                'scripts/data.json': '{ "name": "data-one" }\n',
            };
            await inProject(files, async ({ load, write }) => {
                const first = (await load()).code;
                expect(first.includes('far-one')).toBe(true);
                expect(first.includes('data-one')).toBe(true);
                write('scripts/far.ts', "export const far: string = 'far-two';\n", HOUR);
                expect((await load()).code.includes('far-two')).toBe(true);
            });
            await inProject(files, async ({ load, write }) => {
                await load();
                write('scripts/data.json', '{ "name": "data-two" }\n', HOUR);
                expect((await load()).code.includes('data-two')).toBe(true);
            });
        });

        await it('does not keep a bundle one of whose files is gone', async () => {
            const files = { 'gjsify.config.js': CONFIG, 'scripts/helper.mjs': helper('one') };
            await inProject(files, async ({ load, remove }) => {
                await load();
                remove('scripts/helper.mjs');
                let failed = false;
                await load().catch(() => {
                    failed = true;
                });
                expect(failed).toBe(true);
            });
        });

        await it('builds a bundle without a list of its files again, once', async () => {
            const files = { 'gjsify.config.js': CONFIG, 'scripts/helper.mjs': helper('one') };
            await inProject(files, async ({ load }) => {
                const { outfile } = await load();
                rmSync(bundleInputsPath(outfile), { force: true });
                expect((await load()).rebuilt).toBe(true);
                expect((await load()).rebuilt).toBe(false);
            });
        });
    });
};
