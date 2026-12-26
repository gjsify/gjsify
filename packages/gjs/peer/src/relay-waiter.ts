import type { DeviceList } from './devices.js';
import { joinRelay } from './relay-client.js';
import type { Joining, RelayAccess } from './relay-client.js';
import { RelayError, relaySide, roomFor, utcDate } from './relay-protocol.js';
import type { RelaySide } from './relay-protocol.js';
import type { RelayRooms } from './rooms.js';
import type { WsStream } from './ws-stream.js';

/** How often a waiter looks whether the date, the relay or the devices changed. */
const REFRESH_MS = 60_000;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 60_000;
/** Joins in a row whose device did not prove itself, before the next wait is delayed. */
const FREE_JOINS = 3;
/** Short, because the real device cannot reach this one meanwhile. */
const JOIN_DELAY_MS = 1000;

/** What waiting for one device at the relay came to; `failed` is tried again. */
export type RelayStatus = { deviceId: string; state: 'waiting' } | { deviceId: string; state: 'failed'; error: Error };

export interface RelayWaiterOptions {
    ownId: string;
    devices: DeviceList;
    rooms: RelayRooms;
    access: () => RelayAccess | undefined;
    timeoutMs: number;
    /** Replaces the clock (tests). */
    now?: () => number;
    /** Somebody came through the relay; resolves once it has proved to be the device of this room. */
    joined: (deviceId: string, stream: WsStream, side: RelaySide) => Promise<unknown>;
    status: (status: RelayStatus) => void;
}

interface Wait {
    /** Room and relay this wait was made for; another value means a new wait. */
    target: string;
    stop(): void;
}

/** Keeps one connection waiting at the relay for every paired device that has a room secret. */
export class RelayWaiter {
    readonly #options: RelayWaiterOptions;
    readonly #waits = new Map<string, Wait>();
    readonly #timer: ReturnType<typeof setInterval>;
    #isStopped = false;

    constructor(options: RelayWaiterOptions) {
        this.#options = options;
        this.#timer = setInterval(() => this.refresh(), REFRESH_MS);
        this.#timer.unref?.();
        this.refresh();
    }

    /** Bring the waits in line with the date, the relay's address and key, and the devices. */
    refresh(): void {
        if (this.#isStopped) return;
        const { devices, rooms, access: readAccess, now = Date.now } = this.#options;
        const access = readAccess();
        const wanted = new Map<string, { target: string; room: string; access: RelayAccess }>();
        for (const device of devices.list()) {
            const known = rooms.get(device.id);
            if (!access || !known || device.revokedAt !== undefined) continue;
            const room = roomFor(known.secret, utcDate(now()));
            wanted.set(device.id, { target: `${access.url} ${access.key} ${room}`, room, access });
        }
        for (const [id, wait] of this.#waits) if (wanted.get(id)?.target !== wait.target) this.#stop(id);
        for (const [id, { target, room, access }] of wanted)
            if (!this.#waits.has(id)) this.#waits.set(id, this.#start(id, target, room, access));
    }

    /** Wait anew everywhere: after a network change the old connections lead nowhere. */
    restart(): void {
        for (const id of this.#waits.keys()) this.#stop(id);
        this.refresh();
    }

    stop(): void {
        this.#isStopped = true;
        clearInterval(this.#timer);
        for (const id of this.#waits.keys()) this.#stop(id);
    }

    #stop(id: string): void {
        this.#waits.get(id)?.stop();
        this.#waits.delete(id);
    }

    #start(deviceId: string, target: string, room: string, access: RelayAccess): Wait {
        const { ownId, timeoutMs } = this.#options;
        const side = relaySide(ownId, deviceId);
        let isStopped = false;
        let failures = 0;
        let unproven = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let joining: Joining | undefined;

        const fail = (error: Error): void => {
            if (!isStopped) this.#options.status({ deviceId, state: 'failed', error });
        };
        const retry = (delay: number): void => {
            timer = setTimeout(() => void attempt(), delay * (1 + Math.random() * 0.25));
        };
        const proved = (): void => {
            unproven = 0;
            if (timer === undefined || isStopped) return;
            clearTimeout(timer);
            void attempt();
        };
        const attempt = async (): Promise<void> => {
            let waitingSince: number | undefined;
            const hasWaitedLong = (): boolean => waitingSince !== undefined && Date.now() - waitingSince > MAX_DELAY_MS;
            timer = undefined;
            try {
                joining = joinRelay({
                    access,
                    room,
                    side,
                    mode: 'wait',
                    timeoutMs,
                    onWaiting: () => {
                        waitingSince = Date.now();
                        this.#options.status({ deviceId, state: 'waiting' });
                    },
                });
                const stream = await joining.result;
                // From here the connection is the channel's, and `stop` must not end it.
                joining = undefined;
                failures = 0;
                // A relay can say `joined` as often as it likes, so joins without proof are slowed down.
                unproven = hasWaitedLong() ? 1 : unproven + 1;
                this.#options.joined(deviceId, stream, side).then(proved, fail);
                if (isStopped) return;
                if (unproven <= FREE_JOINS) void attempt();
                else retry(JOIN_DELAY_MS);
            } catch (error) {
                joining = undefined;
                if (isStopped) return;
                fail(error as Error);
                failures = hasWaitedLong() ? 1 : failures + 1;
                retry(Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** (failures - 1)));
            }
        };
        void attempt();
        return {
            target,
            stop: () => {
                isStopped = true;
                clearTimeout(timer);
                joining?.cancel();
            },
        };
    }
}

/** Dial into the room of today, then yesterday's and tomorrow's: the two clocks may disagree on the date. */
export async function dialRelay(options: {
    access: RelayAccess;
    secret: Uint8Array;
    side: RelaySide;
    /** Epoch ms; no room is tried after it. */
    deadline: number;
    now?: () => number;
    /** Gets the way to give the current attempt up. */
    onAttempt: (cancel: () => void) => void;
}): Promise<WsStream> {
    const { access, secret, side, deadline, now = Date.now, onAttempt } = options;
    let lastError: unknown;
    for (const offset of [0, -1, 1]) {
        const timeoutMs = deadline - Date.now();
        if (timeoutMs <= 0) throw new RelayError('timeout', 'the relay took too long');
        const room = roomFor(secret, utcDate(now(), offset));
        const joining = joinRelay({ access, room, side, mode: 'dial', timeoutMs });
        onAttempt(joining.cancel);
        try {
            return await joining.result;
        } catch (error) {
            if (!(error instanceof RelayError) || error.code !== 'no-peer') throw error;
            lastError = error;
        }
    }
    throw lastError;
}
