// @gjsify/devtools-mcp — argv construction for reaching an app on ANOTHER machine over ssh.
// Pure logic (no Gio), so a spec can check every command line on any host.
//
// Why a stdio relay and not `ssh -L`: socket forwarding is refused by hosts with
// `AllowTcpForwarding no` (the postmarketOS default). A relay needs nothing but a login
// shell: `ssh host <relay>` pipes the D-Bus byte stream through the ssh channel itself.
// GLib has no `unixexec:` transport, so the bridge spawns this process and runs the D-Bus
// handshake over its stdin/stdout (`ssh-transport.ts`).

import { DEVTOOLS_ADDRESS_DIR, resolveBusAddress } from '@gjsify/devtools-protocol';

/** How to reach the machine the app runs on. */
export interface SshTarget {
    /** `host`, `user@host` or an ssh_config alias. */
    host: string;
    /** Extra `-o <option>` values, e.g. `Port=2222`, `IdentityFile=~/.ssh/phone`. */
    options?: readonly string[];
    /**
     * Address the app listens on, ON THE REMOTE host (`unix:path=…`). Omit to read the
     * address file the app publishes there.
     */
    remoteAddress?: string;
    /** The ssh executable. Default `ssh`; a spec points it at a fake. */
    binary?: string;
}

/** POSIX single-quote quoting: safe for any byte except NUL. */
export function shellQuote(value: string): string {
    return `'${value.replace(/'/g, `'\\''`)}'`;
}

/** The socket path of a `unix:path=…` address, or `null` for any other transport. */
export function unixPathOfAddress(address: string): string | null {
    const m = /^unix:(?:.*,)?path=([^,]+)/.exec(address.trim());
    if (!m) return null;
    // D-Bus addresses escape bytes as %XX.
    try {
        return decodeURIComponent(m[1]);
    } catch {
        return m[1];
    }
}

/** Refuse a host that ssh would parse as an option (`-oProxyCommand=…`). */
export function assertSafeHost(host: string): void {
    if (host === '' || host.startsWith('-') || /\s/.test(host)) {
        throw new Error(`[gjsify-devtools-mcp] invalid ssh host ${JSON.stringify(host)}`);
    }
}

/** Options every devtools ssh call carries: never prompt (stdin is the data channel), fail fast. */
const BASE_OPTIONS = ['BatchMode=yes', 'ConnectTimeout=10', 'ServerAliveInterval=15'] as const;

function sshArgv(target: SshTarget, remoteCommand: string): string[] {
    assertSafeHost(target.host);
    const argv = [target.binary ?? 'ssh', '-T'];
    for (const option of [...BASE_OPTIONS, ...(target.options ?? [])]) argv.push('-o', option);
    // `--` ends option parsing, so the host can never be read as one.
    argv.push('--', target.host, remoteCommand);
    return argv;
}

/**
 * Remote shell that copies stdin/stdout to the unix socket at `socketPath`. Tries the
 * relays a Linux box, macOS and a minimal busybox phone have between them, in this order:
 * `systemd-stdio-bridge` (also under /usr/lib/systemd, where Debian hides it), `socat`,
 * then `nc -U` (macOS and OpenBSD netcat).
 */
export function remoteRelayCommand(socketPath: string): string {
    const p = shellQuote(socketPath);
    return [
        `p=${p}`,
        'b=$(command -v systemd-stdio-bridge 2>/dev/null)',
        '[ -n "$b" ] || [ "$(uname -s | tr A-Z a-z)" = darwin ] || for c in /usr/lib/systemd/systemd-stdio-bridge /lib/systemd/systemd-stdio-bridge; do [ -x "$c" ] && b=$c && break; done',
        'if [ -n "$b" ]; then exec "$b" --bus-path="unix:path=$p"',
        'elif command -v socat >/dev/null 2>&1; then exec socat - "UNIX-CONNECT:$p"',
        'elif command -v nc >/dev/null 2>&1; then exec nc -U "$p"',
        'else echo "gjsify debug --ssh: no stdio relay on this host (need systemd-stdio-bridge, socat or nc)" >&2; exit 127; fi',
    ].join('; ');
}

/** Remote shell that prints the address file an app of this id published there. */
export function remoteAddressFileCommand(busNameBase: string, instance?: string): string {
    const { busName } = resolveBusAddress(busNameBase, instance);
    const rel = `${DEVTOOLS_ADDRESS_DIR}/${busName}.address`;
    // The same directory `GLib.get_user_runtime_dir()` gives the app; /run/user/<uid> when
    // a non-login ssh shell has no XDG_RUNTIME_DIR.
    return `cat "\${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"/${shellQuote(rel)}`;
}

/** argv of the process whose stdio IS the D-Bus byte stream to the remote socket. */
export function buildRelayArgv(target: SshTarget, socketPath: string): string[] {
    return sshArgv(target, remoteRelayCommand(socketPath));
}

/** argv of the process that prints the remote app's published address. */
export function buildDiscoveryArgv(target: SshTarget, busNameBase: string, instance?: string): string[] {
    return sshArgv(target, remoteAddressFileCommand(busNameBase, instance));
}

/**
 * The socket path to relay to: the explicit remote address when given, else what the
 * discovery printed. Throws with the way forward for anything a stdio relay cannot reach
 * (`nonce-tcp:` needs the nonce file on the dialling side).
 */
export function remoteSocketPath(address: string): string {
    const path = unixPathOfAddress(address);
    if (path) return path;
    throw new Error(
        `[gjsify-devtools-mcp] ssh relay needs a unix:path=… address on the remote host, got ${address}. ` +
            'Start the app with GJSIFY_DEVTOOLS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/<app>-dt.sock, or pass --remote-address.',
    );
}
