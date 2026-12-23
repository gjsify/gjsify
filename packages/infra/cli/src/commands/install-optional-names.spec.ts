// `optionalDependencyNames` applies `@gjsify/install`'s optional-edge rule (its
// `install-optional-edges.spec.ts`) at the ROOT edge, across workspace manifests.

import { describe, it, expect } from '@gjsify/unit';

import { optionalDependencyNames } from './install.js';

export default async () => {
    await describe('optionalDependencyNames (the same rule at the root edge)', async () => {
        await it('treats a name in BOTH blocks of ONE manifest as optional', () => {
            const names = optionalDependencyNames([
                { name: 'p', version: '1', dependencies: { fsevents: '^2' }, optionalDependencies: { fsevents: '^2' } },
            ]);
            expect([...names]).toStrictEqual(['fsevents']);
        });

        await it('lets a REQUIRED edge in ANOTHER manifest win', () => {
            // Two real edges in a workspace: if one member may not miss it, the install
            // may not silently miss it.
            const names = optionalDependencyNames([
                { name: 'a', version: '1', optionalDependencies: { shared: '^1' } },
                { name: 'b', version: '1', dependencies: { shared: '^1' } },
            ]);
            expect([...names]).toStrictEqual([]);
        });

        await it('keeps a devDependency required', () => {
            const names = optionalDependencyNames([
                { name: 'a', version: '1', devDependencies: { tool: '^1' }, optionalDependencies: { extra: '^1' } },
            ]);
            expect([...names]).toStrictEqual(['extra']);
        });
    });
};
