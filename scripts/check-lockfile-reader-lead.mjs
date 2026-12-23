#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// The READER must ship one release BEFORE the WRITER.
//
// WHAT THIS PROTECTS
//
// With no committed CLI bundle (ADR 0002), a Node-less GJS host bootstraps a
// fresh clone through `install.mjs`: it downloads the newest PUBLISHED
// `cli.gjs.mjs` from the GitHub release and runs `gjsify install --immutable`
// against this repo's `gjsify-lock.json`. That only works while the published
// CLI can READ the lockfile format `main` uses.
//
// `LOCKFILE_VERSION` moved twice in four releases, so the ordering is live, not
// hypothetical. The format may move; the WRITER must not move first — for the
// whole window between "main writes N+1" and "a release ships a CLI that reads
// N+1", the documented Node-less bootstrap is dead, and it fails with a message
// about a lockfile that plainly exists. So: add N+1 to
// `READABLE_LOCKFILE_VERSIONS`, cut a release, and only then raise
// `LOCKFILE_VERSION`. ADR 0002 leaves this as prose; prose does not fail a PR.
//
// It reads the published tarball rather than a tracked ledger because a ledger
// is a second copy of a fact living in someone else's artifact, updated by the
// same commit that breaks the property.
//
// FAILURE POLICY, DELIBERATELY ASYMMETRIC
//
//   - contract unreadable (file moved, constants renamed) → HARD ERROR. A check
//     that cannot find what it checks has stopped checking. A tarball that WAS
//     fetched and lacks the module is this case, not the next one.
//   - registry/network unreachable → WARN, exit 0. This runs on every PR with
//     no `paths:` filter; an npm outage must not block the queue, and it cannot
//     produce a false GREEN because the next reachable run re-checks.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    CONTRACT_BUILT,
    CONTRACT_PKG,
    CONTRACT_SOURCE,
    UNREADABLE_RELEASE,
    readLocalContract,
    readTarballContract,
} from './lockfile-contract.mjs';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
/** The bootstrap runs THIS package; its version decides which contract is asked about. */
const PKG = '@gjsify/cli';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
    const i = args.indexOf(`--${name}`);
    return i === -1 ? undefined : args[i + 1];
};

const registry = value('registry') ?? 'https://registry.npmjs.org';
const asJson = flag('json');

function fail(msg) {
    console.error(`::error::${msg}`);
    process.exitCode = 1;
}

function warn(msg) {
    console.warn(`::warning::${msg}`);
}

/** The packument of `pkg`, or null when the registry has no such package. */
async function packument(pkg) {
    const res = await fetch(`${registry}/${encodeURIComponent(pkg).replace('%40', '@')}`, {
        headers: { accept: 'application/vnd.npm.install-v1+json' },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`packument ${pkg}: ${res.status} ${res.statusText}`);
    return res.json();
}

/** The newest CLI version, and the installer tarball the same release train published beside it. */
async function newestPublishedInstaller() {
    const version = (await packument(PKG))?.['dist-tags']?.latest;
    if (!version) throw new Error(`packument of ${PKG} carries no dist-tags.latest`);
    const tarball = (await packument(CONTRACT_PKG))?.versions?.[version]?.dist?.tarball;
    if (!tarball) throw new Error(`no dist.tarball for ${CONTRACT_PKG}@${version}`);
    const res = await fetch(tarball);
    if (!res.ok) throw new Error(`tarball ${res.status} ${res.statusText}`);
    return { version, tgz: Buffer.from(await res.arrayBuffer()) };
}

async function main() {
    let local;
    try {
        local = await readLocalContract();
    } catch (err) {
        fail(
            `check-lockfile-reader-lead: ${CONTRACT_PKG} has no readable lockfile contract in ${CONTRACT_SOURCE}: ${err.message}\n` +
                'The check is blind, which is not the same as passing. Fix the module.',
        );
        return;
    }

    const lockPath = join(REPO_ROOT, 'gjsify-lock.json');
    const committed = JSON.parse(readFileSync(lockPath, 'utf8')).lockfileVersion;

    let installer;
    try {
        installer = await newestPublishedInstaller();
    } catch (err) {
        // Fail-open, and say so loudly enough that a permanently broken fetch
        // cannot masquerade as a passing check.
        warn(
            `check-lockfile-reader-lead: could not reach the registry (${err.message}). ` +
                'Skipping the reader-lead assertion for this run — it is NOT a pass.',
        );
        if (asJson) console.log(JSON.stringify({ skipped: true, reason: err.message, local, committed }, null, 2));
        return;
    }

    const { version } = installer;
    let published;
    try {
        published = { version, ...(await readTarballContract(installer.tgz)) };
    } catch (err) {
        fail(
            `check-lockfile-reader-lead: ${CONTRACT_PKG}@${version} ships no readable lockfile contract at ${CONTRACT_BUILT}: ${err.message}\n` +
                'Either the file moved or the constants were renamed — update scripts/lockfile-contract.mjs in the same change.',
        );
        return;
    }
    if (version !== UNREADABLE_RELEASE.version) {
        console.error(
            `::notice::${PKG}@${version} replaced ${UNREADABLE_RELEASE.version}: delete UNREADABLE_RELEASE from scripts/lockfile-contract.mjs.`,
        );
    }

    if (asJson) console.log(JSON.stringify({ local, committed, published }, null, 2));

    const readable = new Set(published.reads);
    const advice =
        `  The Node-less bootstrap runs: gjs -m install.mjs → the published CLI → gjsify install --immutable.\n` +
        `  Ship the READER first: add the new version to READABLE_LOCKFILE_VERSIONS, cut a release,\n` +
        `  and only then raise LOCKFILE_VERSION. See docs/adr/0002-bootstrap-bundle-minimization.md.`;

    // 1. The live property: what is COMMITTED must be readable today.
    if (!readable.has(committed)) {
        fail(
            `gjsify-lock.json is lockfileVersion ${committed}, but the newest published ${PKG}@${published.version} ` +
                `reads only {${published.reads.join(', ')}}.\n` +
                `  A fresh clone on a host without Node cannot bootstrap this commit.\n${advice}`,
        );
    }

    // 2. The next-write property: any non-immutable install rewrites the lockfile
    //    at LOCKFILE_VERSION, so a writer ahead of the published reader breaks the
    //    bootstrap the moment anyone runs `gjsify install` without --immutable.
    if (!readable.has(local.writes)) {
        fail(
            `LOCKFILE_VERSION is ${local.writes}, but the newest published ${PKG}@${published.version} ` +
                `reads only {${published.reads.join(', ')}}.\n` +
                `  The first non-immutable install would rewrite gjsify-lock.json into a format the\n` +
                `  documented bootstrap cannot read.\n${advice}`,
        );
    }

    if (process.exitCode !== 1) {
        console.log(
            `lockfile reader-lead OK — committed v${committed}, source writes v${local.writes}, ` +
                `published ${PKG}@${published.version} reads {${published.reads.join(', ')}}.`,
        );
    }
}

await main();
