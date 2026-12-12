import { describe, it, expect } from '@gjsify/unit';
import {
    encodeBoolean,
    encodeContextExplicit,
    encodeOidString,
    encodeSequence,
    encodeSet,
    encodeTime,
    encodeUtf8String,
} from './asn1.js';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');

export default async () => {
    await describe('asn1 DER encoders', async () => {
        await it('encodeOidString: Ed25519 and rsaEncryption', async () => {
            expect(hex(encodeOidString('1.3.101.112'))).toBe('06032b6570');
            expect(hex(encodeOidString('1.2.840.113549.1.1.1'))).toBe('06092a864886f70d010101');
        });

        await it('encodeOidString rejects malformed input', async () => {
            expect(() => encodeOidString('1')).toThrow();
            expect(() => encodeOidString('1.x')).toThrow();
        });

        await it('encodes BOOLEAN, UTF8String, SET, SEQUENCE and explicit context tags', async () => {
            expect(hex(encodeBoolean(true))).toBe('0101ff');
            expect(hex(encodeBoolean(false))).toBe('010100');
            expect(hex(encodeUtf8String('ab'))).toBe('0c026162');
            expect(hex(encodeSet([encodeBoolean(true)]))).toBe('31030101ff');
            expect(hex(encodeSequence([]))).toBe('3000');
            expect(hex(encodeContextExplicit(3, encodeSequence([])))).toBe('a3023000');
        });

        await it('encodeTime picks UTCTime up to 2049 and GeneralizedTime from 2050', async () => {
            const text = (d: string) => Buffer.from(encodeTime(new Date(d))).toString('latin1');
            expect(text('2026-12-12T01:02:03Z')).toBe('\x17\x0d261212010203Z');
            expect(text('2049-12-31T23:59:59Z')).toBe('\x17\x0d491231235959Z');
            expect(text('2126-12-12T01:02:03Z')).toBe('\x18\x0f21261212010203Z');
        });
    });
};
