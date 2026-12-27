// SPDX-License-Identifier: MIT
// Where `--app browser` sends the GJS built-in `gettext`.
//
// The renderer's package answers it, so the substitution belongs to `--gi-renderer`. In the
// curated table it reached every browser build, and one whose project does not depend on
// `@gjsify/adwaita-web` failed on an import that used to pass.

import { describe, expect, it } from '@gjsify/unit';

import { setupForBrowser } from './browser.js';

type Resolve = (
    this: { resolve(target: string): Promise<{ id: string }> },
    id: string,
) => Promise<{ id: string } | null>;

/** The specifier the alias layer asks for in place of `id`, or null when it leaves `id` alone. */
async function aliasOf(id: string, pluginOptions: object): Promise<string | null> {
    const { plugins } = await setupForBrowser({ output: { file: 'dist/out.js' }, pluginOptions });
    const alias = (plugins.flat() as { name?: string; resolveId?: { handler: Resolve } }[]).find(
        (plugin) => plugin?.name === 'gjsify-alias',
    );
    const context = { resolve: async (target: string) => ({ id: target }) };
    return (await alias!.resolveId!.handler.call(context, id))?.id ?? null;
}

export default async () => {
    await describe('setupForBrowser gettext', async () => {
        await it('leaves it alone without a renderer', async () => {
            expect(await aliasOf('gettext', {})).toBeNull();
            expect(await aliasOf('node:gettext', {})).toBeNull();
        });

        await it('sends it to the renderer under --gi-renderer', async () => {
            expect(await aliasOf('gettext', { giRenderer: true })).toBe('@gjsify/adwaita-web/gettext');
        });

        await it('lets the project name another module', async () => {
            const own = { giRenderer: true, aliases: { gettext: './own-gettext.js' } };
            expect(await aliasOf('gettext', own)).toBe('./own-gettext.js');
        });
    });
};
