// `requestAnimationFrame` of a real `Gtk.GLArea` in a window: several callbacks in one frame, and
// the replay of the last frame when GTK repaints and nobody asked for one.

import { describe, it, expect, on } from '@gjsify/unit';
import { WebGLBridge } from '@gjsify/webgl';
import Gtk from '@girs/gtk-4.0';

type Bridge = InstanceType<typeof WebGLBridge>;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function show(): { bridge: Bridge; win: Gtk.Window } {
    const bridge = new WebGLBridge();
    const win = new Gtk.Window({ default_width: 64, default_height: 64 });
    win.set_child(bridge);
    win.present();
    return { bridge, win };
}

const frame = (bridge: Bridge) => new Promise<number>((resolve) => bridge.requestAnimationFrame(resolve));

/** A repaint GTK does on its own, for an expose or a snapshot. */
async function repaint(bridge: Bridge): Promise<void> {
    bridge.queue_draw();
    await wait(150);
}

export default async () => {
    await on('Gl', async () => {
        Gtk.init();

        await describe('WebGLBridge — requestAnimationFrame', async () => {
            await it('runs every callback of a frame, in order, with one time', async () => {
                const { bridge, win } = show();
                await frame(bridge);
                const log: [string, number][] = [];
                bridge.requestAnimationFrame((time) => log.push(['a', time]));
                bridge.requestAnimationFrame((time) => log.push(['b', time]));
                await wait(150);
                win.destroy();
                expect(log.slice(0, 2).map(([name]) => name)).toStrictEqual(['a', 'b']);
                expect(log[1][1]).toBe(log[0][1]);
            });

            await it('keeps a loop running when somebody else asks for one frame', async () => {
                const { bridge, win } = show();
                let frames = 0;
                const loop = () => {
                    frames++;
                    bridge.requestAnimationFrame(loop);
                };
                bridge.requestAnimationFrame(loop);
                await frame(bridge);
                const before = frames;
                await wait(300);
                win.destroy();
                expect(frames).toBeGreaterThan(before + 2);
            });

            await it('leaves the frame clock alone when nobody asks', async () => {
                const { bridge, win } = show();
                await frame(bridge);
                await wait(300);
                const clock = bridge.get_frame_clock()!;
                const before = clock.get_frame_counter();
                await wait(300);
                const ticks = clock.get_frame_counter() - before;
                win.destroy();
                expect(ticks).toBeLessThan(3);
            });
        });

        await describe('WebGLBridge — replay of the last frame on a repaint', async () => {
            await it('feeds all callbacks of that frame, in order, with its time', async () => {
                const { bridge, win } = show();
                await frame(bridge);
                await wait(150);
                const log: [string, number][] = [];
                bridge.requestAnimationFrame((time) => log.push(['a', time]));
                bridge.requestAnimationFrame((time) => log.push(['b', time]));
                await wait(150);
                const [[, time]] = log;
                log.length = 0;
                await repaint(bridge);
                win.destroy();
                expect(log.slice(0, 2)).toStrictEqual([
                    ['a', time],
                    ['b', time],
                ]);
            });

            await it('does not start a loop again that stopped asking', async () => {
                const { bridge, win } = show();
                let running = true;
                let runs = 0;
                const loop = () => {
                    runs++;
                    if (running) bridge.requestAnimationFrame(loop);
                };
                bridge.requestAnimationFrame(loop);
                await wait(200);
                running = false;
                await wait(150);
                running = true;
                runs = 0;
                await repaint(bridge);
                const replayed = runs;
                await wait(300);
                win.destroy();
                expect(replayed).toBeGreaterThan(0);
                expect(runs).toBe(replayed);
            });

            await it('leaves out a cancelled loop and still replays the other', async () => {
                const { bridge, win } = show();
                const log: string[] = [];
                let stop = false;
                let a = 0;
                const loopA = () => {
                    log.push('a');
                    a = bridge.requestAnimationFrame(loopA);
                };
                const loopB = () => {
                    log.push('b');
                    if (stop) bridge.cancelAnimationFrame(a);
                    else bridge.requestAnimationFrame(loopB);
                };
                bridge.requestAnimationFrame(loopA);
                bridge.requestAnimationFrame(loopB);
                await wait(200);
                stop = true;
                await wait(150);
                log.length = 0;
                await repaint(bridge);
                win.destroy();
                expect(log).toContain('b');
                expect(log.includes('a')).toBe(false);
            });
        });
    });
};
