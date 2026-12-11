// SPDX-License-Identifier: MIT
// `foreach --keep-going` scheduler (#2813): a failure poisons its dependents, not the run.

import { describe, expect, it } from '@gjsify/unit';
import type { Workspace } from '@gjsify/workspace';
import { keepGoingSummary, runKeepGoing } from './foreach-keep-going.js';

const ws = (name: string): Workspace => ({ name }) as Workspace;
const graph = (deps: Record<string, string[]>) => new Map(Object.entries(deps).map(([n, d]) => [n, new Set(d)]));

async function drive(names: string[], deps: Record<string, string[]>, failing: string[], concurrency = 1) {
    const ran: string[] = [];
    const result = await runKeepGoing({
        workspaces: names.map(ws),
        edges: graph(deps),
        concurrency,
        run: async (w) => {
            ran.push(w.name);
            if (failing.includes(w.name)) throw new Error(`${w.name} boom`);
        },
    });
    return { ran, result };
}

export default async () => {
    await describe('runKeepGoing', async () => {
        await it('runs the rest after a failure', async () => {
            const { ran, result } = await drive(['a', 'b', 'c'], {}, ['a']);
            expect(ran).toStrictEqual(['a', 'b', 'c']);
            expect(result.failed.map((f) => f.name)).toStrictEqual(['a']);
            expect(result.skipped).toStrictEqual([]);
        });

        await it('skips transitive dependents of a failed workspace and names the root cause', async () => {
            const deps = { b: ['a'], c: ['b'], d: [] };
            const { ran, result } = await drive(['a', 'b', 'c', 'd'], deps, ['a']);
            expect(ran).toStrictEqual(['a', 'd']);
            expect(result.skipped).toStrictEqual([
                { name: 'b', because: 'a' },
                { name: 'c', because: 'a' },
            ]);
        });

        await it('works in parallel too', async () => {
            const { ran, result } = await drive(['a', 'b', 'c', 'd'], { b: ['a'], c: ['b'] }, ['a'], 4);
            expect([...ran].sort()).toStrictEqual(['a', 'd']);
            expect(result.failed.length).toBe(1);
            expect(result.skipped.length).toBe(2);
        });

        await it('summary is one greppable failed line plus the skipped list', async () => {
            const { result } = await drive(['a', 'b'], { b: ['a'] }, ['a']);
            expect(keepGoingSummary(result)).toStrictEqual([
                'gjsify foreach: failed: a',
                'gjsify foreach: skipped (a dependency failed): b (needs a)',
            ]);
        });
    });
};
