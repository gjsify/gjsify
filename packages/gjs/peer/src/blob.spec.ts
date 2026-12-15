import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeviceList, PairingSession, PeerEndpoint, RpcError, generateIdentity, parsePairingUri } from './index.js';
import type { BlobResult, Channel } from './index.js';

const APP = 'org.example.blob';
const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check: () => boolean, ms = 3000): Promise<void> {
    const end = Date.now() + ms;
    while (!check() && Date.now() < end) await tick(10);
}

async function failure(promise: Promise<unknown>): Promise<RpcError> {
    try {
        await promise;
    } catch (error) {
        return error as RpcError;
    }
    throw new Error('expected a rejection');
}

/** Two paired peers; `sender` and `receiver` are the two ends of one channel. */
async function pair(): Promise<{ sender: Channel; receiver: Channel; close: () => Promise<void> }> {
    const make = async (name: string) => {
        const identity = generateIdentity();
        const devices = new DeviceList();
        const self = {
            identity,
            devices,
            session: undefined as PairingSession | undefined,
            endpoint: undefined as unknown as PeerEndpoint,
            port: 0,
        };
        self.endpoint = new PeerEndpoint({ identity, app: APP, name, devices, pairing: () => self.session });
        self.port = await self.endpoint.listen(0, '127.0.0.1');
        return self;
    };
    const a = await make('A');
    const b = await make('B');
    a.session = new PairingSession({
        app: APP,
        deviceId: a.identity.deviceId,
        fingerprint: a.identity.fingerprint,
        name: 'A',
        addresses: [`127.0.0.1:${a.port}`],
    });
    await b.endpoint.pair(parsePairingUri(a.session.uri));
    const sender = await b.endpoint.connect('127.0.0.1', a.port, a.identity.deviceId);
    await until(() => a.endpoint.channelFor(b.identity.deviceId) !== undefined);
    const receiver = a.endpoint.channelFor(b.identity.deviceId)!;
    return {
        sender,
        receiver,
        close: async () => {
            await a.endpoint.close();
            await b.endpoint.close();
        },
    };
}

function accepting(receiver: Channel, dir: string, maxBytes: number): BlobResult[] {
    const results: BlobResult[] = [];
    receiver.onBlobOffer(() => ({ accept: true, dir, maxBytes }));
    receiver.onBlobDone((r) => results.push(r));
    return results;
}

const tid = () => randomBytes(16).toString('hex');

