// The Linux backend: the transport seam bound to the GjsifyUsb typelib.
//
// THE IMPORT IS A LITERAL on purpose. gjsify's bundler reads the source and
// resolves what it finds; an import whose specifier is assembled at run time
// is invisible to it, and the native library would never be listed as a
// dependency of the built bundle. The same rule applies to the `gi://`
// specifier — it is written out in full, with its version, so the scanner
// sees it.
//
// WHY A DYNAMIC IMPORT. The typelib is only present where the native
// package is installed. A static import would make the whole module fail to
// LOAD on a machine without it, and @gjsify/webusb has to load there too —
// so that `navigator.usb` exists and reports that no device is available,
// instead of the page dying with an import error.

import type { NativeBytes } from './native-bytes.js';
import type {
    TransportControlOutParameters,
    TransportControlParameters,
    TransportControlSubmitParameters,
    TransportIncomingTransfer,
    TransportOutgoingTransfer,
    TransportTransfer,
    UsbTransport,
} from './transport.js';
import type { GjsifyUsbNamespace as GjsifyUsbNamespaceType } from './ts/index.js';

/**
 * The typelib's namespace, AS THE GENERATED TYPES DECLARE IT.
 *
 * The declarations come from `src/ts/gjsifyusb-1.0.d.ts`, which ts-for-gir
 * generates from the native package's GIR. The GIR is the single source of
 * truth, and the generated type is what the compiler checks the calls below
 * against — a hand-written interface here was a bug waiting to happen:
 * it claimed the functions returned objects with named properties, while
 * GJS returns a TUPLE.
 *
 * WHY A TUPLE. GJS marshals a function that has a return value PLUS `(out)`
 * parameters into an ARRAY: the return value first, then the out parameters
 * in declaration order. Verified against the real typelib on GJS 1.90:
 * `GjsifyUsb.control(fd, 0x80, 0, 0, 0, null, 8, 500)` returned
 * `[GBytes, 8]` — an array of length 2, with `.transferred` and `.bytes`
 * `undefined` on it. A function without out parameters returns a bare
 * value, not a one-element array.
 *
 * So `bulk` and `control` return `[GBytes | null, number]` (the bytes and
 * the transferred count) and `control_abort` returns `[number, number,
 * number]` (the C return value, the status and the actual length).
 */
export type GjsifyUsbNamespace = typeof GjsifyUsbNamespaceType;

/**
 * The part of the typelib this backend actually calls.
 *
 * A `Pick` of the GENERATED namespace, so the signatures — and above all
 * the tuple return types — come from the GIR rather than from a second
 * hand-written copy of them. A test double then implements exactly these
 * functions, and the compiler still checks it against the GIR's shapes.
 */
export type GjsifyUsbApi = Pick<
    GjsifyUsbNamespace,
    | 'open'
    | 'close'
    | 'claim_interface'
    | 'release_interface'
    | 'control'
    | 'bulk'
    | 'control_abort'
    | 'control_submit'
    | 'reset'
    | 'clear_halt'
>;

/**
 * Loads the typelib.
 *
 * The literal specifier is what the bundler sees; the `await` is what makes
 * the module loadable on a host without the typelib. A failure here is not
 * fatal — it means this host has no native USB support, and the caller
 * reports that.
 */
export async function loadNativeNamespace(): Promise<GjsifyUsbApi | undefined> {
    try {
        const namespace = (await import('gi://GjsifyUsb?version=1.0')) as unknown as {
            default: GjsifyUsbApi;
        };
        return namespace.default;
    } catch {
        // No typelib on this host. The caller turns this into "no USB here".
        return undefined;
    }
}

/**
 * Converts the typelib's `GBytes` into the `DataView` the spec uses.
 *
 * The buffer must be a COPY: the `GBytes` owns its memory, and the caller
 * may hold the `DataView` after the transfer has returned. The typelib's
 * `toArray()` hands over a VIEW onto the GBytes' own buffer, so without the
 * copy the caller would read memory the library still owns.
 *
 * `toArray()` rather than `get_data()`: both work on GJS 1.90, but the
 * generated type declares `get_data()` as nullable and `toArray()` as not,
 * and the type that cannot be null is the one that needs no guard.
 */
