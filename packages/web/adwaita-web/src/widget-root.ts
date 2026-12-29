// `notify::root` of `Gtk.Widget` on an element: the window the widget is in has changed.
//
// GTK tells it from `gtk_widget_root` / `gtk_widget_unroot`, when the widget is put into a tree that
// ends in a window or taken out of one. An element hears of its own move in `connectedCallback`, but
// an element class that overrides it would have to forward, so the document is watched instead, only
// while something listens, as `widget-mapping.ts` does for `map`. The answer arrives after the change
// and before the next paint, not inside it.
//
// Reference: GTK gtk/gtkwidget.c (gtk_widget_root, gtk_widget_unroot)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

/** Whether `el` is one of the elements `tags`, or of a class registered over one. */
export function isInstanceOf(el: Element, ...tags: readonly string[]): boolean {
    return tags.some((tag) => {
        const klass = customElements.get(tag);
        return klass !== undefined && el instanceof klass;
    });
}

/** Whether `el` is a toplevel (`GtkRoot`). */
export function isWindow(el: Element): boolean {
    return isInstanceOf(el, 'gtk-window', 'gtk-application-window', 'adw-window', 'adw-application-window');
}

/** `gtk_widget_get_root`: the window around `el`, a registered window class included. */
export function rootOf(el: Element): Element | null {
    for (let at: Element | null = el; at !== null; at = at.parentElement) if (isWindow(at)) return at;
    return null;
}

/** An element's parent for action resolution; a popover is rooted at the widget that owns it. */
export function parentOfElement(node: object): object | null {
    if (!(node instanceof Element)) return null;
    const anchor = (node as { anchor?: unknown }).anchor;
    return anchor instanceof Element ? anchor : node.parentElement;
}

const WATCHED = new Map<HTMLElement, { root: Element | null; listeners: number }>();
let observer: MutationObserver | null = null;

function recheck(): void {
    for (const [el, watch] of WATCHED) {
        const root = rootOf(el);
        if (root === watch.root) continue;
        watch.root = root;
        el.dispatchEvent(new CustomEvent('notify::root', { detail: { root } }));
    }
}

/** Watches `el` until the returned function is called. The present window is recorded, not told. */
export function watchRoot(el: HTMLElement): () => void {
    const watch = WATCHED.get(el) ?? { root: rootOf(el), listeners: 0 };
    WATCHED.set(el, watch);
    watch.listeners++;
    if (observer === null) {
        observer = new MutationObserver(recheck);
        observer.observe(document, { childList: true, subtree: true });
    }
    let watching = true;
    return () => {
        if (!watching) return;
        watching = false;
        if (--watch.listeners > 0) return;
        WATCHED.delete(el);
        if (WATCHED.size > 0) return;
        observer?.disconnect();
        observer = null;
    };
}
