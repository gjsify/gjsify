// The WebUSB vocabulary. Reference:
// https://w3c.github.io/webusb/
//
// The shapes here are the spec's, and the parts the spec leaves to the
// implementation (which configurations exist, which endpoints) are the ones
// the kernel's sysfs tree can answer.

/**
 * A filter for `USB.requestDevice()`. The spec's `USBDeviceFilter`:
 * `vendorId`, `productId` and `classCode`. A filter with none of them set
 * matches every device.
 */
export interface USBDeviceFilter {
    /** The device's vendor id, as in `descriptor.vendorId`. */
    vendorId?: number;
    /** The device's product id, as in `descriptor.productId`. */
    productId?: number;
    /**
     * The device's class code: the value at byte 4 of the device descriptor.
     * The spec matches the class of the DEVICE, not of an interface.
     */
    classCode?: number;
}

/** The direction of an endpoint, as in `USBEndpoint.direction`. */
export type USBEndpointDirection = 'in' | 'out';

/** The endpoint's transfer type. Only 'bulk' and 'interrupt' are modelled. */
export type USBEndpointType = 'bulk' | 'interrupt';

/** `USBTransferType` — the spec's four kinds, minus the ones that throw. */
export type USBTransferType = 'bulk' | 'interrupt' | 'isochronous';

/**
 * The spec's `USBRequestType` — what KIND of request this is.
 *
 * The spec does not take a `bmRequestType` byte: it takes the kind and the
 * recipient, and the byte is assembled from those plus the direction, which
 * comes from the METHOD. See `request-type.ts`.
 */
export type USBRequestType = 'standard' | 'class' | 'vendor';

/**
 * The spec's `USBRecipient` — WHO the request is addressed to.
 *
 * `device` is the whole device, `interface` one interface, `endpoint` one
 * endpoint, `other` anything else.
 */
export type USBRecipient = 'device' | 'interface' | 'endpoint' | 'other';

/**
 * The parameters of a control transfer. `requestType`, `recipient`,
 * `request`, `value` and `index` are required by the spec.
 *
 * The spec's dictionary has NO `length` and NO direction: the direction
 * comes from the method (`controlTransferIn` reads, `controlTransferOut`
 * writes), and the length comes from the method's SECOND argument
 * (`controlTransferIn(setup, length)`, `controlTransferOut(setup, data)`).
 */
export interface USBControlTransferParameters {
    /** The KIND of request: standard, class or vendor. */
    requestType: USBRequestType;
    /** WHO the request is addressed to: device, interface, endpoint, other. */
    recipient: USBRecipient;
    /** The `bRequest` byte. */
    request: number;
    /** The `wValue` field. */
    value: number;
    /** The `wIndex` field. */
    index?: number;
    /**
     * NOT STANDARD. The WebUSB spec has no timeout on a control transfer, and
     * a device that stops answering would hang the caller forever. This
     * extension gives the transfer a deadline in milliseconds; 0 means "no
     * deadline", which is the spec's behaviour.
     */
    timeout?: number;
}

/** The result of `USBDevice.transferIn()`. */
export interface USBInTransferResult {
    /** The bytes the device sent. */
    readonly data?: DataView;
    /** The status byte of the transfer. */
    readonly status: 'ok' | 'stall' | 'babble';
}

/** The result of `USBDevice.transferOut()`. */
export interface USBOutTransferResult {
    /** How many bytes the device accepted. */
    readonly bytesWritten: number;
    /** The status byte of the transfer. */
    readonly status: 'ok' | 'stall' | 'babble';
}

/** One endpoint of an interface alternate setting. */
export class USBEndpoint {
    /** The endpoint's number, without the direction bit. */
    readonly endpointNumber: number;
    /** The endpoint's direction. */
    readonly direction: USBEndpointDirection;
    /** The endpoint's transfer type. */
    readonly type: USBEndpointType;
    /** The endpoint's maximum packet size. */
    readonly packetSize: number;

    constructor(init: {
        endpointNumber: number;
        direction: USBEndpointDirection;
        type: USBEndpointType;
        packetSize: number;
    }) {
        this.endpointNumber = init.endpointNumber;
        this.direction = init.direction;
        this.type = init.type;
        this.packetSize = init.packetSize;
    }
}

/** One alternate setting of an interface. */
export class USBAlternateInterface {
    /** The alternate setting's number. */
    readonly alternateSetting: number;
    /** The alternate setting's endpoints. */
    readonly endpoints: USBEndpoint[];

    constructor(init: { alternateSetting: number; endpoints: USBEndpoint[] }) {
        this.alternateSetting = init.alternateSetting;
        this.endpoints = init.endpoints;
    }
}

/** One interface of a configuration. */
export class USBInterface {
    /** The interface's number. */
    readonly interfaceNumber: number;
    /** The interface's alternate settings. */
    readonly alternates: USBAlternateInterface[];

    constructor(init: { interfaceNumber: number; alternates: USBAlternateInterface[] }) {
        this.interfaceNumber = init.interfaceNumber;
        this.alternates = init.alternates;
    }
}

/** One configuration of a device. */
export class USBConfiguration {
    /** The configuration's value (`bConfigurationValue`). */
    readonly configurationValue: number;
    /** The configuration's interfaces. */
    readonly interfaces: USBInterface[];

    constructor(init: { configurationValue: number; interfaces: USBInterface[] }) {
        this.configurationValue = init.configurationValue;
        this.interfaces = init.interfaces;
    }
}
