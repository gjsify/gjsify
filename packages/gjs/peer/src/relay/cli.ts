import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { parseRelayUrl, probeRelay } from '../relay-client.js';
import { RelayError } from '../relay-protocol.js';
import { RelayServer } from './server.js';
import type { RelayStats } from './server.js';
import { UsageError, describeSettings, limitsOf, readSettings } from './settings.js';
import type { Settings } from './settings.js';
import { CODE_TTL_MS, RelayStore } from './store.js';

const HELP = `gjsify-relay: lets a person's own devices reach each other over the internet.

  gjsify-relay serve               run the relay
  gjsify-relay add NAME            show a one-time code with which one device can enrol
  gjsify-relay list                list the devices and the open codes
  gjsify-relay revoke ID|NAME      remove a device or a code; its connections close within seconds
  gjsify-relay check [ADDRESS]     ask the relay on this machine, or at a ws:// or wss:// address, for a sign of life

Options, also as environment variables, with their default:
${describeSettings()}
`;

const print = (line: string): void => void process.stdout.write(`${line}\n`);
const complain = (line: string): void => void process.stderr.write(`${line}\n`);

/** systemd names the state directory itself. */
function stateDirectory({ state }: Settings): string {
    const base = process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state');
    return state || process.env.STATE_DIRECTORY || join(base, 'gjsify-relay');
}

function describe({
    waiting,
    joined,
    pending,
    joins,
    enrolled,
    bytes,
    refused,
    untrustedForwards,
}: RelayStats): string {
    const refusals = Object.entries(refused).map(([code, count]) => `${code} ${count}`);
    const proxy = untrustedForwards > 0 ? `, forwarded by an untrusted proxy ${untrustedForwards}` : '';
    return (
        `waiting ${waiting}, joined ${joined}, pending ${pending}; since start: joins ${joins}, ` +
        `enrolled ${enrolled}, bytes ${bytes}, refused (${refusals.join(', ')})${proxy}`
    );
}

/** What went wrong without the message, which may name an address. */
function nameOf(error: unknown): string {
    const { code, name } = (error ?? {}) as { code?: unknown; name?: unknown };
    return String(code ?? name ?? 'unknown');
}

function serveHealth(port: number, relay: RelayServer): Promise<Server> {
    const server = createServer((request, response) => {
        const isHealth = request.url === '/health';
        response.writeHead(isHealth ? 200 : 404, { 'content-type': 'application/json' });
        response.end(isHealth ? `${JSON.stringify({ status: 'ok', ...relay.stats })}\n` : '{}\n');
    });
    return new Promise((resolve, reject) => {
        server.once('error', reject);
        // Loopback only: a proxy must not be able to publish it by accident.
        server.listen(port, '127.0.0.1', () => resolve(server));
    });
}

async function serve(settings: Settings): Promise<number> {
    const store = new RelayStore(stateDirectory(settings));
    const relay = new RelayServer({
        store,
        limits: limitsOf(settings),
        trustedProxies: settings.trustedProxies,
        beatSeconds: settings.heartbeat,
    });
    relay.on('error', (error) => complain(`error: ${nameOf(error)}`));
    relay.on('untrusted-proxy', () =>
        complain('forwarded by an untrusted proxy: is the address of your web server in RELAY_TRUSTED_PROXIES?'),
    );
    const port = await relay.listen(settings.port, settings.host);
    const health = settings.healthPort > 0 ? await serveHealth(settings.healthPort, relay) : undefined;
    print(`listening on port ${port}, ${store.devices().length} device(s) enrolled`);

    let last = '';
    const report = (): void => {
        const line = describe(relay.stats);
        if (line !== last) print(line);
        last = line;
    };
    const timer = settings.logInterval > 0 ? setInterval(report, settings.logInterval * 1000) : undefined;
    await new Promise<void>((resolve) => {
        process.once('SIGTERM', () => resolve());
        process.once('SIGINT', () => resolve());
    });
    clearInterval(timer);
    print(describe(relay.stats));
    health?.close();
    await relay.close();
    return 0;
}

