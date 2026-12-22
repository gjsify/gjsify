// SPDX-License-Identifier: MIT
// A PREFIX an application owns: npm packages installed into a directory of its choosing,
// with no npm, no project and no `package.json` (ADR 0160).
//
// `gjsify-lock.json` in the prefix is the record of what was asked for, so every call
// resolves the WHOLE prefix. `gjsify install -g` resolves only the packages named, and two
// of them that need different versions of one dependency then overwrite each other's
// hoisted copy.

import * as fs from 'node:fs';
import * as path from 'node:path';

import type { NpmrcConfig } from '@gjsify/npm-registry';
import { parse } from '@gjsify/semver';

import { findPackageBins, linkPackageBins, type LinkedBin } from './bin-links.js';
import {
    installPackagesNative,
    LOCKFILE_NAME,
    parseSpec,
    reachableInstallPaths,
    readLockfileNodes,
    removeDroppedPackages,
    writeLockfile,
    readLockfile,
    type InstalledTopLevel,
    type SkippedScript,
} from './install-backend-native.js';
import { atomicWriteStrict } from './install-cache-fs.js';
import { droppedInstallPaths } from './install-extraneous.js';
import { acquireInstallLock } from './install-lock.js';
import { realPathOf } from './install-path.js';
import type { ProgressReporter } from './install-progress.js';
import { loadNpmrc } from './npmrc-files.js';
import { readPackageJson } from './pkg-json.js';
import { pruneDeadBinLinks } from './prune-prefix.js';

export interface PrefixOptions {
    /** The directory that holds `node_modules/`. Created when missing. */
    prefix: string;
    /** Where to write one launcher per bin. Absent: only `node_modules/.bin/`. */
    binDir?: string;
    /** Cancels the call. The prefix keeps describing what it held before. */
    signal?: AbortSignal;
}

export interface PrefixInstallOptions extends PrefixOptions {
    /** Registry base URL for every package; wins over `npmrc` and every `.npmrc`, their scopes included. */
    registry?: string;
    /** Parsed registry configuration, used INSTEAD of `~/.npmrc` and `<prefix>/.npmrc`. */
    npmrc?: NpmrcConfig;
    progress?: ProgressReporter;
}

export interface PrefixInstallResult {
    /** The packages this call named, with the version each resolved to. */
    installed: InstalledTopLevel[];
    /** Launchers written into `binDir`. */
    bins: LinkedBin[];
    /** Launchers NOT written, because `binDir` holds a file of that name that is not the package's. */
    refusedBins: LinkedBin[];
    /**
     * Packages that declare an install script and ship no native binary for this platform. The
     * script did not run, so such a package may lack a file it downloads or builds that way.
     */
    skippedScripts: SkippedScript[];
}

/**
 * Install or update packages in a prefix: `name`, `name@1.2.3`, `name@^1` or `name@latest`.
 * A tag or range picks the newest match every time; packages the call does not name keep
 * their version. Lifecycle scripts never run.
 */
export function install(specs: readonly string[], opts: PrefixInstallOptions): Promise<PrefixInstallResult> {
    return exclusively(opts, async (prefix) => {
        const wanted = new Map(specs.map((spec) => [parseSpec(spec).name, parseSpec(spec).range]));
        const lockfilePath = path.join(prefix, LOCKFILE_NAME);
        const before = fs.existsSync(lockfilePath) ? fs.readFileSync(lockfilePath, 'utf-8') : null;
        // The others by their RESOLVED version, so installing one never moves another.
        const others = requestedPackages(lockfilePath).filter(({ name }) => !wanted.has(name));

        let resolved: InstalledTopLevel[];
        let skippedScripts: SkippedScript[] = [];
        try {
            resolved = await installPackagesNative({
                prefix,
                specs: [
                    ...others.map(({ name, version }) => `${name}@${version}`),
                    ...[...wanted].map(([name, range]) => `${name}@${range}`),
                ],
                lockfile: true,
                refreshNames: new Set([...wanted].filter(([, range]) => !parse(range)).map(([name]) => name)),
                npmrc: opts.registry
                    ? { ...(opts.npmrc ?? loadNpmrc(prefix)), registry: opts.registry, scopes: {} }
                    : opts.npmrc,
                signal: opts.signal,
                progress: opts.progress,
                onRemoved: () => {},
                onSkippedScripts: (packages) => {
                    skippedScripts = packages;
                },
            });
        } catch (err) {
            // The tree is as it was. The lockfile is written before the platform check and the
            // download, and a package this machine cannot run would stay requested and fail
            // every later install into the prefix.
            if (before === null) fs.rmSync(lockfilePath, { force: true });
            else atomicWriteStrict(lockfilePath, before);
            throw err;
        }
        pruneDeadBinLinks(prefix);

        const names = [...wanted.keys()];
        const refusedBins: LinkedBin[] = [];
        let bins: LinkedBin[] = [];
        if (opts.binDir) {
            // With the packages' own launchers gone, any file still in the way is someone else's.
            removeBins(names, prefix, opts.binDir);
            const isTaken = (file: string) => fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;
            bins = linkPackageBins(names, { prefix, binDir: opts.binDir }, isTaken, (bin) => refusedBins.push(bin));
        }
        return {
            installed: resolved.filter(({ name }) => wanted.has(name)),
            bins,
            refusedBins,
            skippedScripts,
        };
    });
}

