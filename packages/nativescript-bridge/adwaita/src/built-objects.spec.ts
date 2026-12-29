// The objects a `.blp` writes inside a widget: `buffer: Gtk.TextBuffer id {};` and
// `Gtk.EventControllerFocus {}`, built through this port's real tree builder. On the TREES entry for
// the reason `grid-layout.spec.ts` gives.

import { describe, expect, it } from '@gjsify/unit';

import { buildWithSiblings } from './builder/index.js';
import * as Gtk from './namespace/gtk.js';
import type { GtkTextView } from './widgets/gtk-text-view.js';
import { lengthValue } from './widgets/ns-length.js';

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

        await it('puts a key controller and a drag on the widget they are written in', () => {
            const seen: string[] = [];
            const { root } = buildWithSiblings(
                {
                    tag: 'GtkDrawingArea',
                    children: [
                        { tag: 'GtkEventControllerKey', signals: [{ name: 'key-pressed', handler: 'key' }] },
                        {
                            tag: 'GtkGestureDrag',
                            signals: [
                                { name: 'drag-begin', handler: 'begin' },
                                { name: 'drag-update', handler: 'update' },
                            ],
                        },
                    ],
                },
                {
                    scope: {
                        key: () => true,
                        begin: (_drag: unknown, x: number, y: number) => void seen.push(`begin ${x},${y}`),
                        update: (_drag: unknown, x: number, y: number) => void seen.push(`update ${x},${y}`),
                    },
                },
            );
            const touch = (action: string, x: number, y: number): void =>
                (root as unknown as { notify(data: object): void }).notify({
                    eventName: 'touch',
                    object: root,
                    action,
                    getX: () => x,
                    getY: () => y,
                });
            touch('down', 10, 20);
            touch('move', 13, 24);
            expect(seen.join('; ')).toBe('begin 10,20; update 3,4');
        });

        await it('lets one button follow whether another one is sensitive', () => {
            const seen: unknown[] = [];
            const { objects } = buildWithSiblings(
                {
                    tag: 'GtkBox',
                    children: [
                        {
                            tag: 'GtkButton',
                            id: 'first',
                            signals: [{ name: 'notify', detail: 'sensitive', handler: 'changed' }],
                        },
                        {
                            tag: 'GtkButton',
                            id: 'second',
                            bindings: { sensitive: { source: 'first', property: 'sensitive' } },
                        },
                    ],
                },
                { scope: { changed: () => void seen.push('changed') } },
            );
            const first = objects.get('first') as Gtk.Button;
            const second = objects.get('second') as Gtk.Button;
            first.sensitive = false;
            expect(second.sensitive).toBe(false);
            first.sensitive = true;
            expect(second.sensitive).toBe(true);
            expect(seen.length).toBe(2);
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

        await it('counts the margins of a member, so that two in one row come to rest', () => {
            const names = new Gtk.Box();
            names.marginTop = names.marginBottom = 12;
            const months = new Gtk.Box();
            const group = new Gtk.SizeGroup({ mode: Gtk.SizeGroupMode.VERTICAL });
            // The row is as high as its highest child with its margins, and stretches the other one.
            const row = (): number =>
                Math.max((lengthValue(names.minHeight) || 100) + 24, lengthValue(months.minHeight) ?? 0);
            names.getActualSize = () => ({ width: 50, height: row() - 24 });
            months.getActualSize = () => ({ width: 50, height: row() });
            group.add_widget(names);
            group.add_widget(months);
            for (let pass = 0; pass < 3; pass++) {
                for (const member of [names, months]) member.notify({ eventName: 'layoutChanged', object: member });
            }
            expect(row()).toBe(124);
            expect(lengthValue(names.minHeight)).toBe(100);
            expect(lengthValue(months.minHeight)).toBe(124);
        });
    });
};
