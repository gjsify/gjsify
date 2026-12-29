// One clock per process, however many bridges open and close, against a REAL Gtk.GLArea:
// `performance.now()` never goes back, and a frame time can be compared with it on every bridge.

import { describe, it, expect, on } from '@gjsify/unit';
import { WebGLBridge } from '@gjsify/webgl';
import Gtk from '@girs/gtk-4.0';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default async () => {
    await on('Gl', async () => {
        Gtk.init();

        await describe('WebGLBridge — one clock for every bridge', async () => {
            await it('leaves performance.now() running when more bridges open', async () => {
                const clock = globalThis.performance;
                const origin = performance.timeOrigin;
                await wait(50);
                for (let i = 0; i < 2; i++) {
                    const before = performance.now();
                    new WebGLBridge().installGlobals();
                    expect(performance.now()).toBeGreaterThanOrEqual(before);
                }
                expect(globalThis.performance).toBe(clock);
                expect(performance.timeOrigin).toBe(origin);
            });

            await it('gives each of two bridges frame times on the performance.now() base', async () => {
                // Built at different moments, so an origin per bridge shows as a difference.
                const bridges: InstanceType<typeof WebGLBridge>[] = [];
                for (let i = 0; i < 2; i++) {
                    await wait(300);
                    const bridge = new WebGLBridge();
                    bridge.installGlobals();
                    bridges.push(bridge);
                }
                for (const bridge of bridges) {
                    const win = new Gtk.Window({ default_width: 64, default_height: 64 });
                    win.set_child(bridge);
                    win.present();
                    const age = await new Promise<number>((resolve) => {
                        bridge.requestAnimationFrame((time) => resolve(performance.now() - time));
                    });
                    win.destroy();
                    expect(Math.abs(age)).toBeLessThan(200);
                }
            });
        });
    });
};
