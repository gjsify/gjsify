// @gjsify/devtools-mcp — ssh relay command construction. Pure logic: Node and GJS alike.

import { describe, expect, it } from '@gjsify/unit';
import {
    assertSafeHost,
    buildDiscoveryArgv,
    buildRelayArgv,
    remoteAddressFileCommand,
    remoteRelayCommand,
    remoteSocketPath,
    shellQuote,
    unixPathOfAddress,
} from './ssh-relay.js';
import { sshTargetFromEnv } from './ssh-transport.js';

export default async () => {
    await describe('ssh relay', async () => {
        await it('quotes single quotes for a POSIX shell', async () => {
            expect(shellQuote("a'b")).toBe("'a'\\''b'");
        });

        await it('extracts the socket path of a unix:path address', async () => {
            expect(unixPathOfAddress('unix:path=/run/user/1000/app-dt.sock')).toBe('/run/user/1000/app-dt.sock');
            expect(unixPathOfAddress('unix:guid=ab,path=/tmp/x%20y')).toBe('/tmp/x y');
            expect(unixPathOfAddress('nonce-tcp:host=127.0.0.1,port=1')).toBe(null);
        });

        await it('refuses a non-unix address for the relay, naming the way forward', async () => {
            expect(remoteSocketPath('unix:path=/tmp/a.sock')).toBe('/tmp/a.sock');
            let message = '';
            try {
                remoteSocketPath('nonce-tcp:host=127.0.0.1,port=1');
            } catch (error) {
                message = String(error);
            }
            expect(message.includes('--remote-address')).toBe(true);
        });

        await it('rejects hosts ssh would read as an option', async () => {
            let threw = false;
            try {
                assertSafeHost('-oProxyCommand=evil');
            } catch {
                threw = true;
            }
            expect(threw).toBe(true);
        });

        await it('builds the relay argv: no tty, batch mode, host after --', async () => {
            const argv = buildRelayArgv({ host: 'phone', options: ['Port=2222'] }, '/run/user/1000/a.sock');
            expect(argv.slice(0, 2)).toStrictEqual(['ssh', '-T']);
            expect(argv.includes('BatchMode=yes')).toBe(true);
            expect(
                argv.slice(argv.indexOf('-o', argv.indexOf('Port=2222') - 1), argv.indexOf('--')).includes('Port=2222'),
            ).toBe(true);
            const dash = argv.indexOf('--');
            expect(argv[dash + 1]).toBe('phone');
            expect(argv[dash + 2]).toBe(remoteRelayCommand('/run/user/1000/a.sock'));
        });

        await it('the remote relay prefers systemd-stdio-bridge, then socat, then nc -U', async () => {
            const cmd = remoteRelayCommand("/tmp/it's.sock");
            expect(cmd.indexOf('systemd-stdio-bridge')).toBeLessThan(cmd.indexOf('socat'));
            expect(cmd.indexOf('socat')).toBeLessThan(cmd.indexOf('nc -U'));
            expect(cmd.includes("p='/tmp/it'\\''s.sock'")).toBe(true);
        });

        await it('discovery reads the published address file of the instance', async () => {
            expect(
                remoteAddressFileCommand('org.example.App').includes('gjsify-devtools/org.example.App.address'),
            ).toBe(true);
            expect(remoteAddressFileCommand('org.example.App', 'host').includes('org.example.App.host.address')).toBe(
                true,
            );
            const argv = buildDiscoveryArgv({ host: 'u@h', binary: '/fake/ssh' }, 'org.example.App');
            expect(argv[0]).toBe('/fake/ssh');
            expect(argv[argv.indexOf('--') + 1]).toBe('u@h');
        });

        await it('reads the target from the env gjsify debug sets', async () => {
            const env: Record<string, string> = {
                GJSIFY_DEVTOOLS_SSH: 'phone',
                GJSIFY_DEVTOOLS_SSH_OPTIONS: 'Port=2222\nUser=x',
                GJSIFY_DEVTOOLS_SSH_REMOTE_ADDRESS: 'unix:path=/tmp/a.sock',
            };
            expect(sshTargetFromEnv((n) => env[n])).toStrictEqual({
                host: 'phone',
                options: ['Port=2222', 'User=x'],
                remoteAddress: 'unix:path=/tmp/a.sock',
            });
            expect(sshTargetFromEnv(() => undefined)).toBe(null);
        });
    });
};
