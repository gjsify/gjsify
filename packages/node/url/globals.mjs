/**
 * Re-exports native `URL` and `URLSearchParams` globals for Node.js / browser builds.
 *
 * On Node, `URL` and `URLSearchParams` have been stable globals since v10.0 (2018).
 * On browsers they have been native for over a decade (WHATWG URL standard).
 *
 * The dynamic resolver in `@gjsify/resolve-npm/runtime-aliases.mjs` routes
 * `@gjsify/url` here when `package.json#gjsify.runtimes` declares the
 * non-GJS slot as `"native"`. On GJS, consumers fall through to the polyfill
 * at `lib/esm/index.js` (which wraps `GLib.Uri`).
 */

export const URL = globalThis.URL;
export const URLSearchParams = globalThis.URLSearchParams;

/**
 * `url.fileURLToPath`, POSIX rules: a browser has no drives and no UNC shares. As on Node, a URL
 * that is not `file:` is refused — a page served over http has no path for `import.meta.url`.
 */
export function fileURLToPath(url) {
    const parsed = typeof url === 'string' ? new URL(url) : url;
    if (!(parsed instanceof URL)) {
        throw new TypeError(`The "url" argument must be of type string or URL. Received type ${typeof parsed}`);
    }
    if (parsed.protocol !== 'file:') throw new TypeError('The URL must be of scheme file');
    if (parsed.hostname !== '' && parsed.hostname !== 'localhost') {
        throw new TypeError('File URL host must be "localhost" or empty');
    }
    if (/%2f/i.test(parsed.pathname)) throw new TypeError('File URL path must not include encoded / characters');
    return decodeURIComponent(parsed.pathname);
}

export default { URL, URLSearchParams, fileURLToPath };
