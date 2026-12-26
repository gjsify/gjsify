import { createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import { connect as connectTcp } from 'node:net';
import type { Socket } from 'node:net';
import { connect as connectTls } from 'node:tls';
import { URL } from 'node:url';
import { readPrivate, writePrivate } from './private-file.js';
import {
    MAX_CONTROL_BYTES,
    RelayError,
    makeEnrolment,
    parseHello,
    parseMessage,
    rawKeyOf,
    signJoin,
} from './relay-protocol.js';
import type { Hello, JoinRequest, RelayRefusal } from './relay-protocol.js';
import { WsConnection } from './websocket.js';
import { WsStream } from './ws-stream.js';

/** Where the person's relay is and what lets this device in. See `enrolAtRelay`. */
export interface RelayAccess {
    /** `wss://relay.example.org`, or `ws://address:port` for a relay without a certificate. */
    url: string;
    /**
     * Ed25519 private key (PKCS#8 PEM), made for this relay alone: with the device's identity key the
     * relay could recognise the device elsewhere.
     */
    key: string;
    /** PEM of a certificate authority of one's own that signed the certificate of a `wss://` address. */
    ca?: string;
}

/** An address whose certificate `ca` signed, if no public authority did. */
export type RelayAddress = Pick<RelayAccess, 'url' | 'ca'>;

export interface JoinOptions extends JoinRequest {
    access: RelayAccess;
    /** Limit for everything but the wait itself. */
    timeoutMs: number;
    onWaiting?: () => void;
}

/** Something that can be given up; `result` then rejects. */
export interface Joining {
    result: Promise<WsStream>;
    cancel(): void;
}

const DEFAULT_TIMEOUT_MS = 10_000;
/** Beats without a byte from the relay before a waiting connection counts as dead. */
const MISSED_BEATS = 2.5;
const REFUSALS: Record<RelayRefusal, string> = {
    denied: 'the relay does not know this device, or the code is wrong or too old',
    'no-peer': 'the other device is not waiting at the relay',
    busy: 'the relay is full',
    protocol: 'the relay did not understand this device',
};

/** Check and split a relay's address. Throws a `RelayError` with code `address`. */
export function parseRelayUrl(text: string): { isSecure: boolean; host: string; port: number; path: string } {
    const bad = (why: string): RelayError => new RelayError('address', `not a relay address: ${why}`);
    if (!/^wss?:\/\//.test(text)) throw bad('it starts with wss:// or ws://');
    let url: URL;
    try {
        url = new URL(text);
    } catch {
        throw bad('malformed');
    }
    // Proxies write addresses to their logs, so nothing secret may hide in one.
    if (url.username || url.password || url.search || url.hash) throw bad('it carries more than host, port and path');
    const isSecure = url.protocol === 'wss:';
    return {
        isSecure,
        host: url.hostname.replace(/^\[|\]$/g, ''),
        port: Number(url.port) || (isSecure ? 443 : 80),
        path: url.pathname || '/',
    };
}

/** Split what `gjsify-relay add` shows: the address, `#`, the code. */
export function parseRelayInvite(text: string): { url: string; code: string } {
    const [url, code, ...rest] = text.trim().split('#');
    parseRelayUrl(url);
    if (!code || rest.length > 0) throw new RelayError('address', 'the invitation carries no code');
    return { url, code };
}

interface Greeted {
    ws: WsConnection;
    hello: Hello;
}

/** Open a WebSocket to a relay and wait for its greeting. `socket` is there at once, to give up with. */
function greet({ url, ca }: RelayAddress, timeoutMs: number): { socket: Socket; greeted: Promise<Greeted> } {
    const { isSecure, host, port, path } = parseRelayUrl(url);
    const socket: Socket = isSecure
        ? connectTls({ host, port, servername: /^[\d.]+$|:/.test(host) ? undefined : host, ca })
        : connectTcp({ host, port });
    const greeted = new Promise<Greeted>((resolve, reject) => {
        const timer = setTimeout(() => {
            socket.destroy();
            reject(new RelayError('timeout', `no greeting from the relay within ${timeoutMs} ms`));
        }, timeoutMs);
        const fail = (error: Error): void => {
            clearTimeout(timer);
            socket.destroy();
            reject(error instanceof RelayError ? error : new RelayError('unreachable', error.message));
        };
        // Kept: without a listener a late error would be thrown; `close` follows it.
        socket.on('error', fail);
        socket.once('close', () => fail(new RelayError('closed', 'the relay closed the connection')));
        socket.once(isSecure ? 'secureConnect' : 'connect', () => {
            const authority = `${host.includes(':') ? `[${host}]` : host}:${port}`;
            WsConnection.connect(socket, authority, path, { timeoutMs }).then((ws) => {
                ws.on('error', () => undefined);
                ws.once('message', (text: string) => {
                    const hello = parseHello(parseMessage(text) ?? {});
                    if (!hello) return fail(new RelayError('protocol', 'not a relay of this version'));
                    clearTimeout(timer);
                    resolve({ ws, hello });
                });
            }, fail);
        });
    });
    return { socket, greeted };
}

function answerOf(text: string): { t?: unknown; error?: RelayError } {
    const message = text.length <= MAX_CONTROL_BYTES ? parseMessage(text) : undefined;
    const refusal = message?.t === 'err' ? (message.e as RelayRefusal) : undefined;
    if (refusal === undefined) return { t: message?.t };
    const isKnown = Object.hasOwn(REFUSALS, refusal);
    return { error: new RelayError(isKnown ? refusal : 'protocol', isKnown ? REFUSALS[refusal] : 'refused') };
}

/** Whether a relay answers at this address; resolves with the seconds between its pings. */
export async function probeRelay(address: RelayAddress, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<number> {
    const { ws, hello } = await greet(address, timeoutMs).greeted;
    ws.terminate();
    return hello.beat;
}

/**
 * Make an access key for this device and enrol it with the one-time code the relay's operator got
 * from `gjsify-relay add`. The private key never leaves the device, and the code is not sent either.
 */
export async function enrolAtRelay(
    address: RelayAddress,
    code: string,
    timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<RelayAccess> {
    const { privateKey } = generateKeyPairSync('ed25519');
    const { ws, hello } = await greet(address, timeoutMs).greeted;
    try {
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new RelayError('timeout', 'no answer from the relay')), timeoutMs);
            ws.once('close', () => {
                clearTimeout(timer);
                reject(new RelayError('closed', 'the relay closed the connection'));
            });
            ws.once('message', (text: string) => {
                const { t, error } = answerOf(text);
                if (t === 'enrolled') resolve();
                else reject(error ?? new RelayError('protocol', 'unexpected answer from the relay'));
            });
            const enrolment = makeEnrolment(code, hello.nonce, rawKeyOf(createPublicKey(privateKey)));
            ws.send(JSON.stringify({ t: 'enrol', ...enrolment }));
        });
    } finally {
        ws.terminate();
    }
    return { ...address, key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string };
}

