// Install backend abstraction.
//
// Default: native backend (resolves packuments via @gjsify/npm-registry, extracts
// tarballs via @gjsify/tar — no Node, no npm required at runtime). Fallback:
// `npm install`. Switched via `GJSIFY_INSTALL_BACKEND=native|npm`.
//
// `gjsify dlx` uses this seam — installing under a cache prefix, with no
// package.json update to the user's project.
//
// On the npm path, `--no-package-lock` keeps the cache prepare dir hermetic (the
// cache key already covers reproducibility) and `--no-audit --no-fund` cuts ~5s
// off cold runs.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { InstallOptions } from '@gjsify/install/install-options';

import { devLinkRemedy } from './dev-link.js';
import { spawnToCompletion } from './spawn.js';
import { assertNativeBackendNodeVersion } from './node-version.js';

export { makeProgressReporter } from '@gjsify/install/install-progress';
export type { InstallOptions };

const DEFAULT_BACKEND = process.env.GJSIFY_INSTALL_BACKEND ?? 'native';

export interface InstallResult {
    /** Requested top-level packages with the version each resolved to. Empty for
     *  the npm backend — parsing npm's stdout would be unreliable, so a caller that
     *  needs this must use the native backend. */
    installed: Array<{ name: string; version: string }>;
}

export async function installPackages(opts: InstallOptions): Promise<InstallResult> {
    if (DEFAULT_BACKEND === 'npm') {
        await installViaNpm(opts);
        return { installed: [] };
    }
    // Fail clearly on an unsupported Node major BEFORE touching the ABI-locked
    // native deps — otherwise they SIGSEGV mid-extract with no actionable message.
    assertNativeBackendNodeVersion();
    const { installPackagesNative } = await import('@gjsify/install/install-backend-native');
    const installed = await installPackagesNative({ outsideLinkRemedy: devLinkRemedy, ...opts });
    return { installed };
}

async function installViaNpm({ prefix, specs, verbose, registry, platform }: InstallOptions): Promise<void> {
    if (specs.length === 0) {
        throw new Error('installPackages: empty specs list');
    }

    // Seed an empty package.json so npm doesn't walk up from prefix and pick up the
    // user's project metadata. Cosmetic name/version only.
    writeFileSync(
        join(prefix, 'package.json'),
        JSON.stringify({ name: 'gjsify-dlx-cache', version: '0.0.0', private: true }, null, 2),
    );

    if (registry) {
        writeFileSync(join(prefix, '.npmrc'), `registry=${registry}\n`);
    }

    const args = [
        'install',
        '--no-package-lock',
        '--no-audit',
        '--no-fund',
        '--prefix',
        prefix,
        ...(verbose ? ['--loglevel', 'verbose'] : ['--loglevel', 'warn']),
        ...(platform ? ['--os', platform.os, '--cpu', platform.cpu] : []),
        ...(platform?.libc ? ['--libc', platform.libc] : []),
        ...specs,
    ];

    // Through `spawnToCompletion` because a bare `spawn('npm', …)` is ENOENT on
    // Windows — `CreateProcess` appends only `.exe` and npm ships a `.cmd` shim
    // (see utils/win32-command.ts). That made this backend unusable there while the
    // ENOENT hint below misdiagnosed it as npm being absent from PATH.
    //
    // `completion: 'return'` — this resolves a promise to its caller instead of
    // exiting, so under GJS it must not leave a main loop armed. (Moot in practice:
    // this backend needs npm, hence Node.)
    const { code } = await spawnToCompletion('npm', args, {
        completion: 'return',
        notFound: (err) =>
            new Error(
                `npm not found on PATH — install Node.js, or unset GJSIFY_INSTALL_BACKEND to use the default native backend (${err.message})`,
            ),
    });
    if (code !== 0) throw new Error(`npm install exited with code ${code}`);
}
