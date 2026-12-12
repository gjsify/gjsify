import { describe, it, expect } from '@gjsify/unit';
import { once } from 'node:events';
import { connect, createServer } from 'node:tls';
import type { AddressInfo } from 'node:net';
import { generateIdentity, normalizeFingerprint } from './index.js';

export default async () => {
    await describe('identity certificate over TLS', async () => {
        await it('completes a mutual-TLS handshake and both sides see the pinned fingerprint', async () => {
            const server = generateIdentity();
            const client = generateIdentity();

            let seenByServer = '';
            const tlsServer = createServer(
                { key: server.privateKey, cert: server.certificate, requestCert: true, rejectUnauthorized: false },
                (socket) => {
                    seenByServer = normalizeFingerprint(socket.getPeerCertificate().fingerprint256);
                    socket.end('hello');
                },
            );
            tlsServer.listen(0, '127.0.0.1');
            await once(tlsServer, 'listening');
            const { port } = tlsServer.address() as AddressInfo;

            const socket = connect({
                host: '127.0.0.1',
                port,
                key: client.privateKey,
                cert: client.certificate,
                rejectUnauthorized: false,
            });
            await once(socket, 'secureConnect');
            const seenByClient = normalizeFingerprint(socket.getPeerCertificate().fingerprint256);
            let received = '';
            socket.on('data', (chunk: Uint8Array) => (received += new TextDecoder().decode(chunk)));
            await once(socket, 'end');
            socket.destroy();
            tlsServer.close();

            expect(seenByClient).toBe(server.fingerprint);
            expect(seenByServer).toBe(client.fingerprint);
            expect(received).toBe('hello');
        });
    });
};
