// Vertex arrays, framebuffers and GL state belong to ONE context, and GTK changes the current one
// whenever it frees a texture or draws another area. `areaB.make_current()` stands in for that.

import { describe, it, expect, on } from '@gjsify/unit';
import type { HTMLCanvasElement as OurHTMLCanvasElement } from '@gjsify/webgl';
import { WebGLBridge, WebGL2RenderingContext as OurWebGL2RenderingContext } from '@gjsify/webgl';
import Gdk from '@girs/gdk-4.0';
import Gio from '@girs/gio-2.0';
import GLib from '@girs/glib-2.0';
import Gtk from '@girs/gtk-4.0';
import { destroyTestFBO, drawTriangle, makeProgram, makeTestFBO, readPixel } from './test-utils.js';

const VS = 'attribute vec2 position; void main() { gl_Position = vec4(position, 0.0, 1.0); }';
const RED_FS = 'precision mediump float; void main() { gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0); }';
const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];

interface Shown {
    win: Gtk.Window;
    area: WebGLBridge;
    canvas: OurHTMLCanvasElement;
    gl: WebGL2RenderingContext;
}

/** A bridge in a window of its own, with its WebGL2 context. */
async function show(): Promise<Shown> {
    const win = new Gtk.Window({ default_width: 64, default_height: 64 });
    const area = new WebGLBridge();
    win.set_child(area);
    const ready = new Promise<OurHTMLCanvasElement>((resolve, reject) => {
        const giveUp = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 10_000, () => {
            reject(new Error('the area was never drawn'));
            return GLib.SOURCE_REMOVE;
        });
        area.onReady((canvas) => {
            GLib.source_remove(giveUp);
            resolve(canvas as unknown as OurHTMLCanvasElement);
        });
    });
    win.present();
    const canvas = await ready;
    return { win, area, canvas, gl: canvas.getContext('webgl2') as WebGL2RenderingContext };
}

function isCurrent(area: Gtk.GLArea): boolean {
    return Gdk.GLContext.get_current() === area.get_context();
}

function fill(gl: WebGL2RenderingContext, [r, g, b, a]: number[]): void {
    gl.clearColor(r / 255, g / 255, b / 255, a / 255);
    gl.clear(gl.COLOR_BUFFER_BIT);
}

/** The bodies of the public native methods that call GL without `useOwnContext()` first. */
function methodsWithoutOwnContext(): { seen: number; missing: string[] } {
    const missing: string[] = [];
    let seen = 0;
    for (const file of ['webgl-rendering-context-base.vala', 'webgl2-rendering-context.vala']) {
        const [, bytes] = Gio.File.new_for_path(`src/vala/${file}`).load_contents(null);
        const source = new TextDecoder().decode(bytes);
        for (const [, name, body] of source.matchAll(
            /^ {8}public (?!class)[^=;{(]*?(\w+)\s*\([^{]*\{\n([\s\S]*?)^ {8}\}/gm,
        )) {
            if (!/\bgl[A-Z]\w*\s*\(/.test(body)) continue;
            seen++;
            if (!body.trimStart().startsWith('useOwnContext();')) missing.push(name);
        }
    }
    return { seen, missing };
}

export default async () => {
    await describe('native calls', async () => {
        await it('make the own context current before they reach GL', async () => {
            const { seen, missing } = methodsWithoutOwnContext();
            expect(missing).toStrictEqual([]);
            expect(seen).toBeGreaterThan(200);
        });
    });

    await on('Gl', async () => {
        Gtk.init();
        const a = await show();
        const b = await show();

        await describe('WebGL with another GL context current', async () => {
            await it('makes vertex arrays and framebuffers in its own context', async () => {
                const { gl } = a;
                b.area.make_current();
                const vao = gl.createVertexArray();
                b.area.make_current();
                gl.bindVertexArray(vao);
                b.area.make_current();
                const fbo = makeTestFBO(gl);
                expect(isCurrent(a.area)).toBe(true);
                expect(gl.isVertexArray(vao)).toBe(true);
                expect(gl.isFramebuffer(fbo.fb)).toBe(true);
                expect(gl.checkFramebufferStatus(gl.FRAMEBUFFER)).toBe(gl.FRAMEBUFFER_COMPLETE);

                fill(gl, GREEN);
                b.area.make_current();
                const program = makeProgram(gl, VS, RED_FS);
                gl.useProgram(program);
                b.area.make_current();
                drawTriangle(gl);
                b.area.make_current();
                expect([...readPixel(gl)]).toStrictEqual(RED);
                expect(gl.getError()).toBe(gl.NO_ERROR);

                gl.useProgram(null);
                gl.deleteProgram(program);
                gl.bindVertexArray(null);
                gl.deleteVertexArray(vao);
                destroyTestFBO(gl, fbo);
            });

            await it('keeps two areas that draw in turns apart', async () => {
                const inA = makeTestFBO(a.gl);
                const inB = makeTestFBO(b.gl);
                fill(a.gl, RED);
                fill(b.gl, GREEN);
                expect([...readPixel(a.gl)]).toStrictEqual(RED);
                expect([...readPixel(b.gl)]).toStrictEqual(GREEN);
                destroyTestFBO(a.gl, inA);
                destroyTestFBO(b.gl, inB);
            });

            await it('binds the framebuffer of its own area for null', async () => {
                a.area.make_current();
                a.area.attach_buffers();
                b.area.make_current();
                b.area.attach_buffers();
                a.gl.bindFramebuffer(a.gl.FRAMEBUFFER, null);
                fill(a.gl, RED);
                b.gl.bindFramebuffer(b.gl.FRAMEBUFFER, null);
                fill(b.gl, GREEN);
                expect([...readPixel(a.gl)]).toStrictEqual(RED);
                expect([...readPixel(b.gl)]).toStrictEqual(GREEN);
            });

            await it('is built in the context of its area', async () => {
                b.area.make_current();
                const gl = new OurWebGL2RenderingContext(a.canvas);
                expect(isCurrent(a.area)).toBe(true);
                b.area.make_current();
                gl.bindBuffer(gl.ARRAY_BUFFER, null);
                expect(isCurrent(a.area)).toBe(true);
            });

            await it('leaves the current context alone while it is the own one', async () => {
                b.area.make_current();
                b.gl.viewport(0, 0, 4, 4);
                expect(isCurrent(b.area)).toBe(true);
            });

            await it('still answers after its area is gone, and the other area draws on', async () => {
                const vao = a.gl.createVertexArray();
                a.gl.bindVertexArray(vao);
                a.area.unrealize();
                b.area.make_current();
                expect(a.gl.isVertexArray(vao)).toBe(true);
                a.win.destroy();
                b.area.make_current();
                a.gl.deleteVertexArray(vao);
                expect(a.gl.getError()).toBe(a.gl.NO_ERROR);

                const inB = makeTestFBO(b.gl);
                fill(b.gl, GREEN);
                expect([...readPixel(b.gl)]).toStrictEqual(GREEN);
                destroyTestFBO(b.gl, inB);
            });
        });

        b.win.destroy();
    });
};
