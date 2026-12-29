// `Gtk.ShortcutController`, `Gtk.Shortcut`, the triggers and the actions as observable behaviour. The
// SAME vectors run on real `gi://Gtk` (the ORACLE: a vector that fails there is wrong, never a port
// bug), on the core and on each port's `Gtk` door.
//
// WHICH KEY RUNS WHICH SHORTCUT IS NOT HERE: GJS cannot make a `Gdk.Event`, so no oracle could answer.
// `gtk-shortcuts.spec.ts` holds the core to gdkevents.c and gtkshortcutcontroller.c, and each port
// drives its own keyboard.

import type { ConstructHarness } from './constructs.js';

interface TriggerLike {
    readonly keyval?: number;
    readonly modifiers?: number;
    readonly first?: TriggerLike;
    readonly second?: TriggerLike;
    get_n_items?(): number;
    get_item?(position: number): TriggerLike | null;
    to_string(): string;
    compare(other: TriggerLike): number;
    equal(other: TriggerLike): boolean;
    hash(): number;
}

interface ActionLike {
    to_string(): string;
    activate(flags: number, widget: object, args: unknown): boolean;
}

interface ShortcutLike {
    trigger: TriggerLike | null;
    action: ActionLike | null;
    arguments: unknown;
    get_trigger(): TriggerLike;
    get_action(): ActionLike;
    set_trigger(trigger: TriggerLike | null): void;
    set_action(action: ActionLike | null): void;
    connect(signal: string, handler: () => void): number;
}

interface ControllerLike {
    name: string | null;
    scope: number;
    mnemonic_modifiers: number;
    propagation_phase: number;
    readonly n_items: number;
    readonly model: unknown;
    add_shortcut(shortcut: ShortcutLike): void;
    remove_shortcut(shortcut: ShortcutLike): void;
    get_item(position: number): ShortcutLike | null;
    get_n_items(): number;
    get_scope(): number;
    set_scope(scope: number): void;
    get_mnemonics_modifiers(): number;
    set_propagation_phase(phase: number): void;
    get_widget(): object | null;
    connect(signal: string, handler: (...args: number[]) => void): number;
}

type Constructor<T> = new (props?: Record<string, unknown>) => T;

/** The part of `Gtk` the vectors read. */
export interface ShortcutsGtkLike {
    readonly Shortcut: Constructor<ShortcutLike> & {
        new (trigger: TriggerLike | null, action: ActionLike | null): ShortcutLike;
    };
    readonly ShortcutController: Constructor<ControllerLike> & { new_for_model(model: object): ControllerLike };
    readonly ShortcutTrigger: Constructor<TriggerLike> & { parse_string(text: string): TriggerLike | null };
    readonly KeyvalTrigger: Constructor<TriggerLike> & { new (keyval: number, modifiers: number): TriggerLike };
    readonly MnemonicTrigger: Constructor<TriggerLike> & { new (keyval: number): TriggerLike };
    readonly AlternativeTrigger: Constructor<TriggerLike> & { new (a: TriggerLike, b: TriggerLike): TriggerLike };
    readonly NeverTrigger: { get(): TriggerLike };
    readonly ShortcutAction: Constructor<ActionLike> & { parse_string(text: string): ActionLike | null };
    readonly CallbackAction: { new (callback: (...args: unknown[]) => unknown): ActionLike };
    readonly NothingAction: { get(): ActionLike };
    readonly ActivateAction: { get(): ActionLike };
    readonly MnemonicAction: { get(): ActionLike };
    readonly SignalAction: { new (name: string): ActionLike & { get_signal_name(): string } };
    readonly NamedAction: Constructor<ActionLike & { action_name: string }> & {
        new (name: string): ActionLike & { action_name: string };
    };
    readonly ShortcutScope: Readonly<Record<'LOCAL' | 'MANAGED' | 'GLOBAL', number>>;
    readonly ShortcutActionFlags: { readonly EXCLUSIVE: number };
}

interface SimpleActionLike {
    enabled: boolean;
    connect(signal: 'activate', handler: () => void): number;
}

