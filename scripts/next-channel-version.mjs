#!/usr/bin/env node
/**
 * The `next` channel's version, and the ONE tree rewrite that produces it.
 *
 * `release.yml`'s `publish-next` job publishes every root-workspace package under
 * dist-tag `next` nightly at 03:00 Europe/Berlin (and on a `publish_next` dispatch).
 * Nothing is committed: this rewrites the CI CHECKOUT, the sweep publishes it, the
 * checkout is thrown away. `main` never carries a `next` version, so the release train
 * (ADR 0008) and `release-it`'s tag-derived next-version are untouched.
 *
 * WHY A REWRITE AND NOT A PUBLISH FLAG. `npm publish --tag next` only chooses the
 * dist-tag; the VERSION comes from the manifest, and republishing `0.63.0` is refused by
 * the registry. So the version has to be in the tree before the sweep runs — and in the
 * tree before the BUILD runs, because `@gjsify/cli` define-injects
 * `__PACKAGE_VERSION__` from its own `version` field (`gjsify.defineFromPackageJson`),
 * so a rewrite after the build ships a bundle reporting the previous version.
 *
 * WHY THE SPECS ARE REWRITTEN TOO — this is the part a reader will want to delete.
 * `gjsify pack` resolves a `workspace:` range from the sibling's version field
 * (`rewriteWorkspaceDeps`): `workspace:*` becomes the EXACT version, `workspace:^`
 * becomes `^<version>`. Leaving the 622 `workspace:^|~` edges alone would publish
 * `@gjsify/cli@0.63.1-next.42` depending on `^0.63.1-next.42`, and that caret admits
 * every LATER next build and the eventual stable `0.63.1` — so `npm i @gjsify/cli@next`
 * would resolve a mixed closure of packages built from different commits, which is the
 * one thing a prerelease channel exists to rule out. Converting every `workspace:^|~` to
 * `workspace:*` makes pack emit exact pins and the whole closure moves as one commit.
 *
 * WHAT STOPS A REWRITTEN TREE FROM BEING COMMITTED. The root manifest is rewritten too,
 * and that is load-bearing rather than cosmetic: the `release-train` conformance rule
 * (ADR 0008) compares the three workspace-excluded NativeScript apps' literal
 * `@gjsify/*` ranges against the ROOT version, so a committed rewrite fails
 * `audit-runtimes.mjs --check` on the pull request that tries it. `git checkout -- .`
 * undoes everything this writes.
 *
 * WHAT IT REFUSES TO REWRITE, rather than rewriting wrongly:
 *   - a root version that is already a prerelease — `patch + 1` is not the next patch of
 *     `0.63.1-next.42`, and guessing would publish a version lower than `latest`;
 *   - a `workspace:` edge from a published package to one the sweep does NOT publish —
 *     the tarball would pin a version that never existed on the registry, the failure
 *     `scripts/verify-published-closure.mjs` exists for, except unfixable because no
 *     later publish can create it;
 *   - a literal intra-repo pin in a published package (`"@gjsify/x": "0.63.0"`) — it
 *     survives the rewrite untouched and pins a package from OUTSIDE this closure;
 *   - a `workspace:` operator neither pack nor this script models (`workspace:1.2.3`),
 *     which pack passes through verbatim.
 * Measured on 9cc540bb41: 218 packages in the sweep, 699 `workspace:` edges, none
 * leaving the sweep, no literal intra-repo pin inside it — so every refusal above is a
 * guard on a property that holds today, not a known exception.
 *
 * Usage:
 *   node scripts/next-channel-version.mjs                 # print the version
 *   node scripts/next-channel-version.mjs --check          # assert the tree is rewritable
 *   node scripts/next-channel-version.mjs --write          # rewrite the checkout
 *   node scripts/next-channel-version.mjs --json           # machine-readable report
 *     --build <n>        monotonic counter; default $GITHUB_RUN_NUMBER
 *     --source-sha <sha> commit the sweep is built from; written as `gitHead`
 *     --github-output    append `version=…` + `base=…` to $GITHUB_OUTPUT
 *   node scripts/next-channel-version.mjs --write --pins-only   # the `latest` sweep's rewrite
 *   node scripts/next-channel-version.mjs --write --dedicated-only   # the dedicated packages' rewrite
 *
 * `--dedicated-only` IS THE OTHER HALF OF THE CHANNEL (ADR 0111, amended). The twelve packages
 * that publish from their own job (`@gjsify/node-gi`, `@gjsify/napi` + its platform children, the
 * `gtk`/`gl`/`node`/`gi-runtime-*` bundles) are not workspace members, so the sweep rewrite never
 * reaches them; `release-prebuilds.yml` runs this once per job checkout instead. Same version
 * and `gitHead` as the sweep (same root version, same run number, same $GITHUB_SHA), plus the
 * one thing the sweep has no analogue for: their intra-family pins are LITERAL versions
 * (`@gjsify/napi` -> its three platform children, `gi-runtime-android-gtk|tls` -> `gi-runtime-android`),
 * which are rewritten from the root's committed version to the channel version. A literal pin
 * on any other version is refused, as is every `--check` finding. `--check` always grades both halves.
 *
 * `--pins-only` IS THE SAME SPEC REWRITE FOR THE STABLE SWEEP (ADR 0145), and nothing
 * else: versions and `gitHead` stay as committed. A caret on `latest` let
 * `npm install -g @gjsify/cli@0.64.40` resolve `@gjsify/net@^0.64.40` to `0.64.41` while
 * the ~200-package v0.64.41 sweep was still running; npm already listed the version, the
 * tarball still answered 404, and every consumer's CI that bootstrapped the CLI in that
 * window went red (JumpLink/beifahrer, 2026-11-14). Exact pins make an installed version's
 * closure the one that was published with it, so a sweep in flight is invisible to it.
 *
 * `--write` implies `--check`, and re-reads the tree afterwards to assert the rewrite
 * landed: a packer that silently produced a broken tarball is what cost v0.4.20 and
 * v0.4.37, and this script sits one step upstream of the same tarball.
 *
 * WHY `--source-sha` IS WRITTEN INTO EVERY MANIFEST. The channel publishes NIGHTLY, not
 * per merge, so the first question a run has to answer is "is main's HEAD already the
 * commit the current `next` was built from?" — and the only place that can be read back
 * without a second ledger to keep in sync is the published package itself. `gitHead` is
 * npm's own field for it, it survives `gjsify pack` into `package/package.json`
 * (measured), and `gjsify publish` builds the version document from the TARBALL's
 * manifest (`loadRewrittenManifest`), so what the registry serves carries the SHA.
 * `scripts/decide-next-publish.mjs` reads it off the packument and skips when it equals
 * main's HEAD. A dist-tag alone could not answer this: it names a version, and a version
 * does not say which commit produced it.
 */

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createContext } from '../packages/infra/manifest-conformance/lib/context.mjs';

