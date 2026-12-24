// Removing and renaming must not go through Gio: under gvfs its `delete` and `move`
// call `gvfsd-metadata` over the session bus, synchronously (#2869).
//
// Seen from the outside the two routes look the same, so this counts the Gio calls.
// The GI modules load at runtime for the reason `watch-backend.gjs.spec.ts` gives.

import { describe, expect, it, on } from '@gjsify/unit';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    promises,
    readFileSync,
    renameSync,
    rmdirSync,
    rmSync,
    symlinkSync,
    unlinkSync,
    writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

type Method = (...args: unknown[]) => unknown;
type FileMethods = Record<'move' | 'delete' | 'delete_async', Method>;

/** How often `work` reaches a Gio method that tells the VFS. */
async function gioCalls(work: () => unknown): Promise<number> {
    const { Gio } = (globalThis as unknown as { imports: { gi: { Gio: { File: { prototype: FileMethods } } } } })
        .imports.gi;
    const proto = Gio.File.prototype;
    const names = ['move', 'delete', 'delete_async'] as const;
    const before = names.map((name) => proto[name]);
    let calls = 0;
    names.forEach((name, i) => {
        proto[name] = function (this: unknown, ...args: unknown[]) {
            calls++;
            return before[i]!.apply(this, args);
        };
    });
    try {
        await work();
    } finally {
        names.forEach((name, i) => {
            proto[name] = before[i]!;
        });
    }
    return calls;
}

export default async () => {
    await on('Gjs', async () => {
        await describe('fs entries without the VFS (#2869)', async () => {
            let dir = '';
            const at = (name: string): string => join(dir, name);
            const fresh = (): void => {
                dir = mkdtempSync(join(tmpdir(), 'gjsify-local-entry-'));
            };
            const done = (): void => rmSync(dir, { recursive: true, force: true });

            await it('sees a Gio call at all', async () => {
                fresh();
                // A name that is not there fails in the system call and asks Gio why.
                expect(
                    await gioCalls(() => {
                        try {
                            unlinkSync(at('missing'));
                        } catch (err: unknown) {
                            expect((err as NodeJS.ErrnoException).code).toBe('ENOENT');
                        }
                    }),
                ).toBe(1);
                done();
            });

            await it('renames, replacing the target', async () => {
                fresh();
                writeFileSync(at('new'), 'new');
                writeFileSync(at('old'), 'old');
                expect(await gioCalls(() => renameSync(at('new'), at('old')))).toBe(0);
                expect(readFileSync(at('old'), 'utf8')).toBe('new');
                expect(existsSync(at('new'))).toBe(false);
                writeFileSync(at('new'), 'newer');
                expect(await gioCalls(() => promises.rename(at('new'), at('old')))).toBe(0);
                expect(readFileSync(at('old'), 'utf8')).toBe('newer');
                done();
            });

            await it('removes files and empty directories', async () => {
                fresh();
                const work = async (): Promise<void> => {
                    unlinkSync(at('a'));
                    await promises.unlink(at('b'));
                    rmdirSync(at('c'));
                    await promises.rmdir(at('d'));
                };
                for (const name of ['a', 'b']) writeFileSync(at(name), name);
                for (const name of ['c', 'd']) mkdirSync(at(name));
                expect(await gioCalls(work)).toBe(0);
                for (const name of ['a', 'b', 'c', 'd']) expect(existsSync(at(name))).toBe(false);
                done();
            });

            await it('removes a tree, and a link inside it but not its target', async () => {
                for (const remove of [
                    (path: string): void => rmSync(path, { recursive: true }),
                    (path: string): Promise<void> => promises.rm(path, { recursive: true }),
                ]) {
                    fresh();
                    mkdirSync(at('kept'));
                    writeFileSync(at('kept/file'), 'kept');
                    mkdirSync(at('tree/sub'), { recursive: true });
                    writeFileSync(at('tree/sub/file'), 'x');
                    symlinkSync(at('kept'), at('tree/link'));
                    expect(await gioCalls(() => remove(at('tree')))).toBe(0);
                    expect(existsSync(at('tree'))).toBe(false);
                    expect(readFileSync(at('kept/file'), 'utf8')).toBe('kept');
                    done();
                }
            });
        });
    });
};
