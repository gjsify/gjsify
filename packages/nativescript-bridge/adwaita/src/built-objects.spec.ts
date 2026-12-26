// The objects a `.blp` writes inside a widget: `buffer: Gtk.TextBuffer id {};` and
// `Gtk.EventControllerFocus {}`, built through this port's real tree builder. On the TREES entry for
// the reason `grid-layout.spec.ts` gives.

import { describe, expect, it } from '@gjsify/unit';

import { buildWithSiblings } from './builder/index.js';
import * as Gtk from './namespace/gtk.js';
import type { GtkTextView } from './widgets/gtk-text-view.js';

export const BuiltObjectsTest = async () => {
    await describe('objects a .blp writes inside a widget', async () => {
        await it('gives the text view its buffer, which reads and writes the view', () => {
            const seen: string[] = [];
            const built = buildWithSiblings(
                {
                    tag: 'GtkTextView',
                    id: 'view',
                    children: [
                        {
                            tag: 'GtkTextBuffer',
                            id: 'body',
                            slot: 'buffer',
                            signals: [{ name: 'changed', handler: 'c' }],
                        },
                    ],
                },
                { scope: { c: () => seen.push('changed') } },
            );
            const view = built.root as unknown as GtkTextView;
            const buffer = built.objects.get('body') as unknown as InstanceType<typeof Gtk.TextBuffer>;
            expect(view.buffer).toBe(buffer);
            buffer.set_text('one', -1);
            buffer.insert_at_cursor(' two', -1);
            expect(view.text).toBe('one two');
            view.text = 'typed';
            expect(buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), false)).toBe('typed');
            expect(seen.join()).toBe('changed,changed,changed');
        });

        await it('refuses a signal the focus controller does not have', () => {
            expect(() =>
                buildWithSiblings(
                    {
                        tag: 'GtkBox',
                        children: [{ tag: 'GtkEventControllerFocus', signals: [{ name: 'clicked', handler: 'c' }] }],
                    },
                    { scope: { c: () => undefined } },
                ),
            ).toThrow();
        });
    });

    await describe('Gtk.SizeGroup', async () => {
        await it('takes a constant and reads the nick', () => {
            const group = new Gtk.SizeGroup({ mode: Gtk.SizeGroupMode.BOTH });
            expect(group.get_mode()).toBe('both');
            expect(() => new Gtk.SizeGroup({ mode: 9 })).toThrow();
        });
    });
};
