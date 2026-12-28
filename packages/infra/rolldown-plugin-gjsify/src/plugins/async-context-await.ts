// `await X` → `await globalThis.Promise.resolve((X))`, in a chunk that has `AsyncLocalStorage`.
//
// The polyfill carries the store across `await` through the one step of it a program can observe:
// the read of `promise.constructor` (`@gjsify/utils`' `async-context.ts`). `await 5` and `await
// thenable` have no such read, so the store would be gone behind them. `Promise.resolve` turns
// both into a native promise and returns a native promise as it is, so no tick is added.
//
// On the CHUNK, because only there it is known whether the program uses `AsyncLocalStorage`, and
// because the dependencies' awaits have to carry the store as well as the author's.

import type { Plugin } from 'rolldown';

import { walkModuleAst } from '../utils/module-ast.js';

/** In a chunk exactly when `AsyncLocalStorage` survived tree-shaking. Runs before minification. */
const POLYFILL_MARKER = 'installAsyncContextHooks';
const AWAIT = 'await';

export const ASYNC_CONTEXT_AWAIT_PLUGIN = 'gjsify-async-context-await';

/** `code` with every awaited operand made a native promise, or null when there is none. */
export function rewriteAwaits(code: string): string | null {
    const inserts: { at: number; text: string }[] = [];
    walkModuleAst(code, (node) => {
        if (node.type !== 'AwaitExpression') return;
        // Already a native promise, and readers of the bundle look for a literal `await import(…)`.
        if ((node.argument as { type?: string }).type === 'ImportExpression') return;
        // From the keyword on, not from the operand: its own parentheses are outside its range.
        inserts.push({ at: (node.start as number) + AWAIT.length, text: ' globalThis.Promise.resolve((' });
        inserts.push({ at: node.end as number, text: '))' });
    });
    if (inserts.length === 0) return null;
    let out = '';
    let from = 0;
    for (const { at, text } of inserts.sort((a, b) => a.at - b.at)) {
        out += code.slice(from, at) + text;
        from = at;
    }
    return out + code.slice(from);
}

/** Composed by the targets that route `node:async_hooks` to the polyfill: gjs, browser, nativescript. */
export function asyncContextAwaitPlugin(): Plugin {
    return {
        name: ASYNC_CONTEXT_AWAIT_PLUGIN,
        renderChunk(code) {
            if (!code.includes(POLYFILL_MARKER)) return null;
            const out = rewriteAwaits(code);
            return out === null ? null : { code: out, map: null };
        },
    };
}
