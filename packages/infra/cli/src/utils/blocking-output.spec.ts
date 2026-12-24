// SPDX-License-Identifier: MIT
// That the entry calls this, and that a slow reader then gets every line, is
// `tests/e2e/foreach-command`.

import { describe, expect, it } from '@gjsify/unit';
import { blockPipedOutput } from './blocking-output.js';

function fakeStream(isTTY: boolean) {
    const calls: boolean[] = [];
    return { calls, isTTY, _handle: { setBlocking: (blocking: boolean) => calls.push(blocking) } };
}

export default async () => {
    await describe('blockPipedOutput', async () => {
        await it('switches pipes and leaves terminals alone', async () => {
            const pipe = fakeStream(false);
            const tty = fakeStream(true);
            blockPipedOutput([pipe, tty]);
            expect(pipe.calls).toStrictEqual([true]);
            expect(tty.calls).toStrictEqual([]);
        });

        await it('accepts a stream without a handle, as a file or GJS has it', async () => {
            blockPipedOutput([{}, { _handle: null }, { _handle: {} }]);
        });
    });
};
