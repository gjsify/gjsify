import { spawnSync } from 'node:child_process';

/**
 * `git describe --tags --always --dirty` of `cwd`, or `undefined` outside a checkout (a tarball
 * build has no history, and the development version then stays the package version).
 */
export function gitDescribe(cwd: string): string | undefined {
    const result = spawnSync('git', ['describe', '--tags', '--always', '--dirty'], { cwd, encoding: 'utf-8' });
    if (result.status !== 0) return undefined;
    return result.stdout.trim() || undefined;
}
