// SPDX-License-Identifier: MIT
// Unit tests for the self-shim DECISION (`needsSelfShim`).
//
// The decision is what regressed a platform leg, and it is the half that can be
// asserted from any host: it takes the runtime and the two paths as parameters
// rather than reading them ambiently, so the bootstrap case that only Windows
// can HIT is still checkable on Linux.
//
// What this cannot cover, and what does cover it: that cmd.exe actually
// executes the emitted `gjsify.cmd` — that is `windows-suites.yml`, whose
// `Bootstrap the toolchain` step is a cold tree driven by a bootstrap CLI and
// therefore fails the moment this decision returns the wrong answer.

import { describe, it, expect } from '@gjsify/unit';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    buildSelfShimScript,
    materializeShimDir,
    needsSelfShim,
    pathWithoutSelfShim,
    selfShimScanRoot,
    shimInvokes,
} from './gjsify-shim.js';

export default async () => {
    await describe('needsSelfShim', async () => {
        // Under GJS the npm bin is the NODE entry, which a node-free sandbox
        // (Flatpak) cannot run at all — so the shim is unconditional there and
        // the location of the entry is irrelevant.
        await it('is always needed under GJS, wherever the entry lives', async () => {
            expect(
                needsSelfShim({
                    gjs: true,
                    selfEntry: '/repo/packages/infra/cli/dist/cli.gjs.mjs',
                    workspaceRoot: '/repo',
                }),
            ).toBe(true);
        });

        // The tree's own CLI is running: `node_modules/.bin/gjsify` is the CLI
        // the tree wants, and shadowing it would move in-repo nested builds off
        // the GJS bundle the shim prefers.
        await it('is not needed when the running CLI lives inside the workspace', async () => {
            expect(
                needsSelfShim({
                    gjs: false,
                    selfEntry: '/repo/packages/infra/cli/lib/index.js',
                    workspaceRoot: '/repo',
                }),
            ).toBe(false);
        });

        // The regression this exists for: `npx --yes @gjsify/cli@latest run
        // build:infra` on an installed-but-unbuilt tree. `.bin/gjsify` exists
        // and every target it dispatches to does not, so the first nested
        // `gjsify` dies with `Cannot find module …/lib/index.js`.
        await it('is needed for an npx bootstrap CLI outside the workspace', async () => {
            expect(
                needsSelfShim({
                    gjs: false,
                    selfEntry: '/home/u/.npm/_npx/abc123/node_modules/@gjsify/cli/lib/index.js',
                    workspaceRoot: '/repo',
                }),
            ).toBe(true);
        });

        await it('is needed for a globally installed CLI', async () => {
            expect(
                needsSelfShim({
                    gjs: false,
                    selfEntry: '/usr/lib/node_modules/@gjsify/cli/lib/index.js',
                    workspaceRoot: '/repo',
                }),
            ).toBe(true);
        });

        // A sibling directory sharing a name prefix is OUTSIDE the workspace.
        // A plain `startsWith(root)` string test gets this wrong, which is why
        // the check goes through `relative()`.
        await it('treats a prefix-sharing sibling directory as outside', async () => {
            expect(
                needsSelfShim({
                    gjs: false,
                    selfEntry: '/repo-vendor/node_modules/@gjsify/cli/lib/index.js',
                    workspaceRoot: '/repo',
                }),
            ).toBe(true);
        });

        // Windows spellings, asserted from a Linux host — the same trick
        // `bin-shim.spec.ts` uses. `relative()` is POSIX-semantics here, so
        // what is pinned is the shape of the answer, not drive-letter parsing.
        await it('answers for a POSIX-spelled tree the same way regardless of separator style', async () => {
            expect(
                needsSelfShim({
                    gjs: false,
                    selfEntry: '/c/Users/runneradmin/AppData/npm-cache/_npx/x/node_modules/@gjsify/cli/lib/index.js',
                    workspaceRoot: '/c/a/gjsify/gjsify',
                }),
            ).toBe(true);
        });
    });

    // The self-shim globs this tree's `node_modules` for prebuilds at launch, the
    // way the global launcher globs its prefix — so it must be the INSTALL root.
    await describe('selfShimScanRoot', async () => {
        await it('is the prefix above an installed CLI', async () => {
            expect(selfShimScanRoot('/home/u/.local/share/gjsify/node_modules/@gjsify/cli/dist/cli.gjs.mjs')).toBe(
                '/home/u/.local/share/gjsify',
            );
        });

        // pnpm nests the package under `.pnpm/<id>/node_modules`; the project's
        // own `node_modules` above it is where its direct native deps are linked.
        await it('is the OUTERMOST prefix in a nested layout', async () => {
            expect(
                selfShimScanRoot('/p/node_modules/.pnpm/@gjsify+cli@1/node_modules/@gjsify/cli/dist/cli.gjs.mjs'),
            ).toBe('/p');
        });
    });

    // An app started by the global `gjsify run` (0.64.61) handed its GJSIFY_SHIM_DIR to every
    // descendant; a project's own CLI (0.64.65) reused it, so its scripts' nested `gjsify`
    // ran the global one and failed `Unknown argument: profile`. Reuse is only for a shim of
    // the RUNNING CLI.
    await describe('shimInvokes', async () => {
        const root = mkdtempSync(join(tmpdir(), 'gjsify-shim-invokes-'));
        const own = '/p/node_modules/@gjsify/cli/dist/cli.gjs.mjs';
        const foreign = '/home/u/.local/lib/node_modules/@gjsify/cli/lib/index.js';
        const dir = materializeShimDir({ gjsify: `#!/bin/sh\nexec gjs -m '${own}' -- "$@"\n` }, root);

        await it('accepts the shim of the CLI that is running', async () => {
            expect(shimInvokes(dir, own)).toBe(true);
        });

        await it('rejects a shim inherited from a different CLI', async () => {
            expect(shimInvokes(dir, foreign)).toBe(false);
        });

        await it('rejects a directory with no shim in it', async () => {
            expect(shimInvokes(join(root, 'missing'), own)).toBe(false);
        });

        rmSync(root, { recursive: true, force: true });
    });

    await describe('pathWithoutSelfShim', async () => {
        // The shim is prepended to the CLI's own PATH, so `self-update` resolving
        // `gjsify` there found the running (old) version and reported a failed update.
        await it('drops the self-shim dir and keeps every other entry in order', async () => {
            expect(
                pathWithoutSelfShim('/tmp/gjsify-shim-x:/home/u/.local/bin:/usr/bin', '/tmp/gjsify-shim-x', ':'),
            ).toBe('/home/u/.local/bin:/usr/bin');
        });

        await it('leaves PATH untouched when no shim is active', async () => {
            expect(pathWithoutSelfShim('/tmp/gjsify-shim-x:/usr/bin', undefined, ':')).toBe(
                '/tmp/gjsify-shim-x:/usr/bin',
            );
        });

        // An npx temp bin is the user's shell's real winner for that run; only
        // OUR dir is removed, so `verifyPathResolution` still reports it.
        await it('keeps a different gjsify-shim dir', async () => {
            expect(pathWithoutSelfShim('/tmp/gjsify-shim-y:/usr/bin', '/tmp/gjsify-shim-x', ':')).toBe(
                '/tmp/gjsify-shim-y:/usr/bin',
            );
        });

        await it('splits on the given separator (win32)', async () => {
            expect(pathWithoutSelfShim('C:\\Temp\\gjsify-shim-x;C:\\bin', 'C:\\Temp\\gjsify-shim-x', ';')).toBe(
                'C:\\bin',
            );
        });
    });

    // `gjsify workspace <pkg> build` on macOS died in the CHILD with `Failed to load
    // shared library 'libgjsifyterminal.dylib'`: the self-shim is a `/bin/sh` script,
    // SIP strips `DYLD_*` at that exec, and the child `gjs` lost the loader path.
    await describe('buildSelfShimScript', async () => {
        const dyldEnv = { DYLD_LIBRARY_PATH: "/n m/prebuilds/darwin-arm64:/it's", PATH: '/usr/bin', HOME: '/h' };

        await it('re-exports every set DYLD_* variable on darwin', async () => {
            const script = buildSelfShimScript({
                interpreter: 'gjs',
                interpreterArgs: ['-m'],
                target: '/cli.gjs.mjs',
                platform: 'darwin',
                env: { ...dyldEnv, DYLD_FALLBACK_LIBRARY_PATH: '/usr/local/lib', DYLD_EMPTY: '' },
            });
            expect(script).toBe(
                '#!/bin/sh\n' +
                    "DYLD_FALLBACK_LIBRARY_PATH='/usr/local/lib'\nexport DYLD_FALLBACK_LIBRARY_PATH\n" +
                    "DYLD_LIBRARY_PATH='/n m/prebuilds/darwin-arm64:/it'\\''s'\nexport DYLD_LIBRARY_PATH\n" +
                    'exec "gjs" -m "/cli.gjs.mjs" "$@"\n',
            );
        });

        // LD_LIBRARY_PATH crosses `/bin/sh` untouched on Linux; baking would only
        // freeze a value the child already inherits.
        await it('adds nothing off darwin', async () => {
            const script = buildSelfShimScript({
                interpreter: 'gjs',
                interpreterArgs: ['-m'],
                target: '/cli.gjs.mjs',
                platform: 'linux',
                env: dyldEnv,
            });
            expect(script).toBe('#!/bin/sh\nexec "gjs" -m "/cli.gjs.mjs" "$@"\n');
        });
    });

    await describe('materializeShimDir', async () => {
        const files = { gjsify: '#!/bin/sh\nexec gjs -m /cli.gjs.mjs "$@"\n', 'node-shim/node': '#!/bin/sh\n' };

        // The leak: one mkdtemp dir per `gjsify run`, none ever removed.
        await it('reuses one directory across calls instead of adding one per run', async () => {
            const root = mkdtempSync(join(tmpdir(), 'gjsify-shim-spec-'));
            try {
                const a = materializeShimDir(files, root);
                const b = materializeShimDir(files, root);
                expect(b).toBe(a);
                expect(readdirSync(root).length).toBe(1);
                expect(readFileSync(join(a, 'gjsify'), 'utf8')).toBe(files.gjsify);
                expect(readFileSync(join(a, 'node-shim', 'node'), 'utf8')).toBe(files['node-shim/node']);
                // NTFS carries no POSIX permission bits; the exec bit only exists elsewhere.
                if (process.platform !== 'win32') {
                    expect((statSync(join(a, 'gjsify')).mode & 0o111) !== 0).toBe(true);
                }
            } finally {
                rmSync(root, { recursive: true, force: true });
            }
        });

        // A running child keeps the dir it was started with, so a changed shim
        // must land in a NEW dir rather than rewrite the old one in place.
        await it('gives different content its own directory', async () => {
            const root = mkdtempSync(join(tmpdir(), 'gjsify-shim-spec-'));
            try {
                const a = materializeShimDir(files, root);
                const b = materializeShimDir({ ...files, gjsify: '#!/bin/sh\nexit 1\n' }, root);
                expect(b === a).toBe(false);
                expect(readFileSync(join(a, 'gjsify'), 'utf8')).toBe(files.gjsify);
            } finally {
                rmSync(root, { recursive: true, force: true });
            }
        });

        await it('repairs a half-written member', async () => {
            const root = mkdtempSync(join(tmpdir(), 'gjsify-shim-spec-'));
            try {
                const a = materializeShimDir(files, root);
                rmSync(join(a, 'gjsify'));
                expect(materializeShimDir(files, root)).toBe(a);
                expect(readFileSync(join(a, 'gjsify'), 'utf8')).toBe(files.gjsify);
            } finally {
                rmSync(root, { recursive: true, force: true });
            }
        });
    });
};
