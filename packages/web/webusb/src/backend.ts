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
    TransportIncomingTransfer,
    TransportOutgoingTransfer,
    TransportTransfer,
    UsbTransport,
} from './transport.js';

/**
 * The shape of the typelib's namespace, as the native package exports it.
 *
 * THE ARGUMENT COUNTS ARE THE GI BINDING'S, not the C function's. The
 * typelib collapses the length of an `(array length=…)` parameter into the
 * array itself, and turns an `(out)` parameter into a RETURN VALUE. So
 * `gjsify_usb_control(fd, request_type, request, value, index, out_data,
 * out_length, in_length, timeout_ms, transferred, error)` reaches JavaScript
 * as `control(fd, request_type, request, value, index, out_data, in_length,
 * timeout_ms)`, and `bulk` as `bulk(fd, endpoint, out_data, in_length,
 * timeout_ms)`.
 */
interface GjsifyUsbNamespace {
    open(bus: number, address: number): number;
    close(fd: number): number;
    claim_interface(fd: number, interfaceNumber: number): void;
    release_interface(fd: number, interfaceNumber: number): void;
    control(
        fd: number,
        requestType: number,
        request: number,
        value: number,
        index: number,
        outData: Uint8Array | null,
        inLength: number,
        timeoutMs: number,
    ): { bytes: NativeBytes | null; transferred: number };
    bulk(
        fd: number,
        endpoint: number,
        outData: Uint8Array | null,
        inLength: number,
        timeoutMs: number,
    ): { bytes: NativeBytes | null; transferred: number };
    control_abort(
        fd: number,
        requestType: number,
        request: number,
        value: number,
        index: number,
        inLength: number,
    ): { status: number; actualLength: number };
    reset(fd: number): void;
    clear_halt(fd: number, endpoint: number): void;
}

/**
 * Loads the typelib.
 *
 * The literal specifier is what the bundler sees; the `await` is what makes
 * the module loadable on a host without the typelib. A failure here is not
 * fatal — it means this host has no native USB support, and the caller
 * reports that.
 */
export async function loadNativeNamespace(): Promise<GjsifyUsbNamespace | undefined> {
    try {
        const namespace = (await import('gi://GjsifyUsb?version=1.0')) as unknown as {
            default: GjsifyUsbNamespace;
        };
        return namespace.default;
    } catch {
        // No typelib on this host. The caller turns this into "no USB here".
        return undefined;
    }
}

/** A `GBytes` as the typelib hands it over. */
interface NativeBytesShape {
    get_data(): Uint8Array;
    get_size(): number;
}

/**
 * Converts the typelib's `GBytes` into the `DataView` the spec uses.
 *
 * The buffer must be a COPY: the `GBytes` owns its memory, and the caller
 * may hold the `DataView` after the transfer has returned. The typelib's
 * `get_data()` hands over a VIEW onto the GBytes' own buffer, so without the
 * copy the caller would read memory the library still owns.
 */
export function bytesToDataView(bytes: NativeBytesShape | null): DataView {
    if (bytes === null) return new DataView(new ArrayBuffer(0));
    const data = bytes.get_data();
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
    readonly #namespace: GjsifyUsbNamespace;
    readonly #busNumber: number;
    readonly #deviceNumber: number;
    #fd = -1;

    constructor(
        namespace: GjsifyUsbNamespace,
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
        const result = this.#namespace.control(
            this.#requireFd(),
            parameters.requestType,
            parameters.request,
            parameters.value,
            parameters.index,
            null,
            parameters.length,
            parameters.timeout,
        );
        return { data: bytesToDataView(result.bytes), status: 'ok' };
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
        const result = this.#namespace.control(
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
        return { bytesWritten: result.transferred, status: 'ok' };
    }

    controlTransferInAbort(parameters: TransportControlParameters): {
        readonly status: number;
        readonly actualLength: number;
    } {
        return this.#namespace.control_abort(
            this.#requireFd(),
            parameters.requestType,
            parameters.request,
            parameters.value,
            parameters.index,
            parameters.length,
        );
    }

    transfer(
        transfer: TransportTransfer,
    ): { readonly data: DataView; readonly status: 'ok' | 'stall' | 'babble' } | {
        readonly bytesWritten: number;
        readonly status: 'ok' | 'stall' | 'babble';
    } {
        if (transfer.kind === 'out') {
            const outgoing = transfer as TransportOutgoingTransfer;
            const result = this.#namespace.bulk(
                this.#requireFd(),
                endpointAddress(outgoing.endpoint, 'out'),
                new Uint8Array(outgoing.data.buffer, outgoing.data.byteOffset, outgoing.data.byteLength),
                0,
                outgoing.timeout,
            );
            return { bytesWritten: result.transferred, status: 'ok' };
        }

        const incoming = transfer as TransportIncomingTransfer;
        const result = this.#namespace.bulk(
            this.#requireFd(),
            endpointAddress(incoming.endpoint, 'in'),
            null,
            incoming.length,
            incoming.timeout,
        );
        return { data: bytesToDataView(result.bytes), status: 'ok' };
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