/** Keep the access in a `0600` file. */
export function saveRelayAccess(path: string, { url, key, ca }: RelayAccess): void {
    writePrivate(path, `${JSON.stringify({ version: 1, url, key, ca }, null, 2)}\n`);
}

/** Read what `saveRelayAccess` wrote; undefined when there is no file. */
export function loadRelayAccess(path: string): RelayAccess | undefined {
    const text = readPrivate(path);
    if (text === undefined) return undefined;
    const { version, url, key, ca } = JSON.parse(text) as Partial<RelayAccess> & { version?: unknown };
    if (version !== 1 || typeof url !== 'string' || typeof key !== 'string')
        throw new Error('relay access: unsupported file');
    return { url, key, ca };
}

/** Connect to the relay, wait in a room or dial into it, and resolve with the stream to the other device. */
export function joinRelay({ access, timeoutMs, onWaiting, ...request }: JoinOptions): Joining {
    const { socket, greeted } = greet(access, timeoutMs);
    const result = greeted.then(({ ws, hello }) => {
        const { mode } = request;
        const deadMs = hello.beat * 1000 * MISSED_BEATS;
        return new Promise<WsStream>((resolve, reject) => {
            let isWaiting = false;
            let timer: ReturnType<typeof setTimeout> | undefined;
            const fail = (error: RelayError): void => {
                clearTimeout(timer);
                // First, because `terminate` reports 'close' at once and this reason would be lost.
                reject(error);
                ws.terminate();
            };
            const checkLife = (): void => {
                const left = ws.lastRx + deadMs - Date.now();
                if (left <= 0) fail(new RelayError('timeout', 'the relay fell silent'));
                else timer = setTimeout(checkLife, left);
            };
            timer = setTimeout(() => fail(new RelayError('timeout', 'no answer from the relay')), timeoutMs);
            ws.once('close', () => fail(new RelayError('closed', 'the relay closed the connection')));
            ws.on('message', (text: string) => {
                const { t, error } = answerOf(text);
                if (error) return fail(error);
                if (t === 'waiting' && mode === 'wait' && !isWaiting) {
                    isWaiting = true;
                    clearTimeout(timer);
                    checkLife();
                    onWaiting?.();
                } else if (t === 'joined' && isWaiting === (mode === 'wait')) {
                    clearTimeout(timer);
                    // In this tick: the other device's first bytes may be in the same read.
                    resolve(new WsStream(ws));
                } else fail(new RelayError('protocol', 'unexpected message from the relay'));
            });
            ws.send(JSON.stringify({ t: 'join', ...signJoin(createPrivateKey(access.key), hello.nonce, request) }));
        });
    });
    return { result, cancel: () => void socket.destroy() };
}
