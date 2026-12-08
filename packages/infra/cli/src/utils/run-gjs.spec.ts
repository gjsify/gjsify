import { describe, expect, it } from '@gjsify/unit';
import { gjsSwallowedFlag, hostExecve, resolveOnPath } from './run-gjs.js';

export default async () => {
    await describe('gjsSwallowedFlag', async () => {
        await it("finds gjs's own --profile in both spellings", async () => {
            expect(gjsSwallowedFlag(['serve', '--profile', 'development'])).toBe('--profile');
            expect(gjsSwallowedFlag(['--profile=development'])).toBe('--profile=development');
        });

        await it('leaves other flags and everything after a literal -- alone', async () => {
            expect(gjsSwallowedFlag(['--profiles', '--port', '8080'])).toBe(undefined);
            expect(gjsSwallowedFlag(['--', '--profile'])).toBe(undefined);
            expect(gjsSwallowedFlag([])).toBe(undefined);
        });
    });

    await describe('hostExecve', async () => {
        const execve = (() => {
            throw new Error('not called');
        }) as unknown;

        await it('hands back the host execve on POSIX', async () => {
            expect(typeof hostExecve({ execve, platform: 'linux' })).toBe('function');
        });

        await it('falls back where the host cannot replace itself', async () => {
            // GJS and Node < 22.15 have no execve; win32 has no exec semantics.
            expect(hostExecve({ platform: 'linux' })).toBe(undefined);
            expect(hostExecve({ execve, platform: 'win32' })).toBe(undefined);
        });
    });

    await describe('resolveOnPath', async () => {
        const only =
            (...files: string[]) =>
            (file: string) =>
                files.includes(file);

        await it('takes the first PATH entry holding the command, like execvp', async () => {
            const found = resolveOnPath('gjs', '/opt/a:/usr/bin:/bin', only('/usr/bin/gjs', '/bin/gjs'));
            expect(found).toBe('/usr/bin/gjs');
        });

        await it('does not search PATH for a command with a slash', async () => {
            expect(resolveOnPath('/opt/gjs', '/usr/bin', only('/opt/gjs'))).toBe('/opt/gjs');
            expect(resolveOnPath('/opt/gjs', '/usr/bin', only('/usr/bin/gjs'))).toBe(undefined);
        });

        await it('answers undefined when no entry has it, or PATH is unset', async () => {
            expect(resolveOnPath('gjs', '/opt/a:/opt/b', only('/usr/bin/gjs'))).toBe(undefined);
            expect(resolveOnPath('gjs', undefined, only('/usr/bin/gjs'))).toBe(undefined);
        });
    });
};
