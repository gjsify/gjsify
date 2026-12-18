// Coverage for the sysfs enumeration — the shape of the kernel's tree, and
// what this package reads out of it.
//
// Nothing here needs a USB device: the fixture IS the kernel's shape, with
// the kernel's own quirks (hex without a prefix, padded numbers, endpoint
// directories named "ep_<address>").

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from '@gjsify/unit';

import {
    listDevices,
    normalizeEndpointType,
    parseEndpointDirectoryName,
    readHexAttribute,
} from './sysfs.js';

/** Runs a test body against a fresh fixture tree. */
function withFixture(devices: FixtureDevice[], body: (root: string) => void): void {
    const root = mkdtempSync(join(tmpdir(), 'gjsify-webusb-sysfs-'));
    try {
        writeSysfsFixture(root, devices);
        body(root);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

// A sysfs fixture: a directory tree that looks like the kernel's.
//
// The tests must run without a USB device — there is none on a CI runner, and
// a test that needs one would be red everywhere except a desk with hardware
// attached. So the enumeration is exercised against a DIRECTORY that has the
// kernel's SHAPE: one directory per device, the same files, the same values.
//
// The fixture writes the kernel's own quirks into its files, because those
// quirks are what the parsing has to survive:
//
//   - the numeric attributes are HEXADECIMAL without a prefix ("046d"),
//   - some of them are PADDED with spaces (" 3", " 0"),
//   - the endpoint directories are named "ep_<address>", the address carrying
//     the direction bit (0x81 is endpoint 1 IN),
//   - a device without a serial number simply has no "serial" file,
//   - the root hub directory has NO "idVendor" file and is therefore not a
//     device.


/** What a fixture device directory holds. */
export interface FixtureDevice {
    /** The directory's name — "<bus>-<port chain>", e.g. "1-11". */
    name: string;
    /** The device's vendor id, written as the kernel writes it. */
    vendorId: string;
    /** The device's product id. */
    productId: string;
    /** The bus number, or undefined for the file's absence. */
    busnum?: string;
    /** The device number on the bus. */
    devnum?: string;
    /** The device's release number. */
    bcdDevice?: string;
    /** The device's class code. */
    bDeviceClass?: string;
    /** The device's subclass code. */
    bDeviceSubClass?: string;
    /** The device's protocol code. */
    bDeviceProtocol?: string;
    /** The number of configurations. */
    bNumConfigurations?: string;
    /** The active configuration value. */
    bConfigurationValue?: string;
    /** The serial number. Omit the file entirely when the device has none. */
    serial?: string;
    /** The manufacturer string. */
    manufacturer?: string;
    /** The product string. */
    product?: string;
    /** The interfaces, each with its endpoints. */
    interfaces?: FixtureInterface[];
}

/** One interface directory of a fixture device. */
export interface FixtureInterface {
    /** The interface's number. */
    number: number;
    /** The alternate setting. */
    alternate?: number;
    /** The interface's class code. */
    classCode?: string;
    /** The interface's subclass code. */
    subClass?: string;
    /** The interface's protocol code. */
    protocol?: string;
    /** The endpoints, by their kernel address (0x81 is endpoint 1 IN). */
    endpoints?: { address: number; type?: string; maxPacketSize?: string }[];
}

/**
 * Writes a fixture tree.
 *
 * The values are written EXACTLY as the kernel writes them — hex without a
 * prefix, and the padding — so a test that passes here has parsed the
 * kernel's format and not a convenient one.
 */
export function writeSysfsFixture(root: string, devices: FixtureDevice[]): string {
    mkdirSync(root, { recursive: true });

    // The root hub. It has no idVendor, which is exactly how the enumeration
    // tells a root hub from a device.
    mkdirSync(join(root, 'usb1'), { recursive: true });
    writeFileSync(join(root, 'usb1', 'busnum'), '1\n');
    writeFileSync(join(root, 'usb1', 'devnum'), '1\n');

    for (const device of devices) {
        const directory = join(root, device.name);
        mkdirSync(directory, { recursive: true });

        writeFileSync(join(directory, 'idVendor'), `${device.vendorId}\n`);
        writeFileSync(join(directory, 'idProduct'), `${device.productId}\n`);
        if (device.busnum !== undefined) {
            writeFileSync(join(directory, 'busnum'), `${device.busnum}\n`);
        }
        if (device.devnum !== undefined) {
            writeFileSync(join(directory, 'devnum'), `${device.devnum}\n`);
        }
        if (device.bcdDevice !== undefined) {
            writeFileSync(join(directory, 'bcdDevice'), `${device.bcdDevice}\n`);
        }
        if (device.bDeviceClass !== undefined) {
            writeFileSync(join(directory, 'bDeviceClass'), `${device.bDeviceClass}\n`);
        }
        if (device.bDeviceSubClass !== undefined) {
            writeFileSync(join(directory, 'bDeviceSubClass'), `${device.bDeviceSubClass}\n`);
        }
        if (device.bDeviceProtocol !== undefined) {
            writeFileSync(join(directory, 'bDeviceProtocol'), `${device.bDeviceProtocol}\n`);
        }
        if (device.bNumConfigurations !== undefined) {
            writeFileSync(join(directory, 'bNumConfigurations'), `${device.bNumConfigurations}\n`);
        }
        if (device.bConfigurationValue !== undefined) {
            writeFileSync(join(directory, 'bConfigurationValue'), `${device.bConfigurationValue}\n`);
        }
        if (device.serial !== undefined) {
            writeFileSync(join(directory, 'serial'), `${device.serial}\n`);
        }
        if (device.manufacturer !== undefined) {
            writeFileSync(join(directory, 'manufacturer'), `${device.manufacturer}\n`);
        }
        if (device.product !== undefined) {
            writeFileSync(join(directory, 'product'), `${device.product}\n`);
        }

        for (const fixtureInterface of device.interfaces ?? []) {
            const interfaceName = `${device.name}:1.${fixtureInterface.number}`;
            const interfaceDirectory = join(directory, interfaceName);
            mkdirSync(interfaceDirectory, { recursive: true });

            writeFileSync(
                join(interfaceDirectory, 'bInterfaceNumber'),
                `${fixtureInterface.number.toString(16).padStart(2, '0')}\n`,
            );
            // The kernel PADS the alternate setting with a leading space.
            writeFileSync(
                join(interfaceDirectory, 'bAlternateSetting'),
                ` ${fixtureInterface.alternate ?? 0}\n`,
            );
            writeFileSync(
                join(interfaceDirectory, 'bInterfaceClass'),
                `${fixtureInterface.classCode ?? '00'}\n`,
            );
            writeFileSync(
                join(interfaceDirectory, 'bInterfaceSubClass'),
                `${fixtureInterface.subClass ?? '00'}\n`,
            );
            writeFileSync(
                join(interfaceDirectory, 'bInterfaceProtocol'),
                `${fixtureInterface.protocol ?? '00'}\n`,
            );
            writeFileSync(join(interfaceDirectory, 'bNumEndpoints'), ' 2\n');

            for (const endpoint of fixtureInterface.endpoints ?? []) {
                const endpointDirectory = join(
                    interfaceDirectory,
                    `ep_${endpoint.address.toString(16).padStart(2, '0')}`,
                );
                mkdirSync(endpointDirectory, { recursive: true });
                writeFileSync(
                    join(endpointDirectory, 'bEndpointAddress'),
                    `${endpoint.address.toString(16).padStart(2, '0')}\n`,
                );
                writeFileSync(
                    join(endpointDirectory, 'type'),
                    `${endpoint.type ?? 'Interrupt'}\n`,
                );
                writeFileSync(
                    join(endpointDirectory, 'wMaxPacketSize'),
                    `${endpoint.maxPacketSize ?? '0008'}\n`,
                );
            }
        }
    }

    return root;
}

export default async () => {
    await describe('sysfs enumeration', async () => {
        await it('reads busnum and devnum as decimal, not hex', async () => {
            // Hardware finding: device 012 must open /dev/bus/usb/001/012,
            // not 018. The descriptor attributes stay hexadecimal.
            withFixture(
                [{ name: '1-2', vendorId: '0955', productId: '7321', busnum: '1', devnum: '12' }],
                (root) => {
                    const device = listDevices(root)[0];
                    expect(device.busNumber).toBe(1);
                    expect(device.deviceNumber).toBe(12);
                },
            );
        });

        await it('reads a device the way the kernel writes it', async () => {
            withFixture(
                [
                    {
                        name: '1-11',
                        vendorId: '046d',
                        productId: 'c52b',
                        busnum: '1',
                        devnum: '7',
                        bcdDevice: '1210',
                        bDeviceClass: '00',
                        bDeviceSubClass: '00',
                        bDeviceProtocol: '00',
                        bNumConfigurations: '1',
                        bConfigurationValue: '1',
                        manufacturer: 'Logitech',
                        product: 'USB Receiver',
                    },
                ],
                (root) => {
                    const devices = listDevices(root);
                    expect(devices.length).toBe(1);
                    const device = devices[0];
                    expect(device.vendorId).toBe(0x046d);
                    expect(device.productId).toBe(0xc52b);
                    expect(device.busNumber).toBe(1);
                    expect(device.deviceNumber).toBe(7);
                    expect(device.deviceVersion).toBe(0x1210);
                    expect(device.classCode).toBe(0);
                    expect(device.manufacturerName).toBe('Logitech');
                    expect(device.productName).toBe('USB Receiver');
                    expect(device.configurationCount).toBe(1);
                    expect(device.configurationValue).toBe(1);
                },
            );
        });

        await it('leaves out the root hub and the interface directories', async () => {
            withFixture(
                [
                    {
                        name: '1-11',
                        vendorId: '046d',
                        productId: 'c52b',
                        busnum: '1',
                        devnum: '7',
                        interfaces: [{ number: 0, endpoints: [{ address: 0x81 }] }],
                    },
                ],
                (root) => {
                    // The root hub ("usb1") has no idVendor and the interface
                    // directory has none either, so only the device remains.
                    const devices = listDevices(root);
                    expect(devices.length).toBe(1);
                    expect(devices[0].vendorId).toBe(0x046d);
                },
            );
        });

        await it('reads the serial number only when the device has one', async () => {
            withFixture(
                [
                    {
                        name: '1-2',
                        vendorId: '1234',
                        productId: '5678',
                        busnum: '1',
                        devnum: '3',
                        serial: 'ABC123',
                    },
                    { name: '1-3', vendorId: '1234', productId: '9999', busnum: '1', devnum: '4' },
                ],
                (root) => {
                    const devices = listDevices(root);
                    expect(devices.length).toBe(2);
                    const withSerial = devices.find((device) => device.deviceNumber === 3);
                    const withoutSerial = devices.find((device) => device.deviceNumber === 4);
                    expect(withSerial?.serialNumber).toBe('ABC123');
                    // The file is ABSENT, so the property is absent too — not an
                    // empty string, which would be indistinguishable from a
                    // device whose serial is the empty string.
                    expect(withoutSerial?.serialNumber).toBeUndefined();
                },
            );
        });

        await it('reads the interfaces and their endpoints', async () => {
            withFixture(
                [
                    {
                        name: '1-11',
                        vendorId: '046d',
                        productId: 'c52b',
                        busnum: '1',
                        devnum: '7',
                        interfaces: [
                            {
                                number: 0,
                                classCode: '03',
                                subClass: '01',
                                protocol: '01',
                                endpoints: [
                                    { address: 0x81, type: 'Interrupt', maxPacketSize: '0008' },
                                    { address: 0x02, type: 'Bulk', maxPacketSize: '00ff' },
                                ],
                            },
                        ],
                    },
                ],
                (root) => {
                    const devices = listDevices(root);
                    expect(devices.length).toBe(1);
                    const interfaces = devices[0].interfaces;
                    expect(interfaces.length).toBe(1);
                    expect(interfaces[0].interfaceNumber).toBe(0);
                    expect(interfaces[0].alternateSetting).toBe(0);
                    expect(interfaces[0].classCode).toBe(0x03);
                    expect(interfaces[0].subclassCode).toBe(0x01);
                    expect(interfaces[0].protocolCode).toBe(0x01);

                    const endpoints = interfaces[0].endpoints;
                    expect(endpoints.length).toBe(2);
                    // The endpoints are sorted by their NUMBER: endpoint 1
                    // (IN) comes before endpoint 2 (OUT).
                    expect(endpoints[0].endpointNumber).toBe(1);
                    expect(endpoints[0].direction).toBe('in');
                    expect(endpoints[0].type).toBe('Interrupt');
                    expect(endpoints[0].maxPacketSize).toBe(0x0008);
                    expect(endpoints[1].endpointNumber).toBe(2);
                    expect(endpoints[1].direction).toBe('out');
                    expect(endpoints[1].type).toBe('Bulk');
                    expect(endpoints[1].maxPacketSize).toBe(0x00ff);
                },
            );
        });

        await it('lists the devices in a stable order', async () => {
            const devices: FixtureDevice[] = [
                { name: '1-9', vendorId: '1111', productId: '1111', busnum: '1', devnum: '9' },
                { name: '1-2', vendorId: '2222', productId: '2222', busnum: '1', devnum: '2' },
                { name: '1-11', vendorId: '3333', productId: '3333', busnum: '1', devnum: '7' },
            ];
            withFixture(devices, (root) => {
                const first = listDevices(root);
                const second = listDevices(root);
                // The DEVICE NUMBER orders them, not the directory's name: the
                // kernel's directory order is not stable across reads.
                expect(first.map((device) => device.deviceNumber)).toStrictEqual([2, 7, 9]);
                expect(second.map((device) => device.deviceNumber)).toStrictEqual([2, 7, 9]);
            });
        });

        await it('answers an empty list when there is no tree at all', async () => {
            // No sysfs, no udev, no USB. An empty list is the honest answer.
            const devices = listDevices('/nonexistent/usb/devices');
            expect(devices.length).toBe(0);
        });
    });

    await describe('sysfs attribute parsing', async () => {
        await it('reads the hex attributes as hex', async () => {
            withFixture(
                [{ name: '1-2', vendorId: '046d', productId: 'c52b', busnum: '1', devnum: '3' }],
                (root) => {
                    const directory = join(root, '1-2');
                    expect(readHexAttribute(directory, 'idVendor')).toBe(0x046d);
                    expect(readHexAttribute(directory, 'idProduct')).toBe(0xc52b);
                    // "046d" has leading zeros; a radix-10 parse would read 469.
                    expect(readHexAttribute(directory, 'idVendor')).not.toBe(469);
                },
            );
        });

        await it('answers undefined for an attribute the device does not have', async () => {
            withFixture(
                [{ name: '1-2', vendorId: '046d', productId: 'c52b', busnum: '1', devnum: '3' }],
                (root) => {
                    const directory = join(root, '1-2');
                    expect(readHexAttribute(directory, 'serial')).toBeUndefined();
                    expect(readHexAttribute(directory, 'nonexistent')).toBeUndefined();
                },
            );
        });

        await it('reads the padded numbers the kernel pads', async () => {
            withFixture(
                [
                    {
                        name: '1-2',
                        vendorId: '046d',
                        productId: 'c52b',
                        busnum: '1',
                        devnum: '3',
                        bNumConfigurations: ' 1',
                        interfaces: [{ number: 0, alternate: 0 }],
                    },
                ],
                (root) => {
                    const devices = listDevices(root);
                    // " 1" and " 0" are PADDED with a leading space; a parse that
                    // does not trim would read them as NaN.
                    expect(devices[0].configurationCount).toBe(1);
                    expect(devices[0].interfaces[0].alternateSetting).toBe(0);
                },
            );
        });
    });

    await describe('endpoint directory names', async () => {
        await it('reads the number and the direction out of the name', async () => {
            expect(parseEndpointDirectoryName('ep_81')).toStrictEqual({
                endpointNumber: 1,
                direction: 'in',
            });
            expect(parseEndpointDirectoryName('ep_02')).toStrictEqual({
                endpointNumber: 2,
                direction: 'out',
            });
            expect(parseEndpointDirectoryName('ep_00')).toStrictEqual({
                endpointNumber: 0,
                direction: 'out',
            });
        });

        await it('answers undefined for a name that is not an endpoint', async () => {
            expect(parseEndpointDirectoryName('power')).toBeUndefined();
            expect(parseEndpointDirectoryName('ep_')).toBeUndefined();
            expect(parseEndpointDirectoryName('ep_8')).toBeUndefined();
        });

        await it('maps the kernel\'s endpoint type names', async () => {
            expect(normalizeEndpointType('Bulk')).toBe('Bulk');
            expect(normalizeEndpointType('Interrupt')).toBe('Interrupt');
            expect(normalizeEndpointType('Isochronous')).toBe('Isochronous');
            // The kernel also writes "Control" for endpoint 0, which this
            // package does not model as a transfer endpoint.
            expect(normalizeEndpointType('Control')).toBe('Interrupt');
            expect(normalizeEndpointType(undefined)).toBe('Interrupt');
        });
    });
};
