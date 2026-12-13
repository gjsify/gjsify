/**
 * Call `onChange` when the host network changes. Under GJS this is
 * `Gio.NetworkMonitor::network-changed`; elsewhere there is no such signal and the dead heartbeat
 * is the trigger, so the returned stop function does nothing. Resolves once the watch is set up.
 */
export async function watchNetwork(onChange: () => void): Promise<() => void> {
    if (!(globalThis as { imports?: unknown }).imports) return () => undefined;
    try {
        const Gio = (await import('gi://Gio?version=2.0' as string)).default as unknown as {
            NetworkMonitor: {
                get_default(): { connect(s: string, cb: () => void): number; disconnect(id: number): void };
            };
        };
        const monitor = Gio.NetworkMonitor.get_default();
        const id = monitor.connect('network-changed', onChange);
        return () => monitor.disconnect(id);
    } catch {
        return () => undefined;
    }
}
