import { DEFAULT_RELAY_PORT } from '../relay-protocol.js';
import { networkMatcher } from './address.js';
import { DEFAULT_BEAT_SECONDS, DEFAULT_RELAY_LIMITS } from './server.js';
import type { RelayLimits } from './server.js';

/** A mistake of the person who runs the program: shown without a stack. */
export class UsageError extends Error {
    override name = 'UsageError';
}

interface Setting<T> {
    fallback: T;
    about: string;
    parse: (text: string) => T;
}

function number(fallback: number, about: string, least = 1, most = Number.MAX_SAFE_INTEGER): Setting<number> {
    const parse = (text: string): number => {
        const value = Number(text);
        if (!/^\d+$/.test(text) || value < least || value > most)
            throw new UsageError(`expected a whole number from ${least}${most < 2 ** 40 ? ` to ${most}` : ''}`);
        return value;
    };
    return { fallback, about, parse };
}

const text = (fallback: string, about: string): Setting<string> => ({ fallback, about, parse: (value) => value });

const limits = DEFAULT_RELAY_LIMITS;

/** `state` is `--state DIR` and `RELAY_STATE`; `maxPending` is `--max-pending N` and `RELAY_MAX_PENDING`. */
const SETTINGS = {
    state: text('', 'Directory the relay keeps its devices in; the only thing to back up'),
    host: text('127.0.0.1', 'Address to listen on; "all" to be reached from other machines'),
    port: number(DEFAULT_RELAY_PORT, 'Port to listen on', 0, 65535),
    url: text('', 'Address devices use, e.g. wss://relay.example.org; only shown with new codes'),
    trustedProxies: {
        fallback: [] as string[],
        about: 'Addresses or networks of your reverse proxies, comma-separated; only their X-Forwarded-For counts',
        parse: (value: string): string[] => {
            const networks = value.split(',').flatMap((part) => part.trim() || []);
            try {
                networkMatcher(networks);
            } catch (error) {
                throw new UsageError((error as Error).message);
            }
            return networks;
        },
    },
    heartbeat: number(
        DEFAULT_BEAT_SECONDS,
        'Seconds between pings; stay below the idle timeout of your proxy',
        5,
        3600,
    ),
    healthPort: number(0, 'Port for GET /health on 127.0.0.1; 0 is off', 0, 65535),
    logInterval: number(3600, 'Seconds between two lines of counts in the log; 0 is off', 0, 86_400),
    maxConnections: number(limits.connections, 'Connections of enrolled devices'),
    maxConnectionsPerDevice: number(limits.connectionsPerKey, 'The same for one device'),
    maxPending: number(limits.pending, 'Connections that have not proved a key yet'),
    maxPendingPerAddress: number(limits.pendingPerAddress, 'The same for one address'),
    maxWaiting: number(limits.waiting, 'Connections that wait for their other device'),
    maxWaitingPerDevice: number(limits.waitingPerKey, 'The same for one device'),
    maxWaitingPerAddress: number(limits.waitingPerAddress, 'The same for one address'),
    maxBytes: number(limits.bytesPerConnection, 'Bytes a device may send through one connection; 0 is no limit', 0),
} satisfies Record<string, Setting<unknown>>;

export type Settings = { [K in keyof typeof SETTINGS]: (typeof SETTINGS)[K]['fallback'] };

const words = (name: string): string[] => name.split(/(?=[A-Z])/).map((word) => word.toLowerCase());
const flagOf = (name: string): string => `--${words(name).join('-')}`;
const variableOf = (name: string): string => `RELAY_${words(name).join('_').toUpperCase()}`;

/** Read flags, then environment variables, then defaults. Returns the arguments that are no flags too. */
export function readSettings(
    args: readonly string[],
    env: Readonly<Record<string, string | undefined>>,
): { settings: Settings; rest: string[] } {
    const given = new Map<string, string>();
    const rest: string[] = [];
    for (let i = 0; i < args.length; i++) {
        if (!args[i].startsWith('--')) {
            rest.push(args[i]);
            continue;
        }
        const [flag, inline] = args[i].split(/=(.*)/s);
        if (!Object.keys(SETTINGS).some((name) => flagOf(name) === flag))
            throw new UsageError(`unknown option ${flag}`);
        const value = inline ?? args[++i];
        if (value === undefined) throw new UsageError(`${flag} needs a value`);
        given.set(flag, value);
    }
    const settings: Record<string, unknown> = {};
    for (const [name, { fallback, parse }] of Object.entries(SETTINGS) as [string, Setting<unknown>][]) {
        const [flag, variable] = [flagOf(name), variableOf(name)];
        const value = given.get(flag) ?? env[variable];
        try {
            settings[name] = value === undefined || value === '' ? fallback : parse(value);
        } catch (error) {
            throw new UsageError(`${given.has(flag) ? flag : variable}: ${(error as Error).message}`);
        }
    }
    return { settings: settings as Settings, rest };
}

export function limitsOf(settings: Settings): RelayLimits {
    return {
        connections: settings.maxConnections,
        connectionsPerKey: settings.maxConnectionsPerDevice,
        pending: settings.maxPending,
        pendingPerAddress: settings.maxPendingPerAddress,
        waiting: settings.maxWaiting,
        waitingPerKey: settings.maxWaitingPerDevice,
        waitingPerAddress: settings.maxWaitingPerAddress,
        bytesPerConnection: settings.maxBytes,
    };
}

export function describeSettings(): string {
    return Object.entries(SETTINGS)
        .map(([name, { about, fallback }]) => {
            const standard = String(fallback) === '' ? '' : ` (${String(fallback)})`;
            return `  ${flagOf(name).padEnd(30)}${variableOf(name).padEnd(34)}${about}${standard}`;
        })
        .join('\n');
}
