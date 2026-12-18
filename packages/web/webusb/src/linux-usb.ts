// The Linux binding: the transport seam filled with the native library, and
// the enumeration filled with the kernel's sysfs tree.
//
// The two halves are joined HERE, and nowhere else: the USB layer knows the
// spec's rules, the transport knows the ioctls, and this file knows that
// device "1-11" on bus 1 is the one the native library opens as
// /dev/bus/usb/001/007.

import { NativeUsbTransport, loadNativeNamespace } from './backend.js';
import { listDevices } from './sysfs.js';
import type { SysfsDevice } from './sysfs.js';
import { USB } from './usb.js';
import { USBDevice } from './usb-device.js';
import type { DeviceDescriptor } from './usb-device.js';

/** How the Linux binding is set up. */
export interface LinuxUsbOptions {
    /** The sysfs directory to enumerate. Defaults to the kernel's. */
    sysfsRoot?: string;
}

/**
 * Whether this host has a USB backend at all.
 *
 * The question is whether the typelib loads. It is answered by a probe that
 * LOADS the namespace and does nothing with it — the alternative, catching
 * a failure at the first transfer, would let a page believe USB was
 * available and fail later, in the middle of something the user cares
 * about.
 */
export async function hasUsbBackend(): Promise<boolean> {
    return (await loadNativeNamespace()) !== undefined;
}

/**
 * Builds the USB namespace for this host.
 *
 * The devices come from the kernel's sysfs tree; their transports come from
 * the native library. A device whose transport cannot be built — because the
 * typelib is missing — is left out, so the list a caller sees is the list
 * that actually works.
 */
export async function createUsb(options: LinuxUsbOptions = {}): Promise<USB> {
    const namespace = await loadNativeNamespace();
    const sysfsRoot = options.sysfsRoot;

    return new USB({
        listDevices(): { device: USBDevice }[] {
            if (namespace === undefined) return [];
            return listDevices(sysfsRoot)
                .map((sysfsDevice) => {
                    const device = buildDevice(namespace, sysfsDevice);
                    return device === undefined ? undefined : { device };
                })
                .filter((entry): entry is { device: USBDevice } => entry !== undefined);
        },
    });
}

/** Builds one device from what the sysfs tree said and the native library. */
function buildDevice(
    namespace: NonNullable<Awaited<ReturnType<typeof loadNativeNamespace>>>,
    sysfsDevice: SysfsDevice,
): USBDevice | undefined {
    const transport = new NativeUsbTransport(
        namespace,
        sysfsDevice.busNumber,
        sysfsDevice.deviceNumber,
    );

    const descriptor: DeviceDescriptor = {
        vendorId: sysfsDevice.vendorId,
        productId: sysfsDevice.productId,
        deviceVersion: sysfsDevice.deviceVersion,
        classCode: sysfsDevice.classCode,
        subclassCode: sysfsDevice.subclassCode,
        protocolCode: sysfsDevice.protocolCode,
        ...(sysfsDevice.serialNumber !== undefined
            ? { serialNumber: sysfsDevice.serialNumber }
            : {}),
        ...(sysfsDevice.manufacturerName !== undefined
            ? { manufacturerName: sysfsDevice.manufacturerName }
            : {}),
        ...(sysfsDevice.productName !== undefined
            ? { productName: sysfsDevice.productName }
            : {}),
        ...(sysfsDevice.configurationValue !== undefined
            ? { configurationValue: sysfsDevice.configurationValue }
            : {}),
        configurationCount: sysfsDevice.configurationCount,
        interfaces: sysfsDevice.interfaces,
    };

    return new USBDevice(transport, descriptor);
}
