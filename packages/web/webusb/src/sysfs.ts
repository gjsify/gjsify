// The enumeration half: what the kernel's sysfs tree says about the attached
// USB devices.
//
// WHY SYSFS AND NOT THE BUS. The kernel exposes every USB device under
// /sys/bus/usb/devices/, one directory per device, named "<bus>-<port chain>".
// A directory that holds an `idVendor` file is a DEVICE; the root hubs
// ("usb1", "usb2") do not, and the interface directories ("1-11:1.0") do not
// either. That one test is what separates a device from everything else, and
// it is why this file needs no udev and no device database.
//
// WHAT THE TREE DOES NOT SAY. The endpoint table of an interface alternate
// setting lives in the binary descriptor, not in files: sysfs exposes one
// directory per endpoint with the endpoint's address, its direction and its
// type, but the ALTERNATE SETTINGS of an interface are not files at all.
// This package therefore models what the tree can answer and says plainly
// what it cannot — see TODO.md § 4.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The sysfs directory that holds one directory per USB device. */
export const SYSFS_USB_DEVICES = '/sys/bus/usb/devices';

/** What one device looks like, as the kernel's sysfs tree describes it. */
export interface SysfsDevice {
    /** The bus number — the first number of the device directory's name. */
    busNumber: number;
    /** The device number on that bus — the second number. */
    deviceNumber: number;
    /** The device's vendor id. */
    vendorId: number;
    /** The device's product id. */
    productId: number;
    /** The device's release number (`bcdDevice`). */
    deviceVersion: number;
    /** The device's class code (byte 4 of the device descriptor). */
    classCode: number;
    /** The device's subclass code. */
    subclassCode: number;
    /** The device's protocol code. */
    protocolCode: number;
    /** The serial number, when the device has one. */
    serialNumber?: string;
    /** The manufacturer string, when the device has one. */
    manufacturerName?: string;
    /** The product string, when the device has one. */
    productName?: string;
    /** The number of configurations the device has. */
    configurationCount: number;
    /** The active configuration value, when the device is configured. */
    configurationValue?: number;
    /** The interfaces the kernel's tree describes. */
    interfaces: SysfsInterface[];
}

/** One interface of a device, as the kernel's sysfs tree describes it. */
export interface SysfsInterface {
    /** The interface's number. */
    interfaceNumber: number;
    /** The interface's alternate setting. */
    alternateSetting: number;
    /** The interface's class code. */
    classCode: number;
    /** The interface's subclass code. */
    subclassCode: number;
    /** The interface's protocol code. */
    protocolCode: number;
    /** The endpoints the tree describes for this alternate setting. */
    endpoints: SysfsEndpoint[];
}

/** One endpoint of an interface alternate setting. */
export interface SysfsEndpoint {
    /** The endpoint's number, without the direction bit. */
    endpointNumber: number;
    /** The endpoint's direction. */
    direction: 'in' | 'out';
    /** The endpoint's transfer type, as the kernel names it. */
    type: 'Bulk' | 'Interrupt' | 'Isochronous';
    /** The endpoint's maximum packet size. */
    maxPacketSize: number;
}

/**
 * Reads a sysfs attribute and trims it.
 *
 * The kernel writes some attributes with PADDING — `bNumInterfaces` comes
 * back as " 3" and `bAlternateSetting` as " 0". A caller that parses those
 * without trimming gets NaN for a perfectly ordinary device, so the trim
 * belongs here rather than in every caller.
 */
export function readAttribute(directory: string, name: string): string | undefined {
    try {
        return readFileSync(join(directory, name), 'utf8').trim();
    } catch {
        // The attribute does not exist for this device (a serial number on a
        // device that has none, for instance). That is normal, not an error.
        return undefined;
    }
}

/**
 * Reads a sysfs attribute as a number.
 *
 * The kernel writes the DESCRIPTOR attributes in HEXADECIMAL, without a
 * prefix and with leading zeros: `idVendor` is "046d". The leading zeros are
 * harmless for a radix-16 parse; the RADIX is not, so it is stated here
 * rather than left to the caller. `busnum` and `devnum` are DECIMAL and go
 * through readDecAttribute instead.
 */
