// Focus and touch on a NativeScript view, for `Gtk.EventControllerFocus` and `Gtk.GestureDrag`
// (`@gjsify/adwaita-core`, `gtk-event-controllers.ts`). Both come from events NativeScript raises
// itself, so there is one file for both platforms.

import type { HostDragEvent } from '@gjsify/adwaita-core';
import { TextField, TextView, type TouchGestureEventData, type View } from '@nativescript/core';

/** The text fields in and below `view`: the only views here whose focus the platform reports. */
function textFieldsOf(view: View): View[] {
    const found: View[] = view instanceof TextField || view instanceof TextView ? [view] : [];
    view.eachChildView((child) => {
        found.push(...textFieldsOf(child));
        return true;
    });
    return found;
}

/** `handler (true)` when a text field in `view` takes the focus, `handler (false)` when it gives it up. */
export function focusChangesOf(view: View, handler: (inside: boolean) => void): () => void {
    const enter = (): void => handler(true);
    const leave = (): void => handler(false);
    const fields = textFieldsOf(view);
    for (const field of fields) {
        field.addEventListener('focus', enter);
        field.addEventListener('blur', leave);
    }
    return () => {
        for (const field of fields) {
            field.removeEventListener('focus', enter);
            field.removeEventListener('blur', leave);
        }
    };
}

const PHASES: Readonly<Record<string, HostDragEvent['phase']>> = {
    down: 'begin',
    move: 'update',
    up: 'end',
    cancel: 'cancel',
};

/** Android's parent chain, which a scroller would otherwise take the touch over from. */
interface AndroidParent {
    getParent?(): { requestDisallowInterceptTouchEvent?(disallow: boolean): void } | null;
}

/** One finger over `view`, in the view's own coordinates. */
export function touchesOf(view: View, handler: (event: HostDragEvent) => { claim: boolean }): () => void {
    const onTouch = (data: TouchGestureEventData): void => {
        const phase = PHASES[data.action];
        if (phase === undefined) return;
        const { claim } = handler({ phase, x: data.getX(), y: data.getY() });
        if (!claim) return;
        const native = view.nativeViewProtected as AndroidParent | null | undefined;
        native?.getParent?.()?.requestDisallowInterceptTouchEvent?.(true);
    };
    view.addEventListener('touch', onTouch as never);
    return () => view.removeEventListener('touch', onTouch as never);
}
