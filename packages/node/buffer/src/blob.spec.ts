// Blob and File — original regression tests for the GJS polyfill; Node is the reference.
//
// Regression: `slice()` returned an EMPTY blob, and neither class had its Web IDL class string, so
// `fetch` took a Blob body for an unknown object and sent the text "[object Object]".

import { describe, it, expect } from '@gjsify/unit';
import { Blob, File } from 'node:buffer';

export default async () => {
    await describe('Blob', async () => {
        const blob = new Blob(['añb', new Uint8Array([99, 100]), new Blob(['efg']), new Uint8Array([104]).buffer]);

        await it('has the class string of its kind', async () => {
            expect(Object.prototype.toString.call(blob)).toBe('[object Blob]');
            expect(Object.prototype.toString.call(new File([], 'a.txt'))).toBe('[object File]');
        });

        await it('slices across its parts, by bytes', async () => {
            expect(blob.size).toBe(10);
            expect(await blob.slice().text()).toBe('añbcdefgh');
            expect(await blob.slice(3, 7).text()).toBe('bcde');
            expect(await blob.slice(5).text()).toBe('defgh');
            expect(blob.slice(5).size).toBe(5);
        });

        await it('counts a negative index from the end', async () => {
            expect(await blob.slice(-3).text()).toBe('fgh');
            expect(await blob.slice(-3, -1).text()).toBe('fg');
            expect(await blob.slice(-100, 1).text()).toBe('a');
        });

        await it('is empty for a range that holds nothing', async () => {
            expect(blob.slice(4, 2).size).toBe(0);
            expect(blob.slice(100).size).toBe(0);
        });

        await it('takes the type from the call, not from the source', async () => {
            const typed = new Blob(['abc'], { type: 'text/plain' });
            expect(typed.slice(0, 1).type).toBe('');
            expect(typed.slice(0, 1, 'text/html').type).toBe('text/html');
        });
    });
};
