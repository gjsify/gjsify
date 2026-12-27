import { describe, it, expect } from '@gjsify/unit';
import { Buffer } from 'node:buffer';
import { Duplex } from 'node:stream';
import { FrameParser, OP_PING, OP_PONG, encodeFrame } from './frames.js';
import { WsConnection } from './websocket.js';

const tick = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));

/** A socket whose other end takes bytes only when the test says so. */
export class StuckSocket extends Duplex {
    readonly #waiting: Array<() => void> = [];
    readonly written: Buffer[] = [];
    isStuck = false;

    override _read(): void {}

    override _write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void): void {
        this.written.push(chunk);
        if (this.isStuck) this.#waiting.push(callback);
        else callback();
    }

    release(): void {
        this.isStuck = false;
        this.#waiting.shift()?.();
    }

    /** What was sent after the handshake, as opcode and text. */
    get frames(): string[] {
        const wire = Buffer.concat(this.written);
        const messages = new FrameParser(false).push(wire.subarray(wire.indexOf('\r\n\r\n') + 4));
        return messages.map(({ opcode, payload }) => `${opcode} ${payload.toString()}`);
    }
}

export async function accepted(): Promise<{ socket: StuckSocket; ws: WsConnection }> {
    const socket = new StuckSocket();
    const accepting = WsConnection.accept(socket, '/');
    socket.push(
        Buffer.from(
            'GET / HTTP/1.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n' +
                'Sec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n',
        ),
    );
    const ws = await accepting;
    await tick();
    return { socket, ws };
}

export default async () => {
    await describe('WsConnection to a peer that does not read', async () => {
        await it('keeps one pong waiting, and then answers the latest ping', async () => {
            const { socket } = await accepted();
            socket.isStuck = true;
            for (let i = 0; i < 500; i++) socket.push(encodeFrame(OP_PING, Buffer.from(`ping ${i}`), true));
            await tick(50);
            // One pong of 8 bytes; 500 of them would be 5 kB.
            expect(socket.writableLength).toBe(8);
            socket.release();
            await tick();
            expect(socket.frames).toStrictEqual([`${OP_PONG} ping 0`, `${OP_PONG} ping 499`]);
            socket.push(encodeFrame(OP_PING, Buffer.from('later'), true));
            await tick();
            expect(socket.frames.length).toBe(3);
            socket.destroy();
        });

        await it('sends no second ping while the first has not left', async () => {
            const { socket, ws } = await accepted();
            socket.isStuck = true;
            for (let i = 0; i < 5; i++) ws.ping();
            socket.release();
            await tick();
            ws.ping();
            await tick();
            expect(socket.frames).toStrictEqual([`${OP_PING} `, `${OP_PING} `]);
            socket.destroy();
        });
    });
};
