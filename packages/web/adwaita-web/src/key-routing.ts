// Where a key goes: `Gtk.ShortcutController`, the accelerators of the application, and a key pressed
// while nothing has the focus. The behaviour is `@gjsify/adwaita-core`'s (`runShortcuts`,
// `dispatchAccelerator`); this file is GTK's way of a key event over the DOM's.
//
//   - A key goes down from the window to the focus and up again. GTK's CAPTURE and BUBBLE are the
//     DOM's; TARGET is the widget that has the focus. The first one to handle a key ends it.
//   - On one widget the newest controller comes first, then the application's accelerators, then the
//     MANAGED and GLOBAL shortcuts it holds for widgets inside it. A window manages both, a popover
//     and an `Adw.Dialog` the managed ones. Who manages a controller is asked per key, so a widget
//     that moved needs no bookkeeping.
//   - A text field takes the keys it edits with, and a button its Return and space, before a widget
//     around it sees them: in GTK those are the field's own controllers. The DOM does the same as a
//     default action after everybody has seen the key, so the keys are named here.
//   - A GTK window always has the focus somewhere, a page often does not: a key that reached the
//     bare page goes to the window of the application.
//
// Reference: gtk gtk/gtkmain.c (gtk_propagate_event), gtk/gtkwidget.c (gtk_widget_add_controller),
// gtk/gtkshortcutmanager.c, gtk/gtktext.c and gtk/gtktextview.c (the key bindings)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import {
    ModifierType,
    PropagationPhase,
    runShortcuts,
    ShortcutScope,
    ShortcutTrigger,
    type HostKeyEvent,
    type ShortcutController,
} from '@gjsify/adwaita-core';

import { isMapped } from './widget-mapping.js';
import { isInstanceOf, isWindow, parentOfElement } from './widget-root.js';

type KeyHandler = (event: HostKeyEvent) => boolean;

interface Route {
    /** The controllers of this element, newest first. */
    readonly controllers: ShortcutController[];
    accelerators: KeyHandler | null;
    /** Where the mnemonics of its managed shortcuts stand, per phase. */
    readonly rounds: Record<number, { lastActivated: number }>;
}

const ROUTES = new WeakMap<Element, Route>();

/** Every attached controller. Weak: a controller lives as long as its widget, which this must not extend. */
const ATTACHED = new Set<WeakRef<ShortcutController>>();

/** The windows with an application, newest last. */
const WINDOWS = new Set<WeakRef<HTMLElement>>();

/** A `KeyboardEvent` in the terms of the core. */
export function hostKeyEvent(event: KeyboardEvent): HostKeyEvent {
    // AltGr is part of the character; Windows reports it as Ctrl and Alt held.
    const composed = event.getModifierState('AltGraph');
    return {
        key: event.key,
        keycode: event.keyCode,
        state:
            (event.shiftKey ? ModifierType.SHIFT_MASK : 0) |
            (event.ctrlKey && !composed ? ModifierType.CONTROL_MASK : 0) |
            (event.altKey && !composed ? ModifierType.ALT_MASK : 0) |
            (event.metaKey ? ModifierType.SUPER_MASK : 0),
        pressed: event.type === 'keydown',
        numpad: event.location === KeyboardEvent.DOM_KEY_LOCATION_NUMPAD,
    };
}

/** The window, popover or dialog that runs the shortcuts of `controller`; `null` while it is in none. */
function managerOf(controller: ShortcutController): Element | null {
    const global = controller.scope === ShortcutScope.GLOBAL;
    for (let at: object | null = controller.get_widget(); at instanceof Element; at = parentOfElement(at)) {
        if (isWindow(at) || (!global && isInstanceOf(at, 'gtk-popover', 'adw-dialog'))) return at;
    }
    return null;
}

function managedBy(manager: Element, phase: number): ShortcutController[] {
    const managed: ShortcutController[] = [];
    for (const ref of ATTACHED) {
        const controller = ref.deref();
        if (controller === undefined) ATTACHED.delete(ref);
        else if (
            controller.scope !== ShortcutScope.LOCAL &&
            controller.propagation_phase === phase &&
            managerOf(controller) === manager
        ) {
            managed.push(controller);
        }
    }
    return managed;
}