// EVERY ARGUMENT IS DECLARED, AND AN UNDECLARED ONE IS FATAL — the same contract
// `scripts/verify-published-closure.mjs` states for `--phase`, for the same reason: a
// typo in a CI step must cost a red, not a silently different mode. `--write` typed as
// `--wrote` must not print a version and exit 0 while the job believes it rewrote.
const KNOWN_ARGS = [
    '--check',
    '--write',
    '--json',
    '--github-output',
    '--build',
    '--source-sha',
    '--pins-only',
    '--dedicated-only',
    '--help',
    '-h',
];

const argv = process.argv.slice(2);
for (const arg of argv) {
    if (arg.startsWith('-') && !KNOWN_ARGS.includes(arg.split('=')[0])) {
        fail(`unknown argument ${JSON.stringify(arg)}; known: ${KNOWN_ARGS.join(', ')}`);
    }
}

function flagValue(name, fallback) {
    const eq = argv.find((a) => a.startsWith(`${name}=`));
    if (eq) return eq.slice(name.length + 1);
    const at = argv.indexOf(name);
    if (at === -1) return fallback;
    const value = argv[at + 1];
    if (value === undefined || value.startsWith('-')) fail(`${name} needs a value`);
    return value;
}

const has = (name) => argv.includes(name);

