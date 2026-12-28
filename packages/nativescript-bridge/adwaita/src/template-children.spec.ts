// What a `.blp` of a desktop application puts into these widgets and listens to: each case failed in
// a real application's templates before. On the TREES entry for the reason `grid-layout.spec.ts` gives.

import { describe, expect, it } from '@gjsify/unit';

import { build, buildWithSiblings } from './builder/index.js';
import * as Adw from './namespace/adw.js';
import * as GObject from './namespace/gobject.js';
import * as Gtk from './namespace/gtk.js';
import { personAnswers } from './testing/ns-core.mjs';

const label = (id: string) => ({ tag: 'GtkLabel', id, props: { label: id } });
const fire = (view: object, eventName: string): void =>
    (view as { notify(data: object): void }).notify({ eventName, object: view });

export const TemplateChildrenTest = async () => {
    await describe('children a .blp places by property', async () => {
        await it('gives a list box row its child', () => {
            const row = build({
                tag: 'GtkListBoxRow',
                children: [{ ...label('a'), slot: 'child' }],
            }) as unknown as Gtk.ListBoxRow;
            expect((row.child as unknown as Gtk.Label).label).toBe('a');
        });

        await it('takes both spellings of a center box place', () => {
            const box = build({
                tag: 'GtkCenterBox',
                children: [
                    { ...label('a'), slot: 'start-widget' },
                    { ...label('b'), slot: 'center' },
                    { ...label('c'), slot: 'end-widget' },
                ],
            }) as unknown as Gtk.CenterBox;
            const names = [box.startWidget, box.centerWidget, box.endWidget].map((view) => (view as Gtk.Label).label);
            expect(names.join()).toBe('a,b,c');
        });

        await it('holds the child of a viewport written into a scrolled window', () => {
            const { objects } = buildWithSiblings({
                tag: 'GtkScrolledWindow',
                children: [
                    {
                        tag: 'GtkViewport',
                        id: 'viewport',
                        slot: 'child',
                        props: { 'vscroll-policy': 'natural' },
                        children: [{ ...label('page'), slot: 'child' }],
                    },
                ],
            });
            const viewport = objects.get('viewport') as unknown as Gtk.Viewport;
            expect(viewport.vscrollPolicy).toBe('natural');
            expect(viewport.child).toBe(objects.get('page') as never);
            expect(viewport.content).toBe(objects.get('page') as never);
        });
    });

    await describe('a child whose style classes change after it was placed', async () => {
        await it('keeps the spacing of its place in the row until it leaves', () => {
            const row = new Adw.ActionRow({ title: 'Row' });
            const label = new Gtk.Label({ label: 'due' });
            row.add_suffix(label);
            label.add_css_class('error');
            expect(label.className).toBe('error adw-row-suffix');
            expect(label.get_css_classes().join()).toBe('error');
            row.remove(label);
            label.remove_css_class('error');
            expect(label.className).toBe('');
        });
    });

    await describe('the way up from a widget', async () => {
        await it('finds the nearest ancestor of a type, or the widget itself', () => {
            const box = new Gtk.Box();
            const button = new Gtk.Button();
            box.append(button);
            expect(button.get_ancestor(Gtk.Box.$gtype)).toBe(box as never);
            expect(button.get_ancestor(Gtk.Button.$gtype)).toBe(button as never);
            expect(button.get_ancestor(Gtk.Popover.$gtype)).toBeNull();
        });
    });

    await describe('signals a .blp binds', async () => {
        await it('hears a banner, a dialog, a list and a spin row', () => {
            const seen: string[] = [];
            const on = (name: string, handler: string) => [{ name, handler }];
            const { objects } = buildWithSiblings(
                {
                    tag: 'GtkBox',
                    children: [
                        { tag: 'AdwBanner', id: 'banner', signals: on('button-clicked', 'banner') },
                        {
                            tag: 'GtkListBox',
                            id: 'list',
                            signals: on('row-selected', 'row'),
                            children: [{ tag: 'AdwActionRow', id: 'first' }],
                        },
                        {
                            tag: 'AdwSpinRow',
                            id: 'spin',
                            signals: [{ name: 'notify', detail: 'value', handler: 'value' }],
                        },
                    ],
                },
                {
                    scope: {
                        banner: () => void seen.push('banner'),
                        row: (_list: unknown, row: unknown) =>
                            void seen.push(row === objects.get('first') ? 'row' : '?'),
                        value: (spin: Adw.SpinRow) => void seen.push(`value ${spin.value}`),
                    },
                },
            );
            (objects.get('banner') as unknown as Adw.Banner).emit('button-clicked');
            (objects.get('list') as unknown as Gtk.ListBox).select_row(objects.get('first') as never);
            const spin = objects.get('spin') as unknown as Adw.SpinRow;
            spin.adjustment = new Gtk.Adjustment({ upper: 9, step_increment: 1 } as never) as never;
            fire((spin as unknown as { _plusButton: object })._plusButton, 'tap');
            expect(seen.join()).toBe('banner,row,value 1');
        });

        await it('tells `changed` before `notify::text` when written and after it when typed', () => {
            const row = new Adw.EntryRow();
            const seen: string[] = [];
            row.connect('changed', () => seen.push(`changed ${row.text}`));
            row.connect('notify::text', () => seen.push('notify'));
            row.text = 'a';
            const field = (row as unknown as { _field: { text: string } })._field;
            field.text = 'ab';
            fire(field, 'textChange');
            expect(seen.join()).toBe('changed a,notify,notify,changed ab');
        });
    });

    await describe('an alert dialog with a child of its own', async () => {
        const asked = () => {
            const entry = new Gtk.Entry({ activatesDefault: true });
            const dialog = new Adw.AlertDialog({ heading: 'PIN', defaultResponse: 'ok' });
            dialog.add_response('cancel', 'Cancel');
            dialog.add_response('ok', 'OK');
            dialog.set_response_enabled('ok', false);
            dialog.extraChild = entry as never;
            const seen: string[] = [];
            dialog.connect('response', (_dialog, response: string) => seen.push(response));
            const host = new Adw.Window();
            const page = new Gtk.Box();
            host.content = page as never;
            dialog.present(page);
            return {
                dialog,
                entry,
                seen,
                press: () => fire((entry as unknown as { _field: object })._field, 'returnPress'),
            };
        };

        await it('takes heading, answers and its own properties from a template', () => {
            class Remove extends Adw.AlertDialog {}
            const Template = {
                tag: 'AdwAlertDialog',
                props: { heading: 'Remove', 'close-response': 'keep' },
                extensions: {
                    responses: [
                        { id: 'keep', label: 'Keep' },
                        { id: 'delete', label: 'Delete', appearance: 'destructive' },
                    ],
                },
            };
            GObject.registerClass({ GTypeName: 'GoNsRemoveDialog', Template } as never, Remove);
            const dialog = new Remove();
            expect([dialog.heading, dialog.closeResponse].join()).toBe('Remove,keep');
            expect(dialog.responses.map(({ id, appearance }) => `${id} ${appearance}`).join()).toBe(
                'keep default,delete destructive',
            );
        });

        await it('offers a response no longer once it is removed', () => {
            const dialog = new Adw.AlertDialog({ heading: 'Remove' });
            dialog.add_response('keep', 'Keep');
            dialog.add_response('delete', 'Delete');
            dialog.remove_response('keep');
            dialog.remove_response('unknown');
            expect(dialog.responses.map(({ id }) => id).join()).toBe('delete');
        });

        await it('answers Return with the default response, once that is enabled', async () => {
            const { dialog, seen, press } = asked();
            press();
            await Promise.resolve();
            expect(seen.length).toBe(0);
            dialog.set_response_enabled('ok', true);
            press();
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect(seen.join()).toBe('ok');
        });
    });

    await describe('an alert dialog of the platform', async () => {
        /** What `response` hands over when the person does `answer`. */
        const answered = async (
            dialog: Adw.AlertDialog,
            answer: Parameters<typeof personAnswers>[0],
        ): Promise<string> => {
            personAnswers(answer);
            const response = new Promise<string>((resolve) =>
                dialog.connect('response', (_dialog, chosen: string) => resolve(chosen)),
            );
            dialog.present(null);
            return response;
        };
        const remove = (): Adw.AlertDialog => {
            const dialog = new Adw.AlertDialog({ heading: 'Remove?' });
            dialog.add_response('cancel', 'Cancel');
            dialog.add_response('remove', 'Remove');
            dialog.set_default_response('cancel');
            dialog.set_close_response('cancel');
            return dialog;
        };

        await it('takes no action when it is dismissed, also with Cancel as the default', async () => {
            expect(await answered(remove(), 'dismiss')).toBe('cancel');
            expect(await answered(remove(), { press: 'Cancel' })).toBe('cancel');
            expect(await answered(remove(), { press: 'Remove' })).toBe('remove');
        });

        await it('answers `close` when it is dismissed and has no response for that', async () => {
            const dialog = new Adw.AlertDialog({ heading: 'Which?' });
            dialog.addResponses('a', 'A', 'b', 'B', 'c', 'C');
            expect(await answered(dialog, 'dismiss')).toBe('close');
            const four = remove();
            four.addResponses('keep', 'Keep', 'move', 'Move');
            expect(await answered(four, 'dismiss')).toBe('cancel');
            const again = remove();
            again.addResponses('keep', 'Keep', 'move', 'Move');
            expect(await answered(again, { press: 'Move' })).toBe('move');
        });

        await it('hands the id to a handler on a class registered over it', async () => {
            class Take extends Adw.AlertDialog {}
            const Template = {
                tag: 'AdwAlertDialog',
                props: { heading: 'Take', 'close-response': 'no' },
                extensions: {
                    responses: [
                        { id: 'no', label: 'No' },
                        { id: 'take', label: 'Take it' },
                    ],
                },
            };
            GObject.registerClass({ GTypeName: 'GoNsTakeDialog', Template } as never, Take);
            expect(await answered(new Take(), { press: 'Take it' })).toBe('take');
        });
    });

    await describe('a list registered over Gtk.ListBox', async () => {
        await it('hands the row to a handler of `row-selected`', () => {
            class Rows extends Gtk.ListBox {}
            GObject.registerClass({ GTypeName: 'GoNsRowsList' } as never, Rows);
            const list = new Rows();
            const row = new Adw.ActionRow();
            list.append(row as never);
            const seen: unknown[] = [];
            list.connect('row-selected', (_list: unknown, chosen: unknown) => seen.push(chosen));
            list.select_row(row as never);
            expect(seen.length).toBe(1);
            expect(seen[0] === row).toBeTruthy();
        });
    });
};