export function bytesToDataView(bytes: NativeBytes | null): DataView {
    if (bytes === null) return new DataView(new ArrayBuffer(0));
    const data = bytes.toArray();
    const copy = new Uint8Array(data.length);
    copy.set(data);
    return new DataView(copy.buffer);
}

/** The direction bit of an endpoint ADDRESS: 0x80 marks an IN endpoint. */
const ENDPOINT_DIRECTION_IN = 0x80;

/**
 * The endpoint ADDRESS the kernel's bulk ioctl wants.
 *
 * The spec's `transferIn(endpointNumber, length)` and
 * `transferOut(endpointNumber, data)` take the endpoint's NUMBER — 1, not
 * 0x81. The kernel's `usbdevfs_bulktransfer.ep`, on the other hand, is the
 * endpoint ADDRESS, and the address carries the direction in bit 7.
 *
 * So the number has to become an address: 0x80 | n for a read, n for a
 * write. Getting this wrong is silent and expensive: the kernel sends the
 * transfer to an endpoint that does not exist, and the transfer TIMES OUT
 * rather than failing.
 */
export function endpointAddress(endpointNumber: number, direction: 'in' | 'out'): number {
    if (!Number.isInteger(endpointNumber) || endpointNumber < 0 || endpointNumber > 0x0f) {
        throw new Error(`endpoint number ${endpointNumber} is out of range`);
    }
    // The endpoint number is four bits; the direction lives above them.
    return direction === 'in' ? ENDPOINT_DIRECTION_IN | endpointNumber : endpointNumber;
}

/**
 * The transport over the native library.
 *
 * The descriptor lives here and nowhere else. The WebUSB layer above sees
 * only the interface.
 */
export class NativeUsbTransport implements UsbTransport {
    readonly #namespace: GjsifyUsbApi;
    readonly #busNumber: number;
    readonly #deviceNumber: number;
    #fd = -1;

    constructor(
        namespace: GjsifyUsbApi,
        busNumber: number,
        deviceNumber: number,
    ) {
        this.#namespace = namespace;
        this.#busNumber = busNumber;
        this.#deviceNumber = deviceNumber;
    }

    /** The native descriptor, or -1 when the device is closed. */
    get fileDescriptor(): number {
        return this.#fd;
    }

    open(): void {
        if (this.#fd >= 0) {
            throw new Error('the USB device is already open');
        }
        this.#fd = this.#namespace.open(this.#busNumber, this.#deviceNumber);
    }

    close(): void {
        if (this.#fd < 0) return;
        this.#namespace.close(this.#fd);
        this.#fd = -1;
    }

    claimInterface(interfaceNumber: number): void {
        this.#namespace.claim_interface(this.#requireFd(), interfaceNumber);
    }

    releaseInterface(interfaceNumber: number): void {
        this.#namespace.release_interface(this.#requireFd(), interfaceNumber);
    }

    controlTransferIn(parameters: TransportControlParameters): {
        readonly data: DataView;
        readonly status: 'ok' | 'stall' | 'babble';
    } {
        const [bytes, transferred] = this.#namespace.control(
            this.#requireFd(),
            parameters.requestType,
            parameters.request,
            parameters.value,
            parameters.index,
            null,
            parameters.length,
            parameters.timeout,
        );
        void transferred;
        return { data: bytesToDataView(bytes), status: 'ok' };
    }

