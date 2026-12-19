// USBDevice — the spec's device object.
//
// Reference: https://w3c.github.io/webusb/#usbdevice
//
// The class holds a transport and knows the spec's rules: what "open" means,
// which error a call raises, and how a transfer's result is shaped. It knows
// nothing about ioctls — that is the transport's business.

import { DOMException } from '@gjsify/dom-exception';

import {
    raiseAlreadyOpen,
    raiseInvalidArgument,
    raiseNotOpen,
    raiseNotSupported,
    translateNativeError,
    WEBUSB_ERRORS,
} from './errors.js';
import { normaliseSetup } from './request-type.js';
import type { UsbTransport } from './transport.js';
import {
    USBAlternateInterface,
    USBConfiguration,
    USBEndpoint,
    USBInterface,
} from './types.js';
import type {
    USBControlTransferParameters,
    USBInTransferResult,
    USBOutTransferResult,
} from './types.js';

/** How long a transfer waits when the caller names no deadline. */
export const DEFAULT_TRANSFER_TIMEOUT_MS = 5000;

/** What the device looks like, as the enumeration found it. */
export interface DeviceDescriptor {
    vendorId: number;
    productId: number;
    deviceVersion: number;
    classCode: number;
    subclassCode: number;
    protocolCode: number;
    serialNumber?: string;
    manufacturerName?: string;
    productName?: string;
    configurationValue?: number;
    configurationCount: number;
    interfaces: {
        interfaceNumber: number;
        alternateSetting: number;
        classCode: number;
        subclassCode: number;
        protocolCode: number;
        endpoints: {
            endpointNumber: number;
            direction: 'in' | 'out';
            type: 'Bulk' | 'Interrupt' | 'Isochronous';
            maxPacketSize: number;
        }[];
    }[];
}

/** The spec's `USBDevice`. */
export class USBDevice {
    readonly #transport: UsbTransport;
    readonly #descriptor: DeviceDescriptor;
    #opened = false;
    /** The interfaces this device has claimed, so a double release is caught. */
    readonly #claimed = new Set<number>();

    constructor(transport: UsbTransport, descriptor: DeviceDescriptor) {
        this.#transport = transport;
        this.#descriptor = descriptor;
    }

    /** The device's vendor id. */
    get vendorId(): number {
        return this.#descriptor.vendorId;
    }

    /** The device's product id. */
    get productId(): number {
        return this.#descriptor.productId;
    }

    /** The device's release number. */
    get deviceVersion(): number {
        return this.#descriptor.deviceVersion;
    }

    /** The device's class code. */
    get classCode(): number {
        return this.#descriptor.classCode;
    }

    /** The device's subclass code. */
    get subclassCode(): number {
        return this.#descriptor.subclassCode;
    }

    /** The device's protocol code. */
    get protocolCode(): number {
        return this.#descriptor.protocolCode;
    }

    /** The device's serial number, when it has one. */
    get serialNumber(): string {
        return this.#descriptor.serialNumber ?? '';
    }

    /** The device's manufacturer, when it has one. */
    get manufacturerName(): string {
        return this.#descriptor.manufacturerName ?? '';
    }

    /** The device's product name, when it has one. */
    get productName(): string {
        return this.#descriptor.productName ?? '';
    }

    /** Whether the device is open. */
    get opened(): boolean {
        return this.#opened;
    }

    /** The device's active configuration, when it has one. */
    get configuration(): USBConfiguration | null {
        const value = this.#descriptor.configurationValue;
        if (value === undefined) return null;
        return this.#buildConfiguration(value);
    }

    /**
     * The device's configurations.
     *
     * The kernel's sysfs tree describes the ACTIVE configuration, not all of
     * them: it exposes one set of interfaces per active configuration, and
     * the count in `bNumConfigurations` says how many the device has. What
     * this returns is therefore the active configuration — and a device that
     * has never been configured has none. TODO.md § 4 says what completing
     * this would take.
     */
    get configurations(): USBConfiguration[] {
        const configuration = this.configuration;
        return configuration === null ? [] : [configuration];
    }

    /** Opens the device. */
    async open(): Promise<void> {
        if (this.#opened) {
            raiseAlreadyOpen();
        }
        try {
            this.#transport.open();
        } catch (error) {
            translateNativeError(error);
        }
        this.#opened = true;
        return Promise.resolve();
    }

