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
    /**
     * Clear `dest`, whatever is there, and have {@link rollBack} remove what the caller then
     * writes to it.
     */
    vacate(dest: string): void;
    /** Undo every {@link swapIn} and {@link vacate}. */
    rollBack(): void;
    /** Delete the staging directory, except what {@link rollBack} could not put back. */
    close(): void;
}

/** Staging directories in use by THIS process, whose nested installs share one lock. */
const live = new Set<string>();

/** Directories with the only copy of something. They stay until an install succeeds. */
const KEPT = 'kept-';

export function openStaging(prefix: string): Staging {
    const root = path.join(prefix, STAGING_ROOT);
    // A cloned repository can ship a link here, and the sweep would empty what it points to.
    if (fs.lstatSync(root, { throwIfNoEntry: false })?.isDirectory() === false) fs.unlinkSync(root);
    fs.mkdirSync(root, { recursive: true });
    const sweep = (isStale: (name: string) => boolean): void => {
        if (isLockingDisabled()) return;
        for (const name of fs.readdirSync(root)) {
            const stale = path.join(root, name);
            if (!live.has(stale) && isStale(name)) rmWithRetry(stale);
        }
    };
    sweep((name) => !name.startsWith(KEPT));
    const dir = fs.mkdtempSync(path.join(root, 's-'));
    live.add(dir);

    let slots = 0;
    const slot = (): string => path.join(dir, String(++slots));
    const changes: { dest: string; replaced?: string }[] = [];
    let isRolledBack = false;
    let isKept = false;

    const vacate = (dest: string): void => {
        if (!fs.lstatSync(dest, { throwIfNoEntry: false })) {
            changes.push({ dest });
            return;
        }
        const replaced = slot();
        move(dest, replaced, () => changes.push({ dest, replaced }));
    };

    /** Rename `dir`, so that the next install does not sweep it. */
    const keep = (): string => {
        const kept = path.join(root, KEPT + path.basename(dir));
        try {
            fs.renameSync(dir, kept);
            return kept;
        } catch {
            return dir;
        }
    };

    return {
        slot,
        vacate,
        swapIn(packages) {
            for (const { staged, dest } of packages) {
                fs.mkdirSync(path.dirname(dest), { recursive: true });
                vacate(dest);
                move(staged, dest);
            }
        },
        rollBack() {
            isRolledBack = true;
            const lost: { dest: string; replaced: string; reason: string }[] = [];
            for (const { dest, replaced } of changes.splice(0).reverse()) {
                try {
                    rmWithRetry(dest);
                    if (replaced) move(replaced, dest);
                } catch (err) {
                    // Only a warning: the error that caused the rollback is the one to report.
                    const reason = (err as Error).message;
                    if (replaced) lost.push({ dest, replaced, reason });
                    else console.warn(`gjsify install: could not remove ${dest}: ${reason}`);
                }
            }
            if (lost.length === 0) return;
            isKept = true;
            const kept = keep();
            for (const { dest, replaced, reason } of lost) {
                const backup = path.join(kept, path.basename(replaced));
                console.warn(`gjsify install: could not restore ${dest}, its backup is ${backup}: ${reason}`);
            }
        },
        close() {
            live.delete(dir);
            if (isKept) return;
            try {
                rmWithRetry(dir);
                if (!isRolledBack) sweep(() => true);
                fs.rmdirSync(root);
            } catch {
                // A file still open on Windows, or another staging directory beside this
                // one. The next install sweeps what is left.
            }
        },
    };
}

/**
 * Rename, or copy where the two are on different filesystems, as in a Docker layer.
 * `onMoved` runs when `to` is complete and before a copied `from` is deleted: a delete that
 * fails half way has to find the copy on record.
 */
function move(from: string, to: string, onMoved?: () => void): void {
    try {
        fs.renameSync(from, to);
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
        fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true });
        onMoved?.();
        rmWithRetry(from);
        return;
    }
    onMoved?.();
}
