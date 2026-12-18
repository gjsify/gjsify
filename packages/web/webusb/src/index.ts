// @gjsify/webusb — the WebUSB API for GJS.
//
// The public surface is the spec's: `USB`, `USBDevice`, `USBConfiguration`,
// `USBInterface`, `USBAlternateInterface`, `USBEndpoint` and the two result
// types. Everything a consumer needs to NAME is here; the backend that
// actually talks to the hardware is bound when `createUsb()` is called.
//
// WHY THE BACKEND IS NOT BOUND AT IMPORT TIME. The Linux backend loads a
// typelib, and the typelib is not everywhere. A static binding at module
// load would make the module fail to LOAD on a machine without the native
// package, and then `navigator.usb` would not exist either — a page would
// die with an import error instead of learning that USB is unavailable.

export {
    USBAlternateInterface,
    USBConfiguration,
    USBEndpoint,
    USBInterface,
} from './types.js';
export type {
    USBControlTransferParameters,
    USBEndpointDirection,
    USBEndpointType,
    USBInTransferResult,
    USBOutTransferResult,
    USBRecipient,
    USBRequestType,
    USBTransferType,
    USBDeviceFilter,
} from './types.js';

export { USBDevice } from './usb-device.js';
export type { DeviceDescriptor } from './usb-device.js';

export { USB } from './usb.js';
export type { DeviceChooser, DeviceSource } from './usb.js';

export { matchesAnyFilter, matchesFilter } from './filter.js';
export { WEBUSB_ERRORS } from './errors.js';
export type { WebUsbErrorName } from './errors.js';

export { createUsb, hasUsbBackend } from './linux-usb.js';
export type { LinuxUsbOptions } from './linux-usb.js';

export { listDevices } from './sysfs.js';
export type { SysfsDevice, SysfsEndpoint, SysfsInterface } from './sysfs.js';

export type {
    TransportControlParameters,
    TransportIncomingTransfer,
    TransportOutgoingTransfer,
    TransportTransfer,
    UsbTransport,
} from './transport.js';