/**
 * `--source-sha`, validated as a full 40-hex commit id, or `undefined`.
 *
 * A SHORT sha is rejected rather than accepted and compared loosely: the reader
 * (`scripts/decide-next-publish.mjs`) answers "is this the commit main is on?" with a
 * string comparison, and an abbreviated `gitHead` would make every comparison false —
 * a guard that never fires, publishing nightly whether or not anything changed. The
 * default is `$GITHUB_SHA` so a CI step that forgets the flag still records the truth.
 */
function sourceShaArg() {
    const value = flagValue('--source-sha', process.env.GITHUB_SHA ?? '');
    if (!value) return undefined;
    if (!/^[0-9a-f]{40}$/.test(value)) {
        fail(
            `--source-sha must be a full 40-character lowercase commit id, got ${JSON.stringify(value)}. ` +
                "It is published as `gitHead` and compared against main's HEAD verbatim, so an abbreviated " +
                'or uppercase value would make the "already published this commit" guard never fire.',
        );
    }
    return value;
}

if (has('--help') || has('-h')) {
    process.stdout.write(
        readFileSync(new URL(import.meta.url), 'utf8')
            .split('\n')
            .slice(1, 72)
            .join('\n') + '\n',
    );
    process.exit(0);
}

const write = has('--write');
const pinsOnly = has('--pins-only');
const dedicatedOnly = has('--dedicated-only');
if (dedicatedOnly && (pinsOnly || !write))
    fail('--dedicated-only is a rewrite mode: it needs --write and excludes --pins-only');
if (pinsOnly && (has('--github-output') || has('--build') || has('--source-sha'))) {
    fail('--pins-only keeps the committed version and gitHead; --github-output, --build and --source-sha do not apply');
}
const json = has('--json');

/** Dependency blocks `gjsify pack`'s `rewriteWorkspaceDeps` walks — the same four, deliberately. */
const DEP_BLOCKS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

/** `workspace:` operators pack resolves against the sibling's version. Anything else is passed through. */
const REWRITABLE_OPERATORS = new Set(['', '*', '^', '~']);

function fail(message) {
    process.stderr.write(`next-channel-version: ${message}\n`);
    process.exit(1);
}

/**
 * `<next patch of the root version>-next.<build>`.
 *
 * The base is the next PATCH, never the current version: `0.63.0-next.42` sorts BELOW
 * the published `0.63.0` (semver §11 — a prerelease precedes its release), so a consumer
 * on `next` would be offered older code than `latest` for a whole release cycle.
 * `0.63.1-next.42` sorts above `0.63.0` and below the `0.63.1` that will eventually
 * carry it.
 */
export function nextChannelVersion(rootVersion, build) {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(rootVersion);
    if (!m) {
        fail(
            `the root version is ${JSON.stringify(rootVersion)}, which is not a plain <major>.<minor>.<patch>. ` +
                'The next-patch base cannot be derived from a prerelease or a build-metadata version without ' +
                'guessing, and a wrong guess publishes `next` below `latest`. If the release train has legitimately ' +
                'moved to a prerelease, decide the base here explicitly.',
        );
    }
    if (!/^\d+$/.test(String(build))) {
        fail(
            `--build must be a non-negative integer, got ${JSON.stringify(String(build))}. It is the only thing ` +
                'making one `next` version sort above the last; a non-numeric build would publish an unordered channel.',
        );
    }
    return `${m[1]}.${m[2]}.${Number(m[3]) + 1}-next.${build}`;
}

