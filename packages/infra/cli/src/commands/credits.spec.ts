// SPDX-License-Identifier: MIT
// The flags of `gjsify credits`, through yargs. `../credits.spec.ts` covers what the
// command computes; every row there passed while the command refused every call.

import { describe, expect, it } from '@gjsify/unit';
import yargs from 'yargs';
import { creditsCommand } from './credits.js';

/** What the command line gives the handler, or the complaint of yargs. */
async function parse(...argv: string[]): Promise<{ check?: boolean; stdout?: boolean; refused?: string }> {
    let refused: string | undefined;
    let given: { check?: boolean; stdout?: boolean } = {};
    await yargs(['credits', ...argv])
        .command({
            ...creditsCommand,
            handler: (args: { check?: boolean; stdout?: boolean }) => {
                given = { check: args.check, stdout: args.stdout };
            },
        })
        .strict()
        .locale('en')
        .exitProcess(false)
        .fail((message) => {
            refused ??= message;
        })
        .parseAsync();
    return refused === undefined ? given : { refused };
}

export default async () => {
    await describe('the flags of gjsify credits', async () => {
        await it('runs without flags', async () => {
            const { refused, check, stdout } = await parse();
            expect(refused).toBeUndefined();
            expect(check === true || stdout === true).toBe(false);
        });

        await it('takes --check and --stdout, each alone', async () => {
            expect((await parse('--check')).check).toBe(true);
            expect((await parse('--stdout')).stdout).toBe(true);
        });

        await it('refuses both together', async () => {
            expect((await parse('--check', '--stdout')).refused).toBe(
                'Arguments check and stdout are mutually exclusive',
            );
        });
    });
};
