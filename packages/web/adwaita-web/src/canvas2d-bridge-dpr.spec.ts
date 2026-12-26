// <gjsify-canvas2d-bridge> on a HiDPI screen (ADR 0107): a device-pixel backing behind a canvas
// that answers in logical pixels. `devicePixelRatio` is overridden, so any machine runs it.
import { describe, expect, it } from '@gjsify/unit';

import type { Canvas2DBridgeElement } from './canvas2d/canvas2d-bridge.js';

const WIDTH = 40;
const HEIGHT = 20;

function setRatio(ratio: number): void {
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => ratio });
}

function restoreRatio(): void {
    delete (window as { devicePixelRatio?: number }).devicePixelRatio;
}

async function mount(ratio: number) {
    setRatio(ratio);
    const host = document.createElement('div');
    host.style.width = `${WIDTH}px`;
    host.style.height = `${HEIGHT}px`;
    document.body.appendChild(host);
    const el = document.createElement('gjsify-canvas2d-bridge') as Canvas2DBridgeElement;
    el.style.width = '100%';
    el.style.height = '100%';
    host.appendChild(el);
    const { canvas, ctx } = await new Promise<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }>((resolve) =>
        el.onReady((c, x) => resolve({ canvas: c as never, ctx: x as never })),
    );
    return { el, host, canvas, ctx };
}

/** The backing store's size, which the canvas's own `width`/`height` no longer answer. */
function backing(canvas: HTMLCanvasElement): [number, number] {
    const native = (name: 'width' | 'height'): number =>
        Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, name)!.get!.call(canvas) as number;
    return [native('width'), native('height')];
}

/** Device pixels along a row, read past the logical face. */
function deviceRow(ctx: CanvasRenderingContext2D, x: number, y: number, count: number): number[] {
    const data = CanvasRenderingContext2D.prototype.getImageData.call(ctx, x, y, count, 1).data;
    return Array.from({ length: count }, (_, i) => data[i * 4 + 3]!);
}

function values(matrix: DOMMatrix): number[] {
    return [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f];
}

