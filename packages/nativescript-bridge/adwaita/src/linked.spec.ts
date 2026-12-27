import type { View } from '@nativescript/core';
import { describe, expect, it } from '@gjsify/unit';

import { linkChildren, unlinkChild } from './widgets/linked.js';

/** The three members `linkChildren` touches. */
class Child {
    readonly pseudo = new Set<string>();
    constructor(public visibility: 'visible' | 'collapse' = 'visible') {}
    addPseudoClass(name: string): void {
        this.pseudo.add(name);
    }
    deletePseudoClass(name: string): void {
        this.pseudo.delete(name);
    }
}

const sides = (children: readonly Child[]) => children.map((child) => [...child.pseudo].sort().join('+')).join(' | ');
const views = (children: readonly Child[]) => children as unknown as readonly View[];

export default async () => {
    await describe('linked children', async () => {
        await it('join at every edge between two of them', () => {
            const row = [new Child(), new Child(), new Child()];
            linkChildren(views(row), 'horizontal', true);
            expect(sides(row)).toBe('linked-right | linked-left+linked-right | linked-left');
        });

        await it('join top to bottom in a vertical box, and forget the other axis', () => {
            const box = [new Child(), new Child()];
            linkChildren(views(box), 'horizontal', true);
            linkChildren(views(box), 'vertical', true);
            expect(sides(box)).toBe('linked-bottom | linked-top');
        });

        await it('pass over a child that is not visible', () => {
            const row = [new Child('collapse'), new Child(), new Child()];
            linkChildren(views(row), 'horizontal', true);
            expect(sides(row)).toBe(' | linked-right | linked-left');
        });

        await it('are apart again without the class, and once they leave', () => {
            const row = [new Child(), new Child()];
            linkChildren(views(row), 'horizontal', true);
            unlinkChild(views(row)[0]);
            expect(sides(row)).toBe(' | linked-left');
            linkChildren(views(row), 'horizontal', false);
            expect(sides(row)).toBe(' | ');
        });
    });
};
