// THE ORACLE: CANVAS2D_VECTORS against the real `Gtk.DrawingArea` bridge in a real window. A
// vector that fails here is a wrong vector; fix the vector. Needs a display, so it skips without
// one. `.gjs.spec.ts` is skipped by `audit-runtimes.mjs`.

import { describe, expect, it, on } from '@gjsify/unit';

import { type Canvas2DBridgeLike, driveCanvas2DVectors } from './conformance.js';
import { Canvas2DBridge, type CanvasRenderingContext2D } from './index.js';

export default async () => {
    await on('Gjs', async () => {
        const GLib = (await import('gi://GLib?version=2.0' as string)).default;
        const Gtk = (await import('gi://Gtk?version=4.0' as string)).default;
        if (!Gtk.init_check()) return;

        const windows: { destroy(): void }[] = [];

        // Deadline, not a turn count: how soon the frame clock delivers a draw depends on the display
        // server (Xvfb, Broadway and Wayland differ by an order of magnitude), and a turn count that
        // fits one host times out on the next.
        const pump = async (done: () => boolean, ms = 10000) => {
            const deadline = GLib.get_monotonic_time() + ms * 1000;
            while (!done() && GLib.get_monotonic_time() < deadline) {
                while (GLib.MainContext.default().iteration(false));
                await new Promise((resolve) => setTimeout(resolve, 5));
            }
        };

        await driveCanvas2DVectors(
            {
                name: 'GJS (Gtk.DrawingArea)',
                create() {
                    const bridge = new Canvas2DBridge() as unknown as Canvas2DBridgeLike & {
                        halign: number;
                        valign: number;
                    };
                    bridge.halign = Gtk.Align.START;
                    bridge.valign = Gtk.Align.START;
                    // A fixed, larger window: the bridge is START-aligned, so its allocation is its own
                    // content size and no vector depends on a window manager resizing a toplevel.
                    const window = new Gtk.Window({ default_width: 256, default_height: 256 });
                    window.set_child(bridge);
                    window.present();
                    windows.push(window);
                    return bridge;
                },
                async allocate(bridge, width, height) {
                    const widget = bridge as unknown as {
                        content_width: number;
                        content_height: number;
                        queue_draw(): void;
                        queue_resize(): void;
                    };
                    widget.content_width = width;
                    widget.content_height = height;
                    widget.queue_resize();
                    widget.queue_draw();
                    await pump(() => bridge.canvas?.width === width && bridge.canvas?.height === height);
                    // A short settle so a notification emitted by the same allocation has landed.
                    await pump(() => false, 150);
                },
            },
            { describe, it, expect },
        );

        for (const window of windows) window.destroy();

        // The display of a test run is at scale 1, so the widget's scale is stated here. The
        // draw function is run against a surface of that scale, which is what GTK hands it.
        await describe('GJS (Gtk.DrawingArea): a scaled widget', async () => {
            await it('backs a logical canvas with device pixels, at scale 2 and 1.5', async () => {
                const Cairo = (await import('cairo' as string)).default;
                for (const scale of [2, 1.5]) {
                    const bridge = new Canvas2DBridge() as any;
                    bridge.get_scale_factor = () => scale;
                    bridge.onReady((_canvas: unknown, ctx: CanvasRenderingContext2D) => ctx.fillRect(0, 0, 1, 1));
                    const target = new Cairo.ImageSurface(Cairo.Format.ARGB32, 40, 20);
                    target.setDeviceScale(scale, scale);
                    bridge._onDraw(bridge, new Cairo.Context(target), 20, 10);

                    expect(bridge.canvas.width).toBe(20);
                    expect(bridge.canvas.height).toBe(10);
                    expect(bridge.getContext('2d')._getSurface().getWidth()).toBe(20 * scale);
                    expect(bridge.getContext('2d')._getSurface().getHeight()).toBe(10 * scale);
                }
            });
        });
    });
};
