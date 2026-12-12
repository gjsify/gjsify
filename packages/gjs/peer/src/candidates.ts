import type { DeviceList } from './devices.js';

/** A beacon sighting is a candidate for this long. */
export const SIGHTING_TTL_MS = 60_000;

/**
 * Where a paired device may be reached. Manual addresses (typed, or from the pairing code) are
 * always candidates; beacon sightings join them while fresh. Order: the last good address, fresh
 * sightings (newest first), then the remaining manual ones.
 */
export class CandidateBook {
    readonly #sightings = new Map<string, Map<string, number>>();

    constructor(
        private readonly devices: DeviceList,
        private readonly ttlMs = SIGHTING_TTL_MS,
    ) {}

    /** Record that a beacon from `deviceId` arrived from `address` (`host:port`). */
    seen(deviceId: string, address: string, now = Date.now()): void {
        let byAddress = this.#sightings.get(deviceId);
        if (!byAddress) this.#sightings.set(deviceId, (byAddress = new Map()));
        byAddress.delete(address);
        byAddress.set(address, now);
    }

    candidates(deviceId: string, now = Date.now()): string[] {
        const device = this.devices.get(deviceId);
        if (!device || device.revokedAt !== undefined) return [];
        const fresh = [...(this.#sightings.get(deviceId) ?? [])]
            .filter(([, at]) => now - at <= this.ttlMs)
            .sort((a, b) => b[1] - a[1])
            .map(([address]) => address);
        const [lastGood, ...manual] = device.addresses;
        return [...new Set([...(lastGood ? [lastGood] : []), ...fresh, ...manual])];
    }
}