function focusWidget(event: Event): Element | null {
    let at = event.target instanceof Element ? event.target : null;
    while (at !== null && !at.localName.includes('-')) at = at.parentElement;
    return at;
}

function routeKey(el: Element, route: Route, event: KeyboardEvent, capture: boolean): void {
    // A key that composes a character belongs to the input method.
    if (event.defaultPrevented || event.isComposing) return;
    const key = hostKeyEvent(event);
    const phases: number[] = capture ? [PropagationPhase.CAPTURE] : [PropagationPhase.BUBBLE];
    if (!capture) {
        if (takenByFocus(event, key, el)) return;
        if (focusWidget(event) === el) phases.unshift(PropagationPhase.TARGET);
    }
    const handled =
        phases.some((phase) =>
            route.controllers
                .filter(({ scope, propagation_phase }) => scope === ShortcutScope.LOCAL && propagation_phase === phase)
                .some((controller) => runShortcuts([controller], key)),
        ) ||
        (capture && route.accelerators?.(key) === true) ||
        runShortcuts(
            managedBy(el, phases[phases.length - 1]!),
            key,
            (route.rounds[Number(capture)] ??= { lastActivated: -1 }),
        );
    if (!handled) return;
    event.preventDefault();
    event.stopImmediatePropagation();
}

function routeOf(el: Element): Route {
    let route = ROUTES.get(el);
    if (route === undefined) {
        route = { controllers: [], accelerators: null, rounds: {} };
        ROUTES.set(el, route);
        const made = route;
        el.addEventListener('keydown', (event) => routeKey(el, made, event as KeyboardEvent, true), true);
        el.addEventListener('keydown', (event) => routeKey(el, made, event as KeyboardEvent, false));
        listenDocument();
    }
    return route;
}

let listening = false;

/** Before any element sees a key: the managers on its way get their route, and a homeless key a window. */
function listenDocument(): void {
    if (listening) return;
    listening = true;
    const homeless = (event: KeyboardEvent): boolean => {
        const { target } = event;
        if (target !== document.body && target !== document.documentElement) return false;
        const window = activeWindow();
        if (window === null) return false;
        const modal = [...window.querySelectorAll('[aria-modal="true"]')].filter(isMapped).pop();
        const { type, key, code, location, repeat, isComposing, keyCode } = event;
        const { ctrlKey, shiftKey, altKey, metaKey } = event;
        const modifierAltGraph = event.getModifierState('AltGraph');
        const modifiers = { ctrlKey, shiftKey, altKey, metaKey, modifierAltGraph };
        const init = { key, code, location, repeat, isComposing, keyCode, ...modifiers };
        // The page sees the key once: the copy goes the whole way in place of the original.
        event.stopImmediatePropagation();
        const copy = new KeyboardEvent(type, { ...init, bubbles: true, cancelable: true, composed: true });
        if (!(modal ?? window).dispatchEvent(copy)) event.preventDefault();
        return true;
    };
    document.addEventListener('keyup', homeless, true);
    document.addEventListener(
        'keydown',
        (event) => {
            if (homeless(event)) return;
            for (const at of event.composedPath()) {
                if (at instanceof Element && (isWindow(at) || isInstanceOf(at, 'gtk-popover', 'adw-dialog'))) {
                    routeOf(at);
                }
            }
        },
        true,
    );
}

function activeWindow(): HTMLElement | null {
    let active: HTMLElement | null = null;
    for (const ref of WINDOWS) {
        const window = ref.deref();
        if (window === undefined) WINDOWS.delete(ref);
        else if (isMapped(window)) active = window;
    }
    return active;
}

/** A widget takes no key until it can be focused. */
export function makeFocusable(el: Element): void {
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
}

/** Runs `accelerators` for the keys of `window` before its widgets see them; `null` takes them off. */
export function routeAccelerators(window: HTMLElement, accelerators: KeyHandler | null): void {
    routeOf(window).accelerators = accelerators;
    for (const ref of WINDOWS) if (ref.deref() === window) WINDOWS.delete(ref);
    if (accelerators === null) return;
    WINDOWS.add(new WeakRef(window));
    makeFocusable(window);
}

