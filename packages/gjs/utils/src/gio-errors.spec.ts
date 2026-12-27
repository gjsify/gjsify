import Gio from '@girs/gio-2.0';
import { describe, expect, it } from '@gjsify/unit';

import { createNodeError } from './gio-errors.js';

/** The `errno` behind each member, as `g_io_error_from_errno()` in GLib pairs them. */
const FROM_ERRNO = {
    NOT_FOUND: 'ENOENT',
    EXISTS: 'EEXIST',
    IS_DIRECTORY: 'EISDIR',
    NOT_DIRECTORY: 'ENOTDIR',
    NOT_EMPTY: 'ENOTEMPTY',
    FILENAME_TOO_LONG: 'ENAMETOOLONG',
    TOO_MANY_LINKS: 'ELOOP',
    NO_SPACE: 'ENOSPC',
    INVALID_ARGUMENT: 'EINVAL',
    PERMISSION_DENIED: 'EACCES',
    NOT_SUPPORTED: 'ENOTSUP',
    CANCELLED: 'ECANCELED',
    READ_ONLY: 'EROFS',
    TIMED_OUT: 'ETIMEDOUT',
    BUSY: 'EBUSY',
    WOULD_BLOCK: 'EAGAIN',
    TOO_MANY_OPEN_FILES: 'EMFILE',
    ADDRESS_IN_USE: 'EADDRINUSE',
    HOST_UNREACHABLE: 'EHOSTUNREACH',
    NETWORK_UNREACHABLE: 'ENETUNREACH',
    CONNECTION_REFUSED: 'ECONNREFUSED',
    CONNECTION_CLOSED: 'ECONNRESET',
    NOT_CONNECTED: 'ENOTCONN',
    MESSAGE_TOO_LARGE: 'EMSGSIZE',
    NO_SUCH_DEVICE: 'ENODEV',
} as const;

export default async () => {
    await describe('createNodeError', async () => {
        await it('gives a Gio error the code of the errno it was made from', async () => {
            const named = Object.keys(FROM_ERRNO).map((member) => {
                const code = Gio.IOErrorEnum[member as keyof typeof FROM_ERRNO];
                return [member, createNodeError({ code, message: member }, 'open').code];
            });
            expect(Object.fromEntries(named)).toStrictEqual(FROM_ERRNO);
        });

        await it('calls a member without a code in Node EIO', async () => {
            expect(createNodeError({ code: Gio.IOErrorEnum.WOULD_RECURSE }, 'cp').code).toBe('EIO');
        });
    });
};
