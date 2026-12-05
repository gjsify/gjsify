import { describe, expect, it } from '@gjsify/unit';
import { develIconSvg } from './devel-icon.js';

const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128"><rect width="128" height="128" fill="#3584e4"/></svg>';

export default async () => {
    await describe('devel icon', async () => {
        await it('is deterministic', async () => {
            expect(develIconSvg(svg)).toBe(develIconSvg(svg));
        });

        await it('keeps the source and adds a clipped stripe in the lower part', async () => {
            const out = develIconSvg(svg);
            expect(out.startsWith(svg.slice(0, svg.lastIndexOf('</svg>')))).toBe(true);
            expect(out.endsWith('</svg>')).toBe(true);
            expect(out).toContain('clip-path="url(#gjsify-devel-clip)"');
            expect(out).toContain('rotate(-45)');
            expect(out).toContain('#f6d32d');
            expect(out).toContain('y="89.6"');
        });

        await it('sizes the stripe from width/height when there is no viewBox, honouring a viewBox origin', async () => {
            expect(develIconSvg('<svg width="64" height="64"></svg>')).toContain('y="44.8"');
            expect(develIconSvg('<svg viewBox="10 20 100 100"></svg>')).toContain('y="90"');
        });

        await it('refuses what is not an SVG or has no area', async () => {
            expect(() => develIconSvg('<html></html>')).toThrow('not an SVG');
            expect(() => develIconSvg('<svg></svg>')).toThrow('no area');
        });
    });
};
