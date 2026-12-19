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
import type GLib from '@girs/glib-2.0';

import { endpointAddress, NativeUsbTransport } from './backend.js';
import type { GjsifyUsbApi } from './backend.js';

/** One call the fake namespace received. */
interface RecordedCall {
    readonly name: string;
    readonly args: readonly unknown[];
}

/**
 * A `GBytes`, as the typelib hands it over.
 *
 * The real one is a GLib boxed type; the fake carries only what
 * `bytesToDataView` uses — `toArray()` — because that is the accessor the
 * backend calls. The type is the generated `GLib.Bytes`, so a change in the
 * typelib's shape breaks here rather than at run time.
 */
function fakeBytes(data: Uint8Array): GLib.Bytes {
    return { toArray: () => data } as unknown as GLib.Bytes;
}

/**
 * The shape the typelib exposes, recorded.
 *
 * The fake implements the GENERATED `GjsifyUsbApi`, so its signatures — and
 * above all its TUPLE return types — are checked against the GIR by the
 * compiler. A mock that returned `{ bytes, transferred }` where the GIR says
 * `[GLib.Bytes | null, number]` would not compile, which is the point: the
 * mock cannot drift away from the real marshalling.
 */
class FakeNamespace implements GjsifyUsbApi {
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
    claim_interface(fd: number, interfaceNumber: number): number {
        this.#record('claim_interface', fd, interfaceNumber);
        return 0;
    }
    release_interface(fd: number, interfaceNumber: number): number {
        this.#record('release_interface', fd, interfaceNumber);
        return 0;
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
    ): [GLib.Bytes | null, number] {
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
        // A transfer that reads nothing answers with no bytes; one that
        // reads something answers with them. The typelib's tuple carries
        // the bytes FIRST and the transferred count second.
        const bytes = inLength > 0 ? fakeBytes(this.bulkBytes) : null;
        return [bytes, outData?.length ?? 0];
    }
    bulk(
        fd: number,
        endpoint: number,
        outData: Uint8Array | null,
        inLength: number,
        timeoutMs: number,
    ): [GLib.Bytes | null, number] {
        this.#record('bulk', fd, endpoint, outData, inLength, timeoutMs);
        const bytes = inLength > 0 ? fakeBytes(this.bulkBytes) : null;
        return [bytes, outData?.length ?? 0];
    }
    control_abort(
        fd: number,
        requestType: number,
        request: number,
        value: number,
        index: number,
        inLength: number,
    ): [number, number, number] {
        this.#record('control_abort', fd, requestType, request, value, index, inLength);
        return [0, 0, inLength];
    }
    control_submit(
        fd: number,
        requestType: number,
        request: number,
        value: number,
        index: number,
        outData: Uint8Array | null,
        fill: number,
        waitMs: number,
        deadlineMs: number,
    ): [number, number, boolean] {
        this.#record(
            'control_submit',
            fd,
            requestType,
            request,
            value,
            index,
            outData,
            fill,
            waitMs,
            deadlineMs,
        );
        return [0, 0, false];
    }
    reset(fd: number): number {
        this.#record('reset', fd);
        return 0;
    }
    clear_halt(fd: number, endpoint: number): number {
        this.#record('clear_halt', fd, endpoint);
        return 0;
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

        await it('sends the bmRequestType byte to a submitted control transfer', async () => {
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            // The transport seam carries the ALREADY NORMALISED byte: the
            // layer above assembled it from the spec's request type and
            // recipient.
            transport.controlTransferOutSubmit({
                requestType: 0x21,
                request: 1,
                value: 0,
                index: 0,
                length: 0x800,
                timeout: 100,
                data: new DataView(new ArrayBuffer(0x800)),
                fill: 0x41,
                wait: 10,
                deadline: 1000,
            });

            const calls = callsTo(namespace, 'control_submit');
            expect(calls.length).toBe(1);
            expect(calls[0].args[1]).toBe(0x21);
            expect(calls[0].args[6]).toBe(0x41);
            expect(calls[0].args[7]).toBe(10);
            expect(calls[0].args[8]).toBe(1000);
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

    await describe('the native return values', async () => {
        // The bug this whole file's shape is about: GJS returns a TUPLE for
        // a function with a return value plus `(out)` parameters, not an
        // object with named properties. The hand-written namespace
        // interface claimed `{ bytes, transferred }`, so the backend read
        // `result.bytes` — `undefined` — and handed that to
        // `bytesToDataView`, which then called `get_data()` on it:
        //
        //   TypeError: can't access property "get_data", <value> is undefined
        //
        // The ioctl had already run; the failure was in the marshalling
        // afterwards. The fix is only real if the BYTES reach the caller.

        await it('reads the bytes out of the tuple a bulk transfer returns', async () => {
            const namespace = new FakeNamespace();
            namespace.bulkBytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            const result = transport.transfer({
                kind: 'in',
                endpoint: 1,
                length: 4,
                timeout: 100,
            });

            // The transfer comes back as a union of the read and the write
            // shape; a read carries the bytes.
            expect('data' in result).toBe(true);
            if (!('data' in result)) throw new Error('expected a read transfer');
            expect(result.data.byteLength).toBe(4);
            expect(Array.from(new Uint8Array(result.data.buffer))).toStrictEqual([
                0xde, 0xad, 0xbe, 0xef,
            ]);
        });

        await it('reads the bytes out of the tuple a control transfer returns', async () => {
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            // A control IN transfer answers with bytes: the fake hands back
            // the bulk bytes through the same tuple shape.
            const result = transport.controlTransferIn({
                requestType: 0x80,
                request: 0,
                value: 0,
                index: 0,
                length: 2,
                timeout: 100,
            });

            expect(result.data).toBeDefined();
            expect(result.data.byteLength).toBe(2);
        });

        await it('reads the transferred count out of the tuple an OUT transfer returns', async () => {
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            const result = transport.controlTransferOut({
                requestType: 0x40,
                request: 0,
                value: 0,
                index: 0,
                length: 4,
                data: new DataView(new Uint8Array([1, 2, 3, 4]).buffer),
                timeout: 100,
            });

            expect(result.bytesWritten).toBe(4);
        });

        await it('reads the status and the length out of the tuple an abort returns', async () => {
            const namespace = new FakeNamespace();
            const transport = new NativeUsbTransport(namespace, 1, 7);
            transport.open();

            const result = transport.controlTransferInAbort({
                requestType: 0x82,
                request: 0,
                value: 0,
                index: 0,
                length: 0x7000,
                timeout: 100,
            });

            // The tuple is [the C return value, the status, the actual
            // length] — three numbers, in that order.
            expect(result.status).toBe(0);
            expect(result.actualLength).toBe(0x7000);
        });
    });
};
