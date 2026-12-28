// The shortcut core against the shared vectors and a small widget tree: which key runs which
// shortcut, from gdkevents.c (`gdk_key_event_matches`) and gtkshortcutcontroller.c
// (`gtk_shortcut_controller_run_controllers`). No oracle can answer these, see the vectors' header.

import { describe, expect, it } from '@gjsify/unit';

import { driveShortcutVectors, SHORTCUT_VECTORS, type ShortcutsGtkLike } from './conformance/gtk-shortcuts.js';
import { GDK_KEYS, keyEventMatches, type KeyPress } from './gdk-keys.js';
import { insertActionGroup, SimpleAction, SimpleActionGroup } from './gio-actions.js';
import { Variant, VariantType } from './glib-variant.js';
import { widgetControllerMembers, type PlatformHost } from './gtk-platform.js';
import * as shortcuts from './gtk-shortcuts.js';

const { CallbackAction, NamedAction, Shortcut, ShortcutController, ShortcutTrigger, runShortcuts } = shortcuts;

const SHIFT = 1;
const CONTROL = 4;
const ALT = 8;

class FakeWidget {
    readonly clicked: (() => void)[] = [];
    runnable = true;
    readonly #activatable: boolean;

    constructor(activatable: boolean) {
        this.#activatable = activatable;
    }

    connect(_signal: string, handler: () => void): number {
        return this.clicked.push(handler);
    }

    insert_action_group(prefix: string, group: SimpleActionGroup): void {
        insertActionGroup(this, prefix, group);
    }

