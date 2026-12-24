import type { Socket } from 'node:net';
import type { DeviceList } from './devices.js';
import { joinRelay } from './relay-client.js';
import type { Joining, RelayAccess } from './relay-client.js';
import { RelayError, relaySide, roomFor, utcDate } from './relay-protocol.js';
import type { RelaySide } from './relay-protocol.js';
import type { RoomSecrets } from './rooms.js';

/**
 * TCP keepalive of a waiting connection. Provisional: the longest interval mobile carriers' NATs
 * allow has not been measured (Lotsman ADR 0059 asks for that on the phone).
 */
export const DEFAULT_RELAY_KEEPALIVE_MS = 120_000;
/** How often a waiter looks whether the date, the relay or the devices changed. */
const REFRESH_MS = 60_000;
const BASE_DELAY_MS = 1000;
const MAX_DELAY_MS = 60_000;
/** Joins in a row whose device did not prove itself, before the next wait is delayed. */
const FREE_JOINS = 3;
/** Short, because the real device cannot reach this one meanwhile. */
const JOIN_DELAY_MS = 5000;

/** What waiting for one device at the relay came to; `failed` is tried again. */
export type RelayStatus = { deviceId: string; state: 'waiting' } | { deviceId: string; state: 'failed'; error: Error };

export interface RelayWaiterOptions<T> {
    ownId: string;
    devices: DeviceList;
    rooms: RoomSecrets;
    access: () => RelayAccess | undefined;
    timeoutMs: number;
    keepaliveMs?: number;
    /** Replaces the clock (tests). */
    now?: () => number;
    track: (socket: Socket) => void;
    upgrade: (socket: Socket, side: RelaySide) => T;
    /** A device came through the relay; resolves once it has proved to be the one of this room. */
    joined: (deviceId: string, upgraded: T) => Promise<unknown>;
    status: (status: RelayStatus) => void;
}

interface Wait {
    /** Room and relay this wait was made for; another value means a new wait. */
    target: string;
    stop(): void;
}

/** Keeps one connection waiting at the relay for every paired device that has a room secret. */
export class RelayWaiter<T> {
    readonly #options: RelayWaiterOptions<T>;
    readonly #waits = new Map<string, Wait>();
    readonly #timer: ReturnType<typeof setInterval>;
    #isStopped = false;

    constructor(options: RelayWaiterOptions<T>) {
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
            const secret = rooms.get(device.id);
            if (!access || !secret || device.revokedAt !== undefined) continue;
            const room = roomFor(secret, utcDate(now()));
            wanted.set(device.id, { target: `${access.address} ${access.key.join()} ${room}`, room, access });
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
        const { ownId, timeoutMs, keepaliveMs = DEFAULT_RELAY_KEEPALIVE_MS, track, upgrade } = this.#options;
        const side = relaySide(ownId, deviceId);
        let isStopped = false;
        let failures = 0;
        let unproven = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let joining: Joining<T> | undefined;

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
                joining = joinRelay<T>({
                    access,
                    room,
                    side,
                    mode: 'wait',
                    timeoutMs,
                    keepaliveMs,
                    onWaiting: () => {
                        waitingSince = Date.now();
                        this.#options.status({ deviceId, state: 'waiting' });
                    },
                    upgrade: (socket) => upgrade(socket, side),
                });
                track(joining.socket);
                const upgraded = await joining.result;
                // From here the connection is the channel's, and `stop` must not end it.
                joining = undefined;
                failures = 0;
                // A relay can say `joined` as often as it likes, so joins without proof are slowed down.
                unproven = hasWaitedLong() ? 1 : unproven + 1;
                this.#options.joined(deviceId, upgraded).then(proved, fail);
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
                joining?.socket.destroy();
            },
        };
    }
}

/** Dial into the room of today, then yesterday's and tomorrow's: the two clocks may disagree on the date. */
export async function dialRelay<T>(options: {
    access: RelayAccess;
    secret: Uint8Array;
    side: RelaySide;
    /** Epoch ms; no room is tried after it. */
    deadline: number;
    now?: () => number;
    track: (socket: Socket) => void;
    upgrade: (socket: Socket) => T;
}): Promise<T> {
    const { access, secret, side, deadline, now = Date.now, track, upgrade } = options;
    let lastError: unknown;
    for (const offset of [0, -1, 1]) {
        const timeoutMs = deadline - Date.now();
        if (timeoutMs <= 0) throw new RelayError('timeout', 'the relay took too long');
        const room = roomFor(secret, utcDate(now(), offset));
        const joining = joinRelay<T>({ access, room, side, mode: 'dial', timeoutMs, upgrade });
        track(joining.socket);
        try {
            return await joining.result;
        } catch (error) {
            if (!(error instanceof RelayError) || error.code !== 'no-peer') throw error;
            lastError = error;
        }
    }
    throw lastError;
}
