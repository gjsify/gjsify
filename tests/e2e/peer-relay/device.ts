// One device of the relay suite: a PeerEndpoint in a process of its own, driven by JSON lines on
// stdin and answering on stdout. Built for GJS and for Node, so that the two also meet each other.

import { createHash, randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import {
    DeviceList,
    PairingSession,
    PeerEndpoint,
    PeerLink,
    RelayRooms,
    enrolAtRelay,
    loadOrCreateIdentity,
    parsePairingUri,
} from '@gjsify/peer';
import type { Channel, RelayAccess, RelayStatus } from '@gjsify/peer';

const APP = 'org.example.relay-e2e';
/** Nothing listens there: the device was left at home. */
const UNREACHABLE = '127.0.0.1:1';

const [directory, name] = process.argv.slice(2);
const say = (message: object): void => void process.stdout.write(`${JSON.stringify(message)}\n`);

const identity = loadOrCreateIdentity(join(directory, 'identity.json'));
const devices = new DeviceList();
const rooms = new RelayRooms(join(directory, 'rooms.json'));
let access: RelayAccess | undefined;
let pairing: PairingSession | undefined;
let link: PeerLink | undefined;
const received = new Map<string, string>();

const endpoint = new PeerEndpoint({
    identity,
    app: APP,
    name,
    devices,
    pairing: () => pairing,
    handler: async (method, params) => ({ by: name, method, params }),
    relay: { access: () => access, rooms, delayMs: 500 },
});
const peerId = (): string => devices.list()[0].id;

endpoint.on('relay', ({ state, ...rest }: RelayStatus) => {
    const error = 'error' in rest ? (rest.error as Error & { code?: string }) : undefined;
    say({ event: 'relay', state, code: error?.code, message: error?.message });
});
endpoint.on('channel', (channel: Channel) => {
    say({ event: 'channel', path: channel.path });
    channel.once('close', (reason: string) => say({ event: 'closed', path: channel.path, reason }));
    channel.onBlobOffer(() => ({ accept: true, dir: join(directory, 'inbox'), maxBytes: 2 ** 31 }));
    channel.onBlobDone((result) => {
        if ('path' in result) received.set(result.tid, result.path);
        say({ event: 'blob', ...result });
    });
});

const channel = (): Channel => {
    const open = endpoint.channelFor(peerId());
    if (!open) throw new Error('no channel');
    return open;
};

const COMMANDS: Record<string, (argument: string) => unknown> = {
    invite: async () => {
        const { deviceId, fingerprint } = identity;
        const addresses = [`127.0.0.1:${await endpoint.listen(0)}`];
        pairing = new PairingSession({ app: APP, deviceId, fingerprint, name, addresses });
        return pairing.uri;
    },
    pair: async (uri) => {
        const payload = parsePairingUri(uri);
        const { id } = await endpoint.pair(payload);
        await endpoint.connectDirect(id, payload.addresses);
        return id;
    },
    hasRoom: () => rooms.get(peerId()) !== undefined,
    enrol: async (argument) => {
        const { url, ca, code } = JSON.parse(argument) as { url: string; ca?: string; code: string };
        access = await enrolAtRelay({ url, ca }, code);
    },
    url: (url) => void (access = { ...(access as RelayAccess), url }),
    leave: () => channel().close('left home'),
    wait: () => endpoint.startRelay(),
    link: () => {
        link = new PeerLink(endpoint, peerId(), {
            candidates: () => [UNREACHABLE],
            baseDelayMs: 200,
            maxDelayMs: 2000,
        });
        return link.start();
    },
    unlink: () => link?.stop(),
    path: () => endpoint.channelFor(peerId())?.path ?? null,
    ask: (text) => channel().request('echo', text),
    send: async (megabytes) => {
        const data = randomBytes(Number(megabytes) * 1024 * 1024);
        const started = Date.now();
        await channel().sendBlob({ name: 'data' }, data);
        return { ms: Date.now() - started, sha256: createHash('sha256').update(data).digest('hex') };
    },
    drop: (tid) => rmSync(received.get(tid) as string),
    quit: async () => {
        link?.stop();
        await endpoint.close();
        say({ event: 'bye' });
        process.exit(0);
    },
};

let buffered = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk: string) => {
    buffered += chunk;
    const lines = buffered.split('\n');
    buffered = lines.pop() ?? '';
    for (const line of lines) {
        const { id, command, argument } = JSON.parse(line) as { id: number; command: string; argument: string };
        Promise.resolve()
            .then(() => COMMANDS[command](argument))
            .then(
                (result) => say({ id, result: result ?? null }),
                (error: Error & { code?: string }) => say({ id, error: error.code ?? error.message }),
            );
    }
});
say({ event: 'ready', deviceId: identity.deviceId, relayName: rooms.certificate.deviceId });
