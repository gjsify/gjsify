// Coverage for USBDevice and USB, driven by a FAKE transport.
//
// The transport seam exists so that exactly this is possible: the spec's
// rules — which error a call raises, what a result looks like — are checked
// without a device, a typelib or a platform.

import { describe, expect, it } from '@gjsify/unit';

import { WEBUSB_ERRORS } from './errors.js';
import { USB } from './usb.js';
import { USBDevice } from './usb-device.js';
import type { DeviceDescriptor } from './usb-device.js';
import type {
    TransportControlParameters,
    TransportTransfer,
    UsbTransport,
} from './transport.js';

/** A transport that records what it was asked to do. */
class FakeTransport implements UsbTransport {
    opened = false;
    claimed: number[] = [];
    released: number[] = [];
    resets = 0;
    halts: number[] = [];
    selected: number[] = [];
    /** What the next transfer throws, if anything. */
    failure: { code: number; message: string } | undefined;

    open(): void {
        this.opened = true;
    }
    close(): void {
        this.opened = false;
    }
    claimInterface(interfaceNumber: number): void {
        this.claimed.push(interfaceNumber);
    }
    releaseInterface(interfaceNumber: number): void {
        this.released.push(interfaceNumber);
    }
    controlTransferIn(parameters: TransportControlParameters): { data: DataView; status: 'ok' } {
        if (this.failure !== undefined) throw this.failure;
        void parameters;
        return { data: new DataView(new Uint8Array([1, 2, 3]).buffer), status: 'ok' };
    }
    controlTransferOut(parameters: TransportControlParameters): {
        bytesWritten: number;
        status: 'ok';
    } {
        if (this.failure !== undefined) throw this.failure;
        return { bytesWritten: parameters.length, status: 'ok' };
    }
    transfer(transfer: TransportTransfer): { data: DataView; status: 'ok' } | {
        bytesWritten: number;
        status: 'ok';
    } {
        if (this.failure !== undefined) throw this.failure;
        if (transfer.kind === 'in') {
            return { data: new DataView(new Uint8Array([9]).buffer), status: 'ok' };
        }
        return { bytesWritten: transfer.data.byteLength, status: 'ok' };
    }
    reset(): void {
        this.resets++;
    }
    clearHalt(endpoint: number): void {
        this.halts.push(endpoint);
    }
    activeConfiguration(): number | undefined {
        return 1;
    }
    selectConfiguration(configurationValue: number): void {
        this.selected.push(configurationValue);
    }
}

/** A descriptor for a Logitech-style device. */
function descriptor(): DeviceDescriptor {
    return {
        vendorId: 0x046d,
        productId: 0xc52b,
        deviceVersion: 0x1210,
        classCode: 0,
        subclassCode: 0,
        protocolCode: 0,
        serialNumber: 'ABC123',
        manufacturerName: 'Logitech',
        productName: 'USB Receiver',
        configurationValue: 1,
        configurationCount: 1,
        interfaces: [
            {
                interfaceNumber: 0,
                alternateSetting: 0,
                classCode: 3,
                subclassCode: 1,
                protocolCode: 1,
                endpoints: [
                    { endpointNumber: 1, direction: 'in', type: 'Interrupt', maxPacketSize: 8 },
                    { endpointNumber: 2, direction: 'out', type: 'Bulk', maxPacketSize: 255 },
                ],
            },
        ],
    };
}

/** A device over a fake transport. */
function device(overrides: Partial<DeviceDescriptor> = {}): {
    device: USBDevice;
    transport: FakeTransport;
} {
    const transport = new FakeTransport();
    return {
        device: new USBDevice(transport, { ...descriptor(), ...overrides }),
        transport,
    };
}

/** The name of the error a promise rejected with. */
async function rejectionName(promise: Promise<unknown>): Promise<string | undefined> {
    try {
        await promise;
        return undefined;
    } catch (error) {
        return (error as { name?: string }).name;
    }
}

