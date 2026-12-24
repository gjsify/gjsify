// Argument conversion, errors and rectangle edges of ImageData, createImageData,
// getImageData and putImageData. Shared by the GJS and the browser entry, so
// native canvas holds the same expectations.
//
// Ported from refs/wpt/html/canvas/element/pixel-manipulation/
//   2d.imageData.{create2.{double,zero,negative,nonfinite},get.{double,zero,
//   nonfinite,source.negative,source.outside},put.{nonfinite,dirty.negative,
//   dirty.outside},object.ctor.{array.bounds,size.bounds}}.html
// Original: Copyright (c) Web Platform Tests contributors. 3-Clause BSD.

import { describe, it, expect } from '@gjsify/unit';

export interface ImageDataSubject {
    makeCtx(width: number, height: number): CanvasRenderingContext2D;
    ImageData: typeof ImageData;
}

function errorName(fn: () => unknown): string {
    try {
        fn();
    } catch (error) {
        return (error as Error).name;
    }
    return 'no error';
}

const size = (img: ImageData): string => `${img.width}x${img.height} (${img.data.length})`;

const pixel = (img: ImageData, x: number, y: number): string =>
    Array.from(img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)).join(',');

const RED = '255,0,0,255';
const BLUE = '0,0,255,255';
const CLEAR = '0,0,0,0';

