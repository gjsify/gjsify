#!/usr/bin/env node
// Refuse a release cut whose native binaries are not on `main` (#2813).
//
// v0.64.68 was cut while `commit-prebuilds` was red: the publish aborted on the first
// per-target package with an empty `prebuilds/` and left 226 of 284 packages, the CLI
// among them, off npm. Both conditions are visible before the tag exists.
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
    const findings = [prebuildRunFinding(run), ...emptyPrebuildPackages(root)].filter(Boolean);
    for (const finding of findings) console.error(`::error::${finding}`);
    if (findings.length > 0) process.exit(1);
    console.log('release cut ready: prebuilds.yml is green and every per-target package has its binaries');
}
