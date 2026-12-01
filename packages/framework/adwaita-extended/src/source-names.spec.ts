import { describe, expect, it } from '@gjsify/unit';
import { duplicateNameIds } from './source-names.js';

export default async () => {
    await describe('duplicateNameIds', async () => {
        await it('answers nothing for an empty or unique list', async () => {
            expect(duplicateNameIds([]).size).toBe(0);
            const unique = duplicateNameIds([
                { id: 'a', name: 'Work' },
                { id: 'b', name: 'Home' },
            ]);
            expect(unique.size).toBe(0);
        });

        await it('flags every id of a shared name, keeping unique ones bare', async () => {
            const ids = duplicateNameIds([
                { id: 'a', name: 'Work' },
                { id: 'b', name: 'Home' },
                { id: 'c', name: 'Work' },
            ]);
            expect(ids.size).toBe(2);
            expect(ids.has('a')).toBe(true);
            expect(ids.has('c')).toBe(true);
            expect(ids.has('b')).toBe(false);
        });

        await it('ignores case and surrounding blanks', async () => {
            const ids = duplicateNameIds([
                { id: 'a', name: ' Mail ' },
                { id: 'b', name: 'mail' },
                { id: 'c', name: 'MAIL' },
                { id: 'd', name: 'Kalender' },
            ]);
            expect(ids.size).toBe(3);
            expect(ids.has('a')).toBe(true);
            expect(ids.has('b')).toBe(true);
            expect(ids.has('c')).toBe(true);
            expect(ids.has('d')).toBe(false);
        });

        await it('flags every copy of a name seen more than twice', async () => {
            const ids = duplicateNameIds([
                { id: '1', name: 'Team' },
                { id: '2', name: 'Team' },
                { id: '3', name: 'Team' },
            ]);
            expect(ids.size).toBe(3);
        });

        await it('treats blank names as one name', async () => {
            const ids = duplicateNameIds([
                { id: 'a', name: '' },
                { id: 'b', name: '   ' },
                { id: 'c', name: 'Calendar' },
            ]);
            expect(ids.size).toBe(2);
            expect(ids.has('a')).toBe(true);
            expect(ids.has('b')).toBe(true);
            expect(ids.has('c')).toBe(false);
        });
    });
};
