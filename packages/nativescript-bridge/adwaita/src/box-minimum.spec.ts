import type { View } from '@nativescript/core';
import { describe, expect, it } from '@gjsify/unit';

import { canGiveWay, leastWidth, minimumWidth, type WidthRuler } from './widgets/box-minimum.js';

/** Ten a character, gaps and padding as given: a font that can be checked by hand. */
interface Node {
    text?: string;
    width?: number;
    padding?: number;
    children?: Node[];
    [key: string]: unknown;
}

const label = (text: string, rest: object = {}): Node => ({ text, ellipsize: 'none', textWrap: false, ...rest });
const fixed = (width: number): Node => ({ width });
const box = (children: Node[], rest: object = {}): Node => ({
    children,
    spacing: 0,
    orientation: 'horizontal',
    getChildrenCount: () => children.length,
    getChildAt: (index: number) => children[index],
    ...rest,
});
const bin = (child: Node, padding: number): Node => ({
    padding,
    children: [child],
    getChildrenCount: () => 1,
    getChildAt: () => child,
});

const natural = (node: Node): number => {
    if (typeof node.request === 'number') return node.request;
    if (typeof node.natural === 'number') return node.natural;
    if (node.text !== undefined) return node.text.length * 10;
    if (node.children === undefined) return node.width ?? 0;
    const widths = node.children.filter((child) => child.visibility !== 'collapse').map(natural);
    const inner =
        node.orientation === 'vertical'
            ? Math.max(...widths)
            : widths.reduce((a, b) => a + b, 0) + Number(node.spacing ?? 0) * Math.max(0, widths.length - 1);
    return inner + (node.padding ?? 0);
};
const ruler: WidthRuler = {
    fixed: (view) => (view as unknown as Node).request !== undefined,
    natural: (view) => natural(view as unknown as Node),
    around: (view) => (view as unknown as Node).padding ?? 0,
    text: (_view, text) => text.length * 10,
    length: (dips) => dips,
};
const minimum = (node: Node) => minimumWidth(node as unknown as View, ruler);

