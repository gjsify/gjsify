// The spec's setup parameters, and the `bmRequestType` byte they become.
//
// Reference: https://w3c.github.io/webusb/#idl-def-usbcontroltransferparameters
//
// WHY THIS MODULE EXISTS. The spec does NOT take a `bmRequestType` byte. It
// takes a REQUEST TYPE ("standard" | "class" | "vendor"), a RECIPIENT
// ("device" | "interface" | "endpoint" | "other") and a DIRECTION, and the
// byte is assembled from those three:
//
//     bit 7      direction   1 = device to host, 0 = host to device
//     bits 6..5  type        00 = standard, 01 = class, 10 = vendor
//     bits 4..0  recipient   00000 = device, 00001 = interface,
//                            00010 = endpoint, 10000 = other
//
// Assembling that byte is not a detail of one method: `controlTransferIn`,
// `controlTransferOut` and the nonstandard `controlTransferInAbort` all need
// it, and they need it to agree. A copy per method is a copy that drifts —
// and a drifted `bmRequestType` is invisible: the device simply does not
// answer, and the caller sees a timeout.
//
// The DIRECTION is not part of the spec's setup dictionary: it comes from
// the METHOD. `controlTransferIn` reads, `controlTransferOut` writes. So the
// direction is an argument here, and it is the caller — the method — that
// knows it.

import { raiseInvalidArgument } from './errors.js';
import type { USBControlTransferParameters, USBRecipient, USBRequestType } from './types.js';

/** The direction of a control transfer's data stage. */
export type ControlDirection = 'in' | 'out';

/** The `bmRequestType` bits of the three request types. */
const TYPE_BITS: Record<USBRequestType, number> = {
    standard: 0x00,
    class: 0x20,
    vendor: 0x40,
};

/** The `bmRequestType` bits of the four recipients. */
const RECIPIENT_BITS: Record<USBRecipient, number> = {
    device: 0x00,
    interface: 0x01,
    endpoint: 0x02,
    other: 0x10,
};

/** The direction bit: device to host. */
const DIRECTION_IN = 0x80;

/**
 * The `bmRequestType` byte for a request.
 *
 * The direction bit is set for a transfer that READS from the device. The
 * spec sets it by the method, and the method is what knows the direction.
 */
export function bmRequestType(
    requestType: USBRequestType,
    recipient: USBRecipient,
    direction: ControlDirection,
): number {
    const type = TYPE_BITS[requestType];
    if (type === undefined) {
        raiseInvalidArgument(`requestType ${String(requestType)} is not a USBRequestType`);
    }
    const target = RECIPIENT_BITS[recipient];
    if (target === undefined) {
        raiseInvalidArgument(`recipient ${String(recipient)} is not a USBRecipient`);
    }
    return type | target | (direction === 'in' ? DIRECTION_IN : 0);
}

/** The setup parameters, normalised into what the transport needs. */
export interface NormalisedSetup {
    /** The assembled `bmRequestType` byte. */
    readonly requestType: number;
    /** The `bRequest` byte. */
    readonly request: number;
    /** The `wValue` field. */
    readonly value: number;
    /** The `wIndex` field. */
    readonly index: number;
    /** The `wLength` field — how many bytes the device sends or receives. */
    readonly length: number;
}

/**
 * Normalises the spec's setup into what a transport needs.
 *
 * The length is the `wLength` of the setup packet, and it is NOT always the
 * number of bytes that cross the wire: a control transfer's two stages share
 * one `wLength`, and the direction decides which stage carries the data.
 *
 * - IN: the device sends `length` bytes, so `wLength` is `length`.
 * - OUT: the host sends `length` bytes, so `wLength` is `length` as well.
 *
 * The two cases differ only in the direction bit, which is why the length is
 * a separate argument here and not something read out of the setup
 * dictionary: the spec's `controlTransferIn(setup, length)` takes it as a
 * second argument, and `controlTransferOut(setup, data)` takes the DATA as
 * its second argument — the data's length IS the `wLength`.
 */
export function normaliseSetup(
    setup: USBControlTransferParameters,
    direction: ControlDirection,
    length: number,
): NormalisedSetup {
    if (!Number.isInteger(length) || length < 0) {
        raiseInvalidArgument(`length ${length} must be a non-negative integer`);
    }
    return {
        requestType: bmRequestType(setup.requestType, setup.recipient, direction),
        request: setup.request,
        value: setup.value,
        index: setup.index ?? 0,
        length,
    };
}