export const Canvas2DBridgeDprTest = async () => {
    await describe('<gjsify-canvas2d-bridge> at devicePixelRatio > 1', async () => {
        for (const ratio of [2, 1.5]) {
            await it(`backs ${ratio}x with device pixels and answers in logical ones`, async () => {
                const { host, canvas } = await mount(ratio);
                expect([canvas.width, canvas.height]).toStrictEqual([WIDTH, HEIGHT]);
                expect(backing(canvas)).toStrictEqual([WIDTH * ratio, HEIGHT * ratio]);
                expect(canvas.getBoundingClientRect().width).toBe(WIDTH);
                canvas.width = 30;
                expect(canvas.width).toBe(30);
                expect(backing(canvas)[0]).toBe(30 * ratio);
                host.remove();
                restoreRatio();
            });
        }

        await it('draws a half-pixel line as one solid device pixel', async () => {
            const { host, ctx } = await mount(2);
            ctx.fillRect(2, 0, 0.5, 4);
            expect(deviceRow(ctx, 3, 0, 3)).toStrictEqual([0, 255, 0]);
            host.remove();
            restoreRatio();
        });

        await it('keeps the transform calls in logical coordinates', async () => {
            const { host, ctx } = await mount(2);
            expect(values(ctx.getTransform())).toStrictEqual([1, 0, 0, 1, 0, 0]);
            ctx.translate(3, 4);
            expect(values(ctx.getTransform())).toStrictEqual([1, 0, 0, 1, 3, 4]);
            ctx.setTransform(2, 0, 0, 2, 5, 6);
            expect(values(ctx.getTransform())).toStrictEqual([2, 0, 0, 2, 5, 6]);
            ctx.setTransform(ctx.getTransform());
            expect(values(ctx.getTransform())).toStrictEqual([2, 0, 0, 2, 5, 6]);
            ctx.resetTransform();
            expect(values(ctx.getTransform())).toStrictEqual([1, 0, 0, 1, 0, 0]);
            ctx.translate(1, 1);
            ctx.setTransform();
            expect(values(ctx.getTransform())).toStrictEqual([1, 0, 0, 1, 0, 0]);
            host.remove();
            restoreRatio();
        });

        for (const ratio of [2, 1.5]) {
            await it(`reads and writes canvas pixels at ${ratio}x`, async () => {
                const { host, ctx } = await mount(ratio);
                const image = ctx.createImageData(3, 3);
                for (let i = 0; i < image.data.length; i++) image.data[i] = i % 4 === 3 ? 255 : (i * 37) % 256;
                ctx.putImageData(image, 4, 5);
                const read = ctx.getImageData(4, 5, 3, 3);
                expect([read.width, read.height]).toStrictEqual([3, 3]);
                expect(Array.from(read.data)).toStrictEqual(Array.from(image.data));
                expect(Array.from(ctx.getImageData(7, 8, -3, -3).data)).toStrictEqual(Array.from(image.data));
                expect(() => ctx.getImageData(0, 0, 0, 1)).toThrow();
                host.remove();
                restoreRatio();
            });
        }

        await it('draws a bridge canvas at its logical size, onto itself and elsewhere', async () => {
            const { host, canvas, ctx } = await mount(2);
            ctx.fillRect(0, 0, 4, 4);

            const other = document.createElement('canvas').getContext('2d')!;
            other.drawImage(canvas, 0, 0);
            expect(other.getImageData(3, 3, 1, 1).data[3]).toBe(255);
            expect(other.getImageData(4, 4, 1, 1).data[3]).toBe(0);
            other.clearRect(0, 0, 300, 150);
            other.drawImage(canvas, 0, 0, 4, 4, 10, 10, 4, 4);
            expect(other.getImageData(13, 13, 1, 1).data[3]).toBe(255);
            expect(other.getImageData(14, 14, 1, 1).data[3]).toBe(0);

            ctx.drawImage(canvas, 10, 0);
            expect(ctx.getImageData(13, 3, 1, 1).data[3]).toBe(255);
            expect(ctx.getImageData(14, 4, 1, 1).data[3]).toBe(0);

            other.clearRect(0, 0, 300, 150);
            other.fillStyle = other.createPattern(canvas, 'no-repeat')!;
            other.fillRect(0, 0, 100, 100);
            expect(other.getImageData(3, 3, 1, 1).data[3]).toBe(255);
            expect(other.getImageData(4, 4, 1, 1).data[3]).toBe(0);
            host.remove();
            restoreRatio();
        });

        await it('exports the logical size', async () => {
            const { host, canvas } = await mount(2);
            const image = new Image();
            image.src = canvas.toDataURL();
            await image.decode();
            expect([image.naturalWidth, image.naturalHeight]).toStrictEqual([WIDTH, HEIGHT]);
            const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
            const bitmap = await createImageBitmap(blob!);
            expect([bitmap.width, bitmap.height]).toStrictEqual([WIDTH, HEIGHT]);
            host.remove();
            restoreRatio();
        });

        await it('takes shadows, filters and hit points in canvas pixels', async () => {
            const { host, ctx } = await mount(2);
            ctx.shadowOffsetX = 5;
            ctx.shadowBlur = 0;
            ctx.shadowColor = 'black';
            expect(ctx.shadowOffsetX).toBe(5);
            ctx.fillRect(0, 0, 2, 2);
            expect(ctx.getImageData(6, 1, 1, 1).data[3]).toBe(255);
            ctx.filter = 'blur(3px)';
            expect(ctx.filter).toBe('blur(3px)');
            ctx.translate(10, 10);
            ctx.beginPath();
            ctx.rect(0, 0, 4, 4);
            expect(ctx.isPointInPath(12, 12)).toBe(true);
            expect(ctx.isPointInPath(2, 2)).toBe(false);
            expect(ctx.isPointInStroke(10, 12)).toBe(true);
            host.remove();
            restoreRatio();
        });

        await it('a ratio change keeps pixels, state and transform and asks for a redraw', async () => {
            const { el, host, canvas, ctx } = await mount(1);
            ctx.fillStyle = '#ff0000';
            ctx.fillRect(0, 0, 4, 4);
            ctx.translate(2, 2);
            ctx.lineWidth = 3;
            ctx.setLineDash([1, 2]);
            ctx.shadowOffsetX = 5;
            const redraws: number[][] = [];
            let signals = 0;
            el.onResize((width, height) => redraws.push([width, height]));
            el.connect('resize', () => signals++);

            setRatio(2);
            // The same allocation again, as the observer or the ratio watch would report it.
            (el as unknown as { _allocated(width: number, height: number): void })._allocated(WIDTH, HEIGHT);

            expect(backing(canvas)).toStrictEqual([WIDTH * 2, HEIGHT * 2]);
            expect(redraws).toStrictEqual([[WIDTH, HEIGHT]]);
            expect(signals).toBe(0);
            expect(values(ctx.getTransform())).toStrictEqual([1, 0, 0, 1, 2, 2]);
            expect(ctx.fillStyle).toBe('#ff0000');
            expect(ctx.lineWidth).toBe(3);
            expect(ctx.getLineDash()).toStrictEqual([1, 2]);
            expect(ctx.shadowOffsetX).toBe(5);
            expect(Array.from(ctx.getImageData(1, 1, 1, 1).data)).toStrictEqual([255, 0, 0, 255]);
            host.remove();
            restoreRatio();
        });
    });
};
