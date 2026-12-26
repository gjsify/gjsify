// `get_<p>()` / `set_<p>()` derived from a widget's properties (`widgets/property-verbs.ts`), over the
// port's real classes: this is on the TREES entry (`src/test.trees.mts`).

import { describe, expect, it } from '@gjsify/unit';

import * as Adw from './namespace/adw.js';
import * as Gtk from './namespace/gtk.js';
import * as GObject from './namespace/gobject.js';

/** A verb is no member of the class's type: the pair is derived when the first instance is built. */
type Verbs = Record<string, (...args: unknown[]) => unknown>;
const verbs = (widget: object) => widget as unknown as Verbs;

export const AdwPropertyVerbsNsTest = async () => {
    await describe('the C accessor pair of a property', async () => {
        await it('answers for a declared property, one of the class itself and one it inherits', () => {
            const row = new Adw.ComboRow({ title: 'Land' });
            verbs(row).set_title('Country');
            verbs(row).set_selected(0);
            verbs(row).set_sensitive(false);

            expect(row.title).toBe('Country');
            expect(verbs(row).get_title()).toBe('Country');
            expect(verbs(row).get_selected()).toBe(row.selected);
            expect(verbs(row).get_sensitive()).toBe(false);
        });

        await it('emits what a write to the member emits', () => {
            const row = new Adw.ActionRow();
            let seen = 0;
            row.connect('notify::subtitle', () => seen++);

            verbs(row).set_subtitle('x');
            verbs(row).set_subtitle('x');

            expect(seen).toBe(1);
        });

        await it('reads a margin as a number, also where the platform holds the length', () => {
            const box = new Gtk.Box();
            verbs(box).set_margin_top(12);
            verbs(box).set_margin_start(6);

            expect(verbs(box).get_margin_top()).toBe(12);
            expect(verbs(box).get_margin_start()).toBe(6);
        });

        await it('leaves a verb a class wrote itself alone, and a read-only property without a setter', () => {
            const written = Object.getOwnPropertyDescriptor(Gtk.Button.prototype, 'set_child')?.value;
            const button = new Gtk.Button({ label: 'OK' });

            expect(button.set_child).toBe(written);
            expect('get_prefix' in new Adw.ActionRow()).toBe(true);
            expect('set_prefix' in new Adw.ActionRow()).toBe(false);
        });

        await it('gives an application class the verbs of its parent and none for its own accessors', () => {
            class Card extends Adw.Bin {
                static {
                    GObject.registerClass({ GTypeName: 'VerbsCard' }, this);
                }
                get amount(): number {
                    return 1;
                }
            }
            const card = new Card();
            verbs(card).set_visible(false);

            expect(card.visible).toBe(false);
            expect('get_amount' in card).toBe(false);
        });
    });

    await describe('what every widget can do', async () => {
        await it('leaves its parent, and finds the window it is in', () => {
            const window = new Adw.ApplicationWindow();
            const box = new Gtk.Box();
            const label = new Gtk.Label();
            window.set_content(box);
            box.append(label);
            expect(label.get_root()).toBe(window);

            label.unparent();

            expect(box.get_first_child()).toBe(null);
            expect(label.get_root()).toBe(null);
            expect(() => label.unparent()).not.toThrow();
        });

        await it('takes both sizes at once', () => {
            const button = new Gtk.Button();
            button.set_size_request(48, 32);
            expect(button.get_size_request()).toStrictEqual([48, 32]);
            button.set_size_request(-1, -1);
            expect(button.get_size_request()).toStrictEqual([-1, -1]);
        });

        await it('activates an action by its name', () => {
            const window = new Adw.ApplicationWindow();
            const button = new Gtk.Button();
            window.set_content(button);
            const seen: unknown[] = [];
            window.add_action({
                name: 'sync',
                enabled: true,
                activate: (parameter: unknown) => seen.push(parameter),
            } as unknown as Parameters<typeof window.add_action>[0]);

            expect(button.activate_action('win.sync', null)).toBe(true);
            expect(button.activate_action('win.absent', null)).toBe(false);
            expect(seen.length).toBe(1);
        });
    });
};
