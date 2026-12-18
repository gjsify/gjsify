// USB — the spec's namespace object.
//
// Reference: https://w3c.github.io/webusb/#usb
//
// `getDevices()` lists the devices the user has already granted access to.
// On this backend there is no permission store and no grant, so the list is
// the devices the kernel knows about — the same set `requestDevice` picks
// from. A browser filters that list by the permissions the page holds; a
// local backend has nothing to filter by, and the caller gets the whole
// list. That is a documented difference, not a silent one.

import { matchesAnyFilter } from './filter.js';
import { raiseNotFound } from './errors.js';
import { USBDevice } from './usb-device.js';
import type { USBDeviceFilter } from './types.js';

/** How a backend is asked for the devices it knows about. */
export interface DeviceSource {
    /** The devices the backend can offer, each with a transport factory. */
    listDevices(): { device: USBDevice }[];
}

/**
 * The chooser a caller can pass to `requestDevice`.
 *
 * The spec's `requestDevice(filters)` opens a dialog and lets the user pick.
 * There is no dialog on a desktop application, so this backend takes a
 * callback instead: it is handed the devices that match the filters and
 * returns the one to use, or `undefined` to cancel. A GTK chooser is the
 * obvious implementation and belongs to the consumer, not to this package.
 */
export type DeviceChooser = (devices: USBDevice[]) => USBDevice | undefined | Promise<USBDevice | undefined>;

/** The spec's `USB` namespace. */
export class USB {
    readonly #source: DeviceSource;

    constructor(source: DeviceSource) {
        this.#source = source;
    }

    /**
     * The devices this backend knows about.
     *
     * The spec's method returns the devices the page has been granted access
     * to. A browser keeps a permission list; this backend has no such list,
     * because there is no page and no permission store. It returns every
     * device the kernel knows about — which is what a local application can
     * reach, and the only honest reading of "the devices you can use".
     */
    getDevices(): Promise<USBDevice[]> {
        return Promise.resolve(this.#source.listDevices().map((entry) => entry.device));
    }

    /**
     * Asks for a device.
     *
     * With a chooser, the chooser picks among the matching devices — and
     * returning `undefined` from it cancels, which raises the spec's
     * `NotFoundError`.
     *
     * WITHOUT a chooser, the FIRST matching device is chosen. That is the
     * documented default, and it is a default rather than a dialog: there is
     * no way for a user to choose on a desktop application without a
     * chooser, and asking for nothing would make the method useless. When
     * no device matches, the spec's `NotFoundError` is raised.
     */
    async requestDevice(
        filters: USBDeviceFilter[],
        chooser?: DeviceChooser,
    ): Promise<USBDevice> {
        const candidates = this.#source
            .listDevices()
            .map((entry) => entry.device)
            .filter((device) =>
                matchesAnyFilter(
                    {
                        vendorId: device.vendorId,
                        productId: device.productId,
                        classCode: device.classCode,
                    },
                    filters,
                ),
            );

        if (candidates.length === 0) raiseNotFound();

        if (chooser !== undefined) {
            const chosen = await chooser(candidates);
            if (chosen === undefined) raiseNotFound();
            return chosen;
        }

        return candidates[0];
    }
}
