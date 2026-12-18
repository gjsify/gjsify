/**
 * Re-exports the WebUSB API globals for browser + NativeScript builds; the
 * Linux backend stays GJS-only.
 *
 * `@gjsify/resolve-npm/runtime-aliases.mjs` routes `@gjsify/webusb` here whenever
 * `gjsify.runtimes.<target> === "native"`, which makes this the NON-GJS entry for the
 * package root: every root export a consumer may import must be answerable from here or
 * the routed bundle dies with `MISSING_EXPORT`. NOT used on Node, whose slot is
 * `"partial"` and is not rewritten — the real GJS body runs through `@gjsify/node-gi`.
 */

export const USB = globalThis.USB;
export const USBDevice = globalThis.USBDevice;
export const USBConfiguration = globalThis.USBConfiguration;
export const USBInterface = globalThis.USBInterface;
export const USBAlternateInterface = globalThis.USBAlternateInterface;
export const USBEndpoint = globalThis.USBEndpoint;

/**
 * Whether this host has a WebUSB backend at all.
 *
 * REAL rather than stubbed or omitted (AGENTS.md § Slot routing: "Exports whose answer IS
 * platform-independent stay REAL"): on a browser the WebUSB API IS the platform's, so the
 * answer is `true` there. On NativeScript there is no WebUSB API, so the answer is
 * `false` — and it is asked before anything is attempted, so a caller can tell the
 * difference between "no device" and "no WebUSB at all".
 *
 * `async` to match the root entry's `Promise<boolean>`, where the answer needs a dynamic
 * `import('gi://GjsifyUsb')`.
 */
export async function hasUsbBackend() {
    return typeof globalThis.navigator?.usb === 'object';
}