/** The version of `name` installed at the top level of `prefix`, or `null`. */
export function installedVersion(name: string, prefix: string): string | null {
    return readPackageJson(path.join(prefix, 'node_modules', name, 'package.json'))?.version ?? null;
}

/**
 * Remove packages that {@link install} put into a prefix, their launchers in `binDir`, and
 * every dependency nothing else in the prefix needs. Offline. Resolves to the names it
 * removed; a name the prefix was never asked for is left out.
 */
export function uninstall(names: readonly string[], opts: PrefixOptions): Promise<string[]> {
    return exclusively(opts, async (prefix) => {
        const lockfilePath = path.join(prefix, LOCKFILE_NAME);
        const requested = requestedPackages(lockfilePath);
        const going = requested.filter(({ name }) => names.includes(name)).map(({ name }) => name);
        if (going.length === 0) return [];

        const staying = requested.filter(({ name }) => !going.includes(name));
        const nodes = readLockfileNodes(lockfilePath) ?? [];
        const reachable = reachableInstallPaths(
            nodes,
            staying.map(({ name }) => name),
        );
        const kept = nodes.filter(({ installPath }) => reachable.has(installPath));

        for (const dir of [opts.binDir, path.join(prefix, 'node_modules', '.bin')]) {
            if (dir) removeBins(going, prefix, dir);
        }
        const dropped = droppedInstallPaths(
            nodes.map(({ installPath }) => installPath),
            kept,
        );
        removeDroppedPackages(prefix, dropped, new Set(), () => {});
        // By their target, now gone: a dependency's links go with it, and no name is guessed.
        pruneDeadBinLinks(prefix);
        writeLockfile(
            lockfilePath,
            staying.map(({ name, version }) => `${name}@${version}`),
            kept,
        );
        return going;
    });
}

/** What the prefix was asked to hold, with the version its lockfile resolved. */
function requestedPackages(lockfilePath: string): InstalledTopLevel[] {
    const lock = readLockfile(lockfilePath);
    if (!lock) return [];
    return lock.requested.flatMap((spec) => {
        const { name } = parseSpec(spec);
        const version = lock.packages[`node_modules/${name}`]?.version;
        return version === undefined ? [] : [{ name, version }];
    });
}

function removeBins(names: readonly string[], prefix: string, binDir: string): void {
    for (const name of names) {
        for (const file of findPackageBins(binDir, path.join(prefix, 'node_modules', name))) fs.rmSync(file);
    }
}

/**
 * The last call per prefix, by its real path as in `acquireInstallLock`. That lock is
 * re-entrant within a process, so it cannot order them.
 */
const queues = new Map<string, Promise<unknown>>();

async function exclusively<T>(opts: PrefixOptions, run: (prefix: string) => Promise<T>): Promise<T> {
    const prefix = path.resolve(opts.prefix);
    // No `await` before the queue is joined, or two calls could change places.
    const key = realPathOf(prefix);
    const locked = async (): Promise<T> => {
        fs.mkdirSync(prefix, { recursive: true });
        const lock = await acquireInstallLock(prefix, { signal: opts.signal });
        try {
            return await run(prefix);
        } finally {
            lock.release();
        }
    };
    const result = (queues.get(key) ?? Promise.resolve()).then(locked);
    const settled = result.then(
        () => {},
        () => {},
    );
    queues.set(key, settled);
    void settled.then(() => {
        if (queues.get(key) === settled) queues.delete(key);
    });
    return result;
}