/** What a driver hands the vectors. */
export interface ShortcutSubject {
    readonly name: string;
    readonly isOracle: boolean;
    readonly Gtk: ShortcutsGtkLike;
    readonly Gio: {
        SimpleAction: new (props: { name: string; parameter_type?: unknown }) => SimpleActionLike;
        SimpleActionGroup: new () => { add_action(action: SimpleActionLike): void };
    };
    readonly GLib: {
        Variant: new (type: string, value: unknown) => { get_type_string(): string };
        VariantType: new (type: string) => object;
    };
    /** A new `Gtk.Button`. */
    button(): object & {
        connect(signal: 'clicked', handler: () => void): number;
        insert_action_group(prefix: string, group: object): void;
        add_controller(controller: ControllerLike): void;
        remove_controller(controller: ControllerLike): void;
    };
    /** A new `Gtk.Label`, which `gtk_widget_activate` does nothing with. */
    label(): object;
}

export const SHORTCUT_ROWS = ['trigger', 'compare', 'action', 'activate', 'shortcut', 'controller', 'enums'] as const;
export type ShortcutRow = (typeof SHORTCUT_ROWS)[number];

export interface ShortcutVector {
    readonly row: ShortcutRow;
    readonly rule: string;
    /** The GTK release that brought this behaviour; an older GTK answers otherwise. */
    readonly since?: readonly [major: number, minor: number];
    readonly observe: (subject: ShortcutSubject) => unknown;
    readonly shows: unknown;
}

function messageOf(fn: () => unknown): string {
    try {
        return `no error: ${String(fn())}`;
    } catch (error) {
        return (error as Error).message;
    }
}

const texts = (values: readonly ({ to_string(): string } | null)[]) =>
    values.map((value) => (value === null ? null : value.to_string()));

