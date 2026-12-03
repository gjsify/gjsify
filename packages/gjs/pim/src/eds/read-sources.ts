/**
 * Read every source at once.
 *
 * `ECal.Client.connect` and `EBook.BookClient.connect` wait up to their `wait_for_connected_seconds`
 * for a backend that never reports itself connected (a remote account whose server does not answer,
 * or one waiting for a password nobody types), then hand out the client in offline mode. One after
 * the other, every such source adds the whole wait: measured on a workstation with 31 calendars, five
 * of them took the full 15 s, and the first listing needed more than a minute. Side by side the
 * slowest source sets the time.
 */

export interface SourceReadResult<R> {
    /** The items of every opened source, in source order. */
    items: R[];
    /** How many sources connected. */
    opened: number;
    /** The connect error of the last failing source in source order, or null. */
    lastError: unknown;
}

/**
 * Connect to every source at once and read each as soon as it is connected. A source that fails to
 * connect is skipped, so one unreachable account does not hide the others; a failing read rejects.
 */
export async function readSources<S, C, R>(
    sources: readonly S[],
    connect: (source: S) => Promise<C>,
    read: (client: C, source: S) => Promise<R[]>,
): Promise<SourceReadResult<R>> {
    const perSource = await Promise.all(
        sources.map((source) =>
            connect(source).then(
                async (client) => ({ opened: true as const, items: await read(client, source) }),
                (error: unknown) => ({ opened: false as const, error }),
            ),
        ),
    );
    const result: SourceReadResult<R> = { items: [], opened: 0, lastError: null };
    for (const entry of perSource) {
        if (entry.opened) {
            result.opened++;
            result.items.push(...entry.items);
        } else {
            result.lastError = entry.error;
        }
    }
    return result;
}
