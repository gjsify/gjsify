import { describe, expect, it } from '@gjsify/unit';

import { MARKED_TREE, SHOUT, TRANSLATED_TREE } from './conformance/translate-tree.js';
import { registerDefaultTranslate } from './default-translate.js';
import { menuAssignments } from './menu-tree.js';
import { translatedTree } from './translate-tree.js';

export default async () => {
    await describe('translatedTree', async () => {
        await it('looks up every marked string and leaves the others', () => {
            expect(translatedTree(MARKED_TREE, SHOUT)).toStrictEqual(TRANSLATED_TREE);
        });

        await it('is the tree itself without a translator, and one copy for one translator', () => {
            expect(translatedTree(MARKED_TREE, undefined)).toBe(MARKED_TREE);
            const once = translatedTree(MARKED_TREE, SHOUT);
            expect(translatedTree(MARKED_TREE, SHOUT)).toBe(once);
            expect(translatedTree(MARKED_TREE, (text) => text)).not.toBe(once);
        });
    });

    await describe('menuAssignments with a translator', async () => {
        const menu = {
            tag: 'GtkMenuButton',
            props: { 'menu-model': 'main' },
        };
        const menus = {
            main: [
                {
                    kind: 'section',
                    items: [
                        { kind: 'item', label: 'quit', translatable: {}, action: 'app.quit' },
                        { kind: 'item', label: 'GTK', action: 'app.gtk' },
                    ],
                },
            ],
        };

        await it('looks up the marked labels, also through the default translator', () => {
            const labels = () => {
                const [section] = menuAssignments(menu, menus)[0]![1];
                return section?.kind === 'section' ? section.items.map(({ label }) => label) : [];
            };
            expect(labels()).toStrictEqual(['quit', 'GTK']);
            registerDefaultTranslate((text) => `<${text}>`);
            try {
                expect(labels()).toStrictEqual(['<quit>', 'GTK']);
            } finally {
                registerDefaultTranslate(undefined);
            }
        });
    });
};
