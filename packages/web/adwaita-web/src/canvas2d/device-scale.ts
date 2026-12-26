// A `<canvas>` with a device-pixel backing that answers in logical pixels, for the bridge's
// HiDPI screens (ADR 0107). The canvas and its context stay the browser's own objects; what the
// 2D API specifies in CANVAS pixels (and therefore does not pass through the transform) is
// converted here, and everything else is covered by a base transform of `scale`.

interface Surface {
    /** Logical size: what `canvas.width/height` answer. */
    width: number;
    height: number;
    scale: number;
}

const SURFACES = new WeakMap<object, Surface>();

/** `drawImage` as the browser has it, for the copies made here. */
let nativeDrawImage: CanvasRenderingContext2D['drawImage'];
let patched = false;

/** The state a rescale carries over: resizing the backing store resets all of it. */
const STATE = [
    'direction',
    'fillStyle',
    'filter',
    'font',
    'fontKerning',
    'fontStretch',
    'fontVariantCaps',
    'globalAlpha',
    'globalCompositeOperation',
    'imageSmoothingEnabled',
    'imageSmoothingQuality',
    'letterSpacing',
    'lineCap',
    'lineDashOffset',
    'lineJoin',
    'lineWidth',
    'miterLimit',
    'shadowBlur',
    'shadowColor',
    'shadowOffsetX',
    'shadowOffsetY',
    'strokeStyle',
    'textAlign',
    'textBaseline',
    'textRendering',
    'wordSpacing',
] as const;

/** The setter's own rule for a canvas dimension: anything that is not one gives the default. */
function dimension(value: unknown, fallback: number): number {
    const number = Math.trunc(Number(value));
    return number >= 0 && number <= 2147483647 ? number : fallback;
}

function nativeProperty(target: object, name: string): PropertyDescriptor | undefined {
    for (let proto = Object.getPrototypeOf(target); proto; proto = Object.getPrototypeOf(proto)) {
        const found = Object.getOwnPropertyDescriptor(proto, name);
        if (found) return found;
    }
    return undefined;
}

/** A canvas-resolution copy of a scaled canvas. */
function logicalCopy(canvas: HTMLCanvasElement, { width, height, scale }: Surface): HTMLCanvasElement {
    const copy = canvas.ownerDocument.createElement('canvas');
    copy.width = width;
    copy.height = height;
    if (width && height) {
        const ctx = copy.getContext('2d') as CanvasRenderingContext2D;
        nativeDrawImage.call(ctx, canvas, 0, 0, width * scale, height * scale, 0, 0, width, height);
    }
    return copy;
}

/**
 * Any context may draw a bridge canvas (a thumbnail, an export), and the browser would take its
 * device size for its size. So the two readers of a source canvas are wrapped on the prototypes,
 * once, when a canvas first needs it; every other source passes through untouched.
 */
function patchSources(): void {
    if (patched) return;
    patched = true;
    const contexts = [
        globalThis.CanvasRenderingContext2D,
        (globalThis as unknown as { OffscreenCanvasRenderingContext2D?: { prototype: object } })
            .OffscreenCanvasRenderingContext2D,
    ];
    for (const context of contexts) {
        if (!context) continue;
        const proto = context.prototype as unknown as Record<string, (...args: any[]) => unknown>;
        const drawImage = proto.drawImage as (...args: any[]) => unknown;
        const createPattern = proto.createPattern as (...args: any[]) => unknown;
        proto.drawImage = function (this: unknown, image: any, ...args: number[]) {
            const source = SURFACES.get(image);
            if (!source || source.scale === 1) return drawImage.call(this, image, ...args);
            const { width, height, scale } = source;
            const [sx, sy, sw, sh] = args.length === 8 ? args : [0, 0, width, height];
            const rest = args.length === 8 ? args.slice(4) : args.length === 2 ? [...args, width, height] : args;
            return drawImage.call(this, image, sx! * scale, sy! * scale, sw! * scale, sh! * scale, ...rest);
        };
        // A tile is in canvas pixels, and the pattern's own transform stays the app's.
        proto.createPattern = function (this: unknown, image: any, repetition: string | null) {
            const source = SURFACES.get(image);
            const tile = source && source.scale !== 1 ? logicalCopy(image, source) : image;
            return createPattern.call(this, tile, repetition);
        };
    }
}

