import { describe, expect, it } from '@gjsify/unit';

import { POLISH_MO, POLISH_MO_BIG_ENDIAN } from './conformance/mo-catalogue.js';
import { parsePluralRule, readMoCatalogue } from './mo-catalogue.js';

const forms = (rule: string, counts: readonly number[]): number[] => counts.map(parsePluralRule(rule));

export default async () => {
    await describe('readMoCatalogue', async () => {
        for (const [order, mo] of [
            ['little', POLISH_MO],
            ['big', POLISH_MO_BIG_ENDIAN],
        ] as const) {
            await it(`reads what msgfmt wrote, ${order} endian`, () => {
                const catalogue = readMoCatalogue(mo);
                expect(catalogue.text('Open')).toBe('Otwórz');
                expect(catalogue.text('Open', 'state')).toBe('Otwarte');
                expect([1, 3, 5, 12, 22].map((n) => catalogue.plural('{n} file', n))).toStrictEqual([
                    '{n} plik',
                    '{n} pliki',
                    '{n} plików',
                    '{n} plików',
                    '{n} pliki',
                ]);
            });
        }

        await it('has no answer for what is not in it, the header included', () => {
            const catalogue = readMoCatalogue(POLISH_MO);
            expect(catalogue.text('Close')).toBe(undefined);
            expect(catalogue.text('Open', 'noun')).toBe(undefined);
            expect(catalogue.text('')).toBe(undefined);
            expect(catalogue.plural('Close', 2)).toBe(undefined);
        });

        await it('reads a view into a larger buffer', () => {
            const padded = new Uint8Array(POLISH_MO.length + 5);
            padded.set(POLISH_MO, 5);
            expect(readMoCatalogue(padded.subarray(5)).text('Open')).toBe('Otwórz');
        });

        await it('refuses a file that is no catalogue', () => {
            expect(() => readMoCatalogue(new TextEncoder().encode('<!doctype html><title>404</title>'))).toThrow(
                'no compiled gettext catalogue',
            );
            expect(() => readMoCatalogue(new Uint8Array())).toThrow('no compiled gettext catalogue');
        });
    });

    await describe('parsePluralRule', async () => {
        // One of each family in gettext's own table (gettext-tools/src/plural-table.c).
        await it('knows the rules catalogues have', () => {
            expect(forms('0', [0, 1, 7])).toStrictEqual([0, 0, 0]);
            expect(forms('(n != 1)', [0, 1, 2])).toStrictEqual([1, 0, 1]);
            expect(forms('n>1', [0, 1, 2])).toStrictEqual([0, 0, 1]);
            expect(forms('n==1 ? 0 : n==2 ? 1 : 2', [1, 2, 3])).toStrictEqual([0, 1, 2]);
            expect(
                forms(
                    '(n%10==1 && n%100!=11 ? 0 : n%10>=2 && n%10<=4 && (n%100<10 || n%100>=20) ? 1 : 2)',
                    [1, 11, 21, 3, 13, 5],
                ),
            ).toStrictEqual([0, 2, 0, 1, 2, 2]);
        });

        await it('binds as C does', () => {
            expect(forms('!n + 2 * 3 - 1', [0, 4])).toStrictEqual([6, 5]);
            expect(forms('7 - 2 - 1', [0])).toStrictEqual([4]);
            expect(forms('n / 2 * 2', [5])).toStrictEqual([4]);
        });

        await it('refuses what is no plural rule', () => {
            for (const rule of ['', 'n ?', 'n + ', '(n', 'n n', 'alert(1)', 'n; n']) {
                expect(() => parsePluralRule(rule)).toThrow('plural rule');
            }
        });
    });
};
