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
// It parses the published tarball rather than a tracked ledger because a ledger
// is a second copy of a fact living in someone else's artifact, updated by the
// same commit that breaks the property.
//
// FAILURE POLICY, DELIBERATELY ASYMMETRIC
//
//   - contract unreadable (file moved, constants renamed) → HARD ERROR. A check
//     that cannot find what it checks has stopped checking.
//   - registry/network unreachable → WARN, exit 0. This runs on every PR with
//     no `paths:` filter; an npm outage must not block the queue, and it cannot
//     produce a false GREEN because the next reachable run re-checks.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTRACT_SOURCE = 'packages/infra/install/src/install-backend-native.ts';
/** The bootstrap runs THIS package; its version decides which contract is asked about. */
const PKG = '@gjsify/cli';
/**
 * Where a published release keeps the contract, newest layout first. The installer moved
 * from the CLI into `@gjsify/install`, published at the CLI's version by the same train;
 * a CLI released before that carries the file itself.
 */
const PUBLISHED_CONTRACTS = [
    { pkg: '@gjsify/install', member: 'package/lib/esm/install-backend-native.js' },
    { pkg: PKG, member: 'package/lib/utils/install-backend-native.js' },
];

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
    const i = args.indexOf(`--${name}`);
    return i === -1 ? undefined : args[i + 1];
};

const registry = value('registry') ?? 'https://registry.npmjs.org';
const asJson = flag('json');

/**
 * `{ writes, reads }` from either the TypeScript source or its `tsc` output: the
 * two constants survive compilation verbatim, so ONE parser serves both sides —
 * a parser per side could disagree about the very thing being compared.
 *
 * `new Set([2, 3, LOCKFILE_VERSION])` keeps the identifier after compilation,
 * so the numeric constant is resolved first and substituted.
 */
export function parseLockfileContract(text) {
    const writesMatch = text.match(/(?:const|let|var)\s+LOCKFILE_VERSION\s*=\s*(\d+)/);
    if (!writesMatch) return null;
    const writes = Number(writesMatch[1]);
    const readsMatch = text.match(/READABLE_LOCKFILE_VERSIONS\s*=\s*new Set\(\s*\[([^\]]*)\]/);
    // No readable set is not an unparseable file — it is the pre-v0.27 contract,
    // which accepted exactly one version. Reporting that as "cannot read the
    // contract" would raise a tooling alarm for the strictest possible answer.
    if (!readsMatch) return { writes, reads: [writes] };
    const reads = readsMatch[1]
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t === 'LOCKFILE_VERSION' ? writes : Number(t)))
        .filter((n) => Number.isInteger(n));
    if (!Number.isInteger(writes) || reads.length === 0) return null;
    return { writes, reads };
}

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

/** The newest CLI version, and the tarball + member that hold ITS lockfile contract. */
async function newestPublishedContract() {
    const cli = await packument(PKG);
    const version = cli?.['dist-tags']?.latest;
    if (!version) throw new Error(`packument of ${PKG} carries no dist-tags.latest`);
    // The CLI's own manifest says which layout it has: only one that depends on the
    // library reads the library's contract.
    const usesLibrary = PUBLISHED_CONTRACTS[0].pkg in (cli.versions[version].dependencies ?? {});
    const { pkg, member } = PUBLISHED_CONTRACTS[usesLibrary ? 0 : 1];
    const body = pkg === PKG ? cli : await packument(pkg);
    const tarball = body?.versions?.[version]?.dist?.tarball;
    if (!tarball) throw new Error(`no dist.tarball for ${pkg}@${version}`);
    return { version, pkg, member, text: await tarballMember(tarball, member) };
}

/** One file out of a published tarball, without unpacking the rest. */
async function tarballMember(tarballUrl, member) {
    const res = await fetch(tarballUrl);
    if (!res.ok) throw new Error(`tarball ${res.status} ${res.statusText}`);
    const dir = mkdtempSync(join(tmpdir(), 'gjsify-readerlead-'));
    try {
        const tgz = join(dir, 'cli.tgz');
        writeFileSync(tgz, Buffer.from(await res.arrayBuffer()));
        // `-O` streams the one member to stdout; nothing is written to disk.
        return execFileSync('tar', ['-xzOf', tgz, member], {
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
        });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

async function main() {
    const local = parseLockfileContract(readFileSync(join(REPO_ROOT, CONTRACT_SOURCE), 'utf8'));
    if (!local) {
        fail(
            `check-lockfile-reader-lead: cannot read LOCKFILE_VERSION / READABLE_LOCKFILE_VERSIONS from ${CONTRACT_SOURCE}.\n` +
                'The check is blind, which is not the same as passing. Fix the parser or the constants.',
        );
        return;
    }

    const lockPath = join(REPO_ROOT, 'gjsify-lock.json');
    const committed = JSON.parse(readFileSync(lockPath, 'utf8')).lockfileVersion;

    let published;
    try {
        const { version, pkg, member, text } = await newestPublishedContract();
        const contract = parseLockfileContract(text);
        if (!contract) {
            fail(
                `check-lockfile-reader-lead: ${pkg}@${version} ships no parseable lockfile contract at ${member}.\n` +
                    'Either the file moved or the constants were renamed — update this script in the same change.',
            );
            return;
        }
        published = { version, ...contract };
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

// Same guard, and for the same measured reason, as `check-lockfile-current.mjs`:
// under `node -e` / the REPL there is no `argv[1]`, and `pathToFileURL(undefined)`
// THROWS — so importing this module (which the e2e suite does, to exercise
// `parseLockfileContract` without the network) would crash on the guard itself.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