/** `getImageData`: read the device rectangle and take the pixel under each canvas pixel's centre. */
function readPixels(
    ctx: CanvasRenderingContext2D,
    native: CanvasRenderingContext2D['getImageData'],
    scale: number,
    args: [number, number, number, number, ImageDataSettings?],
): ImageData {
    let [x, y, width, height] = args.slice(0, 4).map((value) => Math.trunc(value as number)) as number[];
    // The browser's own errors for a zero size or a number that is none.
    if (scale === 1 || !width || !height || !Number.isFinite(x! + y!)) return native.apply(ctx, args as never);
    if (width < 0) {
        x! += width;
        width = -width;
    }
    if (height! < 0) {
        y! += height!;
        height = -height!;
    }
    const left = Math.floor(x! * scale);
    const top = Math.floor(y! * scale);
    const device = native.call(
        ctx,
        left,
        top,
        Math.ceil((x! + width) * scale) - left,
        Math.ceil((y! + height!) * scale) - top,
        args[4],
    );
    const out = ctx.createImageData(width, height!, { colorSpace: device.colorSpace });
    const from = new Uint32Array(device.data.buffer);
    const to = new Uint32Array(out.data.buffer);
    for (let row = 0; row < height!; row++) {
        const v = Math.floor((y! + row + 0.5) * scale) - top;
        for (let column = 0; column < width; column++) {
            const u = Math.floor((x! + column + 0.5) * scale) - left;
            to[row * width + column] = from[v * device.width + u]!;
        }
    }
    return out;
}

/** `putImageData`: each device pixel takes the canvas pixel its centre lies in, so a read returns it. */
function writePixels(
    ctx: CanvasRenderingContext2D,
    native: (...args: any[]) => void,
    scale: number,
    args: [ImageData, number, number, number?, number?, number?, number?],
): void {
    const [image] = args;
    if (scale === 1 || !(image instanceof ImageData)) return native.apply(ctx, args);
    const [dx, dy] = [Math.trunc(args[1]), Math.trunc(args[2])];
    let [sx, sy, sw, sh] = [args[3] ?? 0, args[4] ?? 0, args[5] ?? image.width, args[6] ?? image.height].map((value) =>
        Math.trunc(value),
    ) as [number, number, number, number];
    if (sw < 0) {
        sx += sw;
        sw = -sw;
    }
    if (sh < 0) {
        sy += sh;
        sh = -sh;
    }
    const right = Math.min(sx + sw, image.width);
    const bottom = Math.min(sy + sh, image.height);
    sx = Math.max(sx, 0);
    sy = Math.max(sy, 0);
    if (!(right > sx && bottom > sy)) return;
    const edge = (canvasPixel: number): number => Math.ceil(canvasPixel * scale - 0.5);
    const [left, top] = [edge(dx + sx), edge(dy + sy)];
    const [width, height] = [edge(dx + right) - left, edge(dy + bottom) - top];
    // Below a ratio of 1 a canvas pixel can cover no device pixel centre.
    if (!width || !height) return;
    const device = ctx.createImageData(width, height, { colorSpace: image.colorSpace });
    const from = new Uint32Array(image.data.buffer, image.data.byteOffset, image.width * image.height);
    const to = new Uint32Array(device.data.buffer);
    for (let v = 0; v < device.height; v++) {
        const row = Math.floor((top + v + 0.5) / scale) - dy;
        for (let u = 0; u < device.width; u++) {
            to[v * device.width + u] = from[row * image.width + Math.floor((left + u + 0.5) / scale) - dx]!;
        }
    }
    native.call(ctx, device, left, top);
}

/** A canvas filter's lengths are canvas pixels. */
function scaleLengths(filter: string, factor: number): string {
    return String(filter).replace(/(-?(?:\d+\.?\d*|\.\d+))px/g, (_, length) => `${Number(length) * factor}px`);
}

