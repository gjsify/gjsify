// Global registration for GJS.
//
// Side-effect module: `import '@gjsify/webusb/register'`.
//
// It installs `navigator.usb` — the spec's namespace object — and the
// classes the spec puts on the global scope. The namespace is bound lazily:
// `navigator.usb.getDevices()` awaits the backend, so a page that only wants
// the API's shape gets it even where the typelib is missing.

import '@gjsify/node-globals/register/navigator';

import {
    USB,
    USBAlternateInterface,
    USBConfiguration,
    USBEndpoint,
    USBInterface,
    USBDevice,
} from './index.js';
import { createUsb, hasUsbBackend } from './linux-usb.js';

/** The globals this file writes. */
interface WebUsbGlobals {
    navigator?: { usb?: USB };
    USB?: typeof USB;
    USBDevice?: typeof USBDevice;
    USBConfiguration?: typeof USBConfiguration;
    USBInterface?: typeof USBInterface;
    USBAlternateInterface?: typeof USBAlternateInterface;
    USBEndpoint?: typeof USBEndpoint;
    hasUsbBackend?: () => Promise<boolean>;
}

const g = globalThis as unknown as WebUsbGlobals;

// The classes go on the global scope, as the spec has them. A runtime that
// already has them keeps its own — the same guard every other registration
// in this repository uses.
if (typeof g.USBDevice === 'undefined') g.USBDevice = USBDevice;
if (typeof g.USBConfiguration === 'undefined') g.USBConfiguration = USBConfiguration;
if (typeof g.USBInterface === 'undefined') g.USBInterface = USBInterface;
if (typeof g.USBAlternateInterface === 'undefined') {
    g.USBAlternateInterface = USBAlternateInterface;
}
if (typeof g.USBEndpoint === 'undefined') g.USBEndpoint = USBEndpoint;

// `navigator.usb` is a plain object in the spec: its methods return promises,
// but the object itself is there immediately. The BACKEND is therefore
// resolved lazily, on the first call that needs it — a page that never
// touches USB never waits for a typelib.
//
// A proxy is the only way to have the object exist before the backend is
// loaded: a class instance cannot, because its constructor would have to
// await.
let backendPromise: Promise<USB> | undefined;

const lazyUsb = new Proxy({} as USB, {
    get(_target, property) {
        if (property === 'getDevices' || property === 'requestDevice') {
            return async (...args: unknown[]) => {
                const backend = await (backendPromise ??= createUsb());
                const method = backend[property as 'getDevices' | 'requestDevice'];
                return (method as (...inner: unknown[]) => unknown).apply(backend, args);
            };
        }
        return undefined;
    },
});

if (g.navigator?.usb === undefined) {
    g.navigator.usb = lazyUsb;
}

// Whether this host has a USB backend at all is a question a caller may ask
// BEFORE touching USB — it is how a script finds out that USB is unavailable
// without waiting for a failure in the middle of something the user cares
// about. It is exposed as a global so a plain script can ask it.
if (typeof g.hasUsbBackend === 'undefined') {
    g.hasUsbBackend = hasUsbBackend;
}
