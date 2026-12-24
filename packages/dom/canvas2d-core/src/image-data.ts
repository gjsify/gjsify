// ImageData implementation for Canvas 2D context
// Reference: https://developer.mozilla.org/en-US/docs/Web/API/ImageData
import { DOMException } from '@gjsify/dom-exception';

import type { PredefinedColorSpace } from './dom-types.js';

/** Web IDL `[EnforceRange] long`, the type of every number the context's ImageData methods take. */
export function toLong(value: unknown): number {
    // `+ 0` turns the -0 of a fraction above -1 into 0.
    const long = Math.trunc(Number(value)) + 0;
    if (!(long >= -0x80000000 && long <= 0x7fffffff)) {
        throw new TypeError(`Value ${String(value)} is not in the range of a long`);
    }
    return long;
}

/**
 * ImageData represents the pixel data of a canvas area.
 * Each pixel is 4 bytes: R, G, B, A (0-255 each).
 */
export class OurImageData {
    readonly data: Uint8ClampedArray;
    readonly width: number;
    readonly height: number;
    readonly colorSpace: PredefinedColorSpace = 'srgb';

    constructor(sw: number, sh: number);
    constructor(data: Uint8ClampedArray, sw: number, sh?: number);
    constructor(swOrData: number | Uint8ClampedArray, sh: number, maybeHeight?: number) {
        // The constructor's arguments are `unsigned long` without [EnforceRange]: `>>> 0`.
        if (!ArrayBuffer.isView(swOrData)) {
            // new ImageData(width, height)
            this.width = swOrData >>> 0;
            this.height = sh >>> 0;
            if (this.width === 0 || this.height === 0) {
                throw new DOMException('ImageData width and height must not be zero', 'IndexSizeError');
            }
            this.data = new Uint8ClampedArray(this.width * this.height * 4);
        } else {
            // new ImageData(data, width[, height])
            this.data = swOrData;
            this.width = sh >>> 0;
            const length = this.data.byteLength;
            if (length === 0 || length % 4 !== 0) {
                throw new DOMException(`Source data length ${length} is not a multiple of 4`, 'InvalidStateError');
            }
            this.height = length / 4 / this.width;
            if (!Number.isInteger(this.height) || (maybeHeight !== undefined && maybeHeight >>> 0 !== this.height)) {
                throw new DOMException(
                    `Source data length ${length} does not fit width ${this.width} and height ${maybeHeight}`,
                    'IndexSizeError',
                );
            }
        }
    }
}