/** Indentation of an existing manifest, so a rewrite is a one-field diff and not a reformat. */
function indentOf(source) {
    const m = source.match(/\n([ \t]+)"/);
    return m ? m[1] : '    ';
}

/**
 * The packages a sweep publishes (`next` and `latest` alike): the root-workspace set, minus `private`, minus
 * `@girs/*` — EXACTLY what `gjsify foreach --no-private --exclude '@girs/*'` selects in
 * `release.yml`'s publish step, derived from the same manifests rather than listed here.
 *
 * The twelve dedicated-job packages (`@gjsify/node-gi`, `@gjsify/napi` and their
 * platform children, the `gtk`/`gl`/`node`/`gi-runtime-*` bundles) are absent for free:
 * they are not workspace members at all, which is why `release-only-plan.mjs` has to
 * plan them separately. They are rewritten by `--dedicated-only` — see the ADR amendment.
 */
function sweepPackages(ctx) {
    return ctx.packages.filter((p) => !p.private && !p.name.startsWith('@girs/'));
}

function plan(root, version) {
    const ctx = createContext({ root });
    const sweep = sweepPackages(ctx);
    const published = new Set(sweep.map((p) => p.name));
    const failures = [];
    const edits = [];
    let edgeCount = 0;

    for (const pkg of sweep) {
        const specEdits = [];
        for (const block of DEP_BLOCKS) {
            const deps = pkg.manifest[block];
            if (!deps || typeof deps !== 'object') continue;
            for (const [name, range] of Object.entries(deps)) {
                if (typeof range !== 'string') continue;
                if (range.startsWith('workspace:')) {
                    edgeCount += 1;
                    const operator = range.slice('workspace:'.length);
                    if (!REWRITABLE_OPERATORS.has(operator)) {
                        failures.push(
                            `${pkg.name} (${block}) declares ${name} as ${JSON.stringify(range)}. ` +
                                '`gjsify pack` passes an operator it does not model through VERBATIM, so this would ' +
                                'publish that literal range instead of a pin into this closure. Spell it ' +
                                '`workspace:*`, `workspace:^` or `workspace:~`.',
                        );
                        continue;
                    }
                    if (!published.has(name)) {
                        failures.push(
                            `${pkg.name} (${block}) depends on ${name} via ${JSON.stringify(range)}, but ${name} is ` +
                                'not in the publish sweep (private, `@girs/*`, or not a workspace member). pack would ' +
                                `pin it at ${version}, a version that will never exist on the registry — and unlike ` +
                                'the ordering hazard `verify-published-closure.mjs` detects, no later publish can ' +
                                'repair it. Either bring the dependency into the sweep or make the edge a real range.',
                        );
                        continue;
                    }
                    if (operator === '^' || operator === '~') specEdits.push({ block, name, from: range });
                    continue;
                }
                // A literal intra-repo pin survives the rewrite untouched and therefore points
                // OUT of this closure, at a version built from a different commit. The one
                // package in the repository that carries these (`@gjsify/napi`, pinning its two
                // platform children) is a dedicated-job package and not in the sweep.
                if (published.has(name)) {
                    failures.push(
                        `${pkg.name} (${block}) pins the sibling ${name} literally as ${JSON.stringify(range)}. ` +
                            'The rewrite only touches `workspace:` specs, so this edge would leave the published ' +
                            `closure pointing at ${range} while every other edge points at ${version}. Use ` +
                            '`workspace:^`.',
                    );
                }
            }
        }
        edits.push({ name: pkg.name, dir: pkg.dir, rel: pkg.rel, from: pkg.manifest.version, specEdits });
    }

    return { ctx, sweep, published, failures, edits, edgeCount };
}

/** The packages that publish from a job of their own: discovered, not workspace members, not private. */
function dedicatedPackages(root) {
    const ctx = createContext({ root, discoveryRoots: ['packages'] });
    const inWorkspace = new Set(ctx.packages.map((p) => p.dir));
    return ctx.allPackages.filter((p) => !inWorkspace.has(p.dir) && !p.private && typeof p.name === 'string');
}

/**
 * Literal pins between dedicated packages. `base` is the version they carry on main, `version`
 * the channel version; a pin on either is fine (before / after the rewrite), anything else would
 * survive the rewrite pointing at a version that never existed.
 */
function dedicatedPlan(root, version, base) {
    const pkgs = dedicatedPackages(root);
    const names = new Set(pkgs.map((p) => p.name));
    const failures = [];
    const edits = [];
    for (const pkg of pkgs) {
        const pins = [];
        for (const block of DEP_BLOCKS) {
            const deps = pkg.manifest[block];
            if (!deps || typeof deps !== 'object') continue;
            for (const [name, range] of Object.entries(deps)) {
                if (!names.has(name) || typeof range !== 'string') continue;
                if (range === base) pins.push({ block, name });
                else if (range !== version) {
                    failures.push(
                        `${pkg.name} (${block}) pins the dedicated sibling ${name} as ${JSON.stringify(range)}, ` +
                            `which is neither ${base} (rewritten) nor ${version}. It would survive the rewrite pointing ` +
                            'at a version the channel never publishes.',
                    );
                }
            }
        }
        edits.push({ name: pkg.name, dir: pkg.dir, pins, from: pkg.manifest.version });
    }
    return { pkgs, failures, edits };
}

function applyDedicated(version, edits, sourceSha) {
    let pinsWritten = 0;
    for (const target of edits) {
        const path = join(target.dir, 'package.json');
        const source = readFileSync(path, 'utf8');
        const manifest = JSON.parse(source);
        manifest.version = version;
        if (sourceSha) manifest.gitHead = sourceSha;
        for (const pin of target.pins) {
            manifest[pin.block][pin.name] = version;
            pinsWritten += 1;
        }
        writeFileSync(path, `${JSON.stringify(manifest, null, indentOf(source))}\n`);
    }
    return pinsWritten;
}

function applyEdits(root, version, edits, sourceSha, pinsOnly) {
    // The root manifest first: it is what `release-train` grades a committed rewrite
    // against, and what `nextChannelVersion` derived the base from.
    const targets = [{ rel: '.', dir: root, specEdits: [] }, ...edits];
    let versionsWritten = 0;
    let specsWritten = 0;
    let headsWritten = 0;
    for (const target of targets) {
        const path = join(target.dir, 'package.json');
        const source = readFileSync(path, 'utf8');
        const manifest = JSON.parse(source);
        if (!pinsOnly) {
            manifest.version = version;
            versionsWritten += 1;
        }
        if (sourceSha && !pinsOnly) {
            manifest.gitHead = sourceSha;
            headsWritten += 1;
        }
        for (const edit of target.specEdits) {
            manifest[edit.block][edit.name] = 'workspace:*';
            specsWritten += 1;
        }
        writeFileSync(path, `${JSON.stringify(manifest, null, indentOf(source))}\n`);
    }
    return { versionsWritten, specsWritten, headsWritten };
}

const root = process.cwd();
const rootManifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const build = flagValue('--build', process.env.GITHUB_RUN_NUMBER ?? '0');
const version = pinsOnly ? rootManifest.version : nextChannelVersion(rootManifest.version, build);
const sourceSha = pinsOnly ? undefined : sourceShaArg();

const report = { base: rootManifest.version, version, build: String(build) };
if (sourceSha) report.sourceSha = sourceSha;

if (dedicatedOnly) {
    if (!sourceSha) {
        fail('--dedicated-only needs `--source-sha <sha>` or $GITHUB_SHA, for the same reason --write does.');
    }
    const first = dedicatedPlan(root, version, rootManifest.version);
    if (first.failures.length > 0) {
        process.stderr.write(`next-channel-version: ${first.failures.length} finding(s) in the dedicated packages.\n`);
        for (const f of first.failures) process.stderr.write(`  - ${f}\n`);
        process.exit(1);
    }
    if (first.pkgs.length === 0) fail('found no dedicated package — a rewrite of nothing must not read as success.');
    report.dedicatedPackages = first.pkgs.length;
    report.dedicatedPins = applyDedicated(version, first.edits, sourceSha);
    const after = dedicatedPlan(root, version, rootManifest.version);
    const stale = after.pkgs.filter((p) => p.manifest.version !== version);
    const left = after.edits.reduce((n, e) => n + e.pins.length, 0);
    if (after.failures.length > 0 || stale.length > 0 || left > 0) {
        fail(`the dedicated rewrite did not land (${stale.length} stale version(s), ${left} unrewritten pin(s)).`);
    }
} else if (has('--check') || write) {
    const { sweep, failures, edits, edgeCount } = plan(root, version);
    if (!pinsOnly) {
        const d = dedicatedPlan(root, version, rootManifest.version);
        failures.push(...d.failures);
        report.dedicatedPackages = d.pkgs.length;
        report.dedicatedPins = d.edits.reduce((n, e) => n + e.pins.length, 0);
    }
    report.packages = sweep.length;
    report.workspaceEdges = edgeCount;
    report.specRewrites = edits.reduce((n, e) => n + e.specEdits.length, 0);
    if (failures.length > 0) {
        process.stderr.write(
            `next-channel-version: the tree cannot be rewritten for the \`next\` channel ` +
                `(${failures.length} finding(s)).\n\n`,
        );
        for (const f of failures) process.stderr.write(`  - ${f}\n`);
        process.stderr.write('\n');
        process.exit(1);
    }

    if (write) {
        // Refused BEFORE the write, not after: the channel's whole skip decision is "was
        // this commit already published", read back from the published `gitHead`, and a
        // `next` on the registry without one answers that with "unknown" forever — so the
        // channel would republish 218 packages every night regardless of changes. Checking
        // after the rewrite would leave a tree the next step could still publish from.
        if (!sourceSha && !pinsOnly) {
            fail(
                'nothing recorded the source commit: `--write` needs `--source-sha <sha>` or $GITHUB_SHA. ' +
                    "The nightly run skips when main's HEAD is already the commit `next` was built from, and it " +
                    'reads that from the published `gitHead`.',
            );
        }
        const written = applyEdits(root, version, edits, sourceSha, pinsOnly);
        // Re-read from disk rather than trusting the writes: the whole point of the
        // closure is a property of the FILES the sweep will pack, and the only way to
        // claim it is to look at them again.
        const after = plan(root, version);
        const wrongVersion = pinsOnly ? [] : after.sweep.filter((p) => p.manifest.version !== version);
        const leftover = after.edits.reduce((n, e) => n + e.specEdits.length, 0);
        if (after.failures.length > 0 || wrongVersion.length > 0 || leftover > 0) {
            fail(
                `the rewrite did not land. ${wrongVersion.length} package(s) still carry another version ` +
                    `(${wrongVersion
                        .slice(0, 5)
                        .map((p) => `${p.name}@${p.manifest.version}`)
                        .join(', ')}), ` +
                    `${leftover} \`workspace:^|~\` spec(s) remain, ${after.failures.length} finding(s) appeared. ` +
                    'Nothing may be published from this checkout.',
            );
        }
        report.versionsWritten = written.versionsWritten;
        report.specsRewritten = written.specsWritten;
        report.headsWritten = written.headsWritten;
    }
}

if (has('--github-output')) {
    const out = process.env.GITHUB_OUTPUT;
    if (!out) fail('--github-output needs $GITHUB_OUTPUT');
    appendFileSync(out, `version=${version}\nbase=${rootManifest.version}\n`);
}

if (json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else if (dedicatedOnly) {
    process.stdout.write(
        `next-channel-version: rewrote ${report.dedicatedPackages} dedicated manifest(s) to ${version} and ` +
            `${report.dedicatedPins} literal pin(s). This checkout must NOT be committed.\n`,
    );
} else if (write && pinsOnly) {
    process.stdout.write(
        `next-channel-version: rewrote ${report.specsRewritten} workspace spec(s) to \`workspace:*\` across ` +
            `${report.packages} published package(s); versions untouched (${version}).\n` +
            'This checkout must NOT be committed — `git checkout -- .` undoes it.\n',
    );
} else if (write) {
    process.stdout.write(
        `next-channel-version: rewrote ${report.versionsWritten} manifest version(s) to ${version} and ` +
            `${report.specsRewritten} workspace spec(s) to \`workspace:*\` across ${report.packages} published ` +
            `package(s).\nThis checkout must NOT be committed — \`git checkout -- .\` undoes it.\n`,
    );
} else if (has('--check')) {
    process.stdout.write(
        `next-channel-version: ${version} — ${report.packages} package(s), ${report.workspaceEdges} ` +
            `workspace edge(s), ${report.specRewrites} to pin exactly; ${report.dedicatedPackages} dedicated ` +
            `package(s), ${report.dedicatedPins} literal pin(s). Rewritable.\n`,
    );
} else {
    process.stdout.write(`${version}\n`);
}
