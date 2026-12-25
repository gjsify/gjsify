import { EventEmitter } from 'node:events';
import type { Channel } from './channel.js';
import type { PeerEndpoint } from './endpoint.js';
import { LIVENESS_PROBE_MS } from './endpoint.js';
import { watchNetwork } from './network.js';
import { DEFAULT_STAGGER_MS } from './race.js';
import type { PathResult } from './race.js';

/** Pause after a failed attempt to replace a relayed channel by a direct one. */
const DIRECT_RETRY_MS = 60_000;

export interface PeerLinkOptions {
    /** Current candidates, last good first; asked again on every attempt. */
    candidates: () => string[];
    staggerMs?: number;
    /** First retry delay. Default 1 s, doubling to `maxDelayMs`, each with up to 25 % jitter. */
    baseDelayMs?: number;
    maxDelayMs?: number;
    /** Replace the network-change source (tests). Receives the callback, returns a stop function. */
    watch?: (onChange: () => void) => Promise<() => void>;
}

/**
 * Keeps one channel to one paired device: races the candidates, and when the channel closes (a
 * dead heartbeat included), or a network change leaves it unable to answer, races again with
 * backoff. In-flight requests are not replayed. A channel the other device opened, or a direct one
 * that replaced a relayed one, is taken over as it is. Events: `channel` (Channel, address, paths;
 * the address is undefined for a channel taken over), `retry` (delayMs, error?).
 */
export class PeerLink extends EventEmitter {
    readonly #options: PeerLinkOptions;
    #channel: Channel | undefined;
    #running = false;
    #attempt = 0;
    #timer: ReturnType<typeof setTimeout> | undefined;
    #busy = false;
    #stopWatch: (() => void) | undefined;
    #isTryingDirect = false;
    /** The last failed attempt to leave the relay. */
    #directFailure: { at: number; candidates: string } | undefined;
    readonly #onChannel = (channel: Channel): void => {
        if (channel.device.id !== this.deviceId) return;
        // `#connect` reports the channel it dialled itself, with its address.
        if (!(this.#busy && channel.dialledByUs)) this.#adopt(channel);
    };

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
        this.endpoint.on('channel', this.#onChannel);
        const stopWatch = await (this.#options.watch ?? watchNetwork)(() => void this.#onNetworkChange());
        if (!this.#running) return stopWatch();
        this.#stopWatch = stopWatch;
        const open = this.endpoint.channelFor(this.deviceId);
        if (open?.isOpen) return this.#adopt(open);
        void this.#connect();
    }

    stop(): void {
        this.#running = false;
        this.endpoint.removeListener('channel', this.#onChannel);
        if (this.#timer) clearTimeout(this.#timer);
        this.#timer = undefined;
        this.#stopWatch?.();
        this.#stopWatch = undefined;
        this.#channel?.close('link stopped');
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

    /**
     * The device was seen nearby (a beacon): connect now, or leave the relay for a direct path. After a
     * failed try, beacons with the same candidates are ignored for a minute.
     */
    discovered(): void {
        const { channel } = this;
        if (!channel) this.reconnectNow('discovered');
        else if (channel.path === 'relayed') void this.#tryDirect();
    }

    /**
     * Keep a channel that still answers and race again only when it does not: Gio's monitor fires on
     * every address change (a VPN, IPv6 privacy addresses), and dropping a healthy channel each time
     * made it swap every few seconds. A relayed one also gets a try at a direct path.
     */
    async #onNetworkChange(): Promise<void> {
        const { channel } = this;
        if (!channel) return this.reconnectNow('network-changed');
        const isAlive = channel.checkAlive(LIVENESS_PROBE_MS);
        if (channel.path === 'relayed') {
            this.#directFailure = undefined;
            void this.#tryDirect();
        }
        if (!(await isAlive) && !this.channel) this.reconnectNow('network-changed');
    }

    /** Race the direct paths beside a relayed channel; the endpoint replaces it when one works. */
    async #tryDirect(): Promise<void> {
        const candidates = this.#options.candidates();
        const key = candidates.join();
        const last = this.#directFailure;
        if (this.#isTryingDirect || (last?.candidates === key && Date.now() - last.at < DIRECT_RETRY_MS)) return;
        this.#isTryingDirect = true;
        try {
            const { channel } = await this.endpoint.connectDirect(this.deviceId, candidates, this.#options.staggerMs);
            if (!this.#running) channel.close('link stopped');
        } catch {
            // The relayed channel stays; the next beacon or network change tries again.
            this.#directFailure = { at: Date.now(), candidates: key };
        } finally {
            this.#isTryingDirect = false;
        }
    }

    #adopt(channel: Channel, address?: string, paths: PathResult[] = []): void {
        if (this.#channel === channel) return;
        this.#attempt = 0;
        if (this.#timer) clearTimeout(this.#timer);
        this.#timer = undefined;
        this.#channel = channel;
        channel.once('close', () => {
            if (this.#channel !== channel) return;
            this.#channel = undefined;
            this.#schedule();
        });
        this.emit('channel', channel, address, paths);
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
            if (channel.isOpen) this.#adopt(channel, address, paths);
            else if (!this.channel) this.#schedule();
        } catch (error) {
            this.#busy = false;
            if (!this.channel) this.#schedule(error as Error);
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
