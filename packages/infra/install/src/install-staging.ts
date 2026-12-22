// The one place an install writes packages before they count. Everything that changed is
// extracted here first and then moved into the tree in one synchronous step that can be
// undone, so an install that fails or is cancelled leaves the tree it found. A tree half
// way between two versions is worse than either: a package runs against a dependency its
// author never saw.
//
// Inside `node_modules/`, because a rename is only atomic within one filesystem. The caller
// holds the install lock, so whatever an earlier process left here is garbage.

import * as fs from 'node:fs';
import * as path from 'node:path';

import { rmWithRetry } from './install-cache-fs.js';
import { isLockingDisabled } from './install-lock.js';

const STAGING_ROOT = path.join('node_modules', '.gjsify-staging');

export interface StagedPackage {
    /** Where the package was extracted, a path from {@link Staging.slot}. */
    staged: string;
    /** Where it belongs. */
    dest: string;
}

export interface Staging {
    /** A path that does not exist yet, on the filesystem of the tree. */
    slot(): string;
    /** Move packages into the tree, parents before their nested packages. */
    swapIn(packages: readonly StagedPackage[]): void;
    /** Take a package out of the tree. */
    moveOut(dest: string): void;
    /** Undo every {@link swapIn} and {@link moveOut}. */
    rollBack(): void;
    /** Delete the staging directory and with it the replaced packages. */
    close(): void;
}

/** Staging directories in use by THIS process, whose nested installs share one lock. */
const live = new Set<string>();

export function openStaging(prefix: string): Staging {
    const root = path.join(prefix, STAGING_ROOT);
    // A cloned repository can ship a link here, and the sweep would empty what it points to.
    if (fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory() === false) fs.unlinkSync(root);
    fs.mkdirSync(root, { recursive: true });
    if (!isLockingDisabled()) {
        for (const name of fs.readdirSync(root)) {
            const stale = path.join(root, name);
            if (!live.has(stale)) rmWithRetry(stale);
        }
    }
    const dir = fs.mkdtempSync(path.join(root, 's-'));
    live.add(dir);

    let slots = 0;
    const slot = (): string => path.join(dir, String(++slots));
    const swapped: { dest: string; replaced?: string }[] = [];

    return {
        slot,
        swapIn(packages) {
            for (const { staged, dest } of packages) {
                fs.mkdirSync(path.dirname(dest), { recursive: true });
                const replaced = fs.lstatSync(dest, { throwIfNoEntry: false }) ? slot() : undefined;
                if (replaced) move(dest, replaced);
                // Recorded between the two moves, where `dest` is already gone.
                swapped.push({ dest, replaced });
                move(staged, dest);
            }
        },
        moveOut(dest) {
            const replaced = slot();
            move(dest, replaced);
            swapped.push({ dest, replaced });
        },
        rollBack() {
            for (const { dest, replaced } of swapped.splice(0).reverse()) {
                try {
                    rmWithRetry(dest);
                    if (replaced) move(replaced, dest);
                } catch (err) {
                    // The error that caused the rollback is the one to report. The next
                    // install puts this package back from the lockfile.
                    console.warn(`gjsify install: could not restore ${dest}: ${(err as Error).message}`);
                }
            }
        },
        close() {
            try {
                rmWithRetry(dir);
                fs.rmdirSync(root);
            } catch {
                // A file still open on Windows, or another staging directory beside this
                // one. The next install sweeps what is left.
            }
            live.delete(dir);
        },
    };
}

/** Rename, or copy where the two are on different filesystems, as in a Docker layer. */
function move(from: string, to: string): void {
    try {
        fs.renameSync(from, to);
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
        fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
        rmWithRetry(from);
    }
}
