/**
 * One connected client per source, kept for the life of the process — until it stops working.
 *
 * An `ECal.Client` talks to a per-source D-Bus object of evolution-calendar-factory. When the
 * factory restarts (an update, a crash, `systemctl --user restart`), every client already handed
 * out keeps calling a name with no owner and fails forever; EDS announces that once, through the
 * client's `backend-died` signal. A cache that ignores the signal turns one restart into a
 * permanently broken long-running process (an MCP server, the GUI), so the entry goes then.
 */

export interface ClientCache<C> {
    /** The cached client for `key`, or a fresh one from `open`. */
    get(key: string, open: () => Promise<C>): Promise<C>;
}

/** @param watch subscribes `onDead` to the client's death */
export function createClientCache<C>(watch: (client: C, onDead: () => void) => void): ClientCache<C> {
    const clients = new Map<string, Promise<C>>();
    const forget = (key: string, entry: Promise<C>) => {
        if (clients.get(key) === entry) clients.delete(key);
    };
    return {
        get(key, open) {
            const cached = clients.get(key);
            if (cached) return cached;
            const created: Promise<C> = open().then((client) => {
                watch(client, () => forget(key, created));
                return client;
            });
            // A failed connect must not be cached: EDS may come up a moment later.
            created.catch(() => forget(key, created));
            clients.set(key, created);
            return created;
        },
    };
}
