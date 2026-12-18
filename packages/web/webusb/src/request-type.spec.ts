// Coverage for the `bmRequestType` assembly.
//
// The spec does NOT take a `bmRequestType` byte. It takes a request type
// ("standard" | "class" | "vendor"), a recipient ("device" | "interface" |
// "endpoint" | "other") and a direction, and the byte is assembled from
// those three:
//
//     bit 7      direction   1 = device to host, 0 = host to device
//     bits 6..5  type        00 = standard, 01 = class, 10 = vendor
//     bits 4..0  recipient   00000 = device, 00001 = interface,
//                            00010 = endpoint, 10000 = other
//
// A WRONG byte is silent: the device simply does not answer, and the caller
// sees a timeout. So the mapping is checked here, byte by byte.

import { describe, expect, it } from '@gjsify/unit';

import { bmRequestType, normaliseSetup } from './request-type.js';

export default async () => {
    await describe('the bmRequestType byte', async () => {
        await it('sets the direction bit for a read', async () => {
            expect(bmRequestType('standard', 'device', 'in')).toBe(0x80);
            expect(bmRequestType('vendor', 'device', 'in')).toBe(0xc0);
        });

        await it('leaves the direction bit clear for a write', async () => {
            expect(bmRequestType('standard', 'device', 'out')).toBe(0x00);
            expect(bmRequestType('vendor', 'device', 'out')).toBe(0x40);
        });

        await it('puts the request type in bits 6 and 5', async () => {
            expect(bmRequestType('standard', 'device', 'in')).toBe(0x80);
            expect(bmRequestType('class', 'device', 'in')).toBe(0xa0);
            expect(bmRequestType('vendor', 'device', 'in')).toBe(0xc0);
        });

        await it('puts the recipient in the low five bits', async () => {
            expect(bmRequestType('standard', 'device', 'in')).toBe(0x80);
            expect(bmRequestType('standard', 'interface', 'in')).toBe(0x81);
            expect(bmRequestType('standard', 'endpoint', 'in')).toBe(0x82);
            expect(bmRequestType('standard', 'other', 'in')).toBe(0x90);
        });

        await it('assembles the Switch RCM GET_STATUS byte', async () => {
            // The RECIPIENT is the CALLER's choice, and the byte follows it:
            // the device recipient gives 0x80, the endpoint recipient 0x82.
            // The RCM's oversized copy lives in its ENDPOINT GET_STATUS
            // path, so the endpoint recipient is the one that reaches it.
            expect(bmRequestType('standard', 'device', 'in')).toBe(0x80);
            expect(bmRequestType('standard', 'endpoint', 'in')).toBe(0x82);
        });
    });

    await describe('the normalised setup', async () => {
        await it('carries the request, the value and the index through', async () => {
            const setup = normaliseSetup(
                { requestType: 'vendor', recipient: 'interface', request: 0x01, value: 0x13, index: 0x01 },
                'out',
                0,
            );
            expect(setup.requestType).toBe(0x41);
            expect(setup.request).toBe(0x01);
            expect(setup.value).toBe(0x13);
            expect(setup.index).toBe(0x01);
        });

        await it('defaults the index to zero', async () => {
            const setup = normaliseSetup(
                { requestType: 'standard', recipient: 'device', request: 0, value: 0 },
                'in',
                4,
            );
            expect(setup.index).toBe(0);
        });

        await it('takes the length from the caller, not from the setup', async () => {
            const setup = normaliseSetup(
                { requestType: 'standard', recipient: 'device', request: 0, value: 0 },
                'in',
                0x7000,
            );
            expect(setup.length).toBe(0x7000);
        });

        await it('rejects a length that is not a non-negative integer', async () => {
            expect(() =>
                normaliseSetup(
                    { requestType: 'standard', recipient: 'device', request: 0, value: 0 },
                    'in',
                    -1,
                ),
            ).toThrow();
        });
    });
};
