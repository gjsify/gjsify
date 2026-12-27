// The C names a port's members and methods answer by beside their own.
import { describe, expect, it } from '@gjsify/unit';

import { deriveMethodVerbs, derivePropertyVerbs } from './property-verbs.js';

/** A list as a port writes it. */
function listClass() {
    class List {
        selected: unknown = null;
        disconnectedCallback(): void {}
        selectRow(row: unknown, extend = false): string {
            this.selected = row;
            return extend ? 'extended' : 'alone';
        }
        get showContent(): boolean {
            return true;
        }
        unselectAll(): string {
            return 'port';
        }
        unselect_all(): string {
            return 'own';
        }
        _selectAll(): void {}
        remove(): void {}
    }
    return List;
}
type Verbs = Record<string, (...args: unknown[]) => unknown>;

export default async () => {
    await describe('the method verbs of a widget class', async () => {
        await it('answer a method by its C name, with its arguments and its result', () => {
            const List = listClass();
            deriveMethodVerbs(List.prototype);
            const list = new List();
            expect((list as unknown as Verbs).select_row!('a', true)).toBe('extended');
            expect(list.selected).toBe('a');
        });

        await it('ask a subclass that overrides the method', () => {
            const List = listClass();
            deriveMethodVerbs(List.prototype);
            class Own extends List {
                override selectRow(): string {
                    return 'overridden';
                }
            }
            expect((new Own() as unknown as Verbs).select_row!('a')).toBe('overridden');
        });

        await it('keep a verb the class wrote itself, and invent none for what is no GTK method', () => {
            const List = listClass();
            deriveMethodVerbs(List.prototype);
            expect((new List() as unknown as Verbs).unselect_all!()).toBe('own');
            const verbs = Object.getOwnPropertyNames(List.prototype).filter((name) => name.includes('_'));
            expect(verbs.sort()).toStrictEqual(['_selectAll', 'select_row', 'unselect_all']);
        });

        await it('leave the accessors to the property verbs', () => {
            const List = listClass();
            deriveMethodVerbs(List.prototype);
            derivePropertyVerbs(List.prototype);
            const list = new List() as unknown as Verbs;
            expect(list.get_show_content!()).toBe(true);
            expect('show_content' in list).toBe(false);
        });
    });
};
