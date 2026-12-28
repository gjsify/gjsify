// The objects a `.blp` writes inside a widget that are not widgets: an event controller, which
// GtkBuilder hands to `gtk_widget_add_controller`, a `buffer:` and a `paintable:` object. Each port's
// builder asks here before it treats a node as a child, and for the shortcut objects it also asks here
// what their properties mean ({@link shortcutObject}).

import { ModifierType } from './gdk-input.js';
import { variantOfText } from './gio-menu.js';
import { GTK_PROPAGATION_PHASES } from './gtk-enums.js';
import { WidgetEventController, type ControllerHost } from './gtk-event-controllers.js';
import { EventControllerKey } from './gtk-platform.js';
import { Shortcut, ShortcutAction, ShortcutController, ShortcutScope, ShortcutTrigger } from './gtk-shortcuts.js';
import { SpinnerPaintable } from './spinner-paintable.js';
import { GtkTextBuffer } from './text-buffer.js';

/** Gives `parent` the object `child` the way GtkBuilder does; `false` for anything that is a child. */
export function takeBuiltObject(
    parent: object,
    child: unknown,
    slot: string | undefined,
    host: ControllerHost,
): boolean {
    if ((child instanceof EventControllerKey || child instanceof ShortcutController) && 'add_controller' in parent) {
        (parent as { add_controller(controller: object): void }).add_controller(child);
        return true;
    }
    if (child instanceof SpinnerPaintable && slot === 'paintable' && 'paintable' in parent) {
        parent.paintable = child;
        return true;
    }
    if (child instanceof WidgetEventController) {
        WidgetEventController.attach(child, host, parent);
        return true;
    }
    if (child instanceof GtkTextBuffer && slot === 'buffer' && 'buffer' in parent) {
        parent.buffer = child;
        return true;
    }
    return false;
}

type Props = Readonly<Record<string, unknown>>;

function notAValue(tag: string, property: string, value: unknown): Error {
    return new Error(`\`${tag}\` \`${property}: ${String(value)}\` is not a value GtkBuilder takes.`);
}

function oneOf<T>(tag: string, property: string, value: unknown, parsed: T | null | undefined): T {
    if (parsed === null || parsed === undefined) throw notAValue(tag, property, value);
    return parsed;
}

const MODIFIER_NICKS: Readonly<Record<string, number>> = {
    'no-modifier-mask': 0,
    'shift-mask': ModifierType.SHIFT_MASK,
    'control-mask': ModifierType.CONTROL_MASK,
    'alt-mask': ModifierType.ALT_MASK,
    'super-mask': ModifierType.SUPER_MASK,
    'hyper-mask': ModifierType.HYPER_MASK,
    'meta-mask': ModifierType.META_MASK,
};

function modifiersOf(value: unknown): number | null {
    let mask = 0;
    for (const nick of String(value).split('|')) {
        const modifier = MODIFIER_NICKS[nick.trim()];
        if (modifier === undefined) return null;
        mask |= modifier;
    }
    return mask;
}

/** A `Gtk.Shortcut { trigger: "<Control>w"; action: "action(win.close)"; }`, read as GtkBuilder does. */
function shortcutOf(props: Props): Shortcut {
    const shortcut = new Shortcut();
    for (const [property, value] of Object.entries(props)) {
        const text = String(value);
        const checked = <T>(parsed: T | null): T => oneOf('GtkShortcut', property, value, parsed);
        if (property === 'trigger') shortcut.trigger = checked(ShortcutTrigger.parse_string(text));
        else if (property === 'action') shortcut.action = checked(ShortcutAction.parse_string(text));
        else if (property === 'arguments') shortcut.arguments = checked(variantOfText(text));
        else throw new Error(`\`GtkShortcut\` has no property '${property}'.`);
    }
    return shortcut;
}

function shortcutControllerOf(props: Props): ShortcutController {
    const controller = new ShortcutController();
    for (const [property, value] of Object.entries(props)) {
        const checked = (parsed: number | null | undefined): number =>
            oneOf('GtkShortcutController', property, value, parsed);
        if (property === 'scope') {
            controller.scope = checked(ShortcutScope[String(value).toUpperCase() as keyof typeof ShortcutScope]);
        } else if (property === 'propagation-phase') {
            const at = (GTK_PROPAGATION_PHASES as readonly unknown[]).indexOf(value);
            controller.propagation_phase = checked(at === -1 ? null : at);
        } else if (property === 'mnemonic-modifiers') controller.mnemonic_modifiers = checked(modifiersOf(value));
        else if (property === 'name') controller.name = String(value);
        else throw new Error(`\`GtkShortcutController\` has no property '${property}' a template can set.`);
    }
    return controller;
}

/** The shortcut object a template node of the class `tag` is, or `null` for any other class. */
export function shortcutObject(tag: string, props: Props): Shortcut | ShortcutController | null {
    if (tag === 'GtkShortcut') return shortcutOf(props);
    return tag === 'GtkShortcutController' ? shortcutControllerOf(props) : null;
}
