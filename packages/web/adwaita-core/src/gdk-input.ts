// The `Gdk` constants an event handler reads and answers with, and `Gdk.FileList`. The numbers are
// GDK's, read from GJS.
//
// Reference: gtk gdk/gdkenums.h, gdk/gdkdrag.h, gdk/gdktypes.h
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { gtypeOf, type GType } from './gobject.js';

/** `Gdk.ModifierType`. */
export const ModifierType = Object.freeze({
    NO_MODIFIER_MASK: 0,
    SHIFT_MASK: 1,
    LOCK_MASK: 2,
    CONTROL_MASK: 4,
    ALT_MASK: 8,
    BUTTON1_MASK: 256,
    BUTTON2_MASK: 512,
    BUTTON3_MASK: 1024,
    BUTTON4_MASK: 2048,
    BUTTON5_MASK: 4096,
    SUPER_MASK: 67_108_864,
    HYPER_MASK: 134_217_728,
    META_MASK: 268_435_456,
} as const);

/** `Gdk.DragAction`. */
export const DragAction = Object.freeze({ NONE: 0, COPY: 1, MOVE: 2, LINK: 4, ASK: 8 } as const);

/** `Gdk.EVENT_STOP` and `Gdk.EVENT_PROPAGATE`: what a handler answers. */
export const EVENT_STOP = true;
export const EVENT_PROPAGATE = false;

/** `Gdk.FileList`: the files of one drop. */
export class FileList<File = unknown> {
    static readonly GTypeName: string = 'GdkFileList';

    static get $gtype(): GType {
        return gtypeOf(this);
    }

    readonly #files: readonly File[];

    private constructor(files: readonly File[]) {
        this.#files = [...files];
    }

    /** `gdk_file_list_new_from_list`. */
    static new_from_list<File>(files: readonly File[]): FileList<File> {
        return new FileList(files);
    }

    get_files(): File[] {
        return [...this.#files];
    }
}
