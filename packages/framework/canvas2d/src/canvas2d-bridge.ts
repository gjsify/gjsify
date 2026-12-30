// A Gtk.DrawingArea subclass carrying the Canvas 2D bootstrapping, Cairo-backed.

import GObject from 'gi://GObject?version=2.0';
import type Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import type Cairo from 'cairo';
import { HTMLCanvasElement as GjsifyHTMLCanvasElement, notifyElementResize } from '@gjsify/dom-elements';
// `_onDraw` calls `canvas.getContext('2d')`, so the DOM pillar's `'2d'` factory must be
// registered. Imported HERE, in the module that needs it, per the framework-package rule
// — not re-registered locally and not left to `--globals auto` spotting
// `HTMLCanvasElement` in the consumer's bundle. Tree-shakes with the bridge.
import '@gjsify/dom-elements/register/canvas';
// The process's one `performance`, which frame times are on; same rule.
import '@gjsify/web-globals/register/performance';
// `@gjsify/canvas2d-core`'s root entry is headless (Cairo + PangoCairo only), so its
// pixel interop is injected. This package already binds Gtk/Gdk, so it supplies the
// GDK-backed implementation explicitly. Idempotent side-effect module.
import '@gjsify/canvas2d-core/gdk';
import { AnimationFrames } from '@gjsify/bridge-types/animation-frames';
import { attachEventControllers, weakElement } from '@gjsify/event-bridge';
import type { CanvasRenderingContext2D } from '@gjsify/canvas2d-core';
import { Event } from '@gjsify/dom-events';

/** `FrameRequestCallback` without `lib.dom`: a GJS program has none. */
export type FrameCallback = (time: number) => void;

/**
 * The canvas type handed to consumers: the DOM `HTMLCanvasElement` when the consumer loads
 * `lib.dom`, gjsify's own element otherwise. Resolved through `globalThis` so this file never
 * names a lib.dom type directly.
 */
export type BridgeCanvas = typeof globalThis extends { HTMLCanvasElement: { prototype: infer T } }
    ? T
    : GjsifyHTMLCanvasElement;

type Canvas2DReadyCallback = (canvas: BridgeCanvas, ctx: CanvasRenderingContext2D) => void;

// Module-level on purpose, see `_connectToGtk`.
function canvasOf(bridge: { _canvas: GjsifyHTMLCanvasElement | null }): GjsifyHTMLCanvasElement | null {
    return bridge._canvas;
}

function drawCanvas(area: Gtk.DrawingArea, cr: Cairo.Context, width: number, height: number): void {
    (area as InstanceType<typeof Canvas2DBridge>)._onDraw(area, cr, width, height);
}

// Module-level as well: a handler written inside a method would hold the widget.
function queueRedraw(widget: Gtk.Widget): void {
    widget.queue_draw();
}

/** The tick callback of one frame. It is gone after it, so an idle canvas does not keep the clock ticking. */
function runFrame(widget: Gtk.Widget, frameClock: Gdk.FrameClock): boolean {
    const bridge = widget as InstanceType<typeof Canvas2DBridge>;
    bridge._tickCallbackId = null;
    // The frame clock counts from boot, `performance` from the start of the process.
    const age = (GLib.get_monotonic_time() - frameClock.get_frame_time()) / 1000;
    bridge._frames.run(performance.now() - age);
    bridge.queue_draw();
    return GLib.SOURCE_REMOVE;
}

/** Device pixels per logical pixel: the surface's scale, which alone knows a fractional one. */
function scaleOf(widget: Gtk.Widget): number {
    return widget.get_native()?.get_surface()?.get_scale() ?? widget.get_scale_factor();
}

function watchSurfaceScale(widget: Gtk.Widget): void {
    const surface = widget.get_native()?.get_surface();
    if (!surface) return;
    const ref = new WeakRef(widget);
    const id = surface.connect('notify::scale', () => ref.deref()?.queue_draw());
    const unrealized = widget.connect('unrealize', () => {
        surface.disconnect(id);
        ref.deref()?.disconnect(unrealized);
    });
}

/**
 * A `Gtk.DrawingArea` subclass that creates an `HTMLCanvasElement` +
 * `CanvasRenderingContext2D` on first draw and blits its Cairo surface each frame.
 *
 * `canvas.width/height` are LOGICAL pixels; the surface behind them has device pixels, so text and
 * thin lines are as sharp as cairo in a plain `Gtk.DrawingArea` (ADR 0107).
 *
 * `installGlobals()` must run BEFORE the app code that expects the browser globals:
 * ```ts
 * const widget = new Canvas2DBridge();
 * widget.installGlobals();
 * widget.onReady((canvas, ctx) => { … });
 * window.set_child(widget);
 * ```
 *
 * No custom 'resize' signal: the one inherited from Gtk.Widget has the same shape as
 * Gtk.GLArea's, so `widget.connect('resize', …)` is one pattern across both bridges.
 */