    controlTransferOut(parameters: TransportControlOutParameters): {
        readonly bytesWritten: number;
        readonly status: 'ok' | 'stall' | 'babble';
    } {
        // The GI binding COLLAPSES the array's length: `out_data` is
        // annotated `(array length=out_length)`, so the number of bytes to
        // send is the array's own length and there is no separate argument
        // for it. The remaining arguments are the number of bytes to READ
        // back (0 for an OUT transfer) and the timeout.
        const [, transferred] = this.#namespace.control(
            this.#requireFd(),
            parameters.requestType,
            parameters.request,
            parameters.value,
            parameters.index,
            new Uint8Array(
                parameters.data.buffer,
                parameters.data.byteOffset,
                parameters.data.byteLength,
            ),
            0,
            parameters.timeout,
        );
        return { bytesWritten: transferred, status: 'ok' };
    }

    controlTransferInAbort(parameters: TransportControlParameters): {
        readonly status: number;
        readonly actualLength: number;
    } {
        // The tuple is [the C return value, the status, the actual length].
        // The C return value is 0 on success and -1 with `error` set — and
        // an error is thrown by the binding, never returned — so only the
        // two out parameters carry information here.
        const [, status, actualLength] = this.#namespace.control_abort(
            this.#requireFd(),
            parameters.requestType,
            parameters.request,
            parameters.value,
            parameters.index,
            parameters.length,
        );
        return { status, actualLength };
    }

    controlTransferOutSubmit(parameters: TransportControlSubmitParameters): {
        readonly status: number;
        readonly pending: boolean;
    } {
        // The tuple is [the C return value, the status and the pending flag].
        // The C return value is 0 on success and -1 with `error` set — and
        // an error is thrown by the binding, never returned — so only the
        // two out parameters carry information here.
        //
        // The data stage's length comes from the array's own length, the
        // same way the `control` call reads it: the GI binding collapses
        // the annotated `(array length=out_length)`.
        const [, status, pending] = this.#namespace.control_submit(
            this.#requireFd(),
            parameters.requestType,
            parameters.request,
            parameters.value,
            parameters.index,
            new Uint8Array(
                parameters.data.buffer,
                parameters.data.byteOffset,
                parameters.data.byteLength,
            ),
            parameters.fill,
            parameters.wait,
            parameters.deadline,
        );
        return { status, pending };
    }

    transfer(
        transfer: TransportTransfer,
    ): { readonly data: DataView; readonly status: 'ok' | 'stall' | 'babble' } | {
        readonly bytesWritten: number;
        readonly status: 'ok' | 'stall' | 'babble';
    } {
        if (transfer.kind === 'out') {
            const outgoing = transfer as TransportOutgoingTransfer;
            const [, transferred] = this.#namespace.bulk(
                this.#requireFd(),
                endpointAddress(outgoing.endpoint, 'out'),
                new Uint8Array(outgoing.data.buffer, outgoing.data.byteOffset, outgoing.data.byteLength),
                0,
                outgoing.timeout,
            );
            return { bytesWritten: transferred, status: 'ok' };
        }

        const incoming = transfer as TransportIncomingTransfer;
        const [bytes] = this.#namespace.bulk(
            this.#requireFd(),
            endpointAddress(incoming.endpoint, 'in'),
            null,
            incoming.length,
            incoming.timeout,
        );
        return { data: bytesToDataView(bytes), status: 'ok' };
    }

    reset(): void {
        this.#namespace.reset(this.#requireFd());
    }

    clearHalt(endpoint: number): void {
        this.#namespace.clear_halt(this.#requireFd(), endpoint);
    }

    activeConfiguration(): number | undefined {
        return undefined;
    }

    selectConfiguration(configurationValue: number): void {
        // The Linux backend does not select configurations: the kernel does
        // it, through the interface's driver, and a configuration change
        // resets the device's endpoints. The spec's method is therefore
        // accepted and does nothing, which is the honest behaviour — a
        // caller that wants a configuration change writes the configuration
        // to the device itself.
        void configurationValue;
    }

    /** The descriptor every entry point needs. */
    #requireFd(): number {
        if (this.#fd < 0) {
            throw new Error('the USB device is not open');
        }
        return this.#fd;
    }
}