export default async () => {
    await describe('the narrowest a view gets', async () => {
        await it('three characters of an ellipsized label, the longest word of a wrapping one', () => {
            expect(minimum(label('Fischer & Weber GbR', { ellipsize: 'middle' }))).toBe(40);
            expect(minimum(label('type the figures', { textWrap: true, wrapMode: 'word' }))).toBe(70);
            expect(minimum(label('OK', { ellipsize: 'end' }))).toBe(20);
        });

        await it('a label that allows neither keeps its width, and so does anything else', () => {
            expect(minimum(label('Invoice'))).toBe(70);
            expect(minimum(fixed(34))).toBe(34);
        });

        await it('a box adds up its children and keeps its gaps', () => {
            const row = box([label('Fischer & Weber GbR', { ellipsize: 'end' }), fixed(16)], { spacing: 6 });
            expect(minimum(row)).toBe(40 + 6 + 16);
        });

        await it('a vertical one takes the widest, and a button keeps its padding', () => {
            const column = box([label('a long caption here', { textWrap: true, wrapMode: 'word' }), fixed(30)], {
                orientation: 'vertical',
            });
            expect(minimum(column)).toBe(70);
            expect(minimum(bin(column, 20))).toBe(90);
        });

        await it('a wrap box goes down to its widest child, and a template label breaks inside a word', () => {
            const cluster = box([fixed(60), fixed(40)], { lineSpacing: 6 });
            expect(minimum(cluster)).toBe(60);
            expect(minimum({ text: 'Gasthof Strandperle', textWrap: true })).toBe(10);
        });

        await it('a flow box goes down to its least number of children in a line', () => {
            const buttons = [fixed(60), fixed(40), fixed(50)];
            const flow = (rest: object) =>
                box(buttons, { orientation: undefined, maxChildrenPerLine: 3, minChildrenPerLine: 0, ...rest });
            expect(minimum(flow({}))).toBe(60);
            expect(minimum(flow({ minChildrenPerLine: 2 }))).toBe(120);
            expect(minimum(flow({ minChildrenPerLine: 3 }))).toBe(150);
            const card = box([flow({}), label('a caption', { textWrap: true, wrapMode: 'word' })], {
                orientation: 'vertical',
            });
            expect(minimum(card)).toBe(70);
        });

        await it('a grid adds up its columns, each as wide as its widest child', () => {
            const title = label('a long title', { textWrap: true, wrapMode: 'word', col: 1 });
            const grid = (children: Node[], width: number) =>
                box(children, { orientation: undefined, getColumns: () => [], request: undefined, natural: width });
            const row = grid([{ width: 20, col: 0 }, title, { width: 30, col: 2 }], 180);
            expect(minimum(row)).toBe(180 - 120 + 50);
            // A list: one column, a row above the other.
            const other = grid([label('two words', { textWrap: true, wrapMode: 'word' }), { width: 10, col: 1 }], 100);
            expect(minimum(grid([row, other], 180))).toBe(110);
            // One that lies over two columns: as wide as it wants to be.
            expect(minimum(grid([title, { width: 20, col: 0, colSpan: 2 }], 140))).toBe(140);
        });

        await it('a view with a width of its own keeps it, whatever is in it', () => {
            const avatar = box([label('DG', { ellipsize: 'end' })], { request: 32 });
            expect(minimum(avatar)).toBe(32);
            expect(canGiveWay(avatar as unknown as View, ruler)).toBe(false);
        });

        await it('what scrolls sideways goes down to nothing, what scrolls down keeps its width', () => {
            const scroller = (orientation: string): Node => ({ scrollableWidth: 0, orientation, width: 800 });
            const names = label('Total operating costs', { ellipsize: 'end' });
            const table = box([names, bin(scroller('horizontal'), 0)], { spacing: 6 });
            expect(minimum(table)).toBe(40 + 6);
            expect(canGiveWay(scroller('horizontal') as unknown as View, ruler)).toBe(true);
            expect(minimum(scroller('vertical'))).toBe(800);
        });

        await it('says beforehand whether anything gives way', () => {
            const can = (node: Node) => canGiveWay(node as unknown as View, ruler);
            expect(can(box([fixed(10), label('x', { ellipsize: 'end' })]))).toBe(true);
            expect(can(box([fixed(10), label('x')]))).toBe(false);
            expect(can(box([label('x', { ellipsize: 'end', visibility: 'collapse' })]))).toBe(false);
        });
    });
    await describe('the least width of a page, past which it scrolls sideways', async () => {
        const least = (node: Node) => leastWidth(node as unknown as View, ruler);
        const grid = (children: Node[], rest: object = {}) => box(children, { orientation: undefined, ...rest });
        const wrapping = label('a long line that wraps', { textWrap: true, wrapMode: 'word' });

        await it('a page of wrapping text needs its longest word and the padding around it', () => {
            expect(least(bin(box([wrapping, fixed(30)], { orientation: 'vertical' }), 24))).toBe(50 + 24);
        });

        await it('a line adds up its children and its gaps', () => {
            expect(least(box([fixed(60), wrapping, fixed(40)], { spacing: 6 }))).toBe(60 + 50 + 40 + 12);
        });

        await it('a container it cannot read counts as its widest child, not as its natural width', () => {
            const row = grid([fixed(30), wrapping, fixed(60)], { padding: 24 });
            expect(minimum(row)).toBe(natural(row));
            expect(least(row)).toBe(60 + 24);
        });

        await it('text that does not wrap keeps its width, in a label and in a text view', () => {
            expect(least(label('const answer = 42;'))).toBe(180);
            expect(least({ wrapMode: 'none', width: 900 })).toBe(900);
            expect(least({ wrapMode: 'word', width: 900 })).toBe(0);
        });

        await it('a request counts in full, an entry, a picture and a sideways scroller not at all', () => {
            expect(least(grid([], { request: 700 }))).toBe(700);
            expect(least({ hint: '', text: 'typed so far', width: 120 })).toBe(0);
            expect(least({ loadMode: 'sync', width: 2000 })).toBe(0);
            expect(least({ scrollableWidth: 0, orientation: 'horizontal', content: fixed(900) })).toBe(0);
            expect(least({ scrollableWidth: 0, orientation: 'vertical', content: fixed(90) })).toBe(90);
        });
    });
};
