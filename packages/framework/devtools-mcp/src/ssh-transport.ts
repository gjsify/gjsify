// @gjsify/devtools-mcp — D-Bus over an `ssh host <relay>` subprocess (Gio side of ssh-relay.ts).
//
// GLib has no `unixexec:` transport, so instead of dialling an address the bridge spawns
// the relay and runs the D-Bus handshake over the child's stdout/stdin.

import Gio from '@girs/gio-2.0';
import { type SshTarget, buildDiscoveryArgv, buildRelayArgv, remoteSocketPath } from './ssh-relay.js';

/** Env vars `gjsify debug --ssh` sets for the bridge, read by {@link sshTargetFromEnv}. */
export const SSH_HOST_ENV = 'GJSIFY_DEVTOOLS_SSH';
export const SSH_OPTIONS_ENV = 'GJSIFY_DEVTOOLS_SSH_OPTIONS';
export const SSH_REMOTE_ADDRESS_ENV = 'GJSIFY_DEVTOOLS_SSH_REMOTE_ADDRESS';

/** Build the target from an env lookup (options are newline-separated `-o` values). */
export function sshTargetFromEnv(get: (name: string) => string | null | undefined): SshTarget | null {
    const host = get(SSH_HOST_ENV);
    if (!host) return null;
    const options = (get(SSH_OPTIONS_ENV) ?? '').split('\n').filter((o) => o !== '');
    const remoteAddress = get(SSH_REMOTE_ADDRESS_ENV) || undefined;
    return { host, options, remoteAddress };
}

/** Run the discovery command and return the address it printed. */
function discoverRemoteAddress(target: SshTarget, busNameBase: string, instance?: string): string {
    const argv = buildDiscoveryArgv(target, busNameBase, instance);
    const proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    const [, stdout, stderr] = proc.communicate_utf8(null, null);
    const address = (stdout ?? '').trim();
    if (!proc.get_successful() || address === '') {
        throw new Error(
            `[gjsify-devtools-mcp] no devtools address published for ${busNameBase} on ${target.host} ` +
                `(${(stderr ?? '').trim() || 'address file missing'}). Start the app there with GJSIFY_DEVTOOLS=1, ` +
                'or pass --remote-address unix:path=…',
        );
    }
    return address;
}

/** The connection plus the address it reaches (on the remote host). */
export interface SshConnection {
    bus: Gio.DBusConnection;
    remoteAddress: string;
}

/** Spawn the relay and complete the D-Bus client handshake over its stdio. */
export function dialOverSsh(target: SshTarget, busNameBase: string, instance?: string): SshConnection {
    const remoteAddress = target.remoteAddress ?? discoverRemoteAddress(target, busNameBase, instance);
    const argv = buildRelayArgv(target, remoteSocketPath(remoteAddress));
    const proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE);
    const stream = Gio.SimpleIOStream.new(proc.get_stdout_pipe()!, proc.get_stdin_pipe()!);
    try {
        const bus = Gio.DBusConnection.new_sync(
            stream,
            null,
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT,
            null,
            null,
        );
        // Closing the connection closes the pipes, which ends the relay; make sure of it.
        bus.connect('closed', () => proc.force_exit());
        return { bus, remoteAddress };
    } catch (error) {
        proc.force_exit();
        throw new Error(
            `[gjsify-devtools-mcp] cannot reach ${busNameBase} through ssh ${target.host} ` +
                `(${remoteAddress}): ${error}. Is the app running there with GJSIFY_DEVTOOLS=1?`,
        );
    }
}
