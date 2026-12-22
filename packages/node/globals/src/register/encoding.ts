// Registers: btoa, atob (via GLib.base64_encode/decode)

import GLib from '@girs/glib-2.0';
import { DOMException } from '@gjsify/dom-exception';

if (typeof globalThis.btoa !== 'function') {
    Object.defineProperty(globalThis, 'btoa', {
        value: function btoa(data: string): string {
            const bytes = new Uint8Array(data.length);
            for (let i = 0; i < data.length; i++) {
                bytes[i] = data.charCodeAt(i) & 0xff;
            }
            return GLib.base64_encode(bytes);
        },
        enumerable: true,
        writable: true,
        configurable: true,
    });
}

if (typeof globalThis.atob !== 'function') {
    Object.defineProperty(globalThis, 'atob', {
        value: function atob(data: string): string {
            // The spec's "forgiving-base64 decode". GLib skips characters outside the alphabet
            // where the web throws, and drops the last partial byte of unpadded input
            // (an unpadded 64-byte Ed25519 signature decodes to 63 bytes).
            let text = String(data).replace(/[\t\n\f\r ]/g, '');
            if (text.length % 4 === 0) text = text.replace(/={1,2}$/, '');
            if (text.length % 4 === 1 || /[^A-Za-z0-9+/]/.test(text)) {
                throw new DOMException('The string to be decoded is not correctly encoded.', 'InvalidCharacterError');
            }
            text = text.padEnd(Math.ceil(text.length / 4) * 4, '=');
            const bytes = GLib.base64_decode(text);
            let result = '';
            for (let i = 0; i < bytes.length; i++) {
                result += String.fromCharCode(bytes[i]);
            }
            return result;
        },
        enumerable: true,
        writable: true,
        configurable: true,
    });
}
