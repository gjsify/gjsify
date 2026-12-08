// `gjsify debug --ssh` flags → the env the bridge reads.

import { describe, expect, it } from '@gjsify/unit';
import { sshEnv } from './debug.js';

export default async () => {
    await describe('sshEnv', async () => {
        await it('is empty without --ssh', async () => {
            expect(sshEnv({})).toStrictEqual({});
        });

        await it('maps host, repeated options and remote address', async () => {
            expect(
                sshEnv({ ssh: 'phone', sshOption: ['Port=2222', 'User=x'], remoteAddress: 'unix:path=/a' }),
            ).toStrictEqual({
                GJSIFY_DEVTOOLS_SSH: 'phone',
                GJSIFY_DEVTOOLS_SSH_OPTIONS: 'Port=2222\nUser=x',
                GJSIFY_DEVTOOLS_SSH_REMOTE_ADDRESS: 'unix:path=/a',
            });
        });
    });
};