/** `ControllerHost.listenShortcuts`. */
export function attachShortcuts(widget: object, controller: ShortcutController): () => void {
    const el = widget as Element;
    const { controllers } = routeOf(el);
    const ref = new WeakRef(controller);
    controllers.unshift(controller);
    ATTACHED.add(ref);
    return () => {
        controllers.splice(controllers.indexOf(controller), 1);
        ATTACHED.delete(ref);
    };
}

// --- The keys of the focus -------------------------------------------------------------------

/** `accelerators`, read the way an application writes them; each of `moves` with Shift and Ctrl too. */
function bindings(accelerators: string, moves = ''): () => ShortcutTrigger[] {
    let triggers: ShortcutTrigger[] | null = null;
    const held = ['', '<Shift>', '<Control>', '<Shift><Control>'];
    const texts = [accelerators, ...held.map((modifiers) => moves.replace(/\S+/g, (key) => modifiers + key))];
    const parse = (text: string) => ShortcutTrigger.parse_string(text)!;
    return () => (triggers ??= texts.flatMap((text) => text.split(' ').filter(Boolean).map(parse)));
}

/** The bindings of `Gtk.Text`. */
const TEXT = bindings(
    'BackSpace <Shift>BackSpace <Control>BackSpace Delete <Shift>Delete <Control>Delete Insert <Shift>Insert ' +
        '<Control>Insert Return KP_Enter <Control>a <Shift><Control>a <Control>c <Control>v <Control>x <Control>y ' +
        '<Control>z <Shift><Control>z <Control>u <Shift><Control>t <Control>slash <Control>backslash ' +
        '<Control>period <Control>semicolon',
    'Left Right Home End',
);

/** What a `Gtk.TextView` takes beside them. `<Control>u` and `<Shift><Control>t` are the entry's alone. */
const TEXT_VIEW = bindings(
    'Tab <Shift>Tab <Shift>Return <Shift><Control>BackSpace <Shift><Control>Delete',
    'Up Down Page_Up Page_Down',
);
const ENTRY_ONLY = bindings('<Control>u <Shift><Control>t');

/** `Gtk.Button`, `Gtk.CheckButton`, `Gtk.Switch`. */
const BUTTON = bindings('Return KP_Enter space');

/** `Gtk.Scale`, and the list of a `<select>`. */
const RANGE = bindings('Return space', 'Left Right Up Down Home End Page_Up Page_Down');

const TEXT_INPUTS = /^(?:text|search|password|email|url|tel|number|date|time|datetime-local|month|week)$/;

/** Whether the widget with the focus takes `event` itself, so the controllers of `el` never see it. */
function takenByFocus(event: KeyboardEvent, key: HostKeyEvent, el: Element): boolean {
    const focus = event.target;
    if (!(focus instanceof HTMLElement)) return false;
    const matches = (keys: () => ShortcutTrigger[]) => keys().some((trigger) => trigger._matches(key, false));
    const area = focus instanceof HTMLTextAreaElement || focus.isContentEditable;
    if (area || (focus instanceof HTMLInputElement && TEXT_INPUTS.test(focus.type))) {
        // The controllers of the text widget itself are newer than its bindings. An entry's are not on
        // the text widget: that one is inside the entry.
        if (focusWidget(event) === el && isInstanceOf(el, 'gtk-text', 'gtk-text-view')) return false;
        const { CONTROL_MASK, ALT_MASK, SUPER_MASK } = ModifierType;
        const types = [...event.key].length === 1 && (key.state & (CONTROL_MASK | ALT_MASK | SUPER_MASK)) === 0;
        if (types) return !(focus as { readOnly?: boolean }).readOnly;
        return area ? matches(TEXT_VIEW) || (matches(TEXT) && !matches(ENTRY_ONLY)) : matches(TEXT);
    }
    if (focusWidget(event) === el) return false;
    if (focus instanceof HTMLSelectElement || (focus instanceof HTMLInputElement && focus.type === 'range')) {
        return matches(RANGE);
    }
    return focus.matches('button, input, summary, a[href], [role="button"]') && matches(BUTTON);
}
