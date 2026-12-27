// The worst case of `contention.spec.ts`, made certain instead of likely: the other process is
// always in step, so whatever refused the call is gone at each lookup and back at the next call.

import { describe, expect, it, on } from '@gjsify/unit';
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CAN_DENY_SEARCH, NO_DENY_SEARCH_REASON } from './capabilities.spec.js';

interface GioFile {
    get_path(): string | null;
    query_info(...args: unknown[]): unknown;
    make_directory(cancellable: null): boolean;
    query_filesystem_info(...args: unknown[]): unknown;
}
interface GLibModule {
    Error: new (domain: unknown, code: number, message: string) => Error;
    mkdir(path: string, mode: number): number;
    rmdir(path: string): number;
    unlink(path: string): number;
    file_set_contents(path: string, contents: string): boolean;
}
interface GioModule {
    FileInfo: new () => { set_attribute_boolean(attribute: string, value: boolean): void };
    _LocalFilePrototype: GioFile;
    IOErrorEnum: { INVALID_FILENAME: number };
}

/** The code `attempt` is refused with on `path` in a fresh directory, and what it left there. */
function refusal(
    file: GioFile,
    steps: { before(path: string): void; hide(path: string): void; show(path: string): void },
    attempt: (path: string) => void,
): { code: string; lookups: number; left: string[] } {
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-fs-in-step-'));
    const path = join(dir, 'lock');
    const { query_info } = file;
    let lookups = 0;
    let code = 'none';
    steps.before(path);
    file.query_info = function (this: GioFile, ...args: unknown[]) {
        if (this.get_path() !== path) return query_info.apply(this, args);
        lookups++;
        steps.hide(path);
        try {
            return query_info.apply(this, args);
        } finally {
            steps.show(path);
        }
    };
    try {
        attempt(path);
    } catch (e: unknown) {
        code = String((e as NodeJS.ErrnoException).code);
    } finally {
        file.query_info = query_info;
    }
    const left = readdirSync(dir);
    rmSync(dir, { recursive: true, force: true });
    return { code, lookups, left };
}

export default async () => {
    await on('Gjs', async () => {
        const Gio = (await import('gi://Gio?version=2.0' as string)).default as GioModule;
        const GLib = (await import('gi://GLib?version=2.0' as string)).default as GLibModule;
        const file = Gio._LocalFilePrototype;
        // Not through `node:fs`, which looks names up itself.
        const make = (path: string) => void GLib.mkdir(path, 0o755);
        const unmake = (path: string) => void GLib.rmdir(path);
        const write = (path: string) => void GLib.file_set_contents(path, '');
        const remove = (path: string) => void GLib.unlink(path);

        await describe('fs — a reason that is gone at every lookup', async () => {
            await it('refuses mkdir with EEXIST, and GIO never makes the name itself', async () => {
                const { make_directory } = file;
                const made: string[] = [];
                file.make_directory = function (this: GioFile, cancellable: null) {
                    made.push(String(this.get_path()));
                    return make_directory.call(this, cancellable);
                };
                try {
                    const taken = { before: make, hide: unmake, show: make };
                    const { code, lookups, left } = refusal(file, taken, (path) => mkdirSync(path, 0o700));
                    expect(code).toBe('EEXIST');
                    expect(lookups > 1 && lookups < 100).toBe(true);
                    expect(left).toStrictEqual(['lock']);
                } finally {
                    file.make_directory = make_directory;
                }
                expect(made.length).toBe(1);
                expect(made[0]!.endsWith('/lock')).toBe(false);
            });

            await it('calls a parent that is being removed on macOS EINVAL for mkdir and ENOENT for mkdir -p', async () => {
                // What `mkdir(2)` answers there now and then, and what Node makes of it.
                const { make_directory } = file;
                file.make_directory = () => {
                    const { INVALID_FILENAME } = Gio.IOErrorEnum;
                    throw new GLib.Error(Gio.IOErrorEnum, INVALID_FILENAME, 'Invalid argument');
                };
                try {
                    const taken = { before: make, hide: unmake, show: make };
                    expect(refusal(file, taken, (path) => mkdirSync(path)).code).toBe('EINVAL');
                    const deep = refusal(file, taken, (path) => void mkdirSync(path, { recursive: true }));
                    expect(deep.code).toBe('ENOENT');
                } finally {
                    file.make_directory = make_directory;
                }
            });

            await it('refuses an exclusive create with EEXIST', async () => {
                const taken = { before: write, hide: remove, show: write };
                const { code, left } = refusal(file, taken, (path) => closeSync(openSync(path, 'wx')));
                expect(code).toBe('EEXIST');
                expect(left).toStrictEqual(['lock']);
            });

            for (const flags of ['r', 'r+']) {
                await it(`refuses an open for ${flags} with ENOENT`, async () => {
                    const missing = { before: () => {}, hide: write, show: remove };
                    const { code, left } = refusal(file, missing, (path) => closeSync(openSync(path, flags)));
                    expect(code).toBe('ENOENT');
                    expect(left).toStrictEqual([]);
                });
            }
        });

        // GitHub's macOS runners say so of a volume they write to.
        await describe('fs — a mount that claims to be read-only', async () => {
            const claimed = (act: () => void) => {
                const { query_filesystem_info } = file;
                file.query_filesystem_info = () => {
                    const info = new Gio.FileInfo();
                    info.set_attribute_boolean('filesystem::readonly', true);
                    return info;
                };
                try {
                    act();
                } finally {
                    file.query_filesystem_info = query_filesystem_info;
                }
            };

            await it('does not decide about an exclusive create', async () => {
                claimed(() => {
                    const taken = { before: write, hide: remove, show: write };
                    expect(refusal(file, taken, (path) => closeSync(openSync(path, 'wx'))).code).toBe('EEXIST');
                });
            });

            await it('does not decide about an open for r+', async () => {
                claimed(() => {
                    const missing = { before: () => {}, hide: write, show: remove };
                    expect(refusal(file, missing, (path) => closeSync(openSync(path, 'r+'))).code).toBe('ENOENT');
                });
            });

            await it.failing(
                'is still the answer for w and a, which nobody asks the kernel about',
                async () => {
                    const dir = mkdtempSync(join(tmpdir(), 'gjsify-fs-readonly-'));
                    chmodSync(dir, 0o555);
                    const codes: unknown[] = [];
                    claimed(() => {
                        for (const flags of ['w', 'a']) {
                            try {
                                closeSync(openSync(join(dir, 'file'), flags));
                                codes.push('opened');
                            } catch (e: unknown) {
                                codes.push((e as NodeJS.ErrnoException).code);
                            }
                        }
                    });
                    chmodSync(dir, 0o755);
                    rmSync(dir, { recursive: true, force: true });
                    expect(codes).toStrictEqual(['EROFS', 'EROFS']);
                },
                NO_DENY_SEARCH_REASON,
                { when: !CAN_DENY_SEARCH },
            );
        });
    });
};
