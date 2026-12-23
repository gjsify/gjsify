// Another process creates and removes a name while this one asks for it. `errno` is out of
// reach on GJS, so a refusal is explained from what is on disk afterwards, and by then the
// reason can be gone. A lock built on `wx` or `mkdir` gave up on the EACCES that came out.

import { describe, expect, it } from '@gjsify/unit';
import { spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { IS_GJS } from './capabilities.spec.js';

const ROUND_MS = 1500;

/**
 * Scripts for the other process: flip `path` until the file `stop` exists. It alone removes, and
 * through GLib: a removal through Gio is a D-Bus call to the desktop's metadata daemon each time.
 */
const FLIP = {
    file: {
        gjs: 'GLib.close(GLib.open(path, 0o101, 0o644)); GLib.unlink(path);',
        node: 'try { fs.closeSync(fs.openSync(path, "w")); fs.unlinkSync(path); } catch {}',
    },
    directory: {
        gjs: 'GLib.mkdir(path, 0o755); GLib.rmdir(path);',
        node: 'try { fs.mkdirSync(path); fs.rmdirSync(path); } catch {}',
    },
    nested: {
        gjs: "GLib.mkdir(path, 0o755); GLib.mkdir(path + '/child', 0o755); GLib.rmdir(path + '/child'); GLib.rmdir(path);",
        node: 'for (const [step, at] of [["mkdirSync", path], ["mkdirSync", path + "/child"], ["rmdirSync", path + "/child"], ["rmdirSync", path]]) try { fs[step](at); } catch {}',
    },
};

/** Call `attempt` on a name another process keeps flipping; the codes it threw, sorted. */
async function codesUnderContention(kind: keyof typeof FLIP, attempt: (path: string) => void): Promise<string[]> {
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-fs-contention-'));
    const [path, ready, stop] = ['lock', 'ready', 'stop'].map((name) => join(dir, name));
    const names = `const path = ${JSON.stringify(path)}, ready = ${JSON.stringify(ready)}, stop = ${JSON.stringify(stop)};`;
    const [command, script] = IS_GJS
        ? [
              'gjs',
              `const { GLib } = imports.gi; ${names} GLib.file_set_contents(ready, '');
               while (!GLib.file_test(stop, GLib.FileTest.EXISTS)) { ${FLIP[kind].gjs} }`,
          ]
        : [
              process.execPath,
              `const fs = require('node:fs'); ${names} fs.writeFileSync(ready, '');
               while (!fs.existsSync(stop)) { ${FLIP[kind].node} }`,
          ];
    const other = spawn(command, [IS_GJS ? '-c' : '-e', script], { stdio: 'ignore' });
    const exited = new Promise<void>((done) => other.on('exit', () => done()));
    const codes = new Set<string>();
    try {
        for (let waited = 0; !existsSync(ready) && waited < 5000; waited += 20) {
            await new Promise((done) => setTimeout(done, 20));
        }
        expect(existsSync(ready)).toBe(true);
        const end = Date.now() + ROUND_MS;
        while (Date.now() < end) {
            try {
                attempt(path);
            } catch (e: unknown) {
                codes.add(String((e as NodeJS.ErrnoException).code));
            }
        }
    } finally {
        writeFileSync(stop, '');
        await exited;
        rmSync(dir, { recursive: true, force: true });
    }
    // Windows refuses a name whose deletion is pending with codes of its own.
    if (process.platform === 'win32') for (const code of ['EPERM', 'EBUSY', 'EACCES']) codes.delete(code);
    return [...codes].sort();
}

export default async () => {
    await describe('fs — a name another process keeps creating and removing', async () => {
        await it('refuses an exclusive create only with EEXIST', async () => {
            const codes = await codesUnderContention('file', (path) => closeSync(openSync(path, 'wx')));
            expect(codes).toStrictEqual(['EEXIST']);
        });

        await it('refuses a read only with ENOENT', async () => {
            const codes = await codesUnderContention('file', (path) => closeSync(openSync(path, 'r')));
            expect(codes).toStrictEqual(['ENOENT']);
        });

        await it('refuses mkdir only with EEXIST', async () => {
            const codes = await codesUnderContention('directory', (path) => void mkdirSync(path));
            expect(codes).toStrictEqual(['EEXIST']);
        });

        await it('makes a nested directory another process makes at the same time', async () => {
            const codes = await codesUnderContention('nested', (path) => {
                mkdirSync(join(path, 'child'), { recursive: true });
            });
            // The parent can go between the two steps, as in Node.
            expect(codes.filter((code) => code !== 'ENOENT')).toStrictEqual([]);
        });
    });
};
