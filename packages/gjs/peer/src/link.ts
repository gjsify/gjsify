import { EventEmitter } from 'node:events';
import type { Channel } from './channel.js';
import type { PeerEndpoint } from './endpoint.js';
import { watchNetwork } from './network.js';
import { DEFAULT_STAGGER_MS } from './race.js';
import type { PathResult } from './race.js';

export interface PeerLinkOptions {
    /** Current candidates, last good first; asked again on every attempt. */
    candidates: () => string[];
    staggerMs?: number;
    /** First retry delay. Default 1 s, doubling to `maxDelayMs`, each with up to 25 % jitter. */
    baseDelayMs?: number;
    maxDelayMs?: number;
    /** Replace the network-change source (tests). Receives the callback, returns a stop function. */
    watch?: (onChange: () => void) => Promise<() => void>;
    /** How long a network change waits for the open channel's pong before racing again. Default 3 s. */
    probeMs?: number;
}

const DEFAULT_PROBE_MS = 3_000;

/**
 * Keeps one channel to one paired device: races the candidates, and when the channel closes (a
 * dead heartbeat included), or the network changes and it no longer answers a ping, races again
 * with backoff. In-flight requests
 * are not replayed. Events: `channel` (Channel, address, paths), `retry` (delayMs, error?).
 */
export class PeerLink extends EventEmitter {
    readonly #options: PeerLinkOptions;
    #channel: Channel | undefined;
    #running = false;
    #attempt = 0;
    #timer: ReturnType<typeof setTimeout> | undefined;
    #busy = false;
    #stopWatch: (() => void) | undefined;

    constructor(
        private readonly endpoint: PeerEndpoint,
        readonly deviceId: string,
        options: PeerLinkOptions,
    ) {
        super();
        this.#options = options;
    }

    get channel(): Channel | undefined {
        return this.#channel?.isOpen ? this.#channel : undefined;
    }

    async start(): Promise<void> {
        if (this.#running) return;
        this.#running = true;
        this.#stopWatch = await (this.#options.watch ?? watchNetwork)(() => void this.#networkChanged());
        void this.#connect();
    }

    stop(): void {
        this.#running = false;
        if (this.#timer) clearTimeout(this.#timer);
        this.#timer = undefined;
        this.#stopWatch?.();
        this.#stopWatch = undefined;
        this.#channel?.close('link stopped');
    }

    /**
     * The network changed: keep a channel that still answers a ping, race again only when it does not.
     * Gio's monitor fires on every address change (a VPN, IPv6 privacy addresses), and dropping a
     * healthy channel each time made it swap every few seconds.
     */
    async #networkChanged(): Promise<void> {
        const current = this.#channel;
        if (current?.isOpen && (await current.probe(this.#options.probeMs ?? DEFAULT_PROBE_MS))) return;
        if (this.#channel !== current) return;
        this.reconnectNow('network-changed');
    }

    /** Drop the current channel, forget the backoff and race again at once. */
    reconnectNow(reason = 'reconnect'): void {
        if (!this.#running) return;
        this.#attempt = 0;
        if (this.#timer) clearTimeout(this.#timer);
        this.#timer = undefined;
        const old = this.#channel;
        this.#channel = undefined;
        old?.close(reason);
        void this.#connect();
    }

    async #connect(): Promise<void> {
        if (!this.#running || this.#busy) return;
        this.#busy = true;
        try {
            const { channel, address, paths } = await this.endpoint.connectDevice(
                this.deviceId,
                this.#options.candidates(),
                this.#options.staggerMs ?? DEFAULT_STAGGER_MS,
            );
            this.#busy = false;
            if (!this.#running) return void channel.close('link stopped');
            this.#attempt = 0;
            this.#channel = channel;
            channel.once('close', () => {
                if (this.#channel === channel) {
                    this.#channel = undefined;
                    this.#schedule();
                }
            });
            this.emit('channel', channel, address, paths as PathResult[]);
        } catch (error) {
            this.#busy = false;
            this.#schedule(error as Error);
        }
    }

    #schedule(error?: Error): void {
        if (!this.#running || this.#timer) return;
        const { baseDelayMs = 1000, maxDelayMs = 60_000 } = this.#options;
        const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** this.#attempt++);
        const jittered = Math.round(delay * (1 + Math.random() * 0.25));
        this.emit('retry', jittered, error);
        this.#timer = setTimeout(() => {
            this.#timer = undefined;
            void this.#connect();
        }, jittered);
    }
}
