import { connect } from 'node:net';
import type { Socket } from 'node:net';
import { splitAddress } from './race.js';
import { LineReader, RelayError, formatJoin, parseGreeting } from './relay-protocol.js';
import type { JoinRequest, RelayErrorCode } from './relay-protocol.js';

/** Where the person's relay is and this device's access key for it. */
export interface RelayAccess {
    /** `host:port`. */
    address: string;
    /** See `parseRelayKey`. */
    key: Uint8Array;
}

export interface JoinOptions<T> extends JoinRequest {
    access: RelayAccess;
    /** Limit for everything but the wait itself. */
    timeoutMs: number;
    /** TCP keepalive of a waiting connection. */
    keepaliveMs?: number;
    onWaiting?: () => void;
    /**
     * Takes the joined socket over, in the tick that read the last line: a byte read as plain text
     * after that cannot be given back to TLS.
     */
    upgrade: (socket: Socket) => T;
}

export interface Joining<T> {
    /** Destroy it to give up; `result` then rejects. */
    socket: Socket;
    result: Promise<T>;
}

const REFUSALS: readonly string[] = ['denied', 'no-peer', 'busy', 'protocol'];

/** Connect to the relay, wait in a room or dial into it, and hand the joined socket to `upgrade`. */
export function joinRelay<T>(options: JoinOptions<T>): Joining<T> {
    const { access, side, mode, timeoutMs } = options;
    const { host, port } = splitAddress(access.address);
    const socket = connect({ host, port });
    const result = new Promise<T>((resolve, reject) => {
        let state: 'greeting' | 'joining' | 'waiting' | 'joined' = 'greeting';
        let timer: ReturnType<typeof setTimeout> | undefined;
        const fail = (code: RelayErrorCode, message: string): void => {
            clearTimeout(timer);
            reader.stop();
            socket.destroy();
            reject(new RelayError(code, message));
        };
        const limit = (): void => {
            clearTimeout(timer);
            timer = setTimeout(() => fail('timeout', `the relay join took over ${timeoutMs} ms`), timeoutMs);
        };
        const handOver = (): void => {
            // Nobody may speak yet: the other side starts TLS only after our part.
            if (reader.stop().length > 0) return fail('protocol', 'bytes before the TLS handshake');
            clearTimeout(timer);
            socket.removeListener('close', onClose);
            if (side === 'higher') socket.write('ready\n');
            try {
                resolve(options.upgrade(socket));
            } catch (error) {
                socket.destroy();
                reject(error as Error);
            }
        };
        const onLine = (line: string): void => {
            const refusal = line.startsWith('err ') ? line.slice(4) : undefined;
            if (refusal !== undefined && REFUSALS.includes(refusal))
                return fail(refusal as RelayErrorCode, `the relay refused: ${refusal}`);
            if (state === 'greeting') {
                const nonce = parseGreeting(line);
                if (nonce === undefined) return fail('protocol', 'not a relay of this version');
                state = 'joining';
                socket.write(`${formatJoin(access.key, nonce, options)}\n`);
            } else if (state === 'joining' && mode === 'wait' && line === 'waiting') {
                state = 'waiting';
                clearTimeout(timer);
                if (options.keepaliveMs !== undefined) socket.setKeepAlive(true, options.keepaliveMs);
                options.onWaiting?.();
            } else if (line === 'joined' && state === (mode === 'wait' ? 'waiting' : 'joining')) {
                state = 'joined';
                limit();
                if (side === 'higher') handOver();
            } else if (line === 'ready' && state === 'joined') {
                handOver();
            } else fail('protocol', 'unexpected line from the relay');
        };
        const onClose = (): void => fail('closed', 'the relay closed the connection');
        const reader = new LineReader(socket, onLine, () => fail('protocol', 'line too long'));
        // Without a listener a late error would be thrown; `close` follows it.
        socket.on('error', (error: Error) => {
            if (state === 'greeting') fail('closed', error.message);
        });
        socket.once('close', onClose);
        limit();
    });
    return { socket, result };
}
