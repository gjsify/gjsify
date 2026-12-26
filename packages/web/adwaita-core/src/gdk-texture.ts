// `Gdk.Texture` as far as a picture file goes: `new_from_bytes`, `get_width`, `get_height` and the
// `Gdk.Paintable` size questions. The pixels stay encoded; the port that draws one hands
// {@link textureBytes} to the platform's own decoder. The size comes from the file's header, so
// asking for it decodes nothing.
//
// PNG, JPEG and GIF, by their signatures. Anything else is refused with a `GLib.Error` as GDK
// refuses a format it has no loader for.
//
// Reference: gtk gdk/gdktexture.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { GLibError, IOErrorEnum } from './glib-error.js';

export interface PictureSize {
    readonly width: number;
    readonly height: number;
}

/** What a texture takes: this package's `GLib.Bytes`, the real one, or plain bytes. */
type BytesLike = Uint8Array | { get_data(): Uint8Array | null };

const view = (data: Uint8Array): DataView => new DataView(data.buffer, data.byteOffset, data.byteLength);
const startsWith = (data: Uint8Array, ...signature: number[]): boolean =>
    data.length >= signature.length && signature.every((byte, index) => data[index] === byte);

/** The `SOFn` markers: every `C0..CF` but `DHT` (C4), `JPG` (C8) and `DAC` (CC). */
const isFrameHeader = (marker: number): boolean =>
    marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

function jpegSize(data: Uint8Array): PictureSize | null {
    const bytes = view(data);
    let at = 2;
    while (at + 9 < data.length) {
        if (data[at] !== 0xff) return null;
        const marker = data[at + 1];
        // Fill bytes between segments.
        if (marker === 0xff) {
            at++;
            continue;
        }
        if (isFrameHeader(marker)) return { width: bytes.getUint16(at + 7), height: bytes.getUint16(at + 5) };
        at += 2 + bytes.getUint16(at + 2);
    }
    return null;
}

/** The size a PNG, JPEG or GIF header states, or `null` for anything else. */
export function pictureSize(data: Uint8Array): PictureSize | null {
    if (startsWith(data, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a) && data.length >= 24) {
        return { width: view(data).getUint32(16), height: view(data).getUint32(20) };
    }
    if (startsWith(data, 0x47, 0x49, 0x46, 0x38) && data.length >= 10) {
        return { width: view(data).getUint16(6, true), height: view(data).getUint16(8, true) };
    }
    return startsWith(data, 0xff, 0xd8) ? jpegSize(data) : null;
}

/** `Gdk.Paintable` as a widget reads it. */
export interface PaintableLike {
    get_intrinsic_width(): number;
    get_intrinsic_height(): number;
}

export class GdkTexture implements PaintableLike {
    readonly #data: Uint8Array;
    readonly #size: PictureSize;

    private constructor(data: Uint8Array, size: PictureSize) {
        this.#data = data;
        this.#size = size;
    }

    static new_from_bytes(bytes: BytesLike): GdkTexture {
        const data = bytes instanceof Uint8Array ? bytes : (bytes.get_data() ?? new Uint8Array());
        const size = pictureSize(data);
        if (size === null || size.width === 0 || size.height === 0) {
            throw new GLibError(IOErrorEnum, IOErrorEnum.FAILED, 'Unknown image format.');
        }
        return new GdkTexture(data.slice(), size);
    }

    get width(): number {
        return this.#size.width;
    }

    get height(): number {
        return this.#size.height;
    }

    get_width(): number {
        return this.#size.width;
    }

    get_height(): number {
        return this.#size.height;
    }

    get_intrinsic_width(): number {
        return this.#size.width;
    }

    get_intrinsic_height(): number {
        return this.#size.height;
    }

    get_intrinsic_aspect_ratio(): number {
        return this.#size.width / this.#size.height;
    }

    /** @internal The encoded picture, for the port that draws it. */
    static bytes(texture: GdkTexture): Uint8Array {
        return texture.#data;
    }
}

/** The encoded picture behind `texture`. A gjsify extra for a renderer, not GDK. */
export function textureBytes(texture: GdkTexture): Uint8Array {
    return GdkTexture.bytes(texture);
}