    /** Closes the device. */
    async close(): Promise<void> {
        if (!this.#opened) {
            raiseNotOpen();
        }
        try {
            this.#transport.close();
        } catch (error) {
            translateNativeError(error);
        }
        this.#opened = false;
        this.#claimed.clear();
        return Promise.resolve();
    }

    /** Resets the device. */
    async reset(): Promise<void> {
        this.#requireOpen();
        try {
            this.#transport.reset();
        } catch (error) {
            translateNativeError(error);
        }
        return Promise.resolve();
    }

    /** Selects a configuration. */
    async selectConfiguration(configurationValue: number): Promise<void> {
        this.#requireOpen();
        if (!Number.isInteger(configurationValue) || configurationValue < 0 || configurationValue > 255) {
            raiseInvalidArgument(
                `configurationValue ${configurationValue} must be an integer between 0 and 255`,
            );
        }
        try {
            this.#transport.selectConfiguration(configurationValue);
        } catch (error) {
            translateNativeError(error);
        }
        return Promise.resolve();
    }

    /** Claims an interface. */
    async claimInterface(interfaceNumber: number): Promise<void> {
        this.#requireOpen();
        try {
            this.#transport.claimInterface(interfaceNumber);
        } catch (error) {
            translateNativeError(error);
        }
        this.#claimed.add(interfaceNumber);
        return Promise.resolve();
    }

    /** Releases a claimed interface. */
    async releaseInterface(interfaceNumber: number): Promise<void> {
        this.#requireOpen();
        if (!this.#claimed.has(interfaceNumber)) {
            raiseInvalidArgument(`interface ${interfaceNumber} is not claimed`);
        }
        try {
            this.#transport.releaseInterface(interfaceNumber);
        } catch (error) {
            translateNativeError(error);
        }
        this.#claimed.delete(interfaceNumber);
        return Promise.resolve();
    }

