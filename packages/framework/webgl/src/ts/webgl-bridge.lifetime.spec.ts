// What a WebGLBridge leaves behind once its window is gone, against a REAL Gtk.GLArea: an editor
// that opens one map after the other makes a bridge each time.

import { describe, it, expect, on } from '@gjsify/unit';
import { WebGLBridge } from '@gjsify/webgl';
import GLib from '@girs/glib-2.0';
import Gtk from '@girs/gtk-4.0';
import System from 'system';

/** Resolves on the main loop once `done()` holds, or after five seconds. */
function until(done: () => boolean): Promise<void> {
    const deadline = GLib.get_monotonic_time() + 5_000_000;
    return new Promise((resolve) => {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5, () => {
            if (!done() && GLib.get_monotonic_time() < deadline) return GLib.SOURCE_CONTINUE;
            resolve();
            return GLib.SOURCE_REMOVE;
        });
    });
}

/** Show a bridge until its canvas is there, then close its window. */
async function showAndClose(): Promise<{ ref: WeakRef<object>; inDocument: boolean; left: boolean }> {
    const win = new Gtk.Window({ default_width: 64, default_height: 64 });
    const area = new WebGLBridge();
    win.set_child(area);
    win.present();
    await until(() => area.canvas !== null);
    const canvas = area.canvas!;
    const inDocument = canvas.parentNode !== null;
    win.set_child(null);
    win.destroy();
    return { ref: new WeakRef(area), inDocument, left: canvas.parentNode !== null };
}

export default async () => {
    await on('Gl', async () => {
        Gtk.init();

        await describe('WebGLBridge — lifetime', async () => {
            await it('takes its canvas out of the document and can be collected', async () => {
                const shown: Awaited<ReturnType<typeof showAndClose>>[] = [];
                for (let i = 0; i < 4; i++) shown.push(await showAndClose());
                expect(shown.map(({ inDocument }) => inDocument)).toStrictEqual([true, true, true, true]);
                expect(shown.map(({ left }) => left)).toStrictEqual([false, false, false, false]);

                // Not asked in between: `deref()` keeps its target until the running job ends.
                for (let i = 0; i < 6; i++) {
                    await until(() => true);
                    System.gc();
                }
                await until(() => true);
                // The page's `requestAnimationFrame` belongs to the last bridge until the next one takes it.
                expect(shown.filter(({ ref }) => ref.deref()).length).toBeLessThan(2);
            });
        });
    });
};