function add(settings: Settings, name: string): number {
    if (settings.url) parseRelayUrl(settings.url);
    const store = new RelayStore(stateDirectory(settings));
    if (store.devices().some((device) => device.name === name))
        throw new UsageError(`there is a device called "${name}" already; revoke it first or choose another name`);
    const { code } = store.addCode(name);
    print(`Enter this on "${name}" within ${CODE_TTL_MS / 60_000} minutes. It works once.\n`);
    print(
        settings.url
            ? `  ${settings.url}#${code}`
            : `  Address: the ws:// or wss:// address of this relay\n  Code:    ${code}`,
    );
    return 0;
}

function list(settings: Settings): number {
    const store = new RelayStore(stateDirectory(settings));
    const [devices, codes] = [store.devices(), store.codes()];
    if (devices.length + codes.length === 0) print('No device yet. Add one with: gjsify-relay add NAME');
    const date = (ms: number): string => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
    for (const { id, name, addedAt } of devices) print(`${id}  ${name}  (since ${date(addedAt)} UTC)`);
    for (const { id, name, expiresAt } of codes) print(`${id}  ${name}  (code open until ${date(expiresAt)} UTC)`);
    return 0;
}

function revoke(settings: Settings, wanted: string): number {
    const store = new RelayStore(stateDirectory(settings));
    const entries = [...store.devices(), ...store.codes()];
    const found = entries.filter(({ id }) => id === wanted);
    if (found.length === 0) found.push(...entries.filter(({ name }) => name === wanted));
    if (found.length === 0) throw new UsageError(`no device or code "${wanted}"`);
    if (found.length > 1)
        throw new UsageError(`several are called "${wanted}"; use one of ${found.map((e) => e.id).join(', ')}`);
    store.revoke(found[0].id);
    print(`Removed "${found[0].name}". Revoke the device in your apps as well: this only closes the relay to it.`);
    return 0;
}

async function check(settings: Settings, address: string | undefined): Promise<number> {
    const host = ['all', '0.0.0.0', '::'].includes(settings.host) ? '127.0.0.1' : settings.host;
    const url = address ?? `ws://${host.includes(':') ? `[${host}]` : host}:${settings.port}`;
    const beat = await probeRelay({ url }, 5000);
    print(`ok, the relay answers (heartbeat ${beat} s)`);
    return 0;
}

/** Run one command; resolves with the exit code. */
export async function runRelay(args: readonly string[]): Promise<number> {
    try {
        if (args.some((arg) => arg === '--help' || arg === '-h')) {
            process.stdout.write(HELP);
            return 0;
        }
        const { settings, rest } = readSettings(args, process.env);
        const [command, operand, ...more] = rest;
        const isNamed = command === 'add' || command === 'revoke';
        if (more.length > 0 || (operand !== undefined && !isNamed && command !== 'check'))
            throw new UsageError(
                `too many arguments: ${(isNamed || command === 'check' ? more : rest.slice(1)).join(' ')}`,
            );
        if (isNamed && !operand?.trim()) throw new UsageError(`${command} needs a name`);
        if (command === 'serve') return await serve(settings);
        if (command === 'add') return add(settings, operand.trim());
        if (command === 'list') return list(settings);
        if (command === 'revoke') return revoke(settings, operand.trim());
        if (command === 'check') return await check(settings, operand);
        if (command !== undefined) throw new UsageError(`unknown command ${command}`);
        process.stdout.write(HELP);
        return 2;
    } catch (error) {
        const isExpected = error instanceof UsageError || error instanceof RelayError;
        const { code, message } = error as { code?: unknown; message?: string };
        if (!isExpected && typeof code !== 'string') throw error;
        complain(`gjsify-relay: ${message}`);
        return error instanceof UsageError ? 2 : 1;
    }
}