export const Canvas2DBridge = GObject.registerClass(
    { GTypeName: 'GjsifyCanvas2DBridge' },
    class Canvas2DBridge extends Gtk.DrawingArea {
        _canvas: GjsifyHTMLCanvasElement | null = null;
        _ctx: CanvasRenderingContext2D | null = null;
        _readyCallbacks: Canvas2DReadyCallback[] = [];
        _resizeCallbacks: ((w: number, h: number) => void)[] = [];
        _tickCallbackId: number | null = null;
        _frames = new AnimationFrames();

        constructor(params?: Partial<Gtk.DrawingArea.ConstructorProps>) {
            super(params);
            this._connectToGtk();

            this.connect('unrealize', () => {
                if (this._tickCallbackId !== null) {
                    this.remove_tick_callback(this._tickCallbackId);
                    this._tickCallbackId = null;
                }
                this._frames.clear();
                if (this._ctx) {
                    this._ctx._dispose();
                }
                this._canvas = null;
                this._ctx = null;
            });
        }

        /**
         * What GTK keeps for as long as the widget lives. In a method without a function of its own
         * that uses `this`: a bundler may write these calls out in place, and every function in them
         * then holds the scope around the call, which in the constructor holds the widget.
         */
        _connectToGtk(): void {
            this.set_draw_func(drawCanvas);
            // A move to another monitor changes the scale but not the allocation, and GTK may
            // keep the render node: redraw. A fractional change is only told by the surface.
            this.connect('notify::scale-factor', queueRedraw);
            this.connect('realize', watchSurfaceScale);

            // captureKeys: stops GTK focus traversal from consuming arrow/Enter keys.
            attachEventControllers(this, weakElement(this, canvasOf), { captureKeys: true });
        }

        /** @internal Draw function called by GTK. Blits the Cairo surface to screen. */
        _onDraw(_area: Gtk.DrawingArea, cr: Cairo.Context, width: number, height: number): void {
            // Dimensions are NOT synced once onReady has fired: a ready callback may have
            // set its own canvas size for a static render, and syncing would clear the
            // surface it just drew into.
            const scale = scaleOf(this);
            if (!this._canvas) {
                this._canvas = new GjsifyHTMLCanvasElement();
                this._canvas.width = width;
                this._canvas.height = height;
                this._ctx = this._canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
                if (this._ctx) {
                    this._ctx._setDeviceScale(scale);
                    for (const cb of this._readyCallbacks) {
                        cb(this._canvas as unknown as BridgeCanvas, this._ctx);
                    }
                    this._readyCallbacks = [];
                }
            } else {
                // First, so that a resize in the same frame is redrawn at the new scale.
                const rescaled = this._ctx?._setDeviceScale(scale) ?? false;
                // The widget was resized. Gtk.DrawingArea already emits the inherited
                // 'resize' signal itself; the DOM event, the ResizeObserver notification
                // (ancestor walk included, for Excalibur's FillContainer mode) and the
                // onResize callbacks are what this adds.
                const resized = this._canvas.width !== width || this._canvas.height !== height;
                if (resized) {
                    this._canvas.width = width;
                    this._canvas.height = height;
                }
                // A new scale asks the same way: until the app draws again, what it shows is
                // only resampled.
                if (resized || rescaled) {
                    this._canvas.dispatchEvent(new Event('resize'));
                    notifyElementResize(this._canvas, width, height);
                    for (const cb of this._resizeCallbacks) {
                        cb(width, height);
                    }
                }
            }

            if (this._ctx) {
                const surface = this._ctx._getSurface();
                cr.setSourceSurface(surface, 0, 0);
                cr.paint();
            }
        }

        /** The HTMLCanvasElement backing this widget. Available after the first draw. */
        get canvas(): BridgeCanvas | null {
            return this._canvas as unknown as BridgeCanvas | null;
        }

        /** The 2D rendering context; available after the first draw. */
        getContext(_id: '2d'): CanvasRenderingContext2D | null {
            return this._ctx;
        }

        /** Runs `cb` once the 2D context is ready — synchronously if it already is. */
        onReady(cb: Canvas2DReadyCallback): void {
            if (this._canvas && this._ctx) {
                cb(this._canvas as unknown as BridgeCanvas, this._ctx);
                return;
            }
            this._readyCallbacks.push(cb);
        }

        /**
         * Runs `cb` on every GTK resize, with the canvas dimensions already updated. Call
         * `queue_draw()` after re-rendering to push the new surface to screen.
         */
        onResize(cb: (width: number, height: number) => void): void {
            this._resizeCallbacks.push(cb);
        }

        /** Browser `requestAnimationFrame`, driven by the vsync-synced GTK frame clock. */
        requestAnimationFrame(cb: FrameCallback): number {
            const handle = this._frames.request(cb);
            this._tickCallbackId ??= this.add_tick_callback(runFrame);
            // Without this, a rAF issued during the paint phase (e.g. from onReady) may
            // never make the frame clock tick again.
            this.queue_draw();
            return handle;
        }

        /** Browser `cancelAnimationFrame`: that handle only, and nothing when it is stale. */
        cancelAnimationFrame(handle: number): void {
            this._frames.cancel(handle);
        }

        /**
         * Sets the browser globals `requestAnimationFrame` and `cancelAnimationFrame`, so that
         * browser-targeted code works unchanged on GJS. `performance` is there from the import and is never replaced: it is
         * one clock for the whole process.
         */
        installGlobals(): void {
            interface _RafGlobals {
                requestAnimationFrame?: (cb: FrameCallback) => number;
                cancelAnimationFrame?: (handle: number) => void;
            }
            const g = globalThis as unknown as _RafGlobals;

            g.requestAnimationFrame = (cb: FrameCallback) => this.requestAnimationFrame(cb);
            g.cancelAnimationFrame = (handle: number) => this.cancelAnimationFrame(handle);
        }
    },
);

export type Canvas2DBridge = InstanceType<typeof Canvas2DBridge>;