export default async () => {
    await describe('@gjsify/peer blobs', async () => {
        await it('moves a multi-chunk blob between two peers and stores it 0600 under <tid>', async () => {
            const { sender, receiver, close } = await pair();
            const dir = join(mkdtempSync(join(tmpdir(), 'blob-')), 'inbox');
            const results = accepting(receiver, dir, 4 * 1024 * 1024);
            const data = randomBytes(256 * 1024 * 5 + 123);
            const progress: number[] = [];
            const { tid: id } = await sender.sendBlob({ name: '../../evil.sh', mime: 'text/x-sh' }, data, {
                onProgress: (n) => progress.push(n),
            });
            expect(results.length).toBe(1);
            const result = results[0] as { tid: string; path: string };
            expect(result.tid).toBe(id);
            expect(result.path).toBe(join(dir, id));
            expect(sha(readFileSync(result.path))).toBe(sha(data));
            expect(statSync(result.path).mode & 0o777).toBe(0o600);
            expect(readdirSync(dir).length).toBe(1);
            expect(progress[progress.length - 1]).toBe(data.length);
            await close();
        });

        await it('sends a file by path and an iterable of odd-sized pieces', async () => {
            const { sender, receiver, close } = await pair();
            const dir = mkdtempSync(join(tmpdir(), 'blob-'));
            const results = accepting(receiver, dir, 4 * 1024 * 1024);
            const data = randomBytes(700_000);
            const file = join(dir, 'source.bin');
            writeFileSync(file, data);
            await sender.sendBlob({ name: 'a' }, file);
            async function* pieces() {
                for (let i = 0; i < data.length; i += 100_003) yield data.subarray(i, i + 100_003);
            }
            await sender.sendBlob({ name: 'b', size: data.length }, pieces());
            expect(results.length).toBe(2);
            for (const r of results) expect(sha(readFileSync((r as { path: string }).path))).toBe(sha(data));
            await close();
        });

        await it('refuses every offer when no handler is set, and a refusal carries the reason', async () => {
            const { sender, receiver, close } = await pair();
            expect((await failure(sender.sendBlob({ name: 'x' }, Buffer.from('hi')))).code).toBe('refused');
            receiver.onBlobOffer(() => ({ accept: false, why: 'no right' }));
            const refused = await failure(sender.sendBlob({ name: 'x' }, Buffer.from('hi')));
            expect(refused.code).toBe('refused');
            expect(refused.message).toBe('no right');
            await close();
        });

        await it('rejects a corrupted chunk: hash mismatch, nothing is kept', async () => {
            const { sender, receiver, close } = await pair();
            const dir = mkdtempSync(join(tmpdir(), 'blob-'));
            const results = accepting(receiver, dir, 1024);
            const id = tid();
            const good = Buffer.from('hello blob');
            await sender.request('blob.offer', { tid: id, name: 'x', size: good.length, sha256: sha(good) });
            const bad = Buffer.from('hellO blob');
            await sender.request('blob.chunk', { tid: id, seq: 0, data: bad.toString('base64') });
            expect((await failure(sender.request('blob.done', { tid: id, sha256: sha(good) }))).code).toBe(
                'hash-mismatch',
            );
            expect(JSON.stringify(results)).toBe(JSON.stringify([{ tid: id, error: 'hash-mismatch' }]));
            expect(readdirSync(dir).length).toBe(0);
            await close();
        });

        await it('rejects a sender whose chunks do not match its done hash', async () => {
            const { sender, receiver, close } = await pair();
            const dir = mkdtempSync(join(tmpdir(), 'blob-'));
            accepting(receiver, dir, 1024);
            const id = tid();
            const data = Buffer.from('payload');
            await sender.request('blob.offer', { tid: id, name: 'x', size: data.length });
            await sender.request('blob.chunk', { tid: id, seq: 0, data: data.toString('base64') });
            expect((await failure(sender.request('blob.done', { tid: id, sha256: sha(Buffer.from('other')) }))).code).toBe(
                'hash-mismatch',
            );
            expect(existsSync(join(dir, id))).toBe(false);
            await close();
        });

        await it('rejects an offer above maxBytes, before any byte moves', async () => {
            const { sender, receiver, close } = await pair();
            const dir = mkdtempSync(join(tmpdir(), 'blob-'));
            const results = accepting(receiver, dir, 100);
            expect((await failure(sender.sendBlob({ name: 'big' }, randomBytes(101)))).code).toBe('too-large');
            expect(results.length).toBe(0);
            expect(readdirSync(dir).length).toBe(0);
            await close();
        });

        await it('cuts off a sender that lies about size', async () => {
            const { sender, receiver, close } = await pair();
            const dir = mkdtempSync(join(tmpdir(), 'blob-'));
            const results = accepting(receiver, dir, 1000);
            const id = tid();
            await sender.request('blob.offer', { tid: id, name: 'x', size: 10 });
            const lie = await failure(
                sender.request('blob.chunk', { tid: id, seq: 0, data: randomBytes(500).toString('base64') }),
            );
            expect(lie.code).toBe('too-large');
            expect(JSON.stringify(results)).toBe(JSON.stringify([{ tid: id, error: 'too-large' }]));
            expect(readdirSync(dir).length).toBe(0);
            await close();
        });

        await it('refuses a malformed or out-of-order transfer and a third concurrent one', async () => {
            const { sender, receiver, close } = await pair();
            const dir = mkdtempSync(join(tmpdir(), 'blob-'));
            accepting(receiver, dir, 1000);
            expect((await failure(sender.request('blob.offer', { tid: '../x', name: 'x', size: 1 }))).code).toBe(
                'bad-offer',
            );
            const [one, two, three] = [tid(), tid(), tid()];
            await sender.request('blob.offer', { tid: one, name: 'x', size: 1 });
            await sender.request('blob.offer', { tid: two, name: 'x', size: 1 });
            expect((await failure(sender.request('blob.offer', { tid: three, name: 'x', size: 1 }))).code).toBe(
                'too-many',
            );
            expect(
                (await failure(sender.request('blob.chunk', { tid: one, seq: 1, data: 'AA==' }))).code,
            ).toBe('bad-sequence');
            await close();
        });

        await it('cancels: aborting the signal stops the transfer and deletes the part file', async () => {
            const { sender, receiver, close } = await pair();
            const dir = mkdtempSync(join(tmpdir(), 'blob-'));
            const results = accepting(receiver, dir, 64 * 1024 * 1024);
            const controller = new AbortController();
            const data = randomBytes(256 * 1024 * 40);
            const sending = sender.sendBlob({ name: 'x' }, data, {
                signal: controller.signal,
                onProgress: (n) => {
                    if (n >= 256 * 1024) controller.abort();
                },
            });
            expect((await failure(sending)).code).toBe('cancelled');
            await until(() => results.length > 0);
            expect(results.length).toBe(1);
            expect((results[0] as { error: string }).error).toBe('cancelled');
            expect(readdirSync(dir).length).toBe(0);
            await close();
        });

        await it('drops incoming transfers when the channel closes', async () => {
            const { sender, receiver, close } = await pair();
            const dir = mkdtempSync(join(tmpdir(), 'blob-'));
            const results = accepting(receiver, dir, 1000);
            const id = tid();
            await sender.request('blob.offer', { tid: id, name: 'x', size: 10 });
            sender.close();
            await until(() => results.length > 0);
            expect(JSON.stringify(results)).toBe(JSON.stringify([{ tid: id, error: 'closed' }]));
            expect(readdirSync(dir).length).toBe(0);
            await close();
        });
    });
};
