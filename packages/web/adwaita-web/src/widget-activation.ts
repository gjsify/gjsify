// `gtk_widget_activate`, `gtk_widget_mnemonic_activate` and the action signals on the elements: what
// `Gtk.ActivateAction`, `Gtk.MnemonicAction` and `Gtk.SignalAction` do here.
//
// GTK gives a class one activate signal, and a class without one is not activatable. The elements have
// no such signal; what the user's click or Return does IS the activation, so it is asked for by the
// control an element is made of. The table is GTK's: which widget answers `true` was measured on it.
//
// Reference: gtk gtk/gtkwidget.c (gtk_widget_activate, gtk_widget_real_mnemonic_activate)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { registeredClassOf, type ShortcutHost } from '@gjsify/adwaita-core';

import { dispatchElement, isSensitive } from './gobject-elements.js';
import { dispatchedSignalsOf } from './signals.js';
import { isMapped } from './widget-mapping.js';
import { isInstanceOf, parentOfElement } from './widget-root.js';

type Activate = (el: HTMLElement) => void;

const press =
    (selector: string): Activate =>
    (el) =>
        el.querySelector<HTMLElement>(selector)?.click();
const focus =
    (selector: string): Activate =>
    (el) =>
        el.querySelector<HTMLElement>(selector)?.focus();
const click: Activate = (el) => el.click();
const nothing: Activate = () => {};

function toggleExpanded(el: HTMLElement): void {
    const expander = el as HTMLElement & { expanded: boolean };
    expander.expanded = !expander.expanded;
}

/** `Gtk.ComboBox`-like: the list opens under the row. A page may only open it on a user's key or click. */
function openSelect(el: HTMLElement): void {
    const select = el.querySelector('select');
    if (!select || select.disabled) return;
    select.focus();
    // `showPicker` throws without a user gesture.
    if (navigator.userActivation?.isActive) select.showPicker?.();
}

/** The widgets with an activate signal, a derived one before its base. */
const ACTIVATE: readonly (readonly [tag: string, activate: Activate])[] = [
    ['gtk-button', press('button')],
    ['gtk-menu-button', press('button')],
    ['gtk-drop-down', press('button')],
    ['gtk-color-dialog-button', press('button')],
    ['gtk-font-dialog-button', press('button')],
    ['adw-split-button', press('button')],
    ['adw-tab-button', press('button')],
    ['gtk-check-button', press('input')],
    ['adw-radio', press('input')],
    ['gtk-switch', press('input')],
    ['gtk-expander', toggleExpanded],
    ['adw-expander-row', toggleExpanded],
    ['adw-combo-row', openSelect],
    ['adw-entry-row', focus('input')],
    ['adw-spin-row', focus('input')],
    ['adw-switch-row', click],
    ['adw-button-row', click],
    ['adw-action-row', click],
    ['adw-preferences-row', click],
    ['gtk-list-box-row', click],
    ['gtk-flow-box-child', click],
    // Its signal is there to be connected to and does nothing by itself.
    ['gtk-spin-button', nothing],
];

function activationOf(el: Element): Activate | null {
    return ACTIVATE.find(([tag]) => isInstanceOf(el, tag))?.[1] ?? null;
}

/** The action signals of the text widgets; the other widgets' are `activate` and `clicked`. */
const ENTRY_SIGNALS = ['activate', 'next-match', 'previous-match', 'stop-search'];

function emitActionSignal(el: HTMLElement, signal: string): string | null {
    const activate = activationOf(el);
    const clicked = signal === 'clicked' && isInstanceOf(el, 'gtk-button', 'adw-split-button', 'adw-tab-button');
    if (activate !== null && (clicked || signal === 'activate')) {
        activate(el);
        return null;
    }
    // A signal of the application's own class. GTK also wants `GObject.SignalFlags.ACTION` on it, which
    // the GObject subset does not keep.
    for (let klass: unknown = el.constructor; typeof klass === 'function'; klass = Object.getPrototypeOf(klass)) {
        if (Object.hasOwn(registeredClassOf(klass)?.signals ?? {}, signal)) {
            (el as HTMLElement & { emit(name: string): void }).emit(signal);
            return null;
        }
    }
    const text = isInstanceOf(el, 'gtk-entry', 'gtk-text') && ENTRY_SIGNALS.includes(signal);
    if (text && signal in dispatchedSignalsOf(el)) {
        dispatchElement(el, signal, []);
        return null;
    }
    return `<${el.localName}> has no action signal '${signal}'`;
}

export const webShortcutHost: ShortcutHost = {
    parentOf: parentOfElement,

    activate(widget) {
        const activate = activationOf(widget as Element);
        activate?.(widget as HTMLElement);
        return activate !== null;
    },

    mnemonicActivate(widget, groupCycling) {
        const el = widget as HTMLElement & { grab_focus(): boolean };
        // An insensitive widget swallows its mnemonic.
        if (!isSensitive(el)) return true;
        const activate = groupCycling ? null : activationOf(el);
        if (activate === null) el.grab_focus();
        else activate(el);
        return true;
    },

    emitSignal: (widget, signal) => emitActionSignal(widget as HTMLElement, signal),

    isRunnable(widget) {
        const el = widget as Element;
        for (let at: object | null = el; at instanceof HTMLElement; at = parentOfElement(at)) {
            if (!isSensitive(at)) return false;
        }
        return isMapped(el);
    },
};
