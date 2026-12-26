// Image-data (pixel ops) methods for CanvasRenderingContext2D.
// Reference: refs/node-canvas — Canvas 2D ImageData API.
// Original: see canvas-rendering-context-2d.ts pre-split.

import Cairo from 'cairo';

import type { CanvasRenderingContext2D } from '../canvas-rendering-context-2d.js';
import { OurImageData, toLong } from '../image-data.js';
import { getCanvasPixelBridge } from '../pixel-bridge.js';

export interface PixelMethods {
    createImageData(sw: number, sh: number): OurImageData;
    createImageData(imagedata: OurImageData): OurImageData;
    getImageData(sx: number, sy: number, sw: number, sh: number): OurImageData;
    putImageData(
        imageData: OurImageData,
        dx: number,
        dy: number,
        dirtyX?: number,
        dirtyY?: number,
        dirtyWidth?: number,
        dirtyHeight?: number,
    ): void;
}

declare module '../canvas-rendering-context-2d.js' {
    interface CanvasRenderingContext2D extends PixelMethods {}
}

const pixelMethods: PixelMethods & ThisType<CanvasRenderingContext2D> = {
    createImageData(this: CanvasRenderingContext2D, swOrImageData: number | OurImageData, sh?: number): OurImageData {
        if (typeof swOrImageData !== 'object') {
            return new OurImageData(Math.abs(toLong(swOrImageData)), Math.abs(toLong(sh)));
        }
        return new OurImageData(swOrImageData.width, swOrImageData.height);
    },

    getImageData(this: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number): OurImageData {
        let x = toLong(sx);
        let y = toLong(sy);
        let width = toLong(sw);
        let height = toLong(sh);
        // A negative size moves the origin; the pixels keep their order.
        if (width < 0) {
            x += width;
            width = -width;
        }
        if (height < 0) {
            y += height;
            height = -height;
        }
        // Throws IndexSizeError for a zero size; the pixels start as transparent black.
        const image = new OurImageData(width, height);

        this._ensureSurface();
        const surface = this._canvasSurface(true);

        // GDK leaves what lies outside the surface undefined: read only the overlap.
        const left = Math.max(x, 0);
        const top = Math.max(y, 0);
        const columns = Math.min(x + width, surface.getWidth()) - left;
        const rows = Math.min(y + height, surface.getHeight()) - top;
        if (columns <= 0 || rows <= 0) return image;

        // Cairo exposes no pixel accessor in GJS — read through the platform
        // pixel bridge (GDK's `pixbuf_get_from_surface` today).
        const pixbuf = getCanvasPixelBridge().imageFromSurface(surface, left, top, columns, rows);
        if (!pixbuf) return image;

        const pixels = pixbuf.get_pixels();
        const hasAlpha = pixbuf.get_has_alpha();
        const rowstride = pixbuf.get_rowstride();
        const nChannels = pixbuf.get_n_channels();
        const out = image.data;

        for (let row = 0; row < rows; row++) {
            for (let column = 0; column < columns; column++) {
                const srcIdx = row * rowstride + column * nChannels;
                const dstIdx = ((top - y + row) * width + (left - x + column)) * 4;
                out[dstIdx] = pixels[srcIdx]; // R
                out[dstIdx + 1] = pixels[srcIdx + 1]; // G
                out[dstIdx + 2] = pixels[srcIdx + 2]; // B
                out[dstIdx + 3] = hasAlpha ? pixels[srcIdx + 3] : 255; // A
            }
        }

        return image;
    },

    putImageData(
        this: CanvasRenderingContext2D,
        imageData: OurImageData,
        dx: number,
        dy: number,
        dirtyX?: number,
        dirtyY?: number,
        dirtyWidth?: number,
        dirtyHeight?: number,
    ): void {
        const x0 = toLong(dx);
        const y0 = toLong(dy);
        let sx = toLong(dirtyX ?? 0);
        let sy = toLong(dirtyY ?? 0);
        let sw = toLong(dirtyWidth ?? imageData.width);
        let sh = toLong(dirtyHeight ?? imageData.height);

        // Normalise the dirty rectangle, then clip it to the source.
        if (sw < 0) {
            sx += sw;
            sw = -sw;
        }
        if (sh < 0) {
            sy += sh;
            sh = -sh;
        }
        if (sx < 0) {
            sw += sx;
            sx = 0;
        }
        if (sy < 0) {
            sh += sy;
            sy = 0;
        }
        sw = Math.min(sw, imageData.width - sx);
        sh = Math.min(sh, imageData.height - sy);
        if (sw <= 0 || sh <= 0) return;

        this._ensureSurface();

        const srcData = imageData.data;
        const srcWidth = imageData.width;

        // Create a temporary buffer for the dirty region (RGBA, no padding)
        const regionData = new Uint8Array(sw * sh * 4);
        for (let y = 0; y < sh; y++) {
            for (let x = 0; x < sw; x++) {
                const srcIdx = ((sy + y) * srcWidth + (sx + x)) * 4;
                const dstIdx = (y * sw + x) * 4;
                regionData[dstIdx] = srcData[srcIdx];
                regionData[dstIdx + 1] = srcData[srcIdx + 1];
                regionData[dstIdx + 2] = srcData[srcIdx + 2];
                regionData[dstIdx + 3] = srcData[srcIdx + 3];
            }
        }

        // putImageData ignores transform, clip and compositing, and leaves the current
        // path alone: write through a context of its own.
        const cr = new Cairo.Context(this._surface);
        cr.setOperator(Cairo.Operator.SOURCE);
        getCanvasPixelBridge().setSourcePixels(cr, regionData, sw, sh, x0 + sx, y0 + sy);
        // One canvas pixel is a block of surface pixels on a scaled canvas: keep its edges hard.
        if (this._deviceScale !== 1) (cr.getSource() as Cairo.SurfacePattern).setFilter(Cairo.Filter.NEAREST);
        cr.rectangle(x0 + sx, y0 + sy, sw, sh);
        cr.fill();
        cr.$dispose();
    },
};

/** Install pixel-ops (ImageData) methods on CanvasRenderingContext2D.prototype. */
export function installPixelMethods(proto: object): void {
    Object.assign(proto, pixelMethods);
}
