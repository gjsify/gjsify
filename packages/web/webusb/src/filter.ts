// The spec's filter matching.
//
// Reference: https://w3c.github.io/webusb/#usb-request-device
//
// The rule is short and the details are where the bugs live: a filter with
// no field set matches EVERY device, and the fields are combined with AND.

import type { USBDeviceFilter } from './types.js';

/** What a filter is matched against. */
export interface FilterableDevice {
    vendorId: number;
    productId: number;
    classCode: number;
}

/**
 * Whether one filter matches one device.
 *
 * A filter that sets no field matches every device — that is the spec's
 * rule, and it is why `requestDevice([{}])` asks for "any device at all"
 * rather than for nothing.
 */
export function matchesFilter(device: FilterableDevice, filter: USBDeviceFilter): boolean {
    if (filter.vendorId !== undefined && filter.vendorId !== device.vendorId) return false;
    if (filter.productId !== undefined && filter.productId !== device.productId) return false;
    if (filter.classCode !== undefined && filter.classCode !== device.classCode) return false;
    return true;
}

/**
 * Whether a device matches ANY of the filters.
 *
 * The spec's rule: a device matches when it matches at least one of the
 * filters. An EMPTY filter list matches nothing — `requestDevice([])` asks
 * for a device the caller has not described, and there is none to pick.
 */
export function matchesAnyFilter(
    device: FilterableDevice,
    filters: USBDeviceFilter[],
): boolean {
    if (filters.length === 0) return false;
    return filters.some((filter) => matchesFilter(device, filter));
}
