// The errors the spec defines, and how they are raised.
//
// Reference: https://w3c.github.io/webusb/#idl-def-usbdevice
//
// The spec's errors are DOMException instances with specific NAMES. A caller
// checks `error.name`, not the class, so the names are what matters — and
// they are what @gjsify/dom-exception gives.

import { DOMException } from '@gjsify/dom-exception';

/** The spec's error names, as the WebUSB API defines them. */
export const WEBUSB_ERRORS = {
    /** `requestDevice` found no device matching the filters. */
    NOT_FOUND: 'NotFoundError',
    /** The device is already open. */
    INVALID_STATE: 'InvalidStateError',
    /** The device is not open. */
    NETWORK_ERROR: 'NetworkError',
    /** The transfer was not a valid transfer for this device. */
    INVALID_ARGUMENT: 'InvalidArgumentError',
    /** The security check (the device is blocked) failed. */
    SECURITY_ERROR: 'SecurityError',
    /** The transfer was aborted. */
    ABORT_ERROR: 'AbortError',
    /** The endpoint is halted. */
    STALL_ERROR: 'StallError',
    /** The transfer was not supported. */
    NOT_SUPPORTED: 'NotSupportedError',
} as const;

/** One of the spec's error names. */
export type WebUsbErrorName = (typeof WEBUSB_ERRORS)[keyof typeof WEBUSB_ERRORS];

/** Raises the spec's error with the given name. */
export function raiseWebUsbError(name: WebUsbErrorName, message: string): never {
    throw new DOMException(message, name);
}

/**
 * The spec's `NetworkError` for a device that is not open.
 *
 * The spec calls it `NetworkError` — an odd name for a local device, but it
 * is the name the spec defines and the name a caller checks, so it is the
 * name that is raised.
 */
export function raiseNotOpen(): never {
    raiseWebUsbError(
        WEBUSB_ERRORS.NETWORK_ERROR,
        'The device is not open. Call open() first.',
    );
}

/** The spec's `InvalidStateError` for an operation on an already-open device. */
export function raiseAlreadyOpen(): never {
    raiseWebUsbError(
        WEBUSB_ERRORS.INVALID_STATE,
        'The device is already open. Call close() first.',
    );
}

/** The spec's `NotFoundError` for a device that no filter matched. */
export function raiseNotFound(): never {
    raiseWebUsbError(
        WEBUSB_ERRORS.NOT_FOUND,
        'No device matched the given filters.',
    );
}

/** The spec's `NotSupportedError` for a transfer this backend cannot do. */
export function raiseNotSupported(message: string): never {
    raiseWebUsbError(WEBUSB_ERRORS.NOT_SUPPORTED, message);
}

/** The spec's `InvalidArgumentError` for an argument outside the spec's range. */
export function raiseInvalidArgument(message: string): never {
    raiseWebUsbError(WEBUSB_ERRORS.INVALID_ARGUMENT, message);
}

/**
 * Translates a native failure into the spec's error.
 *
 * The native library raises a `GLib.Error`; the spec's callers expect a
 * `DOMException` with one of its own names. The mapping is by the native
 * library's error CODE, which is a small closed set — so the mapping is
 * total, and a code this function has never seen becomes a `NetworkError`,
 * the spec's catch-all for "the transfer did not happen".
 */
export function translateNativeError(error: unknown): never {
    const code = readErrorCode(error);
    switch (code) {
        case 1: // INVALID_ARGUMENT
            raiseInvalidArgument(readErrorMessage(error));
        case 2: // TIMEOUT
            raiseWebUsbError(WEBUSB_ERRORS.ABORT_ERROR, readErrorMessage(error));
        case 3: // NOT_SUPPORTED
            raiseNotSupported(readErrorMessage(error));
        default:
            raiseWebUsbError(WEBUSB_ERRORS.NETWORK_ERROR, readErrorMessage(error));
    }
}

/** Reads the numeric code out of a `GLib.Error`-shaped failure. */
function readErrorCode(error: unknown): number | undefined {
    if (typeof error !== 'object' || error === null) return undefined;
    const code = (error as { code?: unknown }).code;
    return typeof code === 'number' ? code : undefined;
}

/** Reads the message out of a failure, whatever shape it has. */
function readErrorMessage(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'object' && error !== null) {
        const message = (error as { message?: unknown }).message;
        if (typeof message === 'string') return message;
    }
    return String(error);
}
