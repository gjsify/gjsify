// `GObject.registerClass` over a widget that declares properties and signals of its own
// (`Adw.ActionRow`, `Gtk.ToggleButton`). The registered class answers `connect` from the core, which
// knows only what was registered with it: the rest has to reach the widget's own GObject. One body
// for both engines: the trees entry runs it on the pure-JS one, `test.node-gi.mts` on real GObject.

import { describe, expect, it } from '@gjsify/unit';

import * as Adw from './namespace/adw.js';
import * as GObject from './namespace/gobject.js';
import * as Gtk from './namespace/gtk.js';

/** Classes registered over widgets that declare properties and signals of their own. */
export const registeredOverDeclared = async (engine: string, prefix: string) => {
    await describe(`a class registered over a widget with declared properties (${engine})`, async () => {
        await it('builds over a row whose constructor listens to its own properties', () => {
            class Row extends Adw.ActionRow {}
            GObject.registerClass({ GTypeName: `${prefix}Row` }, Row);
            const row = new Row({ title: 'Rent' } as never);
            const seen: string[] = [];
            const id = row.connect('notify::title', (self) => seen.push((self as Row).title));
            row.title = 'Power';
            row.disconnect(id);
            row.title = 'Water';
            expect(seen.join()).toBe('Power');
            expect(() => row.disconnect(id)).toThrow();
        });

        await it('hears and emits the signals of the widget below', () => {
            class Toggle extends Gtk.ToggleButton {}
            GObject.registerClass({ GTypeName: `${prefix}Toggle` }, Toggle);
            const toggle = new Toggle();
            const seen: string[] = [];
            toggle.connect('toggled', () => seen.push('toggled'));
            toggle.connect('clicked', () => seen.push('clicked'));
            toggle.connect('notify::active', () => seen.push('notify::active'));
            toggle.active = true;
            toggle.emit('clicked');
            // A click toggles the button back before its own handlers hear of it.
            expect(seen.join()).toBe('toggled,notify::active,toggled,notify::active,clicked');
        });

        await it('keeps its own property beside the inherited ones', () => {
            class Named extends Adw.ActionRow {
                declare amount: string;
            }
            GObject.registerClass(
                {
                    GTypeName: `${prefix}Named`,
                    Properties: {
                        amount: GObject.ParamSpec.string('amount', '', '', GObject.ParamFlags.READWRITE, ''),
                    },
                },
                Named,
            );
            const row = new Named({ title: 'Rent', amount: '12' } as never);
            const seen: string[] = [];
            row.connect('notify::amount', () => seen.push(`amount ${row.amount}`));
            row.connect('notify::subtitle', () => seen.push(`subtitle ${row.subtitle}`));
            row.amount = '13';
            row.subtitle = 'monthly';
            expect(seen.join()).toBe('amount 13,subtitle monthly');
            expect(row.title).toBe('Rent');
        });
    });
};

export const RegisteredOverDeclaredTest = async () => registeredOverDeclared('pure JS', 'GoNsPure');
