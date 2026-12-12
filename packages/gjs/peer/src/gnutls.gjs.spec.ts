import { describe, it, expect, on } from '@gjsify/unit';
import { generateIdentity } from './index.js';

interface GioTlsModule {
    TlsCertificate: {
        new_from_pem(pem: string, length: number): { get_issuer(): unknown; get_subject_name(): string | null };
    };
}

export default async () => {
    await on('Gjs', async () => {
        await describe('identity certificate in GnuTLS', async () => {
            await it('Gio.TlsCertificate.new_from_pem accepts the certificate and key', async () => {
                const Gio = (await import('gi://Gio?version=2.0' as string)).default as unknown as GioTlsModule;
                const id = generateIdentity();
                const cert = Gio.TlsCertificate.new_from_pem(id.certificate + id.privateKey, -1);
                expect(cert.get_subject_name()).toContain(id.deviceId);
            });
        });
    });
};