export const SHORTCUT_VECTORS: readonly ShortcutVector[] = [
    {
        row: 'trigger',
        rule: 'parse_string reads accelerators, mnemonics, never and alternatives, and prints them back',
        observe: ({ Gtk }) =>
            texts(
                [
                    '<Control>a',
                    '<Primary>q',
                    '<Ctrl><Shift>S',
                    '<Shift>question',
                    'plus',
                    'never',
                    '_o',
                    '_O',
                    '_ampersand',
                    '<Control>a|<Control>b',
                    'a|never|_x',
                    '<Shift>Tab',
                    'ISO_Left_Tab',
                    'F5',
                    'KP_Enter',
                    '',
                    '<Control>',
                ].map((text) => Gtk.ShortcutTrigger.parse_string(text)),
            ),
        shows: [
            '<Control>a',
            '<Control>q',
            '<Shift><Control>s',
            '<Shift>question',
            'plus',
            'never',
            '<Mnemonic>o',
            '<Mnemonic>o',
            '<Mnemonic>ampersand',
            '<Control>a|<Control>b',
            'a|never|<Mnemonic>x',
            '<Shift>Tab',
            'Tab',
            'F5',
            'KP_Enter',
            '',
            '<Control>',
        ],
    },
    {
        row: 'trigger',
        rule: 'parse_string answers null for what is no trigger, and refuses null',
        observe: ({ Gtk }) => [
            ...['|a', 'a|', 'a||b', '<Foo>a', ' a', '_', '__', '<Control>_', '_<Control>a'].map((text) =>
                Gtk.ShortcutTrigger.parse_string(text),
            ),
            messageOf(() => Gtk.ShortcutTrigger.parse_string(null as never)),
        ],
        shows: [null, null, null, null, null, null, null, null, null, 'Argument string may not be null'],
    },
    {
        row: 'trigger',
        rule: 'the classes construct with their properties; the base class is abstract',
        observe: ({ Gtk }) => {
            const upper = new Gtk.KeyvalTrigger({ keyval: 0x41, modifiers: 1 });
            const mnemonic = new Gtk.MnemonicTrigger({ keyval: 0x41 });
            const a = new Gtk.KeyvalTrigger({ keyval: 0x61, modifiers: 4 });
            const either = new Gtk.AlternativeTrigger({ first: a, second: mnemonic });
            return [
                upper.to_string(),
                upper.keyval,
                upper.modifiers,
                mnemonic.keyval,
                either.first === a,
                either.second === mnemonic,
                messageOf(() => new Gtk.ShortcutTrigger()),
            ];
        },
        shows: ['<Shift>a', 0x61, 1, 0x61, true, true, 'Cannot instantiate abstract type GtkShortcutTrigger'],
    },
    {
        row: 'trigger',
        rule: 'an alternative is a list model of its triggers',
        since: [4, 24],
        observe: ({ Gtk }) => {
            const a = new Gtk.KeyvalTrigger({ keyval: 0x61, modifiers: 4 });
            const mnemonic = new Gtk.MnemonicTrigger({ keyval: 0x41 });
            const either = new Gtk.AlternativeTrigger({ first: a, second: mnemonic });
            return [either.get_n_items!(), either.get_item!(1) === mnemonic, either.get_item!(5)];
        },
        shows: [2, true, null],
    },
    {
        row: 'compare',
        rule: 'triggers are ordered never, keyval, mnemonic, alternative; more modifiers come first',
        observe: ({ Gtk }) => {
            const parse = (text: string) => Gtk.ShortcutTrigger.parse_string(text)!;
            const sign = (a: string, b: string) => Math.sign(parse(a).compare(parse(b)));
            return [
                sign('never', 'a'),
                sign('a', '_a'),
                sign('_a', 'a|b'),
                sign('a|b', '_a'),
                sign('a', 'b'),
                sign('a', '<Control>b'),
                sign('a|c', 'a|b'),
                sign('<Control>a', '<Control>a'),
                parse('<Control>a').equal(parse('<Primary>a')),
                parse('a').equal(parse('_a')),
            ];
        },
        shows: [-1, -1, -1, 1, -1, 1, 1, 0, true, false],
    },
    {
        row: 'compare',
        rule: 'an alternative of more triggers comes first',
        since: [4, 24],
        observe: ({ Gtk }) => {
            const parse = (text: string) => Gtk.ShortcutTrigger.parse_string(text)!;
            return Math.sign(parse('a|b|c').compare(parse('a|b')));
        },
        shows: -1,
    },
    {
        row: 'compare',
        rule: 'hash answers the number GTK computes',
        observe: ({ Gtk }) =>
            ['never', '<Control>a', '_a', 'a|b'].map((text) => Gtk.ShortcutTrigger.parse_string(text)!.hash()),
        shows: [0, 73465857, 24834, 2353005603],
    },
    {
        row: 'action',
        rule: 'parse_string reads the named actions and the two calls, and prints them back',
        observe: ({ Gtk }) => [
            ...texts(
                [
                    'nothing',
                    'activate',
                    'mnemonic-activate',
                    'action(win.close)',
                    'signal(clicked)',
                    'action()',
                    'bogus',
                    'action(x',
                    '',
                ].map((text) => Gtk.ShortcutAction.parse_string(text)),
            ),
            messageOf(() => new Gtk.ShortcutAction()),
        ],
        shows: [
            'nothing',
            'activate',
            'mnemonic-activate',
            'action(win.close)',
            'signal(clicked)',
            'action()',
            null,
            null,
            null,
            'Cannot instantiate abstract type GtkShortcutAction',
        ],
    },
    {
        row: 'action',
        rule: 'the shared actions are one object each, and the others carry their name',
        observe: ({ Gtk }) => [
            Gtk.NothingAction.get() === Gtk.NothingAction.get(),
            Gtk.ActivateAction.get() === Gtk.ActivateAction.get(),
            Gtk.MnemonicAction.get() === Gtk.MnemonicAction.get(),
            Gtk.NeverTrigger.get() === Gtk.NeverTrigger.get(),
            new Gtk.NamedAction({ action_name: 'win.close' }).action_name,
        ],
        shows: [true, true, true, true, 'win.close'],
    },
    {
        row: 'activate',
        rule: 'a callback gets the widget and the arguments, and its answer becomes a boolean',
        observe: (subject) => {
            const { Gtk } = subject;
            const label = subject.label();
            const seen: unknown[] = [];
            const run = (answer: unknown) => {
                const action = (Gtk.CallbackAction as unknown as { new: (fn: unknown) => ActionLike }).new(
                    (...args: unknown[]) => {
                        seen.push([args.length, args[0] === label, args[1]]);
                        return answer;
                    },
                );
                return action.activate(0, label, null);
            };
            return [run(true), run(undefined), run(1), seen];
        },
        shows: [
            true,
            false,
            true,
            [
                [2, true, null],
                [2, true, null],
                [2, true, null],
            ],
        ],
    },
    {
        row: 'activate',
        rule: 'activate and mnemonic-activate reach a button and not a label; nothing does nothing',
        observe: (subject) => {
            const { Gtk } = subject;
            return [
                Gtk.ActivateAction.get().activate(0, subject.button(), null),
                Gtk.ActivateAction.get().activate(0, subject.label(), null),
                Gtk.MnemonicAction.get().activate(Gtk.ShortcutActionFlags.EXCLUSIVE, subject.button(), null),
                Gtk.NothingAction.get().activate(0, subject.button(), null),
            ];
        },
        shows: [true, false, true, false],
    },
    {
        row: 'activate',
        rule: 'a signal action emits an action signal of the widget and refuses any other, and arguments it has none for',
        observe: (subject) => {
            const button = subject.button();
            let clicks = 0;
            button.connect('clicked', () => void clicks++);
            const signal = (name: string, args: unknown = null) =>
                (subject.Gtk.ShortcutAction.parse_string(`signal(${name})`) as ActionLike).activate(0, button, args);
            return [
                signal('clicked'),
                clicks,
                signal('nope'),
                signal('map'),
                signal('clicked', new subject.GLib.Variant('i', 1)),
                clicks,
            ];
        },
        shows: [true, 1, false, false, false, 1],
    },
    {
        row: 'activate',
        rule: 'a named action runs when it is found, enabled, and takes what it is given',
        observe: (subject) => {
            const { Gio, GLib } = subject;
            const button = subject.button();
            const ran: string[] = [];
            const plain = new Gio.SimpleAction({ name: 'plain' });
            plain.connect('activate', () => void ran.push('plain'));
            const text = new Gio.SimpleAction({ name: 'text', parameter_type: new GLib.VariantType('s') });
            text.connect('activate', () => void ran.push('text'));
            const group = new Gio.SimpleActionGroup();
            group.add_action(plain);
            group.add_action(text);
            button.insert_action_group('g', group);
            const run = (name: string, args: unknown = null) =>
                (subject.Gtk.ShortcutAction.parse_string(`action(${name})`) as ActionLike).activate(0, button, args);
            const answers = [
                run('g.plain'),
                run('g.absent'),
                run('g.text'),
                run('g.text', new GLib.Variant('s', 'x')),
                run('g.text', new GLib.Variant('i', 1)),
                run('g.plain', new GLib.Variant('i', 1)),
            ];
            plain.enabled = false;
            return [...answers, run('g.plain'), ran];
        },
        shows: [true, false, false, true, false, false, false, ['plain', 'text']],
    },
    {
        row: 'shortcut',
        rule: 'an empty shortcut never does nothing, null restores that, and only a change notifies',
        observe: ({ Gtk }) => {
            const shortcut = new Gtk.Shortcut();
            const first = [shortcut.trigger!.to_string(), shortcut.action!.to_string(), shortcut.arguments];
            const log: string[] = [];
            for (const name of ['trigger', 'action', 'arguments']) {
                shortcut.connect(`notify::${name}`, () => void log.push(name));
            }
            const trigger = Gtk.ShortcutTrigger.parse_string('<Control>a');
            shortcut.trigger = trigger;
            shortcut.trigger = trigger;
            shortcut.set_action(Gtk.NothingAction.get());
            shortcut.set_action(null);
            shortcut.action = Gtk.ActivateAction.get();
            const set = [shortcut.get_trigger() === trigger, shortcut.get_action() === Gtk.ActivateAction.get()];
            shortcut.set_trigger(null);
            return [first, set, log, shortcut.trigger!.to_string()];
        },
        shows: [['never', 'nothing', null], [true, true], ['trigger', 'action', 'trigger'], 'never'],
    },
    {
        row: 'controller',
        rule: 'a new controller is local, bubbles, takes Alt for mnemonics and is empty',
        observe: ({ Gtk }) => {
            const controller = new Gtk.ShortcutController();
            return [
                controller.scope,
                controller.propagation_phase,
                controller.mnemonic_modifiers,
                controller.get_mnemonics_modifiers(),
                controller.n_items,
                controller.get_item(0),
                controller.get_widget(),
                controller.name,
            ];
        },
        shows: [0, 2, 8, 8, 0, null, null, null],
    },
    {
        row: 'controller',
        rule: 'it is a list of its shortcuts, tells its changes, and takes one shortcut twice',
        observe: ({ Gtk }) => {
            const controller = new Gtk.ShortcutController();
            const shortcut = new Gtk.Shortcut();
            const log: string[] = [];
            controller.connect('items-changed', (_controller, ...change) => void log.push(change.join()));
            controller.connect('notify::n-items', () => void log.push('n-items'));
            controller.add_shortcut(shortcut);
            controller.add_shortcut(shortcut);
            controller.remove_shortcut(shortcut);
            controller.remove_shortcut(new Gtk.Shortcut());
            return [
                log,
                controller.n_items,
                controller.get_n_items(),
                controller.get_item(0) === shortcut,
                controller.get_item(9),
                messageOf(() => controller.add_shortcut(null as never)),
            ];
        },
        shows: [
            ['0,0,1', 'n-items', '1,0,1', 'n-items', '0,1,0', 'n-items'],
            1,
            1,
            true,
            null,
            'Argument shortcut may not be null',
        ],
    },
    {
        row: 'controller',
        rule: 'its properties are settable at construction and later, and notify on a change only',
        observe: ({ Gtk }) => {
            const controller = new Gtk.ShortcutController({ scope: Gtk.ShortcutScope.MANAGED, name: 'keys' });
            const log: string[] = [];
            for (const name of ['scope', 'mnemonic-modifiers', 'propagation-phase']) {
                controller.connect(`notify::${name}`, () => void log.push(name));
            }
            const first = [controller.get_scope(), controller.name];
            controller.scope = Gtk.ShortcutScope.MANAGED;
            controller.set_scope(Gtk.ShortcutScope.GLOBAL);
            controller.mnemonic_modifiers = 4;
            controller.set_propagation_phase(1);
            return [first, log, controller.scope, controller.mnemonic_modifiers, controller.propagation_phase];
        },
        shows: [[1, 'keys'], ['scope', 'mnemonic-modifiers', 'propagation-phase'], 2, 4, 1],
    },
    {
        row: 'controller',
        rule: 'one made for a model shows the model and ignores add_shortcut',
        observe: ({ Gtk }) => {
            const model = new Gtk.ShortcutController();
            const shortcut = new Gtk.Shortcut();
            model.add_shortcut(shortcut);
            const controller = Gtk.ShortcutController.new_for_model(model);
            const log: string[] = [];
            controller.connect('items-changed', (_controller, ...change) => void log.push(change.join()));
            controller.add_shortcut(new Gtk.Shortcut());
            const before = [controller.n_items, controller.get_item(0) === shortcut];
            model.add_shortcut(new Gtk.Shortcut());
            return [before, controller.n_items, log];
        },
        shows: [[1, true], 2, ['1,0,1']],
    },
    {
        row: 'controller',
        rule: 'get_widget is the widget it is added to, until it is removed',
        observe: (subject) => {
            const button = subject.button();
            const controller = new subject.Gtk.ShortcutController();
            button.add_controller(controller);
            const attached = controller.get_widget() === button;
            button.remove_controller(controller);
            return [attached, controller.get_widget()];
        },
        shows: [true, null],
    },
    {
        row: 'enums',
        rule: 'the enums have the values of the GIR',
        observe: ({ Gtk: { ShortcutScope: scope, ShortcutActionFlags: flags } }) => [
            scope.LOCAL,
            scope.MANAGED,
            scope.GLOBAL,
            flags.EXCLUSIVE,
        ],
        shows: [0, 1, 2, 1],
    },
];

export async function driveShortcutVectors(
    subject: ShortcutSubject,
    harness: ConstructHarness,
    vectors: readonly ShortcutVector[],
): Promise<void> {
    const { describe, it, expect } = harness;
    await describe(`${subject.name}: Gtk.Shortcut`, async () => {
        for (const vector of vectors) {
            await it(`${vector.row}: ${vector.rule}`, async () => {
                expect(JSON.stringify(vector.observe(subject))).toBe(JSON.stringify(vector.shows));
            });
        }
    });
}
