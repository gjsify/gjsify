// The development profile's icon: the normal icon with the black-and-yellow construction stripe
// across its lower part, the way GNOME's App Icon Preview marks `<id>.Devel`. Composed as SVG so
// every raster size and every layout derives from it; the stripe is drawn here, not copied.
// Deterministic: the same icon in, the same bytes out (ids are fixed, no clock, no random).

const YELLOW = '#f6d32d';
const BLACK = '#1e1e1e';
const PREFIX = 'gjsify-devel';

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** The icon area: `viewBox` when there is one, else `width`/`height` from the origin. */
function iconBox(rootTag: string): Box {
    const viewBox = /\sviewBox\s*=\s*["']\s*([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([-\d.eE]+)\s*["']/.exec(
        rootTag,
    );
    if (viewBox !== null) {
        const [x, y, width, height] = viewBox.slice(1, 5).map(Number) as [number, number, number, number];
        if (width > 0 && height > 0) return { x, y, width, height };
    }
    const size = (name: string) => Number(new RegExp(`\\s${name}\\s*=\\s*["']([\\d.]+)(?:px)?["']`).exec(rootTag)?.[1]);
    const width = size('width');
    const height = size('height');
    if (width > 0 && height > 0) return { x: 0, y: 0, width, height };
    throw new Error(
        'gjsify ship: the icon SVG has neither a viewBox nor a width and height, so the Devel stripe has no area to sit in.',
    );
}

const round = (n: number) => String(Math.round(n * 1000) / 1000);

/** The SVG text of `svg` with the development stripe added. */
export function develIconSvg(svg: string): string {
    const root = /<svg\b[^>]*>/.exec(svg);
    const close = svg.lastIndexOf('</svg>');
    if (root === null || close === -1) throw new Error('gjsify ship: the icon is not an SVG document (no <svg> root).');
    const box = iconBox(root[0]);
    const unit = Math.min(box.width, box.height);
    const bandTop = box.y + box.height * 0.7;
    const bandHeight = box.height * 0.16;
    const period = unit * 0.1;
    const edge = unit * 0.012;
    const stripe = [
        `<defs>`,
        `<clipPath id="${PREFIX}-clip"><rect x="${round(box.x)}" y="${round(box.y)}" width="${round(box.width)}" height="${round(box.height)}"/></clipPath>`,
        `<pattern id="${PREFIX}-pattern" patternUnits="userSpaceOnUse" width="${round(period)}" height="${round(period)}" patternTransform="rotate(-45)">`,
        `<rect width="${round(period)}" height="${round(period)}" fill="${YELLOW}"/>`,
        `<rect width="${round(period / 2)}" height="${round(period)}" fill="${BLACK}"/>`,
        `</pattern>`,
        `</defs>`,
        `<g clip-path="url(#${PREFIX}-clip)">`,
        `<rect x="${round(box.x)}" y="${round(bandTop - edge)}" width="${round(box.width)}" height="${round(bandHeight + 2 * edge)}" fill="${BLACK}"/>`,
        `<rect x="${round(box.x)}" y="${round(bandTop)}" width="${round(box.width)}" height="${round(bandHeight)}" fill="url(#${PREFIX}-pattern)"/>`,
        `</g>`,
    ].join('');
    return `${svg.slice(0, close)}${stripe}${svg.slice(close)}`;
}