export default async ({ makeCtx, ImageData }: ImageDataSubject) => {
    /** 4x4 context, all blue except one red pixel at (1, 1). */
    const marked = () => {
        const ctx = makeCtx(4, 4);
        ctx.fillStyle = '#00f';
        ctx.fillRect(0, 0, 4, 4);
        ctx.fillStyle = '#f00';
        ctx.fillRect(1, 1, 1, 1);
        return ctx;
    };

    /** Put a red 2x2 ImageData on a blue 4x4 canvas and list the red pixels. */
    const redAfterPut = (...args: number[]): string => {
        const ctx = makeCtx(4, 4);
        ctx.fillStyle = '#00f';
        ctx.fillRect(0, 0, 4, 4);
        const src = ctx.createImageData(2, 2);
        for (let i = 0; i < src.data.length; i += 4) src.data.set([255, 0, 0, 255], i);
        (ctx.putImageData as (img: ImageData, ...rest: number[]) => void).call(ctx, src, ...args);
        const out = ctx.getImageData(0, 0, 4, 4);
        const red: string[] = [];
        for (let y = 0; y < 4; y++) {
            for (let x = 0; x < 4; x++) {
                if (pixel(out, x, y) === RED) red.push(`${x}:${y}`);
                else expect(pixel(out, x, y)).toBe(BLUE);
            }
        }
        return red.join(' ');
    };

    await describe('ImageData arguments', async () => {
        await it('new ImageData(sw, sh) truncates to unsigned long', async () => {
            expect(size(new ImageData(12.5, 3.9))).toBe('12x3 (144)');
        });

        await it('new ImageData(sw, sh) throws IndexSizeError for a size that converts to 0', async () => {
            expect(errorName(() => new ImageData(0, 1))).toBe('IndexSizeError');
            expect(errorName(() => new ImageData(1, 0.5))).toBe('IndexSizeError');
            expect(errorName(() => new ImageData(NaN, 1))).toBe('IndexSizeError');
        });

        await it('new ImageData(data, sw, sh) truncates sw and sh', async () => {
            expect(size(new ImageData(new Uint8ClampedArray(24), 2.9, 3.9))).toBe('2x3 (24)');
        });

        await it('new ImageData(data, sw, sh) names what does not fit', async () => {
            const make = (length: number, sw: number, sh?: number) =>
                errorName(() => new ImageData(new Uint8ClampedArray(length), sw, sh));
            expect(make(0, 1)).toBe('InvalidStateError');
            expect(make(3, 1)).toBe('InvalidStateError');
            expect(make(4, 0)).toBe('IndexSizeError');
            expect(make(12, 2)).toBe('IndexSizeError');
            expect(make(4, 1, 2)).toBe('IndexSizeError');
        });

        await it('createImageData truncates toward zero and takes the magnitude', async () => {
            const ctx = makeCtx(4, 4);
            expect(size(ctx.createImageData(12.5, 3.5))).toBe('12x3 (144)');
            expect(size(ctx.createImageData(-10.01, -10.99))).toBe('10x10 (400)');
        });

        await it('createImageData throws IndexSizeError for a size that truncates to 0', async () => {
            const ctx = makeCtx(4, 4);
            expect(errorName(() => ctx.createImageData(10, 0))).toBe('IndexSizeError');
            expect(errorName(() => ctx.createImageData(0.99, 10))).toBe('IndexSizeError');
        });

        await it('createImageData throws TypeError outside [EnforceRange] long', async () => {
            const ctx = makeCtx(4, 4);
            expect(errorName(() => ctx.createImageData(NaN, 1))).toBe('TypeError');
            expect(errorName(() => ctx.createImageData(1, Infinity))).toBe('TypeError');
            expect(errorName(() => ctx.createImageData(2 ** 31, 1))).toBe('TypeError');
        });

        await it('getImageData accepts a fractional size', async () => {
            const ctx = marked();
            expect(size(ctx.getImageData(0, 0, 2.5, 3.9))).toBe('2x3 (24)');
        });

        await it('getImageData truncates the origin toward zero', async () => {
            const ctx = marked();
            expect(pixel(ctx.getImageData(1.9, 1.9, 1, 1), 0, 0)).toBe(RED);
            expect(pixel(ctx.getImageData(-0.9, -0.9, 2, 2), 1, 1)).toBe(RED);
        });

        await it('getImageData throws IndexSizeError for a size that truncates to 0', async () => {
            const ctx = makeCtx(4, 4);
            expect(errorName(() => ctx.getImageData(0, 0, 0, 1))).toBe('IndexSizeError');
            expect(errorName(() => ctx.getImageData(0, 0, 1, -0.99))).toBe('IndexSizeError');
        });

        await it('getImageData throws TypeError for a non-finite argument', async () => {
            const ctx = makeCtx(4, 4);
            expect(errorName(() => ctx.getImageData(NaN, 0, 1, 1))).toBe('TypeError');
            expect(errorName(() => ctx.getImageData(0, 0, Infinity, 1))).toBe('TypeError');
        });

        await it('getImageData normalises a negative size without mirroring', async () => {
            const img = marked().getImageData(3, 3, -2, -2);
            expect(size(img)).toBe('2x2 (16)');
            expect(pixel(img, 0, 0)).toBe(RED);
            expect(pixel(img, 1, 1)).toBe(BLUE);
        });

        await it('getImageData returns transparent black outside the canvas', async () => {
            const img = marked().getImageData(-1, -1, 6, 6);
            expect(pixel(img, 0, 0)).toBe(CLEAR);
            expect(pixel(img, 5, 5)).toBe(CLEAR);
            expect(pixel(img, 2, 2)).toBe(RED);
            expect(pixel(img, 4, 4)).toBe(BLUE);
        });

        await it('putImageData truncates dx and dy', async () => {
            expect(redAfterPut(1.9, 1.9)).toBe('1:1 2:1 1:2 2:2');
        });

        await it('putImageData truncates the dirty rectangle', async () => {
            expect(redAfterPut(1, 1, 0.9, 0.9, 1.9, 1.9)).toBe('1:1');
        });

        await it('putImageData throws TypeError for a non-finite argument', async () => {
            expect(errorName(() => redAfterPut(NaN, 0))).toBe('TypeError');
            expect(errorName(() => redAfterPut(0, 0, 0, 0, Infinity, 1))).toBe('TypeError');
        });

        await it('putImageData normalises a negative dirty size', async () => {
            expect(redAfterPut(1, 1, 2, 2, -1, -1)).toBe('2:2');
        });

        await it('putImageData clips an overhanging dirty rectangle to the source', async () => {
            expect(redAfterPut(1, 1, -1, -1, 9, 9)).toBe('1:1 2:1 1:2 2:2');
            expect(redAfterPut(1, 1, 1, 1, 9, 9)).toBe('2:2');
        });

        await it('putImageData writes nothing for an empty dirty rectangle', async () => {
            expect(redAfterPut(0, 0, 2, 0, 1, 1)).toBe('');
            expect(redAfterPut(0, 0, 0, 0, 0, 0)).toBe('');
        });

        await it('putImageData ignores the transform, the clip and the current path', async () => {
            const ctx = makeCtx(4, 4);
            ctx.translate(2, 2);
            ctx.beginPath();
            ctx.rect(1, 1, 1, 1);
            ctx.clip();
            ctx.beginPath();
            ctx.rect(0, 0, 1, 1);
            const src = ctx.createImageData(1, 1);
            src.data.set([255, 0, 0, 255]);
            ctx.putImageData(src, 0, 0);
            expect(pixel(ctx.getImageData(0, 0, 1, 1), 0, 0)).toBe(RED);
            // The path is still there: filling it paints inside the clip only.
            ctx.fillStyle = '#00f';
            ctx.rect(1, 1, 1, 1);
            ctx.fill();
            const out = ctx.getImageData(0, 0, 4, 4);
            expect(pixel(out, 0, 0)).toBe(RED);
            expect(pixel(out, 2, 2)).toBe(CLEAR);
            expect(pixel(out, 3, 3)).toBe(BLUE);
        });
    });
};
