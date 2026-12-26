// A canvas shown on a HiDPI screen: the surface has device pixels, every coordinate stays in
// canvas pixels (ADR 0107). The pixels are read off the surface itself, at its own resolution.

import { describe, expect, it } from '@gjsify/unit';
import Cairo from 'cairo';
import Gdk from 'gi://Gdk?version=4.0';

import { CanvasRenderingContext2D } from './canvas-rendering-context-2d.js';

type Ctx = CanvasRenderingContext2D;

function context(width: number, height: number, scale: number): Ctx {
    const ctx = new CanvasRenderingContext2D({ width, height });
    ctx._setDeviceScale(scale);
    return ctx;
}

/** Alpha of the surface pixel (x, y), in SURFACE coordinates. */
function surfaceAlpha(ctx: Ctx, x: number, y: number): number {
    const surface = ctx._getSurface();
    surface.flush();
    const raw = new Cairo.ImageSurface(Cairo.Format.ARGB32, surface.getWidth(), surface.getHeight());
    const cr = new Cairo.Context(raw);
    const [sx, sy] = surface.getDeviceScale();
    cr.scale(sx ?? 1, sy ?? 1);
    cr.setSourceSurface(surface, 0, 0);
    cr.paint();
    cr.$dispose();
    const alpha = Gdk.pixbuf_get_from_surface(raw, x, y, 1, 1)!.get_pixels()[3]!;
    raw.finish();
    return alpha;
}

const canvasAlpha = (ctx: Ctx, x: number, y: number): number => ctx.getImageData(x, y, 1, 1).data[3]!;

export default async () => {
    await describe('CanvasRenderingContext2D on a scaled surface', async () => {
        await it('backs 20x10 canvas pixels with 40x20 and 30x15 surface pixels', () => {
            for (const [scale, width, height] of [
                [2, 40, 20],
                [1.5, 30, 15],
            ] as const) {
                const ctx = context(20, 10, scale);
                expect(ctx._getSurface().getWidth()).toBe(width);
                expect(ctx._getSurface().getHeight()).toBe(height);
            }
        });

        await it('draws a half canvas pixel as one hard surface pixel at scale 2', () => {
            const ctx = context(20, 10, 2);
            ctx.fillRect(3, 3, 0.5, 0.5);
            expect(surfaceAlpha(ctx, 6, 6)).toBe(255);
            expect(surfaceAlpha(ctx, 7, 6)).toBe(0);
        });

        await it('keeps coordinates in canvas pixels', () => {
            const ctx = context(20, 10, 2);
            ctx.fillRect(2, 2, 3, 3);
            expect(canvasAlpha(ctx, 4, 4)).toBe(255);
            expect(canvasAlpha(ctx, 5, 5)).toBe(0);
            expect(surfaceAlpha(ctx, 9, 9)).toBe(255);
            expect(surfaceAlpha(ctx, 10, 10)).toBe(0);
        });

        await it('reads back what putImageData wrote, at scales 1.5 and 2', () => {
            for (const scale of [1.5, 2]) {
                const ctx = context(8, 8, scale);
                const written = ctx.createImageData(8, 8);
                for (let i = 0; i < written.data.length; i += 4) {
                    written.data.set([(i / 4) * 3, 255 - i / 4, i % 8 === 0 ? 0 : 200, 255], i);
                }
                ctx.putImageData(written, 0, 0);
                expect(Array.from(ctx.getImageData(0, 0, 8, 8).data).join()).toBe(Array.from(written.data).join());
            }
        });

        await it('draws a scaled canvas onto another at full resolution, and at canvas size', () => {
            const source = context(20, 10, 2);
            source.fillRect(3, 3, 0.5, 0.5);
            const canvas = { width: 20, height: 10, getContext: () => source };
            const sharp = context(20, 10, 2);
            sharp.drawImage(canvas as never, 0, 0);
            expect(surfaceAlpha(sharp, 6, 6)).toBe(255);
            expect(surfaceAlpha(sharp, 7, 6)).toBe(0);

            const block = context(20, 10, 2);
            block.fillRect(2, 2, 2, 2);
            const offscreen = context(20, 10, 1);
            offscreen.drawImage({ width: 20, height: 10, getContext: () => block } as never, 0, 0);
            expect(canvasAlpha(offscreen, 3, 3)).toBe(255);
            expect(canvasAlpha(offscreen, 4, 4)).toBe(0);
        });

        await it('tiles a pattern of a scaled canvas in canvas pixels', () => {
            const tile = context(4, 4, 2);
            tile.fillRect(0, 0, 2, 2);
            const ctx = context(8, 8, 1);
            ctx.fillStyle = ctx.createPattern({ width: 4, height: 4, getContext: () => tile } as never, 'repeat')!;
            ctx.fillRect(0, 0, 8, 8);
            expect(canvasAlpha(ctx, 5, 5)).toBe(255);
            expect(canvasAlpha(ctx, 2, 2)).toBe(0);
        });

        await it('carries pixels and transform over to a new scale', () => {
            const ctx = context(20, 10, 1);
            ctx.translate(2, 1);
            ctx.fillRect(0, 0, 2, 2);
            expect(ctx._setDeviceScale(2)).toBeTruthy();
            expect(ctx._setDeviceScale(2)).toBeFalsy();
            expect(canvasAlpha(ctx, 3, 2)).toBe(255);
            expect(ctx.getTransform().e).toBe(2);
            expect(ctx.getTransform().f).toBe(1);
        });
    });
};
