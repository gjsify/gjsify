// SPDX-License-Identifier: MIT
// Liveness of ANOTHER process, for the install lock's dead-owner check. The CLI's
// `process-table.ts` answers the other half (descendants) and carries the incident:
// on macOS under GJS the signal-0 probe once returned `true` for every pid, so a
// crashed install's lock was stolen only after the 35-min budget.

import { existsSync } from 'node:fs';

/**
 * Is `pid` a live process on this machine?
 *
 * `/proc/<pid>` where procfs exists (one stat, no subprocess, identical under
 * Node and GJS); elsewhere Node's signal-0 probe — `ESRCH` dead, `EPERM`
 * alive-but-foreign. Any OTHER outcome counts as ALIVE: callers use this to
 * decide whether something may be taken away from its owner, and "cannot tell"
 * must never read as "gone".
 */
export function isPidAlive(pid: number): boolean {
    // `existsSync` never throws by contract: Node returns false on any error, and
    // the GJS shim is a typeof guard + Gio `query_exists`.
    if (existsSync('/proc/self')) return existsSync(`/proc/${pid}`);
    try {
        process.kill(pid, 0);
        return true;
    } catch (err) {
        return (err as NodeJS.ErrnoException).code !== 'ESRCH';
    }
}