    activate(): boolean {
        if (this.#activatable) for (const handler of this.clicked) handler();
        return this.#activatable;
    }
}

const host: shortcuts.ShortcutHost = {
    parentOf: () => null,
    activate: (widget) => (widget as FakeWidget).activate(),
    mnemonicActivate: (widget, shared) => shared || (widget as FakeWidget).activate(),
    emitSignal(widget, signal) {
        if (signal !== 'clicked') return `no action signal '${signal}'`;
        (widget as FakeWidget).activate();
        return null;
    },
    isRunnable: (widget) => (widget as FakeWidget).runnable,
};

const platform = {
    listenShortcuts: () => () => undefined,
    listenKeys: () => () => undefined,
} as unknown as PlatformHost;
Object.assign(FakeWidget.prototype, widgetControllerMembers(platform));

const press = (key: string, state = 0, more: Partial<KeyPress> = {}): KeyPress => ({
    key,
    state,
    pressed: true,
    ...more,
});

/** A controller on a widget with one shortcut per trigger; `log` gets the trigger of each one that ran. */
function keyed(triggers: readonly string[], answers: (trigger: string) => boolean = () => true) {
    const widget = new FakeWidget(true);
    const controller = new ShortcutController();
    const log: string[] = [];
    for (const [index, text] of triggers.entries()) {
        controller.add_shortcut(
            Shortcut.new(
                ShortcutTrigger.parse_string(text),
                CallbackAction.new(() => {
                    log.push(`${index}:${text}`);
                    return answers(text);
                }),
            ),
        );
    }
    widgetControllerMembers(platform).add_controller.call(widget, controller);
    return { widget, controller, log };
}

export default async () => {
    const previous = shortcuts.registerShortcutHost(host);
    await driveShortcutVectors(
        {
            name: 'adwaita-core',
            isOracle: false,
            Gtk: shortcuts as unknown as ShortcutsGtkLike,
            Gio: { SimpleAction, SimpleActionGroup } as never,
            GLib: { Variant, VariantType } as never,
            button: () => new FakeWidget(true) as never,
            label: () => new FakeWidget(false),
        },
        { describe, it, expect },
        SHORTCUT_VECTORS,
    );

    await describe('adwaita-core: gdk_key_event_matches', async () => {
        const matches = (event: KeyPress, text: string) => {
            const trigger = ShortcutTrigger.parse_string(text) as shortcuts.KeyvalTrigger;
            return keyEventMatches(event, trigger.keyval, trigger.modifiers);
        };
        await it('needs exactly the modifiers of the trigger', () => {
            expect(matches(press('s', CONTROL), '<Control>s')).toBe(true);
            expect(matches(press('s', CONTROL | ALT), '<Control>s')).toBe(false);
            expect(matches(press('s'), '<Control>s')).toBe(false);
            expect(matches(press('S', CONTROL | SHIFT), '<Control><Shift>s')).toBe(true);
            expect(matches(press('S', CONTROL | SHIFT), '<Control>s')).toBe(false);
            expect(matches(press('F5', SHIFT), 'F5')).toBe(false);
            expect(matches(press('F5', SHIFT), '<Shift>F5')).toBe(true);
        });
        await it('takes Caps Lock as no Shift', () => {
            expect(matches(press('S', CONTROL), '<Control>s')).toBe(true);
        });
        await it('ignores a Shift that went into the character, with or without it in the trigger', () => {
            expect(matches(press('+', CONTROL | SHIFT), '<Control>plus')).toBe(true);
            expect(matches(press('+', CONTROL | SHIFT), '<Control><Shift>plus')).toBe(true);
            expect(matches(press('+', CONTROL), '<Control>plus')).toBe(true);
            // Nothing was consumed where nothing is held.
            expect(matches(press('3', CONTROL), '<Control><Shift>3')).toBe(false);
        });
        await it('reads Shift+Tab as ISO_Left_Tab', () => {
            expect(matches(press('Tab', SHIFT), '<Shift>Tab')).toBe(true);
            expect(matches(press('Tab', SHIFT), 'Tab')).toBe(false);
            expect(keyEventMatches(press('Tab', SHIFT), GDK_KEYS.KEY_ISO_Left_Tab, 0)).toBe(true);
        });
        await it('tells the keypad from the main keys', () => {
            expect(matches(press('Enter', 0, { numpad: true }), 'KP_Enter')).toBe(true);
            expect(matches(press('Enter', 0, { numpad: true }), 'Return')).toBe(false);
            expect(matches(press('+', CONTROL, { numpad: true }), '<Control>KP_Add')).toBe(true);
            expect(matches(press('Enter'), 'KP_Enter')).toBe(false);
        });
    });

    await describe('adwaita-core: gtk_shortcut_controller_run_controllers', async () => {
        await it('runs the first shortcut that says it ran, and answers whether one did', () => {
            const { controller, log } = keyed(['a', 'a', 'a|b'], (text) => text === 'a|b');
            expect(runShortcuts([controller], press('a'))).toBe(true);
            expect(log).toStrictEqual(['0:a', '1:a', '2:a|b']);
            expect(runShortcuts([controller], press('c'))).toBe(false);
            expect(runShortcuts([controller], press('b', 0, { pressed: false }))).toBe(false);
        });
        await it('leaves a widget alone that is insensitive or not mapped', () => {
            const { widget, controller, log } = keyed(['a']);
            widget.runnable = false;
            expect(runShortcuts([controller], press('a'))).toBe(false);
            expect(log).toStrictEqual([]);
        });
        await it('goes round the mnemonics of one key, and always starts accelerators at the first', () => {
            const { controller, log } = keyed(['_a', '_a', '<Alt>b', '<Alt>b']);
            for (let i = 0; i < 3; i++) runShortcuts([controller], press('a', ALT));
            expect(log).toStrictEqual(['0:_a', '1:_a', '0:_a']);
            log.length = 0;
            controller.mnemonic_modifiers = CONTROL;
            for (let i = 0; i < 2; i++) runShortcuts([controller], press('b', ALT));
            expect(log).toStrictEqual(['2:<Alt>b', '2:<Alt>b']);
        });
        await it('needs the mnemonic modifiers of the controller for a mnemonic', () => {
            const { controller, log } = keyed(['_a']);
            expect(runShortcuts([controller], press('a'))).toBe(false);
            controller.mnemonic_modifiers = 0;
            expect(runShortcuts([controller], press('a'))).toBe(true);
            expect(runShortcuts([controller], press('a', ALT))).toBe(false);
            expect(log.length).toBe(1);
        });
        await it('takes the controllers of a manager as one list with Alt mnemonics', () => {
            const first = keyed(['_a']);
            const second = keyed(['_a']);
            first.controller.mnemonic_modifiers = 0;
            const round = { lastActivated: -1 };
            const both = [first.controller, second.controller];
            for (let i = 0; i < 2; i++) expect(runShortcuts(both, press('a', ALT), round)).toBe(true);
            expect([first.log.length, second.log.length]).toStrictEqual([1, 1]);
        });
        await it('tells only the last candidate that it is alone', () => {
            const widget = new FakeWidget(true);
            const controller = new ShortcutController();
            const flags: number[] = [];
            class Probe extends shortcuts.NothingAction {
                override activate(given: number): boolean {
                    flags.push(given);
                    return false;
                }
            }
            for (let i = 0; i < 2; i++)
                controller.add_shortcut(Shortcut.new(ShortcutTrigger.parse_string('a'), new Probe()));
            widgetControllerMembers(platform).add_controller.call(widget, controller);
            runShortcuts([controller], press('a'));
            expect(flags).toStrictEqual([0, 1]);
        });
        await it('passes the arguments of the shortcut on', () => {
            const { widget, controller } = keyed([]);
            const seen: unknown[] = [];
            const action = new SimpleAction({ name: 'go', parameter_type: 's' });
            action.connect('activate', (_action, parameter) => seen.push((parameter as Variant).get_string()[0]));
            const group = new SimpleActionGroup();
            group.add_action(action);
            widget.insert_action_group('g', group);
            controller.add_shortcut(
                new Shortcut({
                    trigger: ShortcutTrigger.parse_string('a'),
                    action: NamedAction.new('g.go'),
                    arguments: new Variant('s', 'there'),
                }),
            );
            expect(runShortcuts([controller], press('a'))).toBe(true);
            expect(seen).toStrictEqual(['there']);
        });
        await it('writes labels in English', () => {
            const label = (text: string) => ShortcutTrigger.parse_string(text)!.to_label();
            expect(['<Shift><Control>F5', 'never', '_o', 'a|<Alt>b'].map(label)).toStrictEqual([
                'Shift+Ctrl+F5',
                '',
                'o',
                'A, Alt+B',
            ]);
        });
        await it('refuses by name where no host runs shortcuts, and a key name it does not know', () => {
            const { widget, controller } = keyed(['a']);
            shortcuts.registerShortcutHost(null);
            try {
                expect(() => shortcuts.ActivateAction.get().activate(0, widget)).toThrow();
                expect(() => runShortcuts([controller], press('a'))).toThrow();
            } finally {
                shortcuts.registerShortcutHost(host);
            }
            const members = widgetControllerMembers({ ...platform, listenShortcuts: undefined });
            expect(() => members.add_controller.call(widget, controller)).toThrow();
            expect(() => ShortcutTrigger.parse_string('<Control>AudioPlay')).toThrow();
        });
    });
    shortcuts.registerShortcutHost(previous);
};
