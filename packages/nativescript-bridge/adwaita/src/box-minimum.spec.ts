import type { View } from '@nativescript/core';
import { describe, expect, it } from '@gjsify/unit';

import { canGiveWay, minimumWidth, type WidthRuler } from './widgets/box-minimum.js';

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

        await it('a view with a width of its own keeps it, whatever is in it', () => {
            const avatar = box([label('DG', { ellipsize: 'end' })], { request: 32 });
            expect(minimum(avatar)).toBe(32);
            expect(canGiveWay(avatar as unknown as View, ruler)).toBe(false);
        });

        await it('says beforehand whether anything gives way', () => {
            const can = (node: Node) => canGiveWay(node as unknown as View, ruler);
            expect(can(box([fixed(10), label('x', { ellipsize: 'end' })]))).toBe(true);
            expect(can(box([fixed(10), label('x')]))).toBe(false);
            expect(can(box([label('x', { ellipsize: 'end', visibility: 'collapse' })]))).toBe(false);
        });
    });
};
