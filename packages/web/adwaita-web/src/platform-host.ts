// How the web door reaches the platform for `Gtk.StyleContext`, `Gtk.Settings`, `Gtk.show_uri` and
// `Gtk.EventControllerKey` (the behaviour is in `@gjsify/adwaita-core`, `gtk-platform.ts`).
//
//   - styles: one `<style>` element per provider, kept in priority order at the end of `<head>`.
//   - uris: `window.open` with `noopener`; a popup blocker may refuse it outside a user gesture.
//   - keys: `keydown` / `keyup` on the element; a handled key gets `preventDefault()`.
//   - focus: `focusin` / `focusout`, so a child's focus counts as the widget's.
//   - drags: pointer events; a claimed one captures the pointer and keeps a touch from scrolling.
//   - drops: files only, as `Gdk.FileList` of `Gio.File`s that can be read and not written.

import {
    dialogFailedError,
    fileForHandle,
    FileList,
    type HostDragEvent,
    type HostKeyEvent,
    type PlatformHost,
} from '@gjsify/adwaita-core';

const SHIFT_MASK = 1 << 0;
const CONTROL_MASK = 1 << 2;
const ALT_MASK = 1 << 3;
const SUPER_MASK = 1 << 26;

const sheets = new Map<object, HTMLStyleElement>();

function modifierState(event: KeyboardEvent): number {
    return (
        (event.shiftKey ? SHIFT_MASK : 0) |
        (event.ctrlKey ? CONTROL_MASK : 0) |
        (event.altKey ? ALT_MASK : 0) |
        (event.metaKey ? SUPER_MASK : 0)
    );
}

/** A dropped `File` as a `Gio.File`: its bytes and name; a browser gives no path and no way back. */
function droppedFile(file: File) {
    return fileForHandle({
        basename: file.name,
        read: async () => new Uint8Array(await file.arrayBuffer()),
        openWriter: async () => {
            throw dialogFailedError(`A dropped file cannot be written: ${file.name}`);
        },
    });
}

export const webPlatformHost: PlatformHost = {
    setStyles(list) {
        if (typeof document === 'undefined') return;
        const keep = new Set(list.map((entry) => entry.owner));
        for (const [owner, element] of sheets) {
            if (keep.has(owner)) continue;
            element.remove();
            sheets.delete(owner);
        }
        // Re-appending in order is what makes the later sheet win at equal specificity.
        for (const { owner, css, priority } of list) {
            let element = sheets.get(owner);
            if (!element) {
                element = document.createElement('style');
                sheets.set(owner, element);
            }
            element.dataset.gtkPriority = String(priority);
            if (element.textContent !== css) element.textContent = css;
            document.head.append(element);
        }
    },

    openUri(uri) {
        if (typeof window === 'undefined') return;
        window.open(uri, '_blank', 'noopener');
    },

    fontName() {
        if (typeof document === 'undefined' || !document.body) return null;
        const style = getComputedStyle(document.body);
        const family = style.fontFamily
            .split(',')[0]
            ?.trim()
            .replace(/^["']|["']$/g, '');
        const px = Number.parseFloat(style.fontSize);
        if (!family || !Number.isFinite(px)) return null;
        return `${family} ${Math.round(px * 0.75 * 10) / 10}`;
    },

    listenKeys(widget, handler) {
        const element = widget as HTMLElement;
        // A bare element takes no keys until it can be focused.
        if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
        const listen = (pressed: boolean) => (event: Event) => {
            const key = event as KeyboardEvent;
            const host: HostKeyEvent = {
                key: key.key,
                keycode: key.keyCode,
                state: modifierState(key),
                pressed,
            };
            if (handler(host)) key.preventDefault();
        };
        const down = listen(true);
        const up = listen(false);
        element.addEventListener('keydown', down);
        element.addEventListener('keyup', up);
        return () => {
            element.removeEventListener('keydown', down);
            element.removeEventListener('keyup', up);
        };
    },

    listenFocus(widget, handler) {
        const element = widget as HTMLElement;
        const entered = () => handler(true);
        // Focus moving between two children leaves nothing.
        const left = (event: FocusEvent) => {
            if (!element.contains(event.relatedTarget as Node | null)) handler(false);
        };
        element.addEventListener('focusin', entered);
        element.addEventListener('focusout', left);
        if (element.matches(':focus-within')) handler(true);
        return () => {
            element.removeEventListener('focusin', entered);
            element.removeEventListener('focusout', left);
        };
    },

    listenDrag(widget, handler) {
        const element = widget as HTMLElement;
        let pointer: number | null = null;
        let claimed = false;
        const step = (phase: HostDragEvent['phase'], event: PointerEvent) => {
            const box = element.getBoundingClientRect();
            claimed = handler({ phase, x: event.clientX - box.left, y: event.clientY - box.top }).claim;
            if (claimed && phase !== 'end' && phase !== 'cancel') element.setPointerCapture?.(event.pointerId);
        };
        const move = (event: PointerEvent) => {
            if (event.pointerId === pointer) step('update', event);
        };
        const finish = (event: PointerEvent) => {
            if (event.pointerId !== pointer) return;
            step(event.type === 'pointercancel' ? 'cancel' : 'end', event);
            pointer = null;
            claimed = false;
            detach();
        };
        const detach = () => {
            window.removeEventListener('pointermove', move, true);
            window.removeEventListener('pointerup', finish, true);
            window.removeEventListener('pointercancel', finish, true);
        };
        const down = (event: PointerEvent) => {
            if (pointer !== null || event.button !== 0) return;
            pointer = event.pointerId;
            // On the window: the pointer leaves the widget long before the drag ends.
            window.addEventListener('pointermove', move, true);
            window.addEventListener('pointerup', finish, true);
            window.addEventListener('pointercancel', finish, true);
            step('begin', event);
        };
        // Without this a claimed touch drag is cancelled by the scroller around the widget.
        const touchmove = (event: TouchEvent) => {
            if (claimed && event.cancelable) event.preventDefault();
        };
        element.addEventListener('pointerdown', down);
        element.addEventListener('touchmove', touchmove, { passive: false });
        return () => {
            element.removeEventListener('pointerdown', down);
            element.removeEventListener('touchmove', touchmove);
            detach();
        };
    },

    listenDrop(widget, handler) {
        const element = widget as HTMLElement;
        const over = (event: DragEvent) => {
            if (!event.dataTransfer?.types.includes('Files')) return;
            // Cancelling `dragover` is what makes the element a drop target at all.
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
        };
        const drop = (event: DragEvent) => {
            const files = event.dataTransfer?.files;
            if (!files?.length) return;
            // Also when no handler takes it: the browser would otherwise leave the page for the file.
            event.preventDefault();
            const box = element.getBoundingClientRect();
            const list = FileList.new_from_list(Array.from(files, droppedFile));
            handler(list, event.clientX - box.left, event.clientY - box.top);
        };
        element.addEventListener('dragover', over);
        element.addEventListener('drop', drop);
        return () => {
            element.removeEventListener('dragover', over);
            element.removeEventListener('drop', drop);
        };
    },
};
