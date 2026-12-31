// A matrix that mirrors, given whole to setTransform() or transform(). Shared by
// the GJS and the browser entry, so native canvas holds the same expectations.

import { describe, it, expect } from '@gjsify/unit';

type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

export default async (makeCtx: (width: number, height: number) => CanvasRenderingContext2D) => {
    /** A 4x4 canvas with an "L" of whole pixels, which looks different in each of the eight ways to turn or mirror it. */
    const drawn = (place: (ctx: CanvasRenderingContext2D) => void): string[] => {
        const ctx = makeCtx(4, 4);
        place(ctx);
        ctx.fillStyle = '#f00';
        ctx.fillRect(0, 0, 1, 3);
        ctx.fillRect(1, 2, 1, 1);
        const { data } = ctx.getImageData(0, 0, 4, 4);
        return [0, 4, 8, 12].map((row) =>
            [0, 1, 2, 3].map((x) => (data[(row + x) * 4 + 3] > 127 ? '#' : '.')).join(''),
        );
    };

    const matrixAfter = (place: (ctx: CanvasRenderingContext2D) => void): number[] => {
        const ctx = makeCtx(4, 4);
        place(ctx);
        const { a, b, c, d, e, f } = ctx.getTransform();
        // `+ 0` turns -0 into 0.
        return [a, b, c, d, e, f].map((n) => Math.round(n * 1e6) / 1e6 + 0);
    };

    await describe('CanvasRenderingContext2D — mirrored matrices', async () => {
        await it('draws the plain picture the others are measured by', async () => {
            expect(drawn(() => {})).toStrictEqual(['#...', '#...', '##..', '....']);
        });

        await it('mirrors left and right', async () => {
            const mirrored = ['...#', '...#', '..##', '....'];
            expect(drawn((ctx) => ctx.setTransform(-1, 0, 0, 1, 4, 0))).toStrictEqual(mirrored);
            expect(drawn((ctx) => ctx.setTransform({ a: -1, b: 0, c: 0, d: 1, e: 4, f: 0 }))).toStrictEqual(mirrored);
        });

        await it('mirrors top and bottom', async () => {
            expect(drawn((ctx) => ctx.setTransform(1, 0, 0, -1, 0, 4))).toStrictEqual(['....', '##..', '#...', '#...']);
        });

        await it('mirrors and turns by a quarter', async () => {
            expect(drawn((ctx) => ctx.setTransform(0, 1, 1, 0, 0, 0))).toStrictEqual(['###.', '..#.', '....', '....']);
            expect(drawn((ctx) => ctx.setTransform(0, -1, -1, 0, 4, 4))).toStrictEqual([
                '....',
                '....',
                '.#..',
                '.###',
            ]);
        });

        await it('mirrors on top of another matrix, and twice is not at all', async () => {
            const over = (...mirrors: Matrix[]) =>
                drawn((ctx) => {
                    ctx.translate(1, 1);
                    for (const mirror of mirrors) ctx.transform(...mirror);
                });
            expect(over([-1, 0, 0, 1, 2, 0])).toStrictEqual(['....', '..#.', '..#.', '.##.']);
            expect(over([-1, 0, 0, 1, 2, 0], [-1, 0, 0, 1, 2, 0])).toStrictEqual(['....', '.#..', '.#..', '.##.']);
        });

        await it('gives back from getTransform() what was set', async () => {
            const matrices: Matrix[] = [
                [-1, 0, 0, 1, 4, 0],
                [1, 0, 0, -1, 0, 4],
                [-2, 0, 0, 3, 5, 7],
                [0, 1, 1, 0, 0, 0],
                [1.6, 1.2, 1.8, -2.4, 1, 2],
            ];
            for (const matrix of matrices) {
                expect(matrixAfter((ctx) => ctx.setTransform(...matrix))).toStrictEqual(matrix);
            }
        });
    });
};
