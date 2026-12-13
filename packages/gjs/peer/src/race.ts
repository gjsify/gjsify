export const DEFAULT_STAGGER_MS = 250;

export interface PathResult {
    address: string;
    /** Time from dial to a finished handshake, ms. */
    ms: number;
}

/** `host:port`, `[v6]:port` or `v6-literal:port` (last colon wins) to parts. */
export function splitAddress(address: string): { host: string; port: number } {
    const at = address.lastIndexOf(':');
    return { host: address.slice(0, at).replace(/^\[|\]$/g, ''), port: Number(address.slice(at + 1)) };
}

const isV6 = (address: string): boolean => splitAddress(address).host.includes(':');

/**
 * RFC 8305 order: the first candidate (the last good address) stays first, the rest alternate
 * IPv6, IPv4, IPv6, … starting with IPv6. Duplicates are dropped.
 */
export function orderCandidates(candidates: string[]): string[] {
    const unique = [...new Set(candidates)];
    if (unique.length < 3) return unique;
    const [first, ...rest] = unique;
    const v6 = rest.filter(isV6);
    const v4 = rest.filter((a) => !isV6(a));
    const out = [first];
    while (v6.length > 0 || v4.length > 0) {
        if (v6.length > 0) out.push(v6.shift() as string);
        if (v4.length > 0) out.push(v4.shift() as string);
    }
    return out;
}

/**
 * Happy-eyeballs race: start `attempt` for the first candidate, the next one every `staggerMs` or
 * at once when the one before failed. The first to resolve wins; every later success is passed to
 * `dispose`. Rejects with the last error when all fail.
 */
export function raceCandidates<T>(
    candidates: string[],
    attempt: (candidate: string) => Promise<T>,
    dispose: (loser: T) => void,
    staggerMs = DEFAULT_STAGGER_MS,
): Promise<{ winner: T; candidate: string }> {
    return new Promise((resolve, reject) => {
        if (candidates.length === 0) return reject(new Error('no candidate addresses'));
        let next = 0;
        let failed = 0;
        let done = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let lastError: unknown;

        const launch = (): void => {
            if (done || next >= candidates.length) return;
            const candidate = candidates[next++];
            if (next < candidates.length) timer = setTimeout(launch, staggerMs);
            attempt(candidate).then(
                (winner) => {
                    if (done) return dispose(winner);
                    done = true;
                    if (timer) clearTimeout(timer);
                    resolve({ winner, candidate });
                },
                (error) => {
                    lastError = error;
                    failed++;
                    if (done) return;
                    if (failed === candidates.length) {
                        done = true;
                        reject(lastError);
                    } else if (next < candidates.length) {
                        if (timer) clearTimeout(timer);
                        launch();
                    }
                },
            );
        };
        launch();
    });
}
