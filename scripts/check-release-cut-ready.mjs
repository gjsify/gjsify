#!/usr/bin/env node
// Refuse a release cut whose publish cannot succeed: native binaries missing from
// `main` (#2813), or a package name that does not exist on npm yet.
//
// v0.64.68 was cut while `commit-prebuilds` was red: the publish aborted on the first
// per-target package with an empty `prebuilds/` and left 226 of 284 packages, the CLI
// among them, off npm. A new name is skipped by the sweep (Trusted Publishing cannot
// create it) and leaves the released tree pinning a package nobody can install. All of
// this is visible before the tag exists.
//
// Usage: node scripts/check-release-cut-ready.mjs   (GITHUB_REPOSITORY + GH_TOKEN set)

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const holdsAFile = (dir) =>
    existsSync(dir) && readdirSync(dir, { recursive: true }).some((entry) => statSync(join(dir, entry)).isFile());

/**
 * Public per-target packages (`os` + `cpu` + `gjsify.prebuilds`) with nothing to deliver.
 * Only the `packages/*` workspaces: `napi` and `node-gi` sit outside them and build their
 * binaries inside their own publish jobs.
 */
export function emptyPrebuildPackages(root) {
    const findings = [];
    const packages = join(root, 'packages');
    const { workspaces } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    for (const pattern of workspaces) {
        const pillar = /^packages\/([^/]+)\/\*$/.exec(pattern)?.[1];
        if (!pillar) continue;
        for (const name of readdirSync(join(packages, pillar))) {
            const manifest = join(packages, pillar, name, 'package.json');
            if (!existsSync(manifest)) continue;
            const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
            const prebuilds = pkg.gjsify?.prebuilds;
            if (pkg.private || !pkg.os || !pkg.cpu || typeof prebuilds !== 'string') continue;
            if (!holdsAFile(join(packages, pillar, name, prebuilds))) {
                findings.push(`${pkg.name}: no file under ${prebuilds}/, so its publish would abort the train`);
            }
        }
    }
    return findings;
}

// Outside the root workspaces, published by their own jobs. Mirrors
// `NON_WORKSPACE_PUBLISHABLE_DIRS` in the CLI, which this script cannot import unbuilt.
const NON_WORKSPACE_DIRS = ['packages/node-gi', 'packages/napi', 'packages/node-runtime'];

/** Every name a release publishes: public workspaces and the carved-out groups, minus `@girs/*`. */
export function publishableNames(root) {
    const { workspaces } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    const patterns = [...workspaces, ...NON_WORKSPACE_DIRS.map((dir) => `${dir}/*`)];
    const excluded = new Set(patterns.filter((p) => p.startsWith('!')).map((p) => p.slice(1)));
    const names = [];
    for (const pattern of patterns.filter((p) => !p.startsWith('!'))) {
        const base = pattern.replace(/\/\*$/, '');
        if (!existsSync(join(root, base))) continue;
        const dirs = base === pattern ? [base] : readdirSync(join(root, base)).map((name) => `${base}/${name}`);
        for (const dir of dirs) {
            const manifest = join(root, dir, 'package.json');
            if (excluded.has(dir) || !existsSync(manifest)) continue;
            const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
            if (!pkg.private && pkg.name && !pkg.name.startsWith('@girs/')) names.push(pkg.name);
        }
    }
    return names.sort();
}

/**
 * `status(name)` is the registry's HTTP status for the packument. Only 200 proves the
 * name exists: an unreadable registry refuses the cut too.
 */
export async function missingNameFindings(names, status, concurrency = 16) {
    const queue = [...names];
    const findings = [];
    const worker = async () => {
        for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
            const code = await status(name).catch((error) => error.message);
            if (code === 200) continue;
            findings.push(
                code === 404
                    ? `${name}: not on npm yet, run \`gjsify onboard\` first (docs/publishing.md)`
                    : `${name}: could not ask npm whether it exists (${code})`,
            );
        }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    return findings.sort();
}

async function npmStatus(name, attempts = 3) {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(`https://registry.npmjs.org/${name.replace('/', '%2F')}`, {
                headers: { accept: 'application/vnd.npm.install-v1+json' },
                signal: AbortSignal.timeout(30_000),
            });
            await response.body?.cancel();
            if (response.status === 200 || response.status === 404 || attempt === attempts) return response.status;
        } catch (error) {
            if (attempt === attempts) throw error;
        }
        await new Promise((done) => setTimeout(done, attempt * 2000));
    }
}

/** `run` is the newest `prebuilds.yml` run on `main`, as the Actions API returns it. */
export function prebuildRunFinding(run) {
    if (!run) return 'no prebuilds.yml run on main was found';
    if (run.status === 'completed' && run.conclusion === 'success') return null;
    const state = run.status === 'completed' ? run.conclusion : run.status;
    return `the newest prebuilds.yml run on main is "${state}", so its binaries may not be committed: ${run.html_url}`;
}

/**
 * The newest run that can commit binaries. `branch=main` alone also matches a pull request
 * from a fork whose branch is called `main`, which would let anyone turn the gate green.
 */
export function newestCommittingRun(runs, repository) {
    return runs.find(
        (run) =>
            (run.event === 'push' || run.event === 'workflow_dispatch') &&
            run.head_repository?.full_name === repository,
    );
}

// `fetch`, not `gh`: the release container (`ghcr.io/gjsify/ci-fedora`) does not carry it.
async function newestPrebuildRun(repository, token) {
    const path = `repos/${repository}/actions/workflows/prebuilds.yml/runs?branch=main&per_page=100`;
    const response = await fetch(`https://api.github.com/${path}`, {
        headers: {
            accept: 'application/vnd.github+json',
            'x-github-api-version': '2022-11-28',
            ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`GET ${path} answered ${response.status} ${response.statusText}`);
    const { workflow_runs } = await response.json();
    return newestCommittingRun(workflow_runs, repository);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const repository = process.env.GITHUB_REPOSITORY;
    if (!repository) throw new Error('GITHUB_REPOSITORY is not set');
    const root = resolve(fileURLToPath(import.meta.url), '../..');
    const run = await newestPrebuildRun(repository, process.env.GH_TOKEN);
    const findings = [
        prebuildRunFinding(run),
        ...emptyPrebuildPackages(root),
        ...(await missingNameFindings(publishableNames(root), npmStatus)),
    ].filter(Boolean);
    for (const finding of findings) console.error(`::error::${finding}`);
    if (findings.length > 0) process.exit(1);
    console.log(
        'release cut ready: prebuilds.yml is green, every per-target package has its binaries, every name is on npm',
    );
}
