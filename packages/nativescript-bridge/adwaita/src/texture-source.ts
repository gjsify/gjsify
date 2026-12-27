// A `Gdk.Texture` as the platform's decoded picture. The texture keeps the encoded file, and
// NativeScript's `ImageSource` takes it as base64 on both platforms.

import { textureBytes, type GdkTexture } from '@gjsify/adwaita-core';
import { ImageSource } from '@nativescript/core';

/** Bytes per `String.fromCharCode` call; a longer argument list overflows the stack. */
const CHUNK = 0x8000;

const DECODED = new WeakMap<GdkTexture, ImageSource>();

/** Decoded once per texture: a texture is immutable, and several pictures may show it. */
export function decodeTexture(texture: GdkTexture): ImageSource | undefined {
    let source = DECODED.get(texture);
    if (source === undefined) {
        const bytes = textureBytes(texture);
        let binary = '';
        for (let at = 0; at < bytes.length; at += CHUNK) {
            binary += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
        }
        source = ImageSource.fromBase64Sync(btoa(binary)) ?? undefined;
        if (source !== undefined) DECODED.set(texture, source);
    }
    return source;
}
