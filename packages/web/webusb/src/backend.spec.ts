// Coverage for the Linux backend — the layer that MOCKS THE NATIVE NAMESPACE.
//
// WHY THIS FILE EXISTS. The three bugs this file covers were all found with
// a REAL device, and none of them was caught by the tests that were there:
// the fixtures stopped at the transport seam, so the layer that assembles
// the native call's ARGUMENTS was never exercised.
//
// That layer is `NativeUsbTransport`. It turns the spec's calls into the
// typelib's calls, and it is where the endpoint address, the outgoing
// payload and the `bmRequestType` byte are decided. A fake namespace —
// the same shape the typelib exposes — records what it was asked for, so
// the ARGUMENTS can be asserted.
//
// The fake is not a stub that answers "fine": it records every call, so a
// test can say what the native library WOULD have seen.

import { describe, expect, it } from '@gjsify/unit';

import { endpointAddress, NativeUsbTransport } from './backend.js';

/** One call the fake namespace received. */
interface RecordedCall {
    readonly name: string;
    readonly args: readonly unknown[];
}

/** The shape the typelib exposes, recorded. */
class FakeNamespace {
    readonly calls: RecordedCall[] = [];

    /** The bytes the fake `bulk` hands back for a read. */
    bulkBytes = new Uint8Array([0xde, 0xad]);

    #record(name: string, ...args: unknown[]): void {
        this.calls.push({ name, args });
    }

    open(bus: number, address: number): number {
        this.#record('open', bus, address);
        return 7;
    }
    close(fd: number): number {
        this.#record('close', fd);
        return 0;
    }
    claim_interface(fd: number, interfaceNumber: number): void {
        this.#record('claim_interface', fd, interfaceNumber);
    }
    release_interface(fd: number, interfaceNumber: number): void {
        this.#record('release_interface', fd, interfaceNumber);
    }
    control(
        fd: number,
        requestType: number,
        request: number,
        value: number,
        index: number,
        outData: Uint8Array | null,
        inLength: number,
        timeoutMs: number,
    ): { bytes: { get_data(): Uint8Array; get_size(): number } | null; transferred: number } {
        this.#record(
            'control',
            fd,
            requestType,
            request,
            value,
            index,
            outData,
            inLength,
            timeoutMs,
        );
        return { bytes: null, transferred: outData?.length ?? 0 };
    }
    bulk(
        fd: number,
        endpoint: number,
        outData: Uint8Array | null,
        inLength: number,
        timeoutMs: number,
    ): { bytes: { get_data(): Uint8Array; get_size(): number } | null; transferred: number } {
        this.#record('bulk', fd, endpoint, outData, inLength, timeoutMs);
        const bytes =
            inLength > 0
                ? {
                      get_data: () => this.bulkBytes,
                      get_size: () => this.bulkBytes.length,
                  }
                : null;
        return { bytes, transferred: outData?.length ?? 0 };
    }
    control_abort(
        fd: number,
        requestType: number,
        request: number,
        value: number,
        index: number,
        inLength: number,
    ): { status: number; actualLength: number } {
        this.#record('control_abort', fd, requestType, request, value, index, inLength);
        return { status: 0, actualLength: inLength };
    }
    reset(fd: number): void {
        this.#record('reset', fd);
    }
    clear_halt(fd: number, endpoint: number): void {
        this.#record('clear_halt', fd, endpoint);
    }
}

/** The calls the fake received, by name. */
function callsTo(namespace: FakeNamespace, name: string): RecordedCall[] {
    return namespace.calls.filter((call) => call.name === name);
}

export default async () => {
    await describe('the endpoint address', async () => {
        await it('sets the direction bit for a read', async () => {
            expect(endpointAddress(1, 'in')).toBe(0x81);
        });

        await it('leaves the direction bit clear for a write', async () => {
            expect(endpointAddress(1, 'out')).toBe(0x01);
        });

        await it('keeps the endpoint number in the low four bits', async () => {
            expect(endpointAddress(2, 'in')).toBe(0x82);
            expect(endpointAddress(2, 'out')).toBe(0x02);
            expect(endpointAddress(0x0f, 'in')).toBe(0x8f);
        });

        await it('rejects an endpoint number that does not fit', async () => {
            expect(() => endpointAddress(0x10, 'in')).toThrow();
            expect(() => endpointAddress(-1, 'out')).toThrow();
        });
    });

    await describe('the Linux backend', async () => {
        await it('sends the endpoint ADDRESS, not the number, on a read', async () => {
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            transport.transfer({ kind: 'in', endpoint: 1, length: 16, timeout: 100 });

            const calls = callsTo(namespace, 'bulk');
            expect(calls.length).toBe(1);
            // The endpoint ADDRESS: 0x81 is endpoint 1, IN.
            expect(calls[0].args[1]).toBe(0x81);
            expect(calls[0].args[3]).toBe(16);
            expect(calls[0].args[4]).toBe(100);
        });

        await it('sends the endpoint ADDRESS, not the number, on a write', async () => {
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            transport.transfer({
                kind: 'out',
                endpoint: 1,
                data: new DataView(new Uint8Array([1, 2, 3]).buffer),
                timeout: 100,
            });

            const calls = callsTo(namespace, 'bulk');
            expect(calls.length).toBe(1);
            // The endpoint ADDRESS: 0x01 is endpoint 1, OUT.
            expect(calls[0].args[1]).toBe(0x01);
        });

        await it('sends the outgoing control payload to the device', async () => {
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            const payload = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
            transport.controlTransferOut({
                requestType: 0x40,
                request: 0,
                value: 0,
                index: 0,
                length: payload.length,
                data: new DataView(payload.buffer),
                timeout: 100,
            });

            const calls = callsTo(namespace, 'control');
            expect(calls.length).toBe(1);
            // The OUT stage carries the caller's bytes — NOT null.
            const outData = calls[0].args[5] as Uint8Array | null;
            expect(outData).not.toBeNull();
            expect(Array.from(outData ?? [])).toStrictEqual([0xde, 0xad, 0xbe, 0xef]);
            // A control OUT transfer reads nothing back.
            expect(calls[0].args[6]).toBe(0);
        });

        await it('sends no payload on a control read', async () => {
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            transport.controlTransferIn({
                requestType: 0x80,
                request: 0,
                value: 0,
                index: 0,
                length: 8,
                timeout: 100,
            });

            const calls = callsTo(namespace, 'control');
            expect(calls.length).toBe(1);
            expect(calls[0].args[5]).toBeNull();
            expect(calls[0].args[6]).toBe(8);
        });

        await it('sends the bmRequestType byte to an aborted control transfer', async () => {
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            transport.controlTransferInAbort({
                requestType: 0x82,
                request: 0,
                value: 0,
                index: 0,
                length: 0x7000,
                timeout: 100,
            });

            const calls = callsTo(namespace, 'control_abort');
            expect(calls.length).toBe(1);
            expect(calls[0].args[1]).toBe(0x82);
            expect(calls[0].args[5]).toBe(0x7000);
        });

        await it('CAN abandon a control transfer at all', async () => {
            // The native backend had the typelib's `control_abort` in its
            // namespace interface but no method that called it, so the
            // abort path was unreachable on a real device: the layer above
            // answered NotSupportedError no matter what the caller asked
            // for. The method has to EXIST, not merely be declared.
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            expect(typeof transport.controlTransferInAbort).toBe('function');
        });
    });
};
