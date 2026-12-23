#!/usr/bin/env node
/**
 * CLI entry: fail when the TRACKED `gjsify-lock.json` does not carry the data
 * the current lockfile format promises.
 *
 * `applyPlatformFilter()` is entirely DATA-DRIVEN — it reads `os`/`cpu`/`libc`/
 * `optional` off each lockfile entry — and a `lockfileVersion: 2` entry carries
 * none of them, so every checkout installed every platform's prebuilds (4935 MB
 * where 1268 MB is usable, 183 foreign-platform packages on linux-x64). The
 * filter had shipped with e2e coverage and was dead here for one reason: the
 * tracked lockfile was never regenerated. Nothing complained, because
 * `install --immutable` deliberately accepts old versions
 * (`READABLE_LOCKFILE_VERSIONS`) so an older commit still clones and installs.
 *
 * So the check is on the DATA, not just the version number:
 *
 *   1. the tracked `lockfileVersion` equals what the installer writes today, and
 *   2. every entry whose NAME encodes a platform triple actually carries the
 *      matching `os` (and `cpu`, when the name encodes an arch).
 *
 * (2) is what makes it more than a version assertion: a regeneration that bumped
 * the number while dropping the fields — or a hand-edit, or a merge taking one
 * side of a conflicted lockfile — passes (1) and fails (2). The file names the
 * packages that MUST be platform-scoped, so there is no threshold to tune.
 *
 * What it does NOT prove: that the filter's verdicts are correct — that is the
 * `install-platform-filter` e2e suite's job.
 *
 * Usage: node scripts/check-lockfile-current.mjs
 */

import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readLocalContract } from './lockfile-contract.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MONOREPO_ROOT = join(__dirname, '..');
const LOCKFILE = join(MONOREPO_ROOT, 'gjsify-lock.json');

/**
 * A package name ending in a platform triple, e.g. `@gjsify/webgl-linux-x64`,
 * `…-darwin-arm64`, `…-linux-arm64-musl` — esbuild's convention, adopted by
 * ADR 0017 and followed by every platform-scoped package in the tree.
 */
const PLATFORM_NAME =
    /-(?<os>linux|darwin|win32|android|freebsd|openbsd|sunos)-(?<cpu>x64|arm64|arm|ia32|ppc64|s390x)(?<libc>-musl|-glibc)?$/;

async function main() {
    const { writes: expected } = await readLocalContract();

    let lock;
    try {
        lock = JSON.parse(readFileSync(LOCKFILE, 'utf-8'));
    } catch (err) {
        console.error(`::error::cannot read ${LOCKFILE}: ${err instanceof Error ? err.message : String(err)}`);
        process.exit(1);
    }

    const problems = [];

    if (lock.lockfileVersion !== expected) {
        problems.push(
            `gjsify-lock.json is lockfileVersion ${lock.lockfileVersion}, but the installer writes ${expected}.\n` +
                `  Every field the newer format added is MISSING from this file, so anything that reads it\n` +
                `  (the platform filter above all) runs on empty inputs and silently does nothing.`,
        );
    }

    // Runs even on a version mismatch: WHICH fields are absent is more
    // actionable than the version number alone.
    const packages = lock.packages ?? {};
    const stripped = [];
    for (const [path, entry] of Object.entries(packages)) {
        const name = path.split('node_modules/').pop() ?? path;
        if (!PLATFORM_NAME.test(name)) continue;
        const missing = [];
        if (!entry.os?.length) missing.push('os');
        if (!entry.cpu?.length) missing.push('cpu');
        if (missing.length) stripped.push(`${name} (no ${missing.join(', ')})`);
    }

    if (stripped.length) {
        problems.push(
            `${stripped.length} package(s) whose NAME encodes a platform carry no platform fields:\n` +
                stripped
                    .slice(0, 10)
                    .map((s) => `    ${s}`)
                    .join('\n') +
                (stripped.length > 10 ? `\n    … and ${stripped.length - 10} more` : ''),
        );
    }

    if (problems.length) {
        console.error('::error::gjsify-lock.json is not carrying current platform data.\n');
        for (const p of problems) console.error(`  • ${p}\n`);
        console.error(
            `  Fix: run \`gjsify install\` (WITHOUT --immutable, which by design accepts old\n` +
                `  formats) and commit the regenerated gjsify-lock.json. It is a FORMAT migration:\n` +
                `  the resolve seeds from the existing pins, so no dependency version should change.\n` +
                `  Verify that before committing — a version bump hiding in a format migration is\n` +
                `  the one thing this file must never smuggle in.`,
        );
        process.exit(1);
    }

    const platformScoped = Object.keys(packages).filter((p) => PLATFORM_NAME.test(p.split('node_modules/').pop() ?? p));
    console.log(
        `gjsify-lock.json: v${lock.lockfileVersion} (current), ${Object.keys(packages).length} entries, ` +
            `${platformScoped.length} platform-scoped and all carrying os+cpu.`,
    );
}

await main();
