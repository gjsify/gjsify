// One clock per process, however many bridges open and close: `performance.now()` never goes back,
// and a `requestAnimationFrame` time can be compared with it on every bridge.

import { describe, expect, it, on } from '@gjsify/unit';

import { Canvas2DBridge } from './index.js';

export default async () => {
    await on('Gjs', async () => {
        const Gtk = (await import('gi://Gtk?version=4.0' as string)).default;
        if (!Gtk.init_check()) return;

        const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

        await describe('Canvas2DBridge: one clock for every bridge', async () => {
            await it('leaves performance.now() running when more bridges open', async () => {
                const clock = globalThis.performance;
                const origin = performance.timeOrigin;
                await wait(50);
                for (let i = 0; i < 2; i++) {
                    const before = performance.now();
                    new Canvas2DBridge().installGlobals();
                    expect(performance.now()).toBeGreaterThanOrEqual(before);
                }
                expect(globalThis.performance).toBe(clock);
                expect(performance.timeOrigin).toBe(origin);
            });

            await it('gives each of two bridges frame times on the performance.now() base', async () => {
                // Built at different moments, so an origin per bridge shows as a difference.
                const bridges: InstanceType<typeof Canvas2DBridge>[] = [];
                for (let i = 0; i < 2; i++) {
                    await wait(300);
                    const bridge = new Canvas2DBridge();
                    bridge.installGlobals();
                    bridges.push(bridge);
                }
                for (const bridge of bridges) {
                    const window = new Gtk.Window({ default_width: 64, default_height: 64 });
                    window.set_child(bridge);
                    window.present();
                    const age = await new Promise<number>((resolve) => {
                        bridge.requestAnimationFrame((time) => resolve(performance.now() - time));
                    });
                    window.destroy();
                    expect(Math.abs(age)).toBeLessThan(200);
                }
            });
        });
    });
};
