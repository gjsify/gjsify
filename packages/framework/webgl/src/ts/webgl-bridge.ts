// A Gtk.GLArea subclass that carries the WebGL bootstrapping for
// HTMLCanvasElement.

import GObject from 'gi://GObject?version=2.0';
// Value import: `Gdk.GLAPI` is read at construction (see `set_allowed_apis`).
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import Graphene from 'gi://Graphene?version=1.0';
import { HTMLCanvasElement as OurHTMLCanvasElement, deviceScale, snapToDevicePixel } from './html-canvas-element.js';
// Value imports: `installGlobals()` puts both constructors on globalThis.
import { WebGLRenderingContext as OurWebGLRenderingContext } from './webgl-rendering-context.js';
import { WebGL2RenderingContext as OurWebGL2RenderingContext } from './webgl2-rendering-context.js';
import { attachEventControllers, weakElement } from '@gjsify/event-bridge';
// The process's one `performance`, which frame times are on. The web pillar owns it (ADR 0012).
import '@gjsify/web-globals/register/performance';
import { Event } from '@gjsify/dom-events';
import { notifyElementResize } from '@gjsify/dom-elements';
import { ReplayableFrames } from './replayable-frames.js';
import { isSoftwareRenderer } from './software-renderer.js';

// Typed with lib.dom's `HTMLCanvasElement` so callers can hand the canvas straight to
// WebGL demos; `_canvas` is ours and is cast at the API boundary.
type WebGLReadyCallback = (canvas: globalThis.HTMLCanvasElement, gl: globalThis.WebGLRenderingContext) => void;

// Module-level on purpose, see `_connectToGtk`.
function canvasOf(bridge: { _canvas: OurHTMLCanvasElement | null }): OurHTMLCanvasElement | null {
    return bridge._canvas;
}

function renderPending(area: Gtk.Widget): boolean {
    const bridge = area as InstanceType<typeof WebGLBridge>;
    if (bridge._frames.pending) {
        bridge.queue_render();
        return GLib.SOURCE_CONTINUE;
    }
    // Nobody asks: a tick callback that stays keeps the frame clock running at the refresh rate.
    bridge._tickCallbackId = null;
    return GLib.SOURCE_REMOVE;
}

/**
 * A `Gtk.GLArea` subclass that negotiates the GL context, wraps it in an
 * `HTMLCanvasElement` on first render, and drives `requestAnimationFrame` off the GTK
 * frame clock.
 *
 * `installGlobals()` must run BEFORE the app code that expects the browser globals:
 * ```ts
 * const widget = new WebGLBridge();
 * widget.installGlobals();
 * widget.onReady((canvas, gl) => { … });
 * window.set_child(widget);
 * ```
 */