/** The members of the canvas and its context that speak canvas pixels, wrapped on the instances. */
function present(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, surface: Surface): void {
    const native = {
        width: nativeProperty(canvas, 'width')!,
        height: nativeProperty(canvas, 'height')!,
        toDataURL: canvas.toDataURL,
        toBlob: canvas.toBlob,
        setTransform: ctx.setTransform,
        getTransform: ctx.getTransform,
        getImageData: ctx.getImageData,
        putImageData: ctx.putImageData,
        isPointInPath: ctx.isPointInPath,
        isPointInStroke: ctx.isPointInStroke,
        reset: (ctx as { reset?: () => void }).reset,
    };
    const base = (): void => native.setTransform.call(ctx, surface.scale, 0, 0, surface.scale, 0, 0);
    const methods = (target: object, members: Record<string, unknown>): void => {
        for (const [name, value] of Object.entries(members)) {
            Object.defineProperty(target, name, { value, writable: true, configurable: true });
        }
    };

    /** Backing store and CSS box for the logical size: whole device pixels, shown 1:1. */
    const resize = (): void => {
        for (const side of ['width', 'height'] as const) {
            const device = Math.ceil(surface[side] * surface.scale);
            native[side].set!.call(canvas, device);
            canvas.style[side] = `${device / surface.scale}px`;
        }
        base();
    };
    for (const [side, fallback] of [
        ['width', 300],
        ['height', 150],
    ] as const) {
        Object.defineProperty(canvas, side, {
            configurable: true,
            enumerable: true,
            get: () => surface[side],
            set(value: unknown) {
                surface[side] = dimension(value, fallback);
                resize();
            },
        });
    }

    const exported = (): HTMLCanvasElement => (surface.scale === 1 ? canvas : logicalCopy(canvas, surface));
    methods(canvas, {
        toDataURL(...args: [string?, number?]) {
            return native.toDataURL.apply(exported(), args);
        },
        toBlob(...args: [BlobCallback, string?, number?]) {
            native.toBlob.apply(exported(), args);
        },
    });

    methods(ctx, {
        setTransform(...args: any[]) {
            // Any other arity is the browser's TypeError.
            if (args.length > 1 && args.length !== 6) return native.setTransform.apply(ctx, args as never);
            const values: number[] =
                args.length === 6
                    ? args
                    : (({ a, b, c, d, e, f }) => [a, b, c, d, e, f])(DOMMatrix.fromMatrix(args[0]));
            native.setTransform.apply(ctx, values.map((value) => value * surface.scale) as never);
        },
        resetTransform: base,
        getTransform() {
            const { a, b, c, d, e, f } = native.getTransform.call(ctx);
            return new DOMMatrix([a, b, c, d, e, f].map((value) => value / surface.scale));
        },
        ...(native.reset && {
            reset() {
                native.reset!.call(ctx);
                base();
            },
        }),
        getImageData(...args: [number, number, number, number, ImageDataSettings?]) {
            return readPixels(ctx, native.getImageData, surface.scale, args);
        },
        putImageData(...args: [ImageData, number, number]) {
            writePixels(ctx, native.putImageData, surface.scale, args);
        },
        // The point is in canvas pixels, untouched by the transform; a leading Path2D is not a number.
        isPointInPath(...args: any[]) {
            const at = args[0] instanceof Path2D ? 1 : 0;
            for (const i of [at, at + 1]) args[i] *= surface.scale;
            return native.isPointInPath.apply(ctx, args as never);
        },
        isPointInStroke(...args: any[]) {
            const at = args[0] instanceof Path2D ? 1 : 0;
            for (const i of [at, at + 1]) args[i] *= surface.scale;
            return native.isPointInStroke.apply(ctx, args as never);
        },
    });

    // Shadows and filter lengths ignore the transform, so they are scaled on the way in and out.
    for (const name of ['shadowBlur', 'shadowOffsetX', 'shadowOffsetY', 'filter']) {
        const property = nativeProperty(ctx, name);
        if (!property) continue;
        const convert = (value: any, factor: number): unknown =>
            name === 'filter' ? scaleLengths(value, factor) : value * factor;
        Object.defineProperty(ctx, name, {
            configurable: true,
            enumerable: true,
            get: () => convert(property.get!.call(ctx), 1 / surface.scale),
            set: (value) => property.set!.call(ctx, convert(value, surface.scale)),
        });
    }
    RESIZE.set(canvas, resize);
}

const RESIZE = new WeakMap<HTMLCanvasElement, () => void>();

/**
 * Back `canvas` with `scale` device pixels per canvas pixel. The first call also makes the canvas
 * and its context answer in canvas pixels. A later change carries the pixels, the drawing state
 * and the transform over, and drops the save stack, clip and path. Returns whether the scale of an
 * already presented canvas changed.
 */
export function setDeviceScale(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, scale: number): boolean {
    let surface = SURFACES.get(canvas);
    // Before the patch, or the copies made here would be converted twice.
    nativeDrawImage ??= CanvasRenderingContext2D.prototype.drawImage;
    if (scale !== 1) patchSources();
    if (!surface) {
        surface = { width: canvas.width, height: canvas.height, scale };
        SURFACES.set(canvas, surface);
        present(canvas, ctx, surface);
        RESIZE.get(canvas)!();
        return false;
    }
    if (surface.scale === scale) return false;

    const state = STATE.filter((name) => name in ctx).map((name) => [name, (ctx as any)[name]] as const);
    const dash = ctx.getLineDash();
    const transform = ctx.getTransform();
    const { width, height } = surface;
    const previous = canvas.ownerDocument.createElement('canvas');
    previous.width = Math.ceil(width * surface.scale);
    previous.height = Math.ceil(height * surface.scale);
    const [sourceWidth, sourceHeight] = [width * surface.scale, height * surface.scale];
    const copyable = previous.width > 0 && previous.height > 0;
    if (copyable) nativeDrawImage.call(previous.getContext('2d') as CanvasRenderingContext2D, canvas, 0, 0);

    surface.scale = scale;
    RESIZE.get(canvas)!();
    // The base transform is in place: canvas coordinates.
    if (copyable) nativeDrawImage.call(ctx, previous, 0, 0, sourceWidth, sourceHeight, 0, 0, width, height);
    for (const [name, value] of state) (ctx as any)[name] = value;
    ctx.setLineDash(dash);
    ctx.setTransform(transform);
    return true;
}
