import { describe, it, expect } from '@gjsify/unit';
import { createHmac } from 'node:crypto';
import {
    PAIRING_TTL_MS,
    PairingError,
    PairingSession,
    createPairRequest,
    formatPairingUri,
    generateIdentity,
    macEquals,
    pairMac1,
    pairMac2,
    parsePairingUri,
    verifyPairReply,
} from './index.js';
import type { PairingPayload } from './index.js';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

const payload: PairingPayload = {
    app: 'org.example.app',
    id: 'a'.repeat(26),
    fingerprint: 'ab'.repeat(32),
    secret: new Uint8Array(16).fill(7),
    name: 'Büro Laptop & Co',
    addresses: ['192.168.1.5:47000', '[fe80::1]:47000', 'host.example:47000'],
};

function session(now: () => number, secret = payload.secret) {
    return new PairingSession({
        app: payload.app,
        deviceId: payload.id,
        fingerprint: payload.fingerprint,
        name: payload.name,
        addresses: payload.addresses,
        secret,
        now,
    });
}

const SCANNER_FP = 'cd'.repeat(32);

export default async () => {
    await describe('pairing URI', async () => {
        await it('formats the documented shape', async () => {
            const uri = formatPairingUri(payload);
            expect(uri.startsWith('gjsify-peer:1?app=org.example.app&id=')).toBe(true);
            expect(uri).toContain(`&fp=${'ab'.repeat(32)}&s=`);
            expect(uri).toContain('&n=B%C3%BCro%20Laptop%20%26%20Co&a=192.168.1.5%3A47000,');
        });

        await it('round-trips every field', async () => {
            const back = parsePairingUri(formatPairingUri(payload));
            expect(back.app).toBe(payload.app);
            expect(back.id).toBe(payload.id);
            expect(back.fingerprint).toBe(payload.fingerprint);
            expect(hex(back.secret)).toBe(hex(payload.secret));
            expect(back.name).toBe(payload.name);
            expect(back.addresses).toStrictEqual(payload.addresses);
        });

        await it('allows an empty address list', async () => {
            expect(parsePairingUri(formatPairingUri({ ...payload, addresses: [] })).addresses).toStrictEqual([]);
        });

        await it('rejects malformed URIs', async () => {
            const good = formatPairingUri(payload);
            const bad = [
                '',
                'https://example.org',
                good.replace('gjsify-peer:1', 'gjsify-peer:2'),
                good.replace('&s=', '&x='),
                good.replace(/&fp=[0-9a-f]+/, '&fp=abc'),
                good.replace(/&id=[a-z0-9]+/, '&id=SHORT'),
                good.replace(/&s=[^&]+/, '&s=AAAA'),
                `${good}&s=AAAAAAAAAAAAAAAAAAAAAA`,
                good.replace('&n=', '&n=%E0%A4%A&z='),
            ];
            for (const uri of bad) {
                expect(() => parsePairingUri(uri)).toThrow();
            }
            let caught: unknown;
            try {
                parsePairingUri('nope');
            } catch (error) {
                caught = error;
            }
            expect(caught instanceof PairingError).toBe(true);
        });
    });

    await describe('pairing MACs', async () => {
        await it('mac1 is HMAC-SHA256 over label ‖ app ‖ fp_shower ‖ fp_scanner', async () => {
            const expected = createHmac('sha256', payload.secret)
                .update('gjsify-peer pair 1')
                .update(payload.app)
                .update(Buffer.from(payload.fingerprint, 'hex'))
                .update(Buffer.from(SCANNER_FP, 'hex'))
                .digest();
            expect(hex(pairMac1(payload.secret, payload.app, payload.fingerprint, SCANNER_FP))).toBe(
                expected.toString('hex'),
            );
        });

        await it('mac1 and mac2 differ, and every input matters', async () => {
            const m1 = hex(pairMac1(payload.secret, payload.app, payload.fingerprint, SCANNER_FP));
            const m2 = hex(pairMac2(payload.secret, payload.app, payload.fingerprint, SCANNER_FP, 'x'));
            expect(m1 === m2).toBe(false);
            expect(hex(pairMac1(payload.secret, 'other.app', payload.fingerprint, SCANNER_FP)) === m1).toBe(false);
            expect(hex(pairMac1(payload.secret, payload.app, SCANNER_FP, payload.fingerprint)) === m1).toBe(false);
            expect(hex(pairMac1(new Uint8Array(16), payload.app, payload.fingerprint, SCANNER_FP)) === m1).toBe(false);
            expect(hex(pairMac2(payload.secret, payload.app, payload.fingerprint, SCANNER_FP, 'y')) === m2).toBe(false);
        });

        await it('macEquals compares content, and is false on a length mismatch', async () => {
            expect(macEquals(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
            expect(macEquals(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
            expect(macEquals(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2]))).toBe(false);
        });
    });

    await describe('PairingSession', async () => {
        await it('pairs a scanner that knows the secret and both sides verify', async () => {
            const shower = session(() => 0);
            const scanned = parsePairingUri(shower.uri);
            const request = createPairRequest(scanned, SCANNER_FP, 'Phone');
            const outcome = shower.accept(SCANNER_FP, request);
            expect(outcome.ok).toBe(true);
            if (!outcome.ok) return;
            expect(outcome.scanner.name).toBe('Phone');
            expect(outcome.scanner.fingerprint).toBe(SCANNER_FP);
            expect(verifyPairReply(scanned, SCANNER_FP, outcome.reply)).toBe(true);
            expect(shower.state).toBe('paired');
        });

        await it('the secret is single-use', async () => {
            const shower = session(() => 0);
            const request = createPairRequest(shower.payload, SCANNER_FP, 'Phone');
            expect(shower.accept(SCANNER_FP, request).ok).toBe(true);
            const second = shower.accept(SCANNER_FP, request);
            expect(second.ok).toBe(false);
            if (!second.ok) expect(second.reason).toBe('used');
        });

        await it('a MAC made for another observed fingerprint fails (relayed handshake)', async () => {
            const shower = session(() => 0);
            const request = createPairRequest(shower.payload, SCANNER_FP, 'Phone');
            const outcome = shower.accept('ef'.repeat(32), request);
            expect(outcome.ok).toBe(false);
            if (!outcome.ok) expect(outcome.reason).toBe('bad-mac');
        });

        await it('three failed attempts burn the secret, even for the right MAC afterwards', async () => {
            const shower = session(() => 0);
            const wrong = createPairRequest({ ...shower.payload, secret: new Uint8Array(16) }, SCANNER_FP, 'Mallory');
            for (let i = 0; i < 3; i++) {
                const outcome = shower.accept(SCANNER_FP, wrong);
                expect(outcome.ok === false && outcome.reason).toBe('bad-mac');
            }
            expect(shower.state).toBe('burned');
            const right = createPairRequest(shower.payload, SCANNER_FP, 'Phone');
            const outcome = shower.accept(SCANNER_FP, right);
            expect(outcome.ok === false && outcome.reason).toBe('burned');
        });

        await it('two failures leave it open', async () => {
            const shower = session(() => 0);
            const wrong = createPairRequest({ ...shower.payload, secret: new Uint8Array(16) }, SCANNER_FP, 'Mallory');
            shower.accept(SCANNER_FP, wrong);
            shower.accept(SCANNER_FP, wrong);
            expect(shower.state).toBe('open');
            expect(shower.accept(SCANNER_FP, createPairRequest(shower.payload, SCANNER_FP, 'Phone')).ok).toBe(true);
        });

        await it('expires after five minutes', async () => {
            let clock = 1000;
            const shower = session(() => clock);
            const request = createPairRequest(shower.payload, SCANNER_FP, 'Phone');
            clock += PAIRING_TTL_MS - 1;
            expect(shower.state).toBe('open');
            clock += 1;
            expect(shower.state).toBe('expired');
            const outcome = shower.accept(SCANNER_FP, request);
            expect(outcome.ok === false && outcome.reason).toBe('expired');
        });

        await it('a scanner rejects a reply made without the secret', async () => {
            const shower = session(() => 0);
            const scanned = shower.payload;
            const forged = {
                name: 'Fake',
                mac2: Buffer.from(
                    pairMac2(new Uint8Array(16), scanned.app, scanned.fingerprint, SCANNER_FP, 'Fake'),
                ).toString('base64url'),
            };
            expect(verifyPairReply(scanned, SCANNER_FP, forged)).toBe(false);
        });

        await it('generates a fresh 128-bit secret and works with real identities', async () => {
            const a = generateIdentity();
            const b = generateIdentity();
            const one = new PairingSession({
                app: 'x',
                deviceId: a.deviceId,
                fingerprint: a.fingerprint,
                name: 'A',
                addresses: [],
            });
            const two = new PairingSession({
                app: 'x',
                deviceId: a.deviceId,
                fingerprint: a.fingerprint,
                name: 'A',
                addresses: [],
            });
            expect(one.payload.secret.length).toBe(16);
            expect(hex(one.payload.secret) === hex(two.payload.secret)).toBe(false);
            const scanned = parsePairingUri(one.uri);
            const outcome = one.accept(b.fingerprint, createPairRequest(scanned, b.fingerprint, 'B'));
            expect(outcome.ok).toBe(true);
        });
    });
};
