// The `Gtk` shortcut door of adwaita-web: the shared vectors on real elements, and what only a tree with
// a focus in it can show: which controller gets a key, and in which order. A dispatched key has no
// default action, so what the browser itself does with one is in
// `tests/browser/specs/adwaita-shortcuts.spec.ts`.
//
// Reference: gtk gtk/gtkmain.c (gtk_propagate_event), gtk/gtkshortcutmanager.c

import {
    driveShortcutVectors,
    SHORTCUT_VECTORS,
    type SharedTreeNode,
    type ShortcutsGtkLike,
} from '@gjsify/adwaita-core/conformance';
import { describe, expect, it } from '@gjsify/unit';

import { Adw, buildWithSiblings, Gdk, Gio, GLib, Gtk } from './index.js';

type Widget = HTMLElement & {
    add_controller(controller: object): void;
    remove_controller(controller: object): void;
};

const el = <T = Widget>(tag: string, ...children: Element[]): T => {
    const made = document.createElement(tag);
    made.append(...children);
    return made as T;
};

const press = (target: EventTarget, key: string, init: KeyboardEventInit = {}): boolean => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true, ...init });
    target.dispatchEvent(event);
    return event.defaultPrevented;
};

/** A controller with one shortcut that logs `name`; `answer` is whether it takes the key. */
function logging(
    log: string[],
    name: string,
    trigger: string,
    props: Record<string, unknown> = {},
    answer = true,
): Gtk.ShortcutController {
    const controller = new Gtk.ShortcutController(props);
    controller.add_shortcut(
        Gtk.Shortcut.new(
            Gtk.ShortcutTrigger.parse_string(trigger),
            Gtk.CallbackAction.new(() => {
                log.push(name);
                return answer;
            }),
        ),
    );
    return controller;
}

