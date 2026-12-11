// The scheduler behind `gjsify foreach --keep-going`.
//
// WHY IT EXISTS (#2813). The release sweep is `gjsify foreach --topological --exec --
// gjsify publish`, and every other foreach driver stops at the FIRST failing workspace.
// One package failing its own guard (`@gjsify/priel-native-linux-arm64`, empty prebuilds)
// therefore left ~226 of 284 packages unpublished although nothing about them was wrong.
//
// The rule is the one a build graph has always had: a failure poisons what NEEDS it, not
// the rest. So a failed workspace skips its transitive dependents (running them would
// publish a package whose pinned dependency is not on the registry) and everything
// independent of it still runs.
//
// One driver for sequential and parallel, topological or not: sequential is concurrency 1,
// non-topological is an empty edge map. Four drivers would be four copies of the skip rule.

import type { Workspace } from '@gjsify/workspace';

export interface KeepGoingFailure {
    name: string;
    message: string;
}

export interface KeepGoingSkip {
    name: string;
    /** The workspace that actually failed — the root cause, not the nearest skipped neighbour. */
    because: string;
}

export interface KeepGoingResult {
    failed: KeepGoingFailure[];
    skipped: KeepGoingSkip[];
}

export interface KeepGoingOptions {
    /** In the order they should START (topological order when the caller asked for it). */
    workspaces: readonly Workspace[];
    /** name → names it depends on. Empty = no ordering constraint. */
    edges: ReadonlyMap<string, ReadonlySet<string>>;
    concurrency: number;
    run: (ws: Workspace) => Promise<void>;
    /** Names a previous phase already failed or skipped, mapped to their root cause. */
    blocked?: ReadonlyMap<string, string>;
}

export function runKeepGoing(opts: KeepGoingOptions): Promise<KeepGoingResult> {
    const { edges, run } = opts;
    const concurrency = Math.max(1, opts.concurrency);
    const pending = [...opts.workspaces];
    const pendingNames = new Set(pending.map((w) => w.name));
    // root cause per failed/skipped name; a failed workspace is its own root cause.
    const rootCause = new Map(opts.blocked ?? []);
    const result: KeepGoingResult = { failed: [], skipped: [] };
    const running = new Set<string>();

    const depsOf = (name: string): string[] => [...(edges.get(name) ?? [])];
    const blockedBy = (name: string): string | undefined => {
        for (const d of depsOf(name)) {
            const root = rootCause.get(d);
            if (root !== undefined) return root;
        }
        return undefined;
    };
    const ready = (name: string): boolean => depsOf(name).every((d) => !pendingNames.has(d) && !running.has(d));

    return new Promise<KeepGoingResult>((resolve) => {
        const pump = (): void => {
            // Skipping can unblock nothing but can poison further dependents, so settle it
            // to a fixpoint before choosing what to start.
            for (let again = true; again;) {
                again = false;
                for (let i = 0; i < pending.length; i++) {
                    const ws = pending[i]!;
                    const because = blockedBy(ws.name);
                    if (because === undefined) continue;
                    pending.splice(i--, 1);
                    pendingNames.delete(ws.name);
                    rootCause.set(ws.name, because);
                    result.skipped.push({ name: ws.name, because });
                    again = true;
                }
            }
            while (running.size < concurrency) {
                const i = pending.findIndex((ws) => ready(ws.name));
                if (i === -1) break;
                const ws = pending.splice(i, 1)[0]!;
                pendingNames.delete(ws.name);
                running.add(ws.name);
                run(ws)
                    .catch((e: unknown) => {
                        rootCause.set(ws.name, ws.name);
                        result.failed.push({ name: ws.name, message: e instanceof Error ? e.message : String(e) });
                    })
                    .finally(() => {
                        running.delete(ws.name);
                        pump();
                    });
            }
            if (running.size > 0) return;
            for (const ws of pending) {
                rootCause.set(ws.name, ws.name);
                result.failed.push({
                    name: ws.name,
                    message: `unsatisfiable dependencies (cycle?) among the selected workspaces`,
                });
            }
            pending.length = 0;
            resolve(result);
        };
        pump();
    });
}

/** The two greppable summary lines; empty when nothing went wrong. */
export function keepGoingSummary(result: KeepGoingResult): string[] {
    const lines: string[] = [];
    if (result.failed.length > 0) {
        lines.push(`gjsify foreach: failed: ${result.failed.map((f) => f.name).join(' ')}`);
    }
    if (result.skipped.length > 0) {
        lines.push(
            `gjsify foreach: skipped (a dependency failed): ${result.skipped
                .map((s) => `${s.name} (needs ${s.because})`)
                .join(', ')}`,
        );
    }
    return lines;
}
