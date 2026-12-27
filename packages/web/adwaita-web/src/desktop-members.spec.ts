// What a desktop application's own UI code reads off `gi://` beyond the widgets: enum constants,
// event controllers, `Gtk.SizeGroup`, the launchers, textures, and the objects a `.blp` writes
// inside a widget. Runs in a real browser through the namespace modules.
//
// Reference: gtk gtk/gtkeventcontrollerfocus.c, gtkgesturedrag.c, gtkdroptarget.c, gtksizegroup.c,
// gtktextbuffer.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { describe, expect, it } from '@gjsify/unit';

import * as Adw from './namespace/adw.js';
import * as Gdk from './namespace/gdk.js';
import * as Gtk from './namespace/gtk.js';
import * as GLib from './namespace/glib.js';
import { Point, Rect } from './namespace/graphene.js';
import { buildWithSiblings } from './shared-tree-builder.js';

/** A 1×1 PNG, encoded by the browser. */
function png(): string {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    return canvas.toDataURL('image/png').split(',')[1]!;
}

function mounted<T extends HTMLElement>(element: T): T {
    document.body.append(element);
    return element;
}

function box(width: number, height: number): Gtk.Box {
    const el = mounted(new Gtk.Box());
    el.style.cssText = `position: fixed; left: 0; top: 0; width: ${width}px; height: ${height}px; z-index: 9999`;
    return el;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

export const DesktopMembersTest = async () => {
    await describe('adwaita-web: enum constants are accepted where their nicks are', async () => {
        await it('writes orientation, selection mode and content fit', () => {
            const el = new Gtk.Box();
            el.orientation = Gtk.Orientation.VERTICAL;
            expect(el.getAttribute('orientation')).toBe('vertical');
            const list = new Gtk.ListBox();
            list.selectionMode = Gtk.SelectionMode.NONE;
            expect(list.getAttribute('selection-mode')).toBe('none');
            const picture = new Gtk.Picture();
            picture.contentFit = Gtk.ContentFit.COVER;
            expect(picture.contentFit).toBe('cover');
        });

        await it('styles a dialog response by `Adw.ResponseAppearance`', () => {
            const dialog = new Adw.AlertDialog();
            dialog.add_response('delete', 'Delete');
            dialog.set_response_appearance('delete', Adw.ResponseAppearance.DESTRUCTIVE);
            expect(dialog.get_response_appearance('delete')).toBe('destructive');
        });
    });

    await describe('adwaita-web: event controllers', async () => {
        await it('reports focus entering and leaving, once for a move between children', () => {
            const host = box(100, 40);
            const first = host.appendChild(document.createElement('input'));
            const second = host.appendChild(document.createElement('input'));
            const seen: string[] = [];
            const focus = new Gtk.EventControllerFocus();
            focus.connect('enter', () => seen.push('enter'));
            focus.connect('leave', () => seen.push('leave'));
            host.add_controller(focus);
            first.focus();
            second.focus();
            expect(focus.contains_focus()).toBeTruthy();
            second.blur();
            expect(seen.join()).toBe('enter,leave');
            host.remove();
        });

        await it('reports a pointer drag as begin, then offsets from there', () => {
            const host = box(100, 40);
            const seen: string[] = [];
            const drag = new Gtk.GestureDrag();
            drag.connect('drag-begin', (_drag, x: number, y: number) => seen.push(`begin ${x},${y}`));
            drag.connect('drag-update', (gesture, x: number) => {
                gesture.set_state(Gtk.EventSequenceState.CLAIMED);
                seen.push(`update ${x}`);
            });
            drag.connect('drag-end', (_drag, x: number) => seen.push(`end ${x}`));
            host.add_controller(drag);
            const pointer = (target: EventTarget, type: string, x: number) =>
                target.dispatchEvent(
                    new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: 5 }),
                );
            // A synthetic pointer is not one the element can capture.
            host.setPointerCapture = () => undefined;
            pointer(host, 'pointerdown', 10);
            pointer(window, 'pointermove', 30);
            pointer(window, 'pointerup', 40);
            pointer(window, 'pointermove', 80);
            expect(seen.join('; ')).toBe('begin 10,5; update 20; end 30');
            host.remove();
        });

        await it('takes dropped files as a `Gdk.FileList`', () => {
            const host = box(100, 40);
            const names: string[] = [];
            const target = Gtk.DropTarget.new(Gdk.FileList.$gtype, Gdk.DragAction.COPY);
            target.connect('drop', (_target, value: Gdk.FileList) => {
                for (const file of value.get_files() as { get_basename(): string }[]) names.push(file.get_basename());
                return true;
            });
            host.add_controller(target);
            const data = new DataTransfer();
            data.items.add(new File(['x'], 'invoice.pdf'));
            const drop = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data });
            host.dispatchEvent(drop);
            expect(names.join()).toBe('invoice.pdf');
            expect(drop.defaultPrevented).toBeTruthy();
            host.remove();
        });
    });

    await describe('adwaita-web: geometry', async () => {
        await it('gives every member of a size group the largest width', async () => {
            const narrow = box(40, 10);
            const wide = box(120, 10);
            narrow.style.width = '';
            narrow.style.position = wide.style.position = 'fixed';
            const group = new Gtk.SizeGroup({ mode: Gtk.SizeGroupMode.HORIZONTAL });
            group.add_widget(narrow);
            group.add_widget(wide);
            await nextFrame();
            expect(narrow.offsetWidth).toBe(120);
            expect(group.get_widgets().length).toBe(2);
            narrow.remove();
            wide.remove();
        });

        await it('computes the bounds of a widget in another', () => {
            const outer = box(100, 40);
            const inner = outer.appendChild(new Gtk.Box());
            inner.style.cssText = 'position: absolute; left: 7px; top: 3px; width: 20px; height: 10px';
            const [ok, bounds] = inner.compute_bounds(outer);
            expect(ok).toBeTruthy();
            expect(bounds instanceof Rect).toBeTruthy();
            expect([bounds.get_x(), bounds.get_y(), bounds.get_width(), bounds.get_height()].join()).toBe('7,3,20,10');
            expect(outer.compute_point(outer, new Point())[0]).toBeTruthy();
            outer.remove();
        });
    });

    await describe('adwaita-web: launchers, textures and shortcuts', async () => {
        await it('opens a URI and finishes with true', async () => {
            const opened: string[] = [];
            const open = window.open;
            window.open = ((url: string) => (opened.push(url), null)) as typeof window.open;
            try {
                const launcher = new Gtk.UriLauncher({ uri: 'https://example.org/' });
                const done = await new Promise<boolean>((resolve) =>
                    launcher.launch(null, null, (_source, result) => resolve(launcher.launch_finish(result))),
                );
                expect(done).toBeTruthy();
                expect(opened.join()).toBe('https://example.org/');
            } finally {
                window.open = open;
            }
        });

        await it('draws a `Gdk.Texture` in a picture', async () => {
            const texture = Gdk.Texture.new_from_bytes(new GLib.Bytes(GLib.base64_decode(png())));
            const picture = mounted(new Gtk.Picture());
            picture.set_paintable(texture);
            const image = picture.querySelector('img')!;
            await image.decode();
            expect(image.naturalWidth).toBe(1);
            picture.set_paintable(null);
            expect(picture.querySelector('img')).toBeNull();
            picture.remove();
        });

        await it('builds a shortcuts section in code', () => {
            const dialog = new Adw.ShortcutsDialog();
            const section = Adw.ShortcutsSection.new('General');
            section.add(Adw.ShortcutsItem.new('Quit', '<Control>q'));
            expect(section.items.length).toBe(1);
            dialog.add(section);
            mounted(dialog);
            expect(dialog.sections.length).toBe(1);
            dialog.remove();
        });
    });

    await describe('adwaita-web: signals a template connects', async () => {
        await it('has the row, banner and dialog signals', () => {
            const seen: string[] = [];
            const row = mounted(new Adw.ButtonRow());
            row.connect('activated', () => seen.push('activated'));
            row.click();
            const banner = mounted(new Adw.Banner());
            banner.connect('button-clicked', () => seen.push('button-clicked'));
            banner.dispatchEvent(new CustomEvent('button-clicked'));
            for (const [element, signal] of [
                [new Adw.ComboRow(), 'notify::selected'],
                [new Adw.EntryRow(), 'changed'],
                [new Adw.PasswordEntryRow(), 'apply'],
                [new Adw.Dialog(), 'closed'],
            ] as const) {
                element.connect(signal, () => seen.push(signal));
                element.dispatchEvent(new CustomEvent(signal));
            }
            expect(seen.join()).toBe('activated,button-clicked,notify::selected,changed,apply,closed');
            row.remove();
            banner.remove();
        });

        await it('notifies `sensitive`', () => {
            const el = new Gtk.Box();
            const seen: boolean[] = [];
            el.connect('notify::sensitive', () => seen.push(el.sensitive));
            el.set_sensitive(false);
            el.set_sensitive(false);
            el.sensitive = true;
            expect(seen.join()).toBe('false,true');
        });

        await it('notifies `visible`', () => {
            const el = new Gtk.Box();
            const seen: boolean[] = [];
            el.connect('notify::visible', () => seen.push(el.visible));
            el.set_visible(false);
            el.set_visible(false);
            el.visible = true;
            expect(seen.join()).toBe('false,true');
        });
    });

    await describe('adwaita-web: objects a .blp writes inside a widget', async () => {
        await it('gives the text view its buffer and its focus controller', () => {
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
                        { tag: 'GtkEventControllerFocus', signals: [{ name: 'enter', handler: 'e' }] },
                    ],
                },
                { scope: { c: () => seen.push('changed'), e: () => seen.push('enter') } },
            );
            const view = mounted(built.root) as Gtk.TextView;
            const buffer = built.objects.get('body') as unknown as Gtk.TextBuffer;
            expect(view.buffer).toBe(buffer);
            buffer.set_text('one', -1);
            buffer.insert_at_cursor(' two', -1);
            expect(view.textarea.value).toBe('one two');
            expect(buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), false)).toBe('one two');
            view.textarea.focus();
            expect(seen.join()).toBe('changed,changed,enter');
            view.remove();
        });

        await it('puts a drag on the widget it is written in', () => {
            const seen: string[] = [];
            const built = buildWithSiblings(
                {
                    tag: 'GtkBox',
                    children: [{ tag: 'GtkGestureDrag', signals: [{ name: 'drag-begin', handler: 'begin' }] }],
                },
                { scope: { begin: (_drag: unknown, x: number, y: number) => seen.push(`${x},${y}`) } },
            );
            const root = mounted(built.root);
            root.setPointerCapture = () => undefined;
            root.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 5 }));
            const at = root.getBoundingClientRect();
            expect(seen.join()).toBe(`${10 - at.x},${5 - at.y}`);
            root.remove();
        });
    });
};
