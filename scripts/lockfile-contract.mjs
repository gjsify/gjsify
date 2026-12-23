// SPDX-License-Identifier: MIT
// The ONE reader of the installer's lockfile contract: which format it writes, which it reads.
//
// The contract is a leaf module, `packages/infra/install/src/lockfile-contract.ts`. It is LOADED,
// never matched by regex: `lib/esm` is minified, so in every other file a constant is inlined and
// renamed, and only an entry's exports keep their names. The source, a local build and the
// published tarball all go through `loadLockfileContract`.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CONTRACT_PKG = '@gjsify/install';
const PACKAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'packages', 'infra', 'install');
/** Paths inside the package. */
export const CONTRACT_SOURCE = 'src/lockfile-contract.ts';
export const CONTRACT_BUILT = 'lib/esm/lockfile-contract.js';

/**
 * `@gjsify/install@0.64.74` was published without the contract module, minified, and cannot be
 * changed any more. This names the contract of exactly those bytes. It was measured on the real
 * tarball: its own `readLockfile()` accepts 2, 3 and 4 out of 0..20, and it writes `lockfileVersion:4`.
 *
 * DELETE this constant and its use once a release after 0.64.74 is `latest`; the check prints a
 * notice when that is the case. Never add a second entry: a later package without a
 * readable contract is the fault this check exists to report.
 */
export const UNREADABLE_RELEASE = {
    version: '0.64.74',
    sha512: 'LZ+2w5OY8zSd2jfhwM/yTO3PbU7jSiYYleSB3sUgg74Xwk707+t8VVuTf05CgMowjuEkNJeKdRdx2jqCGjUjCw==',
    contract: { writes: 4, reads: [2, 3, 4] },
};

/**
 * `{ writes, reads }` from the text of a contract module. Throws when it carries none.
 *
 * A `data:` URL has no base to resolve against, so a relative or package import fails here:
 * the module has to stay a leaf that needs nothing else from the package.
 */
export async function loadLockfileContract(text) {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
    const writes = mod.LOCKFILE_VERSION;
    const reads = mod.READABLE_LOCKFILE_VERSIONS;
    if (!Number.isInteger(writes)) throw new Error('it exports no integer LOCKFILE_VERSION');
    if (!(reads instanceof Set) || reads.size === 0 || ![...reads].every(Number.isInteger)) {
        throw new Error('it exports no READABLE_LOCKFILE_VERSIONS set of integers');
    }
    return { writes, reads: [...reads] };
}

/** The contract of a file in this checkout: {@link CONTRACT_SOURCE} or {@link CONTRACT_BUILT}. */
export function readLocalContract(member = CONTRACT_SOURCE) {
    return loadLockfileContract(readFileSync(join(PACKAGE_DIR, member), 'utf8'));
}

/** The contract of a published `@gjsify/install` tarball. Throws when the package carries none. */
export async function readTarballContract(tgz) {
    if (createHash('sha512').update(tgz).digest('base64') === UNREADABLE_RELEASE.sha512) {
        return UNREADABLE_RELEASE.contract;
    }
    // `-O` streams the one member to stdout; nothing is written to disk.
    const text = execFileSync('tar', ['-xzOf', '-', `package/${CONTRACT_BUILT}`], { input: tgz, encoding: 'utf8' });
    return loadLockfileContract(text);
}