export const WebGLBridge = GObject.registerClass(
    { GTypeName: 'GjsifyWebGLBridge' },
    class WebGLBridge extends Gtk.GLArea {
        _canvas: OurHTMLCanvasElement | null = null;
        _readyCallbacks: WebGLReadyCallback[] = [];
        _resizeCallbacks: ((width: number, height: number) => void)[] = [];
        _renderTag: number | null = null;
        _tickCallbackId: number | null = null;
        _frames = new ReplayableFrames();
        // Public-with-underscore like every field above: a `private` member of a
        // `GObject.registerClass` class cannot be named in the emitted declaration
        // (TS4094, exported anonymous class type).
        _rendererInfo: { vendor: string; renderer: string } | null = null;
        _scaleSurface: Gdk.Surface | null = null;
        _scaleNotifyId: number | null = null;

        constructor(params?: Partial<Gtk.GLArea.ConstructorProps>) {
            super(params);
            // Allow BOTH, and let GDK pick: `set_use_es(true)` means GLES-ONLY, and
            // macOS has no GLES profile at all (CGL caps at desktop GL 4.1), so there it
            // left the GLArea permanently in error — null context, no `render` signal,
            // not one pixel drawn. Where GLES exists GDK still prefers it (measured on
            // gtk 4.22 / Wayland / Mesa: GLES 3.2, exactly what `set_use_es(true)` gave).
            //
            // It must be declared BEFORE realize — `gtk_gl_area_set_allowed_apis` asserts
            // `!gtk_widget_get_realized` — so "retry wider after a failed realize" does
            // not exist, and neither probing nor platform sniffing is an option.
            this.set_allowed_apis(Gdk.GLAPI.GL | Gdk.GLAPI.GLES);
            this.set_required_version(3, 2);
            this.set_has_depth_buffer(true);
            this.set_has_stencil_buffer(true);

            this._connectToGtk();

            // One-shot init handler: bootstraps context + canvas, then installs the
            // persistent frame handler.
            const initId = this.connect('render', () => {
                this.disconnect(initId);
                this.make_current();
                this._canvas = new OurHTMLCanvasElement(this);
                // Attached to document.body so bubbling reaches ownerDocument, where
                // OrbitControls registers pointermove.
                {
                    const g = globalThis as unknown as { document?: { body?: { appendChild(el: unknown): void } } };
                    if (g.document?.body) {
                        g.document.body.appendChild(this._canvas);
                    }
                }
                // BOTH contexts are created inside the render signal, because that is the
                // only place `GL_FRAMEBUFFER_BINDING` reports GtkGLArea's private FBO. A
                // context built later (Excalibur 0.32 asks for 'webgl2' only) would read 0,
                // and `bindFramebuffer(null)` would then bind FBO 0 — invisible rendering.
                this._canvas.getContext('webgl2');
                const gl = this._canvas.getContext('webgl') as OurWebGLRenderingContext | null;
                if (gl) {
                    this._reportRenderer(gl);
                    for (const cb of this._readyCallbacks) {
                        cb(
                            this._canvas as unknown as globalThis.HTMLCanvasElement,
                            gl as unknown as globalThis.WebGLRenderingContext,
                        );
                    }
                    this._readyCallbacks = [];
                }

                // Persistent frame handler, installed once after canvas init.
                this._renderTag = this.connect('render', (_widget: Gtk.GLArea) => {
                    this._fitViewportToDeviceSize(gl);
                    if (this._frames.pending) {
                        const time = performance.now();
                        if ((globalThis as { __GJSIFY_DEBUG_RAF?: boolean }).__GJSIFY_DEBUG_RAF === true) {
                            console.log(`[rAF] frame fires t=${time.toFixed(1)}`);
                        }
                        this._frames.run(time);
                    } else {
                        // A repaint GTK does on its own. A running loop never gets here, it
                        // always has a request pending.
                        this._frames.replay();
                    }
                    return true;
                });

                return true;
            });

            // A resize renders again: the frame that is pending, or else the last one, which the
            // 'render' handler replays, so a demand-driven app does not show a black frame.
            //
            // The GObject signal, `onResize()`, the DOM 'resize' event and ResizeObserver
            // are all fed here. `notifyElementResize()` walks the ancestor chain, because
            // Excalibur 0.32's DisplayMode.FillContainer observes `canvas.parentElement`
            // rather than the canvas and would otherwise never see a GTK allocation change.
            this.connect('resize', () => this._notifyResize());

            // A fractional scale change (monitor switch, display setting) leaves the
            // GLArea framebuffer alone when `ceil(scale)` is unchanged, so no `resize`
            // signal comes, yet `canvas.width` and `devicePixelRatio` just moved.
            this.connect('realize', () => {
                const surface = this.get_native()?.get_surface();
                if (surface && this._scaleNotifyId === null) {
                    this._scaleSurface = surface;
                    this._scaleNotifyId = surface.connect('notify::scale', () => {
                        this._notifyResize();
                        this.queue_render();
                    });
                }
            });

            this.connect('unrealize', () => {
                if (this._scaleSurface && this._scaleNotifyId !== null) {
                    this._scaleSurface.disconnect(this._scaleNotifyId);
                }
                this._scaleSurface = null;
                this._scaleNotifyId = null;
                if (this._renderTag !== null) {
                    this.disconnect(this._renderTag);
                    this._renderTag = null;
                }
                if (this._tickCallbackId !== null) {
                    this.remove_tick_callback(this._tickCallbackId);
                    this._tickCallbackId = null;
                }
                this._frames.clear();
                // The document is process-wide, and the canvas holds this widget.
                this._canvas?.parentNode?.removeChild(this._canvas);
                this._canvas = null;
            });
        }

        /**
         * What GTK keeps for as long as the widget lives. In a method without a function of its own
         * that uses `this`: a bundler may write these calls out in place, and every function in them
         * then holds the scope around the call, which in the constructor holds the widget.
         */
        _connectToGtk(): void {
            // captureKeys: consume key events, so GTK focus traversal (arrow keys) cannot
            // steal focus from the game canvas.
            attachEventControllers(this, weakElement(this, canvasOf), { captureKeys: true });
        }

        /** Fires every resize consumer: DOM event, ResizeObserver, `onResize`, and the pending frame. */
        _notifyResize(): void {
            const width = this.get_allocated_width();
            const height = this.get_allocated_height();
            if (this._canvas) {
                this._canvas.dispatchEvent(new Event('resize'));
                notifyElementResize(this._canvas, width, height);
            }
            for (const cb of this._resizeCallbacks) {
                cb(width, height);
            }
            if (this._frames.pending) this.queue_render();
        }

        /**
         * Fractional scale only: GTK binds a viewport of the whole framebuffer
         * (`alloc × ceil(scale)`), but the drawing buffer is the smaller
         * `round(alloc × scale)` region in its bottom-left corner. Start each frame with
         * the viewport a fresh browser canvas has.
         */
        _fitViewportToDeviceSize(gl: OurWebGLRenderingContext | null): void {
            const canvas = this._canvas;
            if (!gl || !canvas) return;
            const ceilScale = this.get_scale_factor() || 1;
            if (deviceScale(this) === ceilScale) return;
            gl.viewport(0, 0, canvas.width, canvas.height);
        }

        /**
         * Shift, in widget coordinates, that puts the widget's bottom-left corner on a
         * whole device pixel of its surface. `[0, 0]` where the position cannot be
         * known (not rooted, or a transformed ancestor).
         */
        _deviceGridShift(height: number, scale: number): [number, number] {
            const native = this.get_native();
            if (!native) return [0, 0];
            const [ok, corner] = this.compute_point(native, new Graphene.Point().init(0, height));
            if (!ok) return [0, 0];
            // The client-side shadow sits between the surface edge and the native's
            // own coordinate origin.
            const [sx, sy] = native.get_surface_transform();
            return [snapToDevicePixel(corner.x + sx, scale), snapToDevicePixel(corner.y + sy, scale)];
        }

        /**
         * Presents the real-size region 1:1. GtkGLArea draws its whole framebuffer
         * (`alloc × ceil(scale)` texels) into the logical allocation, i.e. one texel per
         * `1/ceil(scale)` logical px; the content sits in the bottom-left of the widget
         * (GL origin). Scaling the parent draw by `ceil/scale` from the
         * widget origin makes one texel exactly one device pixel; the clip drops the
         * unused remainder. Integer scales take the untouched parent path.
         */
        vfunc_snapshot(snapshot: Gtk.Snapshot): void {
            const scale = deviceScale(this);
            const ceilScale = this.get_scale_factor() || 1;
            if (scale === ceilScale) {
                super.vfunc_snapshot(snapshot);
                return;
            }
            const k = ceilScale / scale;
            snapshot.save();
            snapshot.push_clip(new Graphene.Rect().init(0, 0, this.get_width(), this.get_height()));
            // GL row 0 is the BOTTOM of the widget after GTK's flip: scale about the
            // bottom-left corner.
            const h = this.get_height();
            // The texel grid is anchored at the bottom-left corner, so that corner is
            // what has to sit on a whole device pixel (see `snapToDevicePixel`).
            const [dx, dy] = this._deviceGridShift(h, scale);
            snapshot.translate(new Graphene.Point().init(dx, dy));
            snapshot.translate(new Graphene.Point().init(0, h));
            snapshot.scale(k, k);
            snapshot.translate(new Graphene.Point().init(0, -h));
            super.vfunc_snapshot(snapshot);
            snapshot.pop();
            snapshot.restore();
        }

        /** The HTMLCanvasElement wrapping this GLArea. Available after the first render. */
        get canvas(): globalThis.HTMLCanvasElement | null {
            return this._canvas as unknown as globalThis.HTMLCanvasElement | null;
        }

        /**
         * The GL implementation GDK negotiated, unmasked, straight from `glGetString`;
         * `null` until the context exists.
         *
         * For REPORTING, not as a capability check: a CPU rasteriser draws everything a
         * GPU does, only slower, and by how much depends on the workload. Anything that
         * switches renderers should key on a measured frame budget, not on this string.
         */
        get rendererInfo(): { vendor: string; renderer: string } | null {
            return this._rendererInfo;
        }

        /** Runs `cb` once the WebGL context is ready — synchronously if it already is. */
        onReady(cb: WebGLReadyCallback): void {
            if (this._canvas) {
                const gl = this._canvas.getContext('webgl') as OurWebGLRenderingContext | null;
                if (gl) {
                    cb(
                        this._canvas as unknown as globalThis.HTMLCanvasElement,
                        gl as unknown as globalThis.WebGLRenderingContext,
                    );
                    return;
                }
            }
            this._readyCallbacks.push(cb);
        }

        /**
         * @deprecated Use `onReady()` instead.
         */
        onWebGLReady(cb: WebGLReadyCallback): void {
            this.onReady(cb);
        }

        /**
         * Records the negotiated GL implementation and, when it rasterises on the CPU,
         * says so ONCE on stderr.
         *
         * A GPU-less host is otherwise invisible from inside the app: the context is
         * created, every draw call succeeds, and the only tell is a frame budget blown by
         * three orders of magnitude, which presents as a window that just sits there.
         *
         * Diagnostic only, and deliberately changes no behaviour: a software renderer is
         * fine for plenty of workloads. Measured on one GPU-less macOS host, a
         * demand-driven three.js scene ran comfortably on the same driver that needed
         * 1.1 s for a single textured full-screen draw in a 2D game.
         */
        _reportRenderer(gl: OurWebGLRenderingContext): void {
            const ext = gl.getExtension('WEBGL_debug_renderer_info') as {
                UNMASKED_VENDOR_WEBGL: number;
                UNMASKED_RENDERER_WEBGL: number;
            };
            const vendor = String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) ?? '');
            const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
            this._rendererInfo = { vendor, renderer };

            if (isSoftwareRenderer(renderer)) {
                console.warn(
                    `[@gjsify/webgl] GL is rasterised on the CPU by "${renderer}" (${vendor}) — this host ` +
                        `exposes no usable GPU. Every draw call still works; fill-heavy or continuously ` +
                        `animating content will be orders of magnitude slower than on hardware, which can ` +
                        `look like a frozen window rather than a slow one. Read it yourself via ` +
                        `WebGLBridge.rendererInfo or the WEBGL_debug_renderer_info extension.`,
                );
            }
        }

        /**
         * Runs `cb` on every GTK resize, after the DOM 'resize' event has been dispatched
         * on the canvas. Canvas buffer dimensions are NOT updated for you: set
         * `canvas.width`/`canvas.height` yourself if the drawing buffer must follow.
         */
        onResize(cb: (width: number, height: number) => void): void {
            this._resizeCallbacks.push(cb);
        }

        /** Browser `requestAnimationFrame`, driven by the vsync-synced GTK frame clock. */
        requestAnimationFrame(cb: FrameRequestCallback): number {
            const handle = this._frames.request(cb);
            if (this._frames.pending) {
                this._tickCallbackId ??= this.add_tick_callback(renderPending);
                // The tick callback keeps the loop going; this render is what stops the first
                // (or resumed) frame from waiting for it.
                this.queue_render();
            }
            return handle;
        }

        /**
         * Browser `cancelAnimationFrame`: that handle only, and nothing when it is stale. Excalibur's
         * `Engine.stop()`, fired from a transient parent `unmap` in a responsive layout, cancels a
         * handle that has long run, and must not freeze the loop that runs now.
         */
        cancelAnimationFrame(handle: number): void {
            this._frames.cancel(handle);
        }

        /**
         * Sets the browser globals this bridge owns, so browser-targeted code (Three.js)
         * runs unchanged on GJS.
         *
         * The two context constructors are installed UNCONDITIONALLY: per ADR 0012 rule 5
         * `installGlobals()` is the explicit imperative path and installs the same set as
         * `@gjsify/webgl/register`, which keeps the if-undefined guard instead.
         *
         * `performance` is NOT among them: it is one clock for the whole process, and one per
         * bridge made `performance.now()` jump back whenever another canvas opened.
         */
        installGlobals(): void {
            /** Typed view of the globalThis slots below, in place of 4 `as any` writes. */
            interface _RafGlobals {
                requestAnimationFrame?: (cb: FrameRequestCallback) => number;
                cancelAnimationFrame?: (id: number) => void;
                WebGLRenderingContext?: typeof OurWebGLRenderingContext;
                WebGL2RenderingContext?: typeof OurWebGL2RenderingContext;
            }
            const g = globalThis as unknown as _RafGlobals;

            g.requestAnimationFrame = (cb: FrameRequestCallback) => this.requestAnimationFrame(cb);
            g.cancelAnimationFrame = (id: number) => this.cancelAnimationFrame(id);
            g.WebGLRenderingContext = OurWebGLRenderingContext;
            g.WebGL2RenderingContext = OurWebGL2RenderingContext;
            // An ACCESSOR, not a snapshot: the scale factor changes when the window moves
            // to another monitor, and `@gjsify/dom-elements` seeds a hardcoded `1`. A CSS
            // size scaled by this ratio must land on `canvas.width` (the GL drawing buffer,
            // in device pixels) — that identity is what makes an unmodified
            // Excalibur/Three.js viewport cover the whole framebuffer on a scale-factor-3
            // phone instead of its bottom-left ninth. `defineProperty`, because
            // dom-elements installs a plain value property and a bridge owns the answer.
            Object.defineProperty(globalThis, 'devicePixelRatio', {
                get: () => deviceScale(this),
                configurable: true,
            });
        }
    },
);

export type WebGLBridge = InstanceType<typeof WebGLBridge>;
