// `Gdk.Texture`, the launchers, the drop side of the event controllers and the numbers of the `Gdk`
// constants. Read from GJS (GTK 4.22).

import { describe, expect, it } from '@gjsify/unit';

import { fileForHandle } from './file-chooser.js';
import { DragAction, EVENT_PROPAGATE, EVENT_STOP, FileList, ModifierType } from './gdk-input.js';
import { GdkTexture, pictureSize } from './gdk-texture.js';
import {
    DropTarget,
    EventControllerFocus,
    EventSequenceState,
    GestureDrag,
    WidgetEventController,
    type HostDragEvent,
} from './gtk-event-controllers.js';
import { createLaunchers } from './gtk-launchers.js';
import { gtypeOf } from './gobject.js';

const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);
const PNG_2X3 = bytes(
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    0,
    0,
    0,
    13,
    73,
    72,
    68,
    82,
    0,
    0,
    0,
    2,
    0,
    0,
    0,
    3,
);
// SOI, an APP0 segment of four bytes, then SOF0 with the height 5 and the width 7.
const JPEG_7X5 = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 11, 8, 0, 5, 0, 7, 1, 1, 0x11, 0);
const GIF_4X6 = bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 4, 0, 6, 0, 0, 0, 0);

const launch = (launcher: {
    launch(p: unknown, c: unknown, cb: (s: unknown, r: unknown) => void): void;
    launch_finish(r: unknown): boolean;
}) =>
    new Promise<boolean>((resolve, reject) => {
        launcher.launch(null, null, (_source, result) => {
            try {
                resolve(launcher.launch_finish(result));
            } catch (error) {
                reject(error as Error);
            }
        });
    });

const failure = async (work: Promise<unknown>): Promise<string> => {
    try {
        await work;
    } catch (error) {
        return (error as Error).message;
    }
    return '';
};

export default async () => {
    await describe('Gdk.Texture', async () => {
        await it('reads the size from the header of a PNG, a JPEG and a GIF', () => {
            expect(pictureSize(PNG_2X3)).toStrictEqual({ width: 2, height: 3 });
            expect(pictureSize(JPEG_7X5)).toStrictEqual({ width: 7, height: 5 });
            expect(pictureSize(GIF_4X6)).toStrictEqual({ width: 4, height: 6 });
        });

        await it('refuses what is no picture, and a header cut short', () => {
            expect(pictureSize(bytes(1, 2, 3))).toBe(null);
            expect(pictureSize(JPEG_7X5.slice(0, 12))).toBe(null);
            expect(() => GdkTexture.new_from_bytes(bytes(1, 2, 3))).toThrow();
        });

        await it('answers the paintable questions', () => {
            const texture = GdkTexture.new_from_bytes(PNG_2X3);
            expect([texture.get_intrinsic_width(), texture.get_intrinsic_height()]).toStrictEqual([2, 3]);
        });
    });

    await describe('Gtk.UriLauncher and Gtk.FileLauncher', async () => {
        const opened: string[] = [];
        const { UriLauncher, FileLauncher } = createLaunchers({
            openUri: (uri) => void opened.push(uri),
            openFile: (path) => void opened.push(`file:${path}`),
        });
        const file = (path?: string) =>
            fileForHandle({
                basename: 'a.pdf',
                uri: 'content://a',
                path,
                read: async () => bytes(),
                openWriter: async () => ({ write: async () => {}, close: async () => {} }),
            });

        await it('hand over the URI, the path, or the URI of a file without one', async () => {
            expect(await launch(new UriLauncher({ uri: 'https://example.org' }))).toBe(true);
            expect(await launch(new FileLauncher({ file: file('/tmp/a.pdf') }))).toBe(true);
            expect(await launch(new FileLauncher({ file: file() }))).toBe(true);
            expect(opened).toStrictEqual(['https://example.org', 'file:/tmp/a.pdf', 'content://a']);
        });

        await it('reject when there is nothing to open, or nobody to open it', async () => {
            expect(await failure(launch(new UriLauncher()))).toBe('No URI to launch');
            const bare = createLaunchers({ openUri: () => {} });
            expect(await failure(launch(new bare.FileLauncher({ file: file('/tmp/a.pdf') })))).toContain('local file');
        });
    });

    await describe('the event controllers', async () => {
        await it('refuse a platform that cannot say the fact, and an unknown signal', () => {
            expect(() => WidgetEventController.attach(new EventControllerFocus(), {}, {})).toThrow();
            expect(() => new GestureDrag().connect('pressed', () => {})).toThrow();
        });

        await it('a drop target is quiet where nothing can be dropped, and answers where it can', () => {
            const target = DropTarget.new(FileList.$gtype, DragAction.COPY);
            WidgetEventController.attach(target, {}, {});
            let drop: ((value: unknown, x: number, y: number) => boolean) | undefined;
            WidgetEventController.attach(
                target,
                { listenDrop: (_widget, handler) => ((drop = handler), () => {}) },
                {},
            );
            expect(drop!('nothing connected', 0, 0)).toBe(false);
            target.connect('drop', () => true);
            expect(drop!('file', 1, 2)).toBe(true);
        });

        await it('a claimed drag keeps the pointer, a denied one hears nothing more', () => {
            for (const [state, claim, heard] of [
                [EventSequenceState.CLAIMED, true, 2],
                [EventSequenceState.DENIED, false, 0],
            ] as const) {
                const drag = new GestureDrag();
                let count = 0;
                drag.connect('drag-begin', () => drag.set_state(state));
                drag.connect('drag-update', () => count++);
                drag.connect('drag-end', () => count++);
                let step: ((event: HostDragEvent) => { claim: boolean }) | undefined;
                WidgetEventController.attach(
                    drag,
                    { listenDrag: (_widget, handler) => ((step = handler), () => {}) },
                    {},
                );
                expect(step!({ phase: 'begin', x: 0, y: 0 }).claim).toBe(claim);
                step!({ phase: 'update', x: 1, y: 1 });
                step!({ phase: 'cancel', x: 0, y: 0 });
                expect(count).toBe(heard);
            }
        });
    });

    await describe('Gdk constants and type tokens', async () => {
        await it('are the numbers GDK has', () => {
            expect([ModifierType.SHIFT_MASK, ModifierType.CONTROL_MASK, ModifierType.META_MASK]).toStrictEqual([
                1, 4, 268_435_456,
            ]);
            expect([DragAction.COPY, DragAction.ASK]).toStrictEqual([1, 8]);
            expect([EVENT_STOP, EVENT_PROPAGATE]).toStrictEqual([true, false]);
        });

        await it('a file list keeps its files, a class one token', () => {
            expect(FileList.new_from_list([1, 2]).get_files()).toStrictEqual([1, 2]);
            expect(gtypeOf(FileList)).toBe(FileList.$gtype);
            expect(FileList.$gtype.name).toBe('GdkFileList');
        });
    });
};