    /**
     * A control transfer that reads from the device.
     *
     * The spec's shape: `controlTransferIn(setup, length)`. The length is
     * the SECOND argument — it is the `wLength` of the setup packet, and
     * it is how many bytes the device sends back.
     *
     * The spec's `length` defaults to 0; a read of 0 bytes answers with an
     * empty `data`, not with `undefined` — the spec's
     * `USBInTransferResult.data` is present whenever the transfer did not
     * fail.
     */
    async controlTransferIn(
        setup: USBControlTransferParameters,
        length = 0,
    ): Promise<USBInTransferResult> {
        this.#requireOpen();
        const normalised = normaliseSetup(setup, 'in', length);
        try {
            const result = this.#transport.controlTransferIn({
                ...normalised,
                timeout: setup.timeout ?? DEFAULT_TRANSFER_TIMEOUT_MS,
            });
            return Promise.resolve({ data: result.data, status: result.status });
        } catch (error) {
            return translateNativeError(error);
        }
    }

    /**
     * A control transfer that writes to the device.
     *
     * The spec's shape: `controlTransferOut(setup, data)`. The DATA is the
     * second argument, and its length is the `wLength` of the setup packet
     * — a control transfer's two stages share one `wLength`, and here the
     * OUT stage is the one that carries data.
     */
    async controlTransferOut(
        setup: USBControlTransferParameters,
        data: DataView | BufferSource = new ArrayBuffer(0),
    ): Promise<USBOutTransferResult> {
        this.#requireOpen();
        const view = toDataView(data);
        const normalised = normaliseSetup(setup, 'out', view.byteLength);
        try {
            const result = this.#transport.controlTransferOut({
                ...normalised,
                data: view,
                timeout: setup.timeout ?? DEFAULT_TRANSFER_TIMEOUT_MS,
            });
            return Promise.resolve({
                bytesWritten: result.bytesWritten,
                status: result.status,
            });
        } catch (error) {
            return translateNativeError(error);
        }
    }

    /**
     * A control transfer that is submitted and then abandoned, so the caller
     * learns how many bytes the device WOULD have sent.
     *
     * NOT STANDARD. The WebUSB spec has no such method. This backend has one
     * because a device can answer a request with more bytes than the caller
     * asked for — a Nintendo Switch in console mode answers GET_STATUS with
     * 0x7000 bytes where the caller wanted one status byte — and the
     * synchronous control transfer fails on the overflow instead of reporting
     * it. The asynchronous path (submit, discard, reap) reports the surplus
     * in `actual_length` instead.
     *
     * THE SHAPE MIRRORS `controlTransferIn`: `controlTransferInAbort(setup,
     * length)`. The setup is normalised the SAME way — the spec's
     * `requestType` and `recipient` become the `bmRequestType` byte, with
     * the IN direction bit set, because the device sends the bytes — and
     * the length is the second argument, how many bytes the device would
     * send if it answered.
     *
     * The returned object carries the kernel's own status and the number of
     * bytes the device actually sent. `status` is 0 on success, which is the
     * kernel's `-ECONNRESET` after a discarded URB turned into the answer.
     */
    async controlTransferInAbort(
        setup: USBControlTransferParameters,
        length = 0,
    ): Promise<{ readonly status: number; readonly actualLength: number }> {
        this.#requireOpen();
        const abort = this.#transport.controlTransferInAbort;
        if (abort === undefined) {
            raiseNotSupported(
                'This transport cannot abandon a control transfer.',
            );
        }
        const normalised = normaliseSetup(setup, 'in', length);
        try {
            const result = abort.call(this.#transport, {
                ...normalised,
                timeout: setup.timeout ?? DEFAULT_TRANSFER_TIMEOUT_MS,
            });
            return Promise.resolve(result);
        } catch (error) {
            return translateNativeError(error);
        }
    }

    /**
     * A control transfer that is submitted, waited for, and then abandoned.
     *
     * NOT STANDARD, and the OTHER half of what `controlTransferInAbort`
     * covers: that one submits a transfer the DEVICE sends and reaps what
     * arrived, this one submits a transfer the HOST sends, lets the device
     * work on it, and throws it away. A device that is made to answer with
     * more than it can — or a request whose answer never comes — is the
     * case this is for.
     *
     * THE SHAPE: `controlTransferOutSubmit(setup, data, options)`. The setup
     * is normalised the SAME way as everywhere else, with the OUT direction
     * bit CLEAR, because the host sends the bytes. The data's length IS the
     * data stage's length — it goes into the setup packet's `wLength` — and
     * `options.fill` pads it to a longer stage, `options.wait` is how long
     * the device gets before the transfer is thrown away, and
     * `options.deadline` is how long the caller waits for the discarded
     * transfer to come back.
     *
     * The returned object carries the kernel's own status and whether the
     * transfer was still PENDING when the deadline ran out — a pending
     * transfer means the device is still working on it, and the caller is
     * expected to close the device, which cancels everything it submitted.
     */
    async controlTransferOutSubmit(
        setup: USBControlTransferParameters,
        data: DataView | BufferSource = new ArrayBuffer(0),
        options: { fill?: number; wait?: number; deadline?: number } = {},
    ): Promise<{ readonly status: number; readonly pending: boolean }> {
        this.#requireOpen();
        const submit = this.#transport.controlTransferOutSubmit;
        if (submit === undefined) {
            raiseNotSupported(
                'This transport cannot abandon a control transfer it sent.',
            );
        }
        const view = toDataView(data);
        const normalised = normaliseSetup(setup, 'out', view.byteLength);
        try {
            const result = submit.call(this.#transport, {
                ...normalised,
                data: view,
                fill: options.fill ?? 0,
                wait: options.wait ?? 0,
                deadline: options.deadline ?? 1000,
            });
            return Promise.resolve(result);
        } catch (error) {
            return translateNativeError(error);
        }
    }

    /** Reads from a bulk or interrupt endpoint. */
    async transferIn(endpointNumber: number, length: number): Promise<USBInTransferResult> {
        this.#requireOpen();
        if (!Number.isInteger(length) || length < 0) {
            raiseInvalidArgument(`length ${length} must be a non-negative integer`);
        }
        try {
            const result = this.#transport.transfer({
                kind: 'in',
                endpoint: endpointNumber,
                length,
                timeout: DEFAULT_TRANSFER_TIMEOUT_MS,
            }) as { data: DataView; status: 'ok' | 'stall' | 'babble' };
            return Promise.resolve({ data: result.data, status: result.status });
        } catch (error) {
            return translateNativeError(error);
        }
    }

    /** Writes to a bulk or interrupt endpoint. */
    async transferOut(endpointNumber: number, data: DataView | BufferSource): Promise<USBOutTransferResult> {
        this.#requireOpen();
        const view = toDataView(data);
        try {
            const result = this.#transport.transfer({
                kind: 'out',
                endpoint: endpointNumber,
                data: view,
                timeout: DEFAULT_TRANSFER_TIMEOUT_MS,
            }) as { bytesWritten: number; status: 'ok' | 'stall' | 'babble' };
            return Promise.resolve({
                bytesWritten: result.bytesWritten,
                status: result.status,
            });
        } catch (error) {
            return translateNativeError(error);
        }
    }

    /**
     * Clears a halted endpoint.
     *
     * The spec's method also RE-ISSUES the pending transfer on that endpoint.
     * This backend has no pending transfer to re-issue — a transfer is a
     * synchronous call that has already returned — so the method clears the
     * halt and stops there. The spec's promise of a re-issued transfer
     * cannot be kept by a synchronous backend, and the honest thing is to say
     * so in the documentation rather than to pretend.
     */
    async clearHalt(endpointNumber: number): Promise<void> {
        this.#requireOpen();
        try {
            this.#transport.clearHalt(endpointNumber);
        } catch (error) {
            translateNativeError(error);
        }
        return Promise.resolve();
    }

    /**
     * An isochronous transfer.
     *
     * NOT SUPPORTED. The spec has `isochronousTransferIn` and
     * `isochronousTransferOut`; the Linux backend's synchronous bulk
     * transfer cannot carry an isochronous endpoint's timing, and a
     * mis-timed isochronous transfer is worse than none. So the methods
     * exist and raise the spec's `NotSupportedError`.
     */
    async isochronousTransferIn(endpointNumber: number, packetLengths: number[]): Promise<never> {
        this.#requireOpen();
        void endpointNumber;
        void packetLengths;
        return Promise.reject(
            new DOMException(
                'Isochronous transfers are not supported by the Linux backend.',
                WEBUSB_ERRORS.NOT_SUPPORTED,
            ),
        );
    }

    /** An isochronous transfer out — not supported, see above. */
    async isochronousTransferOut(endpointNumber: number, data: DataView | BufferSource): Promise<never> {
        this.#requireOpen();
        void endpointNumber;
        void data;
        return Promise.reject(
            new DOMException(
                'Isochronous transfers are not supported by the Linux backend.',
                WEBUSB_ERRORS.NOT_SUPPORTED,
            ),
        );
    }

    /** The device's configurations, built from what the enumeration found. */
    #buildConfiguration(configurationValue: number): USBConfiguration {
        const interfaces: USBInterface[] = [];
        for (const descriptorInterface of this.#descriptor.interfaces) {
            const endpoints: USBEndpoint[] = descriptorInterface.endpoints.map((endpoint) => {
                if (endpoint.type === 'Isochronous') {
                    // An isochronous endpoint is not modelled; the spec's
                    // endpoint list has no place for it here.
                    raiseNotSupported('Isochronous endpoints are not modelled.');
                }
                return new USBEndpoint({
                    endpointNumber: endpoint.endpointNumber,
                    direction: endpoint.direction,
                    type: endpoint.type === 'Bulk' ? 'bulk' : 'interrupt',
                    packetSize: endpoint.maxPacketSize,
                });
            });
            interfaces.push(
                new USBInterface({
                    interfaceNumber: descriptorInterface.interfaceNumber,
                    alternates: [
                        new USBAlternateInterface({
                            alternateSetting: descriptorInterface.alternateSetting,
                            endpoints,
                        }),
                    ],
                }),
            );
        }
        return new USBConfiguration({ configurationValue, interfaces });
    }

    /** Every method that touches the device needs an open device. */
    #requireOpen(): void {
        if (!this.#opened) raiseNotOpen();
    }
}

/** Normalizes what a caller passed to `transferOut` into a `DataView`. */
function toDataView(data: DataView | BufferSource): DataView {
    if (data instanceof DataView) return data;
    if (ArrayBuffer.isView(data)) {
        const view = data as ArrayBufferView;
        return new DataView(view.buffer, view.byteOffset, view.byteLength);
    }
    return new DataView(data);
}