export default async () => {
    await describe('USBDevice', async () => {
        await it('reports the descriptor the enumeration found', async () => {
            const { device: usbDevice } = device();
            expect(usbDevice.vendorId).toBe(0x046d);
            expect(usbDevice.productId).toBe(0xc52b);
            expect(usbDevice.deviceVersion).toBe(0x1210);
            expect(usbDevice.serialNumber).toBe('ABC123');
            expect(usbDevice.manufacturerName).toBe('Logitech');
            expect(usbDevice.productName).toBe('USB Receiver');
            expect(usbDevice.opened).toBe(false);
        });

        await it('answers an empty string for the strings the device does not have', async () => {
            const { device: usbDevice } = device({
                serialNumber: undefined,
                manufacturerName: undefined,
                productName: undefined,
            });
            expect(usbDevice.serialNumber).toBe('');
            expect(usbDevice.manufacturerName).toBe('');
            expect(usbDevice.productName).toBe('');
        });

        await it('opens and closes', async () => {
            const { device: usbDevice, transport } = device();
            await usbDevice.open();
            expect(transport.opened).toBe(true);
            expect(usbDevice.opened).toBe(true);
            await usbDevice.close();
            expect(transport.opened).toBe(false);
            expect(usbDevice.opened).toBe(false);
        });

        await it('raises InvalidStateError when opened twice', async () => {
            const { device: usbDevice } = device();
            await usbDevice.open();
            expect(await rejectionName(usbDevice.open())).toBe(WEBUSB_ERRORS.INVALID_STATE);
        });

        await it('raises NetworkError when closed while it is not open', async () => {
            const { device: usbDevice } = device();
            expect(await rejectionName(usbDevice.close())).toBe(WEBUSB_ERRORS.NETWORK_ERROR);
        });

        await it('raises NetworkError when a transfer runs on a closed device', async () => {
            const { device: usbDevice } = device();
            expect(
                await rejectionName(
                    usbDevice.controlTransferIn({ requestType: 0x80, request: 0, value: 0, length: 8 }),
                ),
            ).toBe(WEBUSB_ERRORS.NETWORK_ERROR);
        });

        await it('claims and releases an interface', async () => {
            const { device: usbDevice, transport } = device();
            await usbDevice.open();
            await usbDevice.claimInterface(0);
            expect(transport.claimed).toStrictEqual([0]);
            await usbDevice.releaseInterface(0);
            expect(transport.released).toStrictEqual([0]);
        });

        await it('raises InvalidArgumentError when releasing an interface it never claimed', async () => {
            const { device: usbDevice } = device();
            await usbDevice.open();
            expect(await rejectionName(usbDevice.releaseInterface(3))).toBe(
                WEBUSB_ERRORS.INVALID_ARGUMENT,
            );
        });

        await it('answers a control transfer in with the bytes and a status', async () => {
            const { device: usbDevice } = device();
            await usbDevice.open();
            const result = await usbDevice.controlTransferIn({
                requestType: 0x80,
                request: 0,
                value: 0,
                length: 3,
            });
            expect(result.status).toBe('ok');
            expect(result.data).toBeDefined();
            expect(result.data?.byteLength).toBe(3);
            expect(result.data?.getUint8(0)).toBe(1);
        });

        await it('answers a control transfer out with how many bytes were written', async () => {
            const { device: usbDevice } = device();
            await usbDevice.open();
            const result = await usbDevice.controlTransferOut({
                requestType: 0x40,
                request: 0,
                value: 0,
                length: 4,
            });
            expect(result.status).toBe('ok');
            expect(result.bytesWritten).toBe(4);
        });

        await it('translates a native failure into the spec\'s error', async () => {
            const { device: usbDevice, transport } = device();
            await usbDevice.open();
            // The native library's INVALID_ARGUMENT is code 1.
            transport.failure = { code: 1, message: 'the length contradicts the data' };
            expect(
                await rejectionName(
                    usbDevice.controlTransferIn({ requestType: 0x80, request: 0, value: 0, length: 8 }),
                ),
            ).toBe(WEBUSB_ERRORS.INVALID_ARGUMENT);
        });

        await it('translates a native timeout into the spec\'s AbortError', async () => {
            const { device: usbDevice, transport } = device();
            await usbDevice.open();
            transport.failure = { code: 2, message: 'the transfer timed out' };
            expect(
                await rejectionName(
                    usbDevice.controlTransferIn({ requestType: 0x80, request: 0, value: 0, length: 8 }),
                ),
            ).toBe(WEBUSB_ERRORS.ABORT_ERROR);
        });

        await it('translates an unsupported ioctl into the spec\'s NotSupportedError', async () => {
            const { device: usbDevice, transport } = device();
            await usbDevice.open();
            transport.failure = { code: 3, message: 'the kernel does not implement it' };
            expect(
                await rejectionName(
                    usbDevice.controlTransferIn({ requestType: 0x80, request: 0, value: 0, length: 8 }),
                ),
            ).toBe(WEBUSB_ERRORS.NOT_SUPPORTED);
        });

        await it('transfers out and reports how many bytes went out', async () => {
            const { device: usbDevice } = device();
            await usbDevice.open();
            const result = await usbDevice.transferOut(2, new Uint8Array([1, 2, 3, 4, 5]));
            expect(result.status).toBe('ok');
            expect(result.bytesWritten).toBe(5);
        });

        await it('transfers in and reports the bytes', async () => {
            const { device: usbDevice } = device();
            await usbDevice.open();
            const result = await usbDevice.transferIn(1, 8);
            expect(result.status).toBe('ok');
            expect(result.data?.byteLength).toBe(1);
        });

        await it('raises InvalidArgumentError for a negative length', async () => {
            const { device: usbDevice } = device();
            await usbDevice.open();
            expect(await rejectionName(usbDevice.transferIn(1, -1))).toBe(
                WEBUSB_ERRORS.INVALID_ARGUMENT,
            );
        });

        await it('resets and clears a halt', async () => {
            const { device: usbDevice, transport } = device();
            await usbDevice.open();
            await usbDevice.reset();
            expect(transport.resets).toBe(1);
            await usbDevice.clearHalt(1);
            expect(transport.halts).toStrictEqual([1]);
        });

        await it('raises NotSupportedError for an isochronous transfer', async () => {
            const { device: usbDevice } = device();
            await usbDevice.open();
            expect(await rejectionName(usbDevice.isochronousTransferIn(1, [8]))).toBe(
                WEBUSB_ERRORS.NOT_SUPPORTED,
            );
            expect(await rejectionName(usbDevice.isochronousTransferOut(1, new Uint8Array([1])))).toBe(
                WEBUSB_ERRORS.NOT_SUPPORTED,
            );
        });

        await it('builds the configuration from the enumeration', async () => {
            const { device: usbDevice } = device();
            const configuration = usbDevice.configuration;
            expect(configuration).not.toBeNull();
            expect(configuration?.configurationValue).toBe(1);
            expect(configuration?.interfaces.length).toBe(1);
            expect(configuration?.interfaces[0].interfaceNumber).toBe(0);
            expect(configuration?.interfaces[0].alternates.length).toBe(1);
            expect(configuration?.interfaces[0].alternates[0].alternateSetting).toBe(0);
            expect(configuration?.interfaces[0].alternates[0].endpoints.length).toBe(2);
            expect(configuration?.interfaces[0].alternates[0].endpoints[0].direction).toBe('in');
            expect(configuration?.interfaces[0].alternates[0].endpoints[0].type).toBe('interrupt');
            expect(configuration?.interfaces[0].alternates[0].endpoints[1].type).toBe('bulk');
            expect(configuration?.interfaces[0].alternates[0].endpoints[1].packetSize).toBe(255);
        });

        await it('answers no configuration for a device that has none', async () => {
            const { device: usbDevice } = device({ configurationValue: undefined });
            expect(usbDevice.configuration).toBeNull();
            expect(usbDevice.configurations.length).toBe(0);
        });
    });

    await describe('USB', async () => {
        /** A namespace over a list of devices. */
        function namespace(devices: USBDevice[]): USB {
            return new USB({ listDevices: () => devices.map((device) => ({ device })) });
        }

        await it('lists the devices the backend knows about', async () => {
            const { device: usbDevice } = device();
            const usb = namespace([usbDevice]);
            const devices = await usb.getDevices();
            expect(devices.length).toBe(1);
            expect(devices[0].vendorId).toBe(0x046d);
        });

        await it('picks the first matching device without a chooser', async () => {
            const first = device({ vendorId: 0x046d }).device;
            const second = device({ vendorId: 0x046d }).device;
            const usb = namespace([first, second]);
            const chosen = await usb.requestDevice([{ vendorId: 0x046d }]);
            expect(chosen).toBe(first);
        });

        await it('raises NotFoundError when no device matches', async () => {
            const { device: usbDevice } = device();
            const usb = namespace([usbDevice]);
            expect(await rejectionName(usb.requestDevice([{ vendorId: 0x0000 }]))).toBe(
                WEBUSB_ERRORS.NOT_FOUND,
            );
        });

        await it('raises NotFoundError when there is no device at all', async () => {
            const usb = namespace([]);
            expect(await rejectionName(usb.requestDevice([{}]))).toBe(WEBUSB_ERRORS.NOT_FOUND);
        });

        await it('hands the matching devices to the chooser', async () => {
            const first = device({ vendorId: 0x046d }).device;
            const second = device({ vendorId: 0x046d }).device;
            const usb = namespace([first, second]);
            let offered = 0;
            const chosen = await usb.requestDevice([{ vendorId: 0x046d }], (candidates) => {
                offered = candidates.length;
                return candidates[1];
            });
            expect(offered).toBe(2);
            expect(chosen).toBe(second);
        });

        await it('raises NotFoundError when the chooser cancels', async () => {
            const { device: usbDevice } = device();
            const usb = namespace([usbDevice]);
            expect(await rejectionName(usb.requestDevice([{}], () => undefined))).toBe(
                WEBUSB_ERRORS.NOT_FOUND,
            );
        });

        await it('raises NotFoundError when the filters match nothing', async () => {
            const { device: usbDevice } = device();
            const usb = namespace([usbDevice]);
            expect(await rejectionName(usb.requestDevice([{ classCode: 0xff }]))).toBe(
                WEBUSB_ERRORS.NOT_FOUND,
            );
        });
    });
};