export function readHexAttribute(directory: string, name: string): number | undefined {
    const raw = readAttribute(directory, name);
    if (raw === undefined || raw === '') return undefined;
    const parsed = Number.parseInt(raw, 16);
    return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * The DECIMAL counterpart: `busnum` and `devnum` are decimal in sysfs
 * (kernel: "%03d"), unlike the descriptor attributes, which are hex. Reading
 * device 012 as hex opens /dev/bus/usb/001/018 — ENOENT (found on hardware).
 */
export function readDecAttribute(directory: string, name: string): number | undefined {
    const raw = readAttribute(directory, name);
    if (raw === undefined || raw === '') return undefined;
    const parsed = Number.parseInt(raw, 10);
    return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * Parses the endpoint directory name into its number and direction.
 *
 * The kernel names an endpoint directory "ep_<address>", where the address
 * is the endpoint's number WITH the direction bit: 0x80 is IN, 0x00 is OUT.
 * The direction bit is the only thing separating the two, so the name
 * carries the whole meaning.
 */
export function parseEndpointDirectoryName(
    name: string,
): { endpointNumber: number; direction: 'in' | 'out' } | undefined {
    const match = /^ep_([0-9a-fA-F]{2})$/.exec(name);
    if (match === null) return undefined;
    const address = Number.parseInt(match[1], 16);
    return { endpointNumber: address & 0x0f, direction: (address & 0x80) === 0 ? 'out' : 'in' };
}

/** Maps the kernel's endpoint type name onto the spec's vocabulary. */
export function normalizeEndpointType(kernelType: string | undefined): SysfsEndpoint['type'] {
    switch (kernelType) {
        case 'Bulk':
            return 'Bulk';
        case 'Isochronous':
            return 'Isochronous';
        case 'Interrupt':
        default:
            // The kernel also writes "Control" for endpoint 0. A control
            // endpoint is not a transfer endpoint in the spec's sense, and
            // this package models bulk and interrupt endpoints; "Interrupt"
            // is the fallback because it is the only type the kernel writes
            // for a non-control endpoint that this package does not know.
            return 'Interrupt';
    }
}

/**
 * Reads one interface directory.
 *
 * An interface directory is named "<bus>-<port>:<config>.<interface>", and
 * the configuration number in that name is the ALTERNATE SETTING's
 * configuration, not the interface's — the interface number is the file
 * `bInterfaceNumber`, and the alternate setting is `bAlternateSetting`.
 */
export function readInterface(directory: string): SysfsInterface | undefined {
    const interfaceNumber = readHexAttribute(directory, 'bInterfaceNumber');
    const alternateSetting = readHexAttribute(directory, 'bAlternateSetting');
    if (interfaceNumber === undefined || alternateSetting === undefined) return undefined;

    const endpoints: SysfsEndpoint[] = [];
    let entries: string[];
    try {
        entries = readdirSync(directory);
    } catch {
        entries = [];
    }

    for (const entry of entries) {
        const parsed = parseEndpointDirectoryName(entry);
        if (parsed === undefined) continue;
        const endpointDirectory = join(directory, entry);
        const maxPacketSize = readHexAttribute(endpointDirectory, 'wMaxPacketSize');
        const kernelType = readAttribute(endpointDirectory, 'type');
        endpoints.push({
            endpointNumber: parsed.endpointNumber,
            direction: parsed.direction,
            type: normalizeEndpointType(kernelType),
            // A missing packet size would be a kernel that does not expose it;
            // 0 is the honest value for "not known", and the spec's endpoint
            // model carries it as informational anyway.
            maxPacketSize: maxPacketSize ?? 0,
        });
    }

    // The kernel lists the endpoints in directory order, which is not
    // necessarily the endpoint order of the descriptor. Sorting by the
    // endpoint number makes the result stable across reads.
    endpoints.sort((a, b) => a.endpointNumber - b.endpointNumber);

    return {
        interfaceNumber,
        alternateSetting,
        classCode: readHexAttribute(directory, 'bInterfaceClass') ?? 0,
        subclassCode: readHexAttribute(directory, 'bInterfaceSubClass') ?? 0,
        protocolCode: readHexAttribute(directory, 'bInterfaceProtocol') ?? 0,
        endpoints,
    };
}

/**
 * Reads one device directory.
 *
 * The directory's NAME is "<bus>-<port chain>": the bus number comes first,
 * and the port chain is the device's position on the bus. The DEVICE number
 * — the address the kernel gives the device on its bus, and the number
 * /dev/bus/usb/<bus>/<address> uses — is the file `devnum`, not the port
 * chain. The two differ: a device at port 4 can be device number 7.
 */
export function readDevice(directory: string): SysfsDevice | undefined {
    const vendorId = readHexAttribute(directory, 'idVendor');
    const productId = readHexAttribute(directory, 'idProduct');
    if (vendorId === undefined || productId === undefined) return undefined;

    const busNumber = readDecAttribute(directory, 'busnum');
    const deviceNumber = readDecAttribute(directory, 'devnum');
    if (busNumber === undefined || deviceNumber === undefined) return undefined;

    const interfaces: SysfsInterface[] = [];
    let entries: string[];
    try {
        entries = readdirSync(directory);
    } catch {
        entries = [];
    }

    for (const entry of entries) {
        // The interface directories are the ones whose name holds a colon:
        // "1-11:1.0" is the first alternate setting of the first interface of
        // device 1-11. The device's own files carry no colon.
        if (!entry.includes(':')) continue;
        const interfaceDirectory = join(directory, entry);
        try {
            if (!statSync(interfaceDirectory).isDirectory()) continue;
        } catch {
            continue;
        }
        const parsed = readInterface(interfaceDirectory);
        if (parsed !== undefined) interfaces.push(parsed);
    }

    interfaces.sort((a, b) =>
        a.interfaceNumber === b.interfaceNumber
            ? a.alternateSetting - b.alternateSetting
            : a.interfaceNumber - b.interfaceNumber,
    );

    const serialNumber = readAttribute(directory, 'serial');
    const manufacturerName = readAttribute(directory, 'manufacturer');
    const productName = readAttribute(directory, 'product');
    const configurationValue = readHexAttribute(directory, 'bConfigurationValue');

    return {
        busNumber,
        deviceNumber,
        vendorId,
        productId,
        deviceVersion: readHexAttribute(directory, 'bcdDevice') ?? 0,
        classCode: readHexAttribute(directory, 'bDeviceClass') ?? 0,
        subclassCode: readHexAttribute(directory, 'bDeviceSubClass') ?? 0,
        protocolCode: readHexAttribute(directory, 'bDeviceProtocol') ?? 0,
        ...(serialNumber !== undefined && serialNumber !== '' ? { serialNumber } : {}),
        ...(manufacturerName !== undefined && manufacturerName !== ''
            ? { manufacturerName }
            : {}),
        ...(productName !== undefined && productName !== '' ? { productName } : {}),
        configurationCount: readHexAttribute(directory, 'bNumConfigurations') ?? 0,
        ...(configurationValue !== undefined ? { configurationValue } : {}),
        interfaces,
    };
}

/**
 * Lists the USB devices the kernel knows about.
 *
 * The directory listing holds three kinds of entries: the root hubs
 * ("usb1"), the devices ("1-11") and the interface directories ("1-11:1.0").
 * A device is an entry that has an `idVendor` file — the root hubs have no
 * device descriptor of their own, and an interface directory has no
 * `idVendor` either.
 */
export function listDevices(root: string = SYSFS_USB_DEVICES): SysfsDevice[] {
    let entries: string[];
    try {
        entries = readdirSync(root);
    } catch {
        // No sysfs, no udev, no USB. An empty list is the honest answer, and
        // the caller turns it into the spec's "no devices" state.
        return [];
    }

    const devices: SysfsDevice[] = [];
    for (const entry of entries) {
        const directory = join(root, entry);
        try {
            if (!statSync(directory).isDirectory()) continue;
        } catch {
            continue;
        }
        // The root hubs and the interface directories are not devices.
        if (readAttribute(directory, 'idVendor') === undefined) continue;
        const device = readDevice(directory);
        if (device !== undefined) devices.push(device);
    }

    // The kernel's own order is the directory's, which is not stable across
    // reads. Sorting by bus and device number makes the list the same on
    // every call — a caller that compares two listings must see no change.
    devices.sort((a, b) =>
        a.busNumber === b.busNumber ? a.deviceNumber - b.deviceNumber : a.busNumber - b.busNumber,
    );
    return devices;
}