export const GtkShortcutsTest = async () => {
    const stage = document.createElement('div');
    document.body.append(stage);
    const show = <T extends Element>(...children: T[]): T => {
        stage.replaceChildren(...children);
        return children[0]!;
    };

    await driveShortcutVectors(
        {
            name: 'adwaita-web',
            isOracle: false,
            Gtk: Gtk as unknown as ShortcutsGtkLike,
            Gio: Gio as never,
            GLib: GLib as never,
            button: () => show(el('gtk-button')) as never,
            label: () => show(el('gtk-label')),
        },
        { describe, it, expect },
        SHORTCUT_VECTORS,
    );

    await describe('adwaita-web: where a key goes', async () => {
        await it('down in CAPTURE, to the focus in TARGET, up in BUBBLE; the newest controller first', () => {
            const log: string[] = [];
            const button = el('gtk-button');
            const inner = el('gtk-box', button);
            const outer = el('gtk-box', inner);
            show(outer);
            const { NONE, CAPTURE, BUBBLE, TARGET } = Gtk.PropagationPhase;
            const add = (widget: Widget, name: string, phase: number) =>
                widget.add_controller(logging(log, name, 'a', { propagation_phase: phase }, false));
            add(outer, 'outer capture', CAPTURE);
            add(outer, 'outer bubble', BUBBLE);
            add(outer, 'outer target', TARGET);
            add(inner, 'inner bubble old', BUBBLE);
            add(inner, 'inner bubble new', BUBBLE);
            add(inner, 'inner capture', CAPTURE);
            add(button, 'button bubble', BUBBLE);
            add(button, 'button target', TARGET);
            add(button, 'button none', NONE);
            expect(press(button.querySelector('button')!, 'a')).toBe(false);
            expect(log).toStrictEqual([
                'outer capture',
                'inner capture',
                'button target',
                'button bubble',
                'inner bubble new',
                'inner bubble old',
                'outer bubble',
            ]);
        });

        await it('ends at the first that takes it, an EventControllerKey included', () => {
            const log: string[] = [];
            const button = el('gtk-button');
            const inner = el('gtk-box', button);
            const outer = el('gtk-box', inner);
            show(outer);
            outer.add_controller(logging(log, 'outer', 'a|b'));
            inner.add_controller(logging(log, 'inner', 'a'));
            const keys = new Gtk.EventControllerKey();
            keys.connect('key-pressed', (_controller, keyval) => {
                log.push(`key ${keyval}`);
                return keyval === Gdk.KEY_b;
            });
            inner.add_controller(keys);
            expect(press(button, 'a')).toBe(true);
            expect(log).toStrictEqual(['inner']);
            log.length = 0;
            expect(press(button, 'b')).toBe(true);
            expect(log).toStrictEqual([`key ${Gdk.KEY_b}`]);
        });

        await it('stops when the controller is removed, and follows it to another widget', () => {
            const log: string[] = [];
            const [one, two] = [el('gtk-box'), el('gtk-box')];
            show(one, two);
            const controller = logging(log, 'a', 'a');
            one.add_controller(controller);
            one.remove_controller(controller);
            expect(press(one, 'a')).toBe(false);
            two.add_controller(controller);
            expect(press(two, 'a')).toBe(true);
            expect(controller.get_widget()).toBe(two);
        });

        await it('leaves an insensitive or hidden widget alone', () => {
            const log: string[] = [];
            const button = el('gtk-button');
            const box = el<Widget & { sensitive: boolean }>('gtk-box', button);
            const window = el('adw-window', box);
            show(window);
            button.add_controller(logging(log, 'global', '<Control>g', { scope: Gtk.ShortcutScope.GLOBAL }));
            box.sensitive = false;
            expect(press(window, 'g', { ctrlKey: true })).toBe(false);
            box.sensitive = true;
            box.hidden = true;
            expect(press(window, 'g', { ctrlKey: true })).toBe(false);
            box.hidden = false;
            expect(press(window, 'g', { ctrlKey: true })).toBe(true);
            expect(log).toStrictEqual(['global']);
        });
    });

    await describe('adwaita-web: the scope of a shortcut', async () => {
        await it('GLOBAL and MANAGED fire for the whole window, LOCAL inside the widget only', () => {
            const log: string[] = [];
            const [here, there] = [el('gtk-button'), el('gtk-button')];
            show(el('adw-window', el('gtk-box', here, there)));
            const { LOCAL, MANAGED, GLOBAL } = Gtk.ShortcutScope;
            here.add_controller(logging(log, 'local', '<Control>l', { scope: LOCAL }));
            here.add_controller(logging(log, 'managed', '<Control>m', { scope: MANAGED }));
            here.add_controller(logging(log, 'global', '<Control>g', { scope: GLOBAL }));
            for (const key of ['l', 'm', 'g']) press(there, key, { ctrlKey: true });
            expect(log).toStrictEqual(['managed', 'global']);
            press(here, 'l', { ctrlKey: true });
            expect(log).toStrictEqual(['managed', 'global', 'local']);
        });

        await it('MANAGED stays in its popover, GLOBAL reaches the window', () => {
            const log: string[] = [];
            const inside = el('gtk-button');
            const popover = el('gtk-popover', inside);
            const outside = el('gtk-button');
            show(el('adw-window', el('gtk-box', outside, popover)));
            (popover as unknown as { popup(): void }).popup();
            inside.add_controller(logging(log, 'managed', '<Control>m', { scope: Gtk.ShortcutScope.MANAGED }));
            inside.add_controller(logging(log, 'global', '<Control>g', { scope: Gtk.ShortcutScope.GLOBAL }));
            for (const key of ['m', 'g']) press(outside, key, { ctrlKey: true });
            expect(log).toStrictEqual(['global']);
            press(popover, 'm', { ctrlKey: true });
            expect(log).toStrictEqual(['global', 'managed']);
        });

        await it('needs a window, and finds the one the widget has moved to', () => {
            const log: string[] = [];
            const button = el('gtk-button');
            const loose = el('gtk-box', button);
            const [one, two] = [el('adw-window'), el('adw-window')];
            show(loose, one, two);
            button.add_controller(logging(log, 'global', '<Control>g', { scope: Gtk.ShortcutScope.GLOBAL }));
            expect(press(button, 'g', { ctrlKey: true })).toBe(false);
            one.append(loose);
            expect(press(one, 'g', { ctrlKey: true })).toBe(true);
            two.append(loose);
            expect(press(one, 'g', { ctrlKey: true })).toBe(false);
            expect(press(two, 'g', { ctrlKey: true })).toBe(true);
            expect(log.length).toBe(2);
        });

        await it('follows a scope changed while attached', () => {
            const log: string[] = [];
            const [here, there] = [el('gtk-button'), el('gtk-button')];
            show(el('adw-window', el('gtk-box', here, there)));
            const controller = logging(log, 'a', '<Control>a');
            here.add_controller(controller);
            expect(press(there, 'a', { ctrlKey: true })).toBe(false);
            controller.scope = Gtk.ShortcutScope.GLOBAL;
            expect(press(there, 'a', { ctrlKey: true })).toBe(true);
        });
    });

    await describe('adwaita-web: shortcuts beside what the focus does with a key', async () => {
        const inWindow = (focus: Element, trigger: string, phase = Gtk.PropagationPhase.BUBBLE) => {
            const log: string[] = [];
            const window = el('adw-window', focus);
            show(window);
            window.add_controller(logging(log, trigger, trigger, { propagation_phase: phase }));
            return log;
        };

        await it('a text field keeps the keys it edits with', () => {
            const entry = el('gtk-entry');
            const log = inWindow(entry, 'a|Delete|BackSpace|Return|Left|<Control>c|<Control>u|<Control>s|Escape|F5|Up');
            const input = entry.querySelector('input')!;
            for (const key of ['a', 'Delete', 'Backspace', 'Enter', 'ArrowLeft']) expect(press(input, key)).toBe(false);
            for (const key of ['c', 'u']) expect(press(input, key, { ctrlKey: true })).toBe(false);
            expect(log.length).toBe(0);
            expect(press(input, 's', { ctrlKey: true })).toBe(true);
            for (const key of ['Escape', 'F5', 'ArrowUp']) expect(press(input, key)).toBe(true);
        });

        await it('a capturing shortcut comes before the text field, as in GTK', () => {
            const entry = el('gtk-entry');
            const log = inWindow(entry, 'Delete', Gtk.PropagationPhase.CAPTURE);
            expect(press(entry.querySelector('input')!, 'Delete')).toBe(true);
            expect(log.length).toBe(1);
        });

        await it('a text view keeps Up and Tab too, and lets <Control>u through', () => {
            const view = el('gtk-text-view');
            const log = inWindow(view, 'Up|Tab|<Control>u');
            const area = view.querySelector<HTMLElement>('textarea, [contenteditable]')!;
            press(area, 'ArrowUp');
            press(area, 'Tab');
            expect(log.length).toBe(0);
            press(area, 'u', { ctrlKey: true });
            expect(log.length).toBe(1);
        });

        await it('the controllers of the text view itself come first', () => {
            const log: string[] = [];
            const view = el('gtk-text-view');
            show(view);
            view.add_controller(logging(log, 'tab', 'Tab'));
            expect(press(view.querySelector('textarea, [contenteditable]')!, 'Tab')).toBe(true);
        });

        await it('a button keeps Return and space', () => {
            const button = el('gtk-button');
            inWindow(button, 'Return|space|a');
            const inner = button.querySelector('button')!;
            expect(press(inner, 'Enter')).toBe(false);
            expect(press(inner, ' ')).toBe(false);
            expect(press(inner, 'a')).toBe(true);
        });

        await it('leaves the input method alone while it composes', () => {
            const box = el('gtk-box');
            inWindow(box, 'a', Gtk.PropagationPhase.CAPTURE);
            expect(press(box, 'a', { isComposing: true })).toBe(false);
        });
    });

    await describe('adwaita-web: shortcuts, accelerators and the application', async () => {
        const application = (accelerators: Record<string, string[]>) => {
            const log: string[] = [];
            const app = new Adw.Application({ application_id: 'org.gjsify.vec.Shortcuts' });
            for (const [name, keys] of Object.entries(accelerators)) {
                const action = new Gio.SimpleAction({ name });
                action.connect('activate', () => void log.push(name));
                (app as unknown as { add_action(a: object): void }).add_action(action);
                app.set_accels_for_action(`app.${name}`, keys);
            }
            return { app, log };
        };

        await it('an accelerator runs before a widget inside the window sees the key', () => {
            const { app, log } = application({ close: ['<Primary>w'] });
            const button = el('gtk-button');
            const window = el('adw-application-window', button);
            show(window);
            app.add_window(window);
            button.add_controller(logging(log, 'button', '<Control>w'));
            expect(press(button, 'w', { ctrlKey: true })).toBe(true);
            expect(log).toStrictEqual(['close']);
            app.remove_window(window);
            expect(press(button, 'w', { ctrlKey: true })).toBe(true);
            expect(log).toStrictEqual(['close', 'button']);
        });

        await it('a key pressed on the bare page goes to the window of the application, once', () => {
            const { app, log } = application({ quit: ['<Primary>q'] });
            const window = el('adw-application-window');
            show(window);
            window.add_controller(logging(log, 'F5', 'F5'));
            let seen = 0;
            const count = () => void seen++;
            document.addEventListener('keydown', count);
            expect(press(document.body, 'F5')).toBe(false);
            app.add_window(window);
            seen = 0;
            expect(press(document.body, 'q', { ctrlKey: true })).toBe(true);
            expect(press(document.body, 'F5')).toBe(true);
            expect(press(document.body, 'x')).toBe(false);
            // The two that were taken end at the window; the third passes the page once.
            expect(seen).toBe(1);
            document.removeEventListener('keydown', count);
            app.remove_window(window);
            expect(log).toStrictEqual(['quit', 'F5']);
            expect(press(document.body, 'q', { ctrlKey: true })).toBe(false);
        });

        await it('a named action finds win. and app. from the widget', () => {
            const { app, log } = application({ save: [] });
            const button = el('gtk-button');
            const window = el('adw-application-window', button);
            show(window);
            app.add_window(window);
            const controller = new Gtk.ShortcutController();
            controller.add_shortcut(
                new Gtk.Shortcut({
                    trigger: Gtk.KeyvalTrigger.new(Gdk.KEY_s, Gdk.ModifierType.CONTROL_MASK),
                    action: Gtk.NamedAction.new('app.save'),
                }),
            );
            button.add_controller(controller);
            expect(press(button, 's', { ctrlKey: true })).toBe(true);
            expect(log).toStrictEqual(['save']);
            app.remove_window(window);
        });
    });

    await describe('adwaita-web: gtk_widget_activate', async () => {
        const activate = (widget: Element) => Gtk.ActivateAction.get().activate(0, widget, null);
        await it('toggles, expands and clicks as the widget does itself', () => {
            const toggled = (tag: string, property: string) => {
                const widget = show(el<HTMLElement & Record<string, unknown>>(tag));
                const before = widget[property];
                return [activate(widget), before, widget[property]];
            };
            expect(toggled('gtk-toggle-button', 'active')).toStrictEqual([true, false, true]);
            expect(toggled('gtk-check-button', 'active')).toStrictEqual([true, false, true]);
            expect(toggled('gtk-switch', 'active')).toStrictEqual([true, false, true]);
            expect(toggled('adw-switch-row', 'active')).toStrictEqual([true, false, true]);
            expect(toggled('gtk-expander', 'expanded')).toStrictEqual([true, false, true]);
            expect(toggled('adw-expander-row', 'expanded')).toStrictEqual([true, false, true]);
        });
        await it('answers as GTK does for every widget it was measured on', () => {
            const yes =
                'gtk-menu-button gtk-drop-down gtk-list-box-row gtk-spin-button adw-action-row adw-button-row adw-entry-row adw-split-button adw-combo-row';
            const no = 'gtk-box gtk-label gtk-entry gtk-text gtk-search-entry gtk-scale';
            for (const tag of yes.split(' ')) expect([tag, activate(show(el(tag)))]).toStrictEqual([tag, true]);
            for (const tag of no.split(' ')) expect([tag, activate(show(el(tag)))]).toStrictEqual([tag, false]);
        });
        await it('a shared mnemonic only moves the focus, one that is alone activates', () => {
            const [one, two] = [el('gtk-button'), el('gtk-button')];
            const log: string[] = [];
            const window = el('adw-window', el('gtk-box', one, two));
            show(window);
            for (const [name, button] of Object.entries({ one, two })) {
                button.addEventListener('click', () => log.push(name));
                const controller = new Gtk.ShortcutController({ scope: Gtk.ShortcutScope.MANAGED });
                controller.add_shortcut(
                    Gtk.Shortcut.new(Gtk.ShortcutTrigger.parse_string('_a'), Gtk.MnemonicAction.get()),
                );
                button.add_controller(controller);
            }
            press(window, 'a', { altKey: true });
            expect(one.contains(document.activeElement)).toBe(true);
            press(window, 'a', { altKey: true });
            expect(two.contains(document.activeElement)).toBe(true);
            expect(log).toStrictEqual([]);
            one.hidden = true;
            press(window, 'a', { altKey: true });
            expect(log).toStrictEqual(['two']);
        });
        await it('a signal of the entry can be emitted', () => {
            const entry = show(el<HTMLElement & Gtk.Entry>('gtk-entry'));
            let activated = 0;
            entry.connect('activate', () => void activated++);
            expect(Gtk.SignalAction.new('activate').activate(0, entry, null)).toBe(true);
            expect(activated).toBe(1);
        });
    });

    await describe('adwaita-web: shortcuts in a template', async () => {
        const tree = (shortcut: Record<string, unknown>, controller: Record<string, unknown> = {}): SharedTreeNode =>
            ({
                tag: 'AdwWindow',
                children: [
                    {
                        tag: 'GtkShortcutController',
                        id: 'keys',
                        props: controller,
                        children: [{ tag: 'GtkShortcut', id: 'first', props: shortcut }],
                    },
                ],
            }) as SharedTreeNode;
        const shortcut = { trigger: '<Control>s', action: 'action(win.show)' };

        await it('adds the controller with its scope, phase, triggers, actions and arguments', () => {
            const { root, objects } = buildWithSiblings(
                tree(
                    { ...shortcut, arguments: "'list'" },
                    { scope: 'global', 'propagation-phase': 'capture', 'mnemonic-modifiers': 'control-mask|alt-mask' },
                ),
            );
            const keys = objects.get('keys') as unknown as Gtk.ShortcutController;
            expect(keys.scope).toBe(Gtk.ShortcutScope.GLOBAL);
            expect(keys.propagation_phase).toBe(Gtk.PropagationPhase.CAPTURE);
            expect(keys.mnemonic_modifiers).toBe(Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK);
            expect(keys.get_n_items()).toBe(1);
            expect(keys.get_item(0) as unknown).toBe(objects.get('first'));
            const log: unknown[] = [];
            const action = new Gio.SimpleAction({ name: 'show', parameter_type: new GLib.VariantType('s') });
            action.connect('activate', (_action, parameter) => log.push((parameter as GLib.Variant).unpack()));
            const actions = new Gio.SimpleActionGroup();
            actions.add_action(action);
            (root as Widget & Gtk.Box).insert_action_group('win', actions);
            stage.replaceChildren(root);
            expect(press(root, 's', { ctrlKey: true })).toBe(true);
            expect(log).toStrictEqual(['list']);
        });

        await it('refuses what GtkBuilder refuses', () => {
            const cases: readonly (readonly [Record<string, unknown>, Record<string, unknown>?])[] = [
                [{ ...shortcut, trigger: '<Nope>s' }],
                [{ ...shortcut, action: 'jump(win.show)' }],
                [{ ...shortcut, arguments: 'list' }],
                [{ ...shortcut, label: 'Save' }],
                [shortcut, { scope: 'everywhere' }],
                [shortcut, { 'propagation-phase': 'later' }],
                [shortcut, { 'mnemonic-modifiers': 'alt-mask|no-mask' }],
                [shortcut, { model: 'list' }],
            ];
            for (const [first, controller] of cases) {
                expect(() => buildWithSiblings(tree(first, controller))).toThrow();
            }
        });
    });

    stage.remove();
};
