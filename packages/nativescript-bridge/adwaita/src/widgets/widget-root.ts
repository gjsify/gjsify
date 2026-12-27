// `notify::root` of `Gtk.Widget` on a NativeScript view: the window the widget is in has changed.
//
// GTK tells it when the widget is put into a tree that ends in a window. NativeScript tells a view
// when it is loaded, which happens to a tree that is on screen or about to be, so that is the moment
// here. `get_root()` itself answers the parent chain at any time. A widget that merely left the
// screen keeps its window and says nothing; one taken out of the tree has no parent yet when its
// `unloaded` runs, so the answer is read a turn later.
//
// Reference: GTK gtk/gtkwidget.c (gtk_widget_root, gtk_widget_unroot)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import type { EventData, Observable } from '@nativescript/core';

export const NOTIFY_ROOT = 'notify::root';

interface RootedView {
    get_root(): object | null;
    addEventListener(name: string, listener: (data: EventData) => void): void;
    removeEventListener(name: string, listener: (data: EventData) => void): void;
    notify(data: EventData): void;
}

/** One watch per view, however many handlers it has: they all hear one emission. */
const WATCHES = new WeakMap<object, { listeners: number; stop(): void }>();

/** Emit `notify::root` on `target` when its window changes, until the returned function is called. */
export function watchRoot(target: object): () => void {
    const view = target as RootedView;
    let watch = WATCHES.get(view);
    if (watch === undefined) {
        let root = view.get_root();
        const check = (): void => {
            const next = view.get_root();
            if (next === root) return;
            root = next;
            view.notify({ eventName: NOTIFY_ROOT, object: view as unknown as Observable });
        };
        const later = (): void => void Promise.resolve().then(check);
        view.addEventListener('loaded', check);
        view.addEventListener('unloaded', later);
        watch = {
            listeners: 0,
            stop: () => {
                view.removeEventListener('loaded', check);
                view.removeEventListener('unloaded', later);
                WATCHES.delete(view);
            },
        };
        WATCHES.set(view, watch);
    }
    const held = watch;
    held.listeners++;
    let watching = true;
    return () => {
        if (!watching) return;
        watching = false;
        if (--held.listeners === 0) held.stop();
    };
}
