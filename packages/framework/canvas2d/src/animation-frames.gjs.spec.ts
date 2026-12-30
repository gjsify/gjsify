// `requestAnimationFrame` of a real `Gtk.DrawingArea` in a window. The rules themselves are in
// `@gjsify/bridge-types`; here is what the widget adds: the frame clock and the life of the widget.

import { describe, expect, it, on } from '@gjsify/unit';

import { Canvas2DBridge } from './index.js';

export default async () => {
    await on('Gjs', async () => {
        const Gtk = (await import('gi://Gtk?version=4.0' as string)).default;
        if (!Gtk.init_check()) return;

        const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const show = () => {
            const bridge = new Canvas2DBridge();
            const window = new Gtk.Window({ default_width: 64, default_height: 64 });
            window.set_child(bridge);
            window.present();
            return { bridge, window };
        };
        const frame = (bridge: InstanceType<typeof Canvas2DBridge>) =>
            new Promise<number>((resolve) => bridge.requestAnimationFrame(resolve));

        await describe('Canvas2DBridge: requestAnimationFrame', async () => {
            await it('runs every callback of a frame, in order, with one time', async () => {
                const { bridge, window } = show();
                const log: [string, number][] = [];
                bridge.requestAnimationFrame((time) => log.push(['a', time]));
                bridge.requestAnimationFrame((time) => log.push(['b', time]));
                const last = await frame(bridge);
                window.destroy();
                expect(log).toStrictEqual([
                    ['a', last],
                    ['b', last],
                ]);
            });

            await it('keeps a loop running when somebody else asks for one frame', async () => {
                const { bridge, window } = show();
                let frames = 0;
                const loop = () => {
                    frames++;
                    bridge.requestAnimationFrame(loop);
                };
                bridge.requestAnimationFrame(loop);
                await frame(bridge);
                const before = frames;
                await wait(300);
                window.destroy();
                expect(frames).toBeGreaterThan(before + 2);
            });

            await it('cancels one handle, through the installed global as well', async () => {
                const { bridge, window } = show();
                bridge.installGlobals();
                const log: string[] = [];
                const a = requestAnimationFrame(() => log.push('a'));
                requestAnimationFrame(() => log.push('b'));
                cancelAnimationFrame(a);
                await frame(bridge);
                window.destroy();
                expect(log).toStrictEqual(['b']);
            });

            await it('leaves the frame clock alone when nobody asks', async () => {
                const { bridge, window } = show();
                await frame(bridge);
                await wait(300);
                const clock = bridge.get_frame_clock()!;
                const before = clock.get_frame_counter();
                await wait(300);
                const ticks = clock.get_frame_counter() - before;
                window.destroy();
                expect(ticks).toBeLessThan(3);
            });

            await it('forgets on unrealize what was asked for, and works when shown again', async () => {
                const { bridge, window } = show();
                await frame(bridge);
                const log: string[] = [];
                bridge.requestAnimationFrame(() => log.push('old'));
                window.set_child(null);
                window.set_child(bridge);
                await frame(bridge);
                window.destroy();
                expect(log).toStrictEqual([]);
            });
        });
    });
};
