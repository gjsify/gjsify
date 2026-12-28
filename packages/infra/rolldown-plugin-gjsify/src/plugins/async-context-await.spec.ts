import { describe, expect, it } from '@gjsify/unit';

import { asyncContextAwaitPlugin, rewriteAwaits } from './async-context-await.js';

export default async () => {
    await describe('async-context-await', async () => {
        await it('makes every awaited operand a native promise', async () => {
            expect(rewriteAwaits('await a;')).toBe('await globalThis.Promise.resolve(( a));');
            expect(rewriteAwaits('await(a, b);')).toBe('await globalThis.Promise.resolve(((a, b)));');
            expect(rewriteAwaits('await f(await a) + 1')).toBe(
                'await globalThis.Promise.resolve(( f(await globalThis.Promise.resolve(( a))))) + 1',
            );
        });

        await it('leaves a dynamic import and everything that only looks like an await', async () => {
            expect(rewriteAwaits('await import("x"); o.await; "await a"; for await (const x of y) x;')).toBe(null);
        });

        await it('evaluates to the same values', async () => {
            const source =
                'return [await 1, await (0, 2), await Promise.resolve(await 3), await { then(r) { r(4); } }]';
            const wrapped = `(async () => { ${source} })()`;
            const values = await (0, eval)(rewriteAwaits(wrapped) as string);
            expect(values).toStrictEqual([1, 2, 3, 4]);
        });

        await it('touches only a chunk that carries the polyfill', async () => {
            const render = asyncContextAwaitPlugin().renderChunk as unknown as (
                code: string,
            ) => { code: string } | null;
            expect(render('await a;')).toBe(null);
            expect(render('installAsyncContextHooks();await a;')?.code).toContain('globalThis.Promise.resolve');
        });
    });
};
