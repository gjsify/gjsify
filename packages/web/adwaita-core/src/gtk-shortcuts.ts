// `Gtk.ShortcutController`, `Gtk.Shortcut`, its triggers and its actions, renderer-free.
//
// WHAT IS HERE: the objects, `parse_string` / `to_string`, and `runShortcuts`, which is
// `gtk_shortcut_controller_run_controllers`: which shortcuts a key triggers and which of them runs.
// WHAT A PORT DOES: it hands the keys in (`ControllerHost.listenShortcuts`: the controller's phase
// and scope are about where a key travels) and says what a widget is ({@link ShortcutHost}).
// A port without both refuses the controller and the actions by name.
//
// A TRUE SUBSET. `Gtk.ShortcutTrigger.trigger`, `print` and `print_label` take a `Gdk.Event` or a
// `GLib.String` and are absent. A key name GDK knows and `gdk-keys.ts` does not THROWS, where GTK
// answers `null` for a string that is no trigger: the two cannot be told apart here.
//
// STATE LIVES IN WEAKMAPS: `GObjectObject`'s constructor sets the properties from inside `super()`,
// before a field initializer could run.
//
// Reference: gtk gtk/gtkshortcutcontroller.c, gtk/gtkshortcut.c, gtk/gtkshortcuttrigger.c,
// gtk/gtkshortcutaction.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { acceleratorName, parseAcceleratorKeyval } from './accelerators.js';
import { ModifierType } from './gdk-input.js';
import {
    consumedModifiers,
    DEFAULT_MOD_MASK,
    GDK_KEYS,
    keyEventMatches,
    keyvalName,
    keyvalOfKeyEvent,
    keyvalToLower,
    type KeyPress,
} from './gdk-keys.js';
import { activateWidgetAction } from './gio-actions.js';
import { MAXUINT32 } from './glib-paths.js';
import {
    GIR_TYPE,
    GObjectObject,
    ListModel,
    ParamFlags,
    ParamSpec,
    registerBaseClass,
    TYPE_OBJECT,
    UnsupportedGObjectError,
    type GType,
} from './gobject.js';
import { PropagationPhase } from './gtk-enums.js';
import type { ControllerHost } from './gtk-event-controllers.js';
import { formatAcceleratorLabel } from './shortcut-format.js';

/** `Gtk.ShortcutScope`. */
export const ShortcutScope = Object.freeze({ LOCAL: 0, MANAGED: 1, GLOBAL: 2 } as const);

/** `Gtk.ShortcutActionFlags`. */
export const ShortcutActionFlags = Object.freeze({ EXCLUSIVE: 1 } as const);

/** `Gdk.KeyMatch`. */
export const KeyMatch = Object.freeze({ NONE: 0, PARTIAL: 1, EXACT: 2 } as const);

/** What the shortcut actions need to know of a port's widgets. */
export interface ShortcutHost {
    /** The parent an action name is resolved through. */
    parentOf(widget: object): object | null | undefined;
    /** `gtk_widget_activate`. */
    activate(widget: object): boolean;
    /** `gtk_widget_mnemonic_activate`; `groupCycling`: another shortcut has the same key. */
    mnemonicActivate(widget: object, groupCycling: boolean): boolean;
    /** Emits an action signal without arguments; an error message when `widget` has no such signal. */
    emitSignal(widget: object, signal: string): string | null;
    /** Sensitive and mapped, the ancestors included: a shortcut of any other widget does not run. */
    isRunnable(widget: object): boolean;
}

let shortcutHost: ShortcutHost | null = null;

/** Puts a port's widgets below every shortcut; returns the host it replaced. A gjsify extra, not GTK. */
export function registerShortcutHost(next: ShortcutHost | null): ShortcutHost | null {
    const previous = shortcutHost;
    shortcutHost = next;
    return previous;
}

function hostFor(typeName: string): ShortcutHost {
    if (shortcutHost === null) {
        throw new UnsupportedGObjectError(typeName, `${typeName}: this platform does not run shortcuts.`);
    }
    return shortcutHost;
}

function requireArgument(value: unknown, name: string): void {
    if (value === null || value === undefined) throw new Error(`Argument ${name} may not be null`);
}

function requireInstance(value: unknown, klass: abstract new (...args: never[]) => object, typeName: string): void {
    if (!(value instanceof klass)) {
        throw new TypeError(`Wrong type ${value === null ? 'null' : typeof value}; object ${typeName} expected`);
    }
}

const CONSTRUCT_ONLY = ParamFlags.READWRITE | ParamFlags.CONSTRUCT_ONLY;

// --- Triggers --------------------------------------------------------------------------------

/** `Gtk.ShortcutTrigger`: when a shortcut runs. */
export abstract class ShortcutTrigger extends GObjectObject {
    static [GIR_TYPE] = 'Gtk.ShortcutTrigger';

    constructor(props?: Record<string, unknown>) {
        super(props);
        if (new.target === ShortcutTrigger) throw new Error('Cannot instantiate abstract type GtkShortcutTrigger');
    }

    /** `gtk_shortcut_trigger_parse_string`: `never`, `_o`, an accelerator, or several joined with `|`. */
    static parse_string(string: string): ShortcutTrigger | null {
        requireArgument(string, 'string');
        if (string.includes('|')) {
            const parts = string.split('|');
            if (parts.includes('')) return null;
            const triggers: ShortcutTrigger[] = [];
            for (const part of parts) {
                const trigger = ShortcutTrigger.parse_string(part);
                if (trigger === null) return null;
                triggers.push(trigger);
            }
            return alternativeOf(triggers);
        }
        if (string === 'never') return NeverTrigger.get();
        const mnemonic = string.startsWith('_');
        const accelerator = mnemonic ? string.slice(1) : string;
        const key = accelerator.slice(accelerator.lastIndexOf('>') + 1);
        // No keysym is named by a character that is no letter or digit, and none has a space in it.
        if ((mnemonic && key !== accelerator) || (mnemonic && key === '') || /^[^A-Za-z0-9]$|\s/.test(key)) return null;
        const parsed = parseAcceleratorKeyval(accelerator);
        if (parsed === null) return null;
        return mnemonic ? MnemonicTrigger.new(parsed.keyval) : KeyvalTrigger.new(parsed.keyval, parsed.modifiers);
    }

    /** `gtk_shortcut_trigger_to_string`. */
    abstract to_string(): string;

    /** `gtk_shortcut_trigger_to_label`; GTK answers in the user's language, this in English. */
    abstract to_label(display?: unknown): string;

    abstract hash(): number;

    /** @internal */
    abstract _matches(event: KeyPress, mnemonics: boolean): boolean;

    /** @internal Compares with a trigger of the same class. */
    abstract _compareTo(other: ShortcutTrigger): number;

    /** `gtk_shortcut_trigger_compare`: never, keyval, mnemonic, alternative, then within the class. */
    compare(trigger2: ShortcutTrigger): number {
        const order = [NeverTrigger, KeyvalTrigger, MnemonicTrigger, AlternativeTrigger];
        const rank = (trigger: ShortcutTrigger) => order.findIndex((klass) => trigger instanceof klass);
        return Math.sign(rank(this) - rank(trigger2)) || this._compareTo(trigger2);
    }

    /** `gtk_shortcut_trigger_equal`. */
    equal(trigger2: ShortcutTrigger): boolean {
        return this === trigger2 || this.compare(trigger2) === 0;
    }
}

/** `Gtk.NeverTrigger`. */
export class NeverTrigger extends ShortcutTrigger {
    static override [GIR_TYPE] = 'Gtk.NeverTrigger';
    static #instance: NeverTrigger | null = null;

    static get(): NeverTrigger {
        return (NeverTrigger.#instance ??= new NeverTrigger());
    }

    to_string(): string {
        return 'never';
    }

    to_label(): string {
        return '';
    }

    hash(): number {
        return 0;
    }

    _matches(): boolean {
        return false;
    }

    _compareTo(): number {
        return 0;
    }
}

const MODIFIER_LABELS: readonly (readonly [number, string])[] = [
    [ModifierType.SHIFT_MASK, 'Shift'],
    [ModifierType.CONTROL_MASK, 'Ctrl'],
    [ModifierType.ALT_MASK, 'Alt'],
    [ModifierType.SUPER_MASK, 'Super'],
    [ModifierType.HYPER_MASK, 'Hyper'],
    [ModifierType.META_MASK, 'Meta'],
];

/** `Gtk.KeyvalTrigger`: a key with exactly these modifiers. */
export class KeyvalTrigger extends ShortcutTrigger {
    static override [GIR_TYPE] = 'Gtk.KeyvalTrigger';

    declare readonly keyval: number;
    declare readonly modifiers: number;

    constructor(props: { keyval?: number; modifiers?: number } = {}) {
        super({ ...props, ...(props.keyval === undefined ? {} : { keyval: storedKeyval(props.keyval) }) });
    }

    static new(keyval: number, modifiers: number): KeyvalTrigger {
        return new KeyvalTrigger({ keyval, modifiers });
    }

    get_keyval(): number {
        return this.keyval;
    }

    get_modifiers(): number {
        return this.modifiers;
    }

    to_string(): string {
        return acceleratorName(this);
    }

    to_label(): string {
        // `gtk_accelerator_print_label` writes the modifiers in this order; the shortcut labels of
        // libadwaita, whose words these are, put Ctrl first.
        const held = MODIFIER_LABELS.filter(([mask]) => this.modifiers & mask).map(([, label]) => label);
        const key = formatAcceleratorLabel(keyvalName(this.keyval), 'other');
        return [...held, key].join('+');
    }

    hash(): number {
        return ((this.modifiers << 24) | (this.modifiers >>> 8) | (this.keyval << 16) | 1) >>> 0;
    }

    _matches(event: KeyPress): boolean {
        return keyEventMatches(event, this.keyval, this.modifiers);
    }

    _compareTo(other: KeyvalTrigger): number {
        return other.modifiers - this.modifiers || this.keyval - other.keyval;
    }
}

/** `Gtk.MnemonicTrigger`: a key while mnemonics are on, which is with Alt held. */
export class MnemonicTrigger extends ShortcutTrigger {
    static override [GIR_TYPE] = 'Gtk.MnemonicTrigger';

    declare readonly keyval: number;

    constructor(props: { keyval?: number } = {}) {
        super({ ...props, ...(props.keyval === undefined ? {} : { keyval: storedKeyval(props.keyval) }) });
    }

    static new(keyval: number): MnemonicTrigger {
        return new MnemonicTrigger({ keyval });
    }

    get_keyval(): number {
        return this.keyval;
    }

    to_string(): string {
        return `<Mnemonic>${keyvalName(this.keyval)}`;
    }

    to_label(): string {
        return keyvalName(this.keyval);
    }

    hash(): number {
        return ((this.keyval << 8) | 2) >>> 0;
    }

    _matches(event: KeyPress, mnemonics: boolean): boolean {
        return mnemonics && storedKeyval(keyvalOfKeyEvent(event)) === this.keyval;
    }

    _compareTo(other: MnemonicTrigger): number {
        return this.keyval - other.keyval;
    }
}

/** A trigger keeps its keyval lowercase: `Gdk.KEY_A` is the key A, with or without Shift. */
function storedKeyval(keyval: number): number {
    return keyval === GDK_KEYS.KEY_ISO_Left_Tab ? GDK_KEYS.KEY_Tab : keyvalToLower(keyval);
}

const ALTERNATIVES = new WeakMap<object, readonly ShortcutTrigger[]>();

/** `Gtk.AlternativeTrigger`: any of its triggers, a `Gio.ListModel` of them. */
export class AlternativeTrigger extends ShortcutTrigger {
    static override [GIR_TYPE] = 'Gtk.AlternativeTrigger';

    declare readonly first: ShortcutTrigger;
    declare readonly second: ShortcutTrigger;
    declare readonly get_item: (position: number) => ShortcutTrigger | null;
    declare readonly get_item_type: () => GType;
    declare readonly get_n_items: () => number;

    constructor(props: { first: ShortcutTrigger; second: ShortcutTrigger }) {
        requireInstance(props?.first ?? null, ShortcutTrigger, 'GtkShortcutTrigger');
        requireInstance(props.second ?? null, ShortcutTrigger, 'GtkShortcutTrigger');
        super(props as unknown as Record<string, unknown>);
        ALTERNATIVES.set(this, [props.first, props.second]);
    }

    static new(first: ShortcutTrigger, second: ShortcutTrigger): AlternativeTrigger {
        return new AlternativeTrigger({ first, second });
    }

    get_first(): ShortcutTrigger {
        return this.first;
    }

    get_second(): ShortcutTrigger {
        return this.second;
    }

    to_string(): string {
        return this.#triggers()
            .map((trigger) => trigger.to_string())
            .join('|');
    }

    to_label(): string {
        return this.#triggers()
            .map((trigger) => trigger.to_label())
            .filter((label) => label !== '')
            .join(', ');
    }

    hash(): number {
        let result = 0;
        for (const trigger of this.#triggers()) {
            result |= trigger.hash();
            result = (result << 5) | (result >>> 27);
        }
        return (result | 3) >>> 0;
    }

    vfunc_get_item_type(): GType {
        return (ShortcutTrigger as unknown as { $gtype: GType }).$gtype;
    }

    vfunc_get_n_items(): number {
        return this.#triggers().length;
    }

    vfunc_get_item(position: number): ShortcutTrigger | null {
        return this.#triggers()[position] ?? null;
    }

    _matches(event: KeyPress, mnemonics: boolean): boolean {
        return this.#triggers().some((trigger) => trigger._matches(event, mnemonics));
    }

    _compareTo(other: AlternativeTrigger): number {
        const mine = this.#triggers();
        const theirs = other.#triggers();
        if (mine.length !== theirs.length) return theirs.length - mine.length;
        for (const [index, trigger] of mine.entries()) {
            const order = trigger.compare(theirs[index]!);
            if (order !== 0) return order;
        }
        return 0;
    }

    #triggers(): readonly ShortcutTrigger[] {
        return ALTERNATIVES.get(this)!;
    }
}

/** `gtk_alternative_trigger_newv`: `a|b|c` is one trigger of three, not a pair of a pair. */
function alternativeOf(triggers: readonly ShortcutTrigger[]): AlternativeTrigger {
    const trigger = new AlternativeTrigger({ first: triggers[0]!, second: triggers[1]! });
    ALTERNATIVES.set(trigger, triggers);
    return trigger;
}

registerBaseClass(ShortcutTrigger, 'GtkShortcutTrigger', {});
registerBaseClass(NeverTrigger as never, 'GtkNeverTrigger', {});
registerBaseClass(KeyvalTrigger as never, 'GtkKeyvalTrigger', {}, [
    ParamSpec.uint('keyval', '', '', CONSTRUCT_ONLY, 0, 0x7fffffff, 0),
    ParamSpec.uint('modifiers', '', '', CONSTRUCT_ONLY, 0, MAXUINT32, 0),
]);
registerBaseClass(MnemonicTrigger as never, 'GtkMnemonicTrigger', {}, [
    ParamSpec.uint('keyval', '', '', CONSTRUCT_ONLY, 0, 0x7fffffff, 0),
]);
registerBaseClass(
    AlternativeTrigger as never,
    'GtkAlternativeTrigger',
    {},
    [
        ParamSpec.object('first', '', '', CONSTRUCT_ONLY, TYPE_OBJECT),
        ParamSpec.object('second', '', '', CONSTRUCT_ONLY, TYPE_OBJECT),
    ],
    [ListModel],
);

// --- Actions ---------------------------------------------------------------------------------

/** `Gtk.ShortcutAction`: what a shortcut does. */
export abstract class ShortcutAction extends GObjectObject {
    static [GIR_TYPE] = 'Gtk.ShortcutAction';

    constructor(props?: Record<string, unknown>) {
        super(props);
        if (new.target === ShortcutAction) throw new Error('Cannot instantiate abstract type GtkShortcutAction');
    }

    /** `gtk_shortcut_action_parse_string`: `nothing`, `activate`, `mnemonic-activate`, `action(…)`, `signal(…)`. */
    static parse_string(string: string): ShortcutAction | null {
        requireArgument(string, 'string');
        if (string === 'nothing') return NothingAction.get();
        if (string === 'activate') return ActivateAction.get();
        if (string === 'mnemonic-activate') return MnemonicAction.get();
        const call = /^(action|signal)\((.*)\)$/s.exec(string);
        if (call === null) return null;
        return call[1] === 'action' ? NamedAction.new(call[2]!) : SignalAction.new(call[2]!);
    }

    /** `gtk_shortcut_action_activate`: whether the action ran. `args` is a `GLib.Variant` or `null`. */
    abstract activate(flags: number, widget: object, args?: unknown): boolean;

    /** `gtk_shortcut_action_to_string`. */
    abstract to_string(): string;
}

/** `Gtk.NothingAction`. */
export class NothingAction extends ShortcutAction {
    static override [GIR_TYPE] = 'Gtk.NothingAction';
    static #instance: NothingAction | null = null;

    static get(): NothingAction {
        return (NothingAction.#instance ??= new NothingAction());
    }

    activate(_flags: number, _widget: object, _args?: unknown): boolean {
        return false;
    }

    to_string(): string {
        return 'nothing';
    }
}

/** `Gtk.ActivateAction`: `gtk_widget_activate`. */
export class ActivateAction extends ShortcutAction {
    static override [GIR_TYPE] = 'Gtk.ActivateAction';
    static #instance: ActivateAction | null = null;

    static get(): ActivateAction {
        return (ActivateAction.#instance ??= new ActivateAction());
    }

    activate(_flags: number, widget: object, _args?: unknown): boolean {
        requireArgument(widget, 'widget');
        return hostFor('Gtk.ActivateAction').activate(widget);
    }

    to_string(): string {
        return 'activate';
    }
}

/** `Gtk.MnemonicAction`: `gtk_widget_mnemonic_activate`, which only focuses when the key is shared. */
export class MnemonicAction extends ShortcutAction {
    static override [GIR_TYPE] = 'Gtk.MnemonicAction';
    static #instance: MnemonicAction | null = null;

    static get(): MnemonicAction {
        return (MnemonicAction.#instance ??= new MnemonicAction());
    }

    activate(flags: number, widget: object, _args?: unknown): boolean {
        requireArgument(widget, 'widget');
        const shared = (flags & ShortcutActionFlags.EXCLUSIVE) === 0;
        return hostFor('Gtk.MnemonicAction').mnemonicActivate(widget, shared);
    }

    to_string(): string {
        return 'mnemonic-activate';
    }
}

export type ShortcutFunc = (widget: object, args: unknown) => unknown;

const CALLBACKS = new WeakMap<object, ShortcutFunc>();

/** `Gtk.CallbackAction`: a function; what it returns says whether the key is handled. */
export class CallbackAction extends ShortcutAction {
    static override [GIR_TYPE] = 'Gtk.CallbackAction';

    static new(callback: ShortcutFunc): CallbackAction {
        if (typeof callback !== 'function') throw new TypeError('Expected function for callback argument callback');
        const action = new CallbackAction();
        CALLBACKS.set(action, callback);
        return action;
    }

    activate(_flags: number, widget: object, args: unknown = null): boolean {
        return Boolean(CALLBACKS.get(this)?.(widget, args));
    }

    to_string(): string {
        return '<callback>';
    }
}

/** `Gtk.SignalAction`: an action signal of the widget (`clicked`, `activate`). */
export class SignalAction extends ShortcutAction {
    static override [GIR_TYPE] = 'Gtk.SignalAction';

    declare readonly signal_name: string;
    declare readonly signalName: string;

    constructor(props: { signal_name?: string; signalName?: string } = {}) {
        super(props);
        if (!this.signal_name) throw new TypeError('Gtk.SignalAction: signal-name must not be empty');
    }

    static new(name: string): SignalAction {
        return new SignalAction({ signal_name: name });
    }

    get_signal_name(): string {
        return this.signal_name;
    }

    activate(_flags: number, widget: object, args: unknown = null): boolean {
        requireArgument(widget, 'widget');
        const host = hostFor('Gtk.SignalAction');
        // None of the action signals the ports have takes an argument.
        const error =
            args === null
                ? host.emitSignal(widget, this.signal_name)
                : `signal '${this.signal_name}' takes no arguments`;
        if (error !== null) console.warn(`Gtk-WARNING **: gtk_signal_action_activate(): ${error}`);
        return error === null;
    }

    to_string(): string {
        return `signal(${this.signal_name})`;
    }
}

/** `Gtk.NamedAction`: an action found from the widget upward, as `Gtk.Actionable` finds it. */
export class NamedAction extends ShortcutAction {
    static override [GIR_TYPE] = 'Gtk.NamedAction';

    declare readonly action_name: string;
    declare readonly actionName: string;

    constructor(props: { action_name?: string; actionName?: string } = {}) {
        super(props);
        if (typeof this.action_name !== 'string') throw new TypeError('Gtk.NamedAction: action-name must be set');
    }

    static new(name: string): NamedAction {
        return new NamedAction({ action_name: name });
    }

    get_action_name(): string {
        return this.action_name;
    }

    activate(_flags: number, widget: object, args: unknown = null): boolean {
        requireArgument(widget, 'widget');
        const host = hostFor('Gtk.NamedAction');
        return activateWidgetAction(widget, this.action_name, (node) => host.parentOf(node), args);
    }

    to_string(): string {
        return `action(${this.action_name})`;
    }
}

registerBaseClass(ShortcutAction, 'GtkShortcutAction', {});
registerBaseClass(NothingAction as never, 'GtkNothingAction', {});
registerBaseClass(ActivateAction as never, 'GtkActivateAction', {});
registerBaseClass(MnemonicAction as never, 'GtkMnemonicAction', {});
registerBaseClass(CallbackAction as never, 'GtkCallbackAction', {});
registerBaseClass(SignalAction as never, 'GtkSignalAction', {}, [
    ParamSpec.string('signal-name', '', '', CONSTRUCT_ONLY, null),
]);
registerBaseClass(NamedAction as never, 'GtkNamedAction', {}, [
    ParamSpec.string('action-name', '', '', CONSTRUCT_ONLY, null),
]);

// --- The shortcut ----------------------------------------------------------------------------

interface ShortcutState {
    trigger: ShortcutTrigger;
    action: ShortcutAction;
    arguments: unknown;
}

const SHORTCUTS = new WeakMap<object, ShortcutState>();

function shortcutState(shortcut: object): ShortcutState {
    let state = SHORTCUTS.get(shortcut);
    if (state === undefined) {
        state = { trigger: NeverTrigger.get(), action: NothingAction.get(), arguments: null };
        SHORTCUTS.set(shortcut, state);
    }
    return state;
}

export interface ShortcutProps {
    trigger?: ShortcutTrigger | null;
    action?: ShortcutAction | null;
    arguments?: unknown;
}

/** `Gtk.Shortcut`: a trigger, an action and the action's arguments. */
export class Shortcut extends GObjectObject {
    static [GIR_TYPE] = 'Gtk.Shortcut';

    constructor(props?: ShortcutProps) {
        super(props as Record<string, unknown> | undefined);
    }

    static new(trigger: ShortcutTrigger | null, action: ShortcutAction | null): Shortcut {
        return new Shortcut({ trigger, action });
    }

    /** `null` means {@link NeverTrigger}. */
    get trigger(): ShortcutTrigger {
        return shortcutState(this).trigger;
    }

    set trigger(value: ShortcutTrigger | null) {
        const trigger = value ?? NeverTrigger.get();
        requireInstance(trigger, ShortcutTrigger, 'GtkShortcutTrigger');
        const state = shortcutState(this);
        if (state.trigger === trigger) return;
        state.trigger = trigger;
        this.notify('trigger');
    }

    /** `null` means {@link NothingAction}. */
    get action(): ShortcutAction {
        return shortcutState(this).action;
    }

    set action(value: ShortcutAction | null) {
        const action = value ?? NothingAction.get();
        requireInstance(action, ShortcutAction, 'GtkShortcutAction');
        const state = shortcutState(this);
        if (state.action === action) return;
        state.action = action;
        this.notify('action');
    }

    /** A `GLib.Variant`, or `null`. */
    get arguments(): unknown {
        return shortcutState(this).arguments;
    }

    set arguments(value: unknown) {
        const state = shortcutState(this);
        const next = value ?? null;
        if (state.arguments === next) return;
        state.arguments = next;
        this.notify('arguments');
    }

    get_trigger(): ShortcutTrigger {
        return this.trigger;
    }

    set_trigger(trigger: ShortcutTrigger | null): void {
        this.trigger = trigger;
    }

    get_action(): ShortcutAction {
        return this.action;
    }

    set_action(action: ShortcutAction | null): void {
        this.action = action;
    }

    get_arguments(): unknown {
        return this.arguments;
    }

    set_arguments(args: unknown): void {
        this.arguments = args;
    }
}

registerBaseClass(Shortcut as never, 'GtkShortcut', {}, [
    ParamSpec.object('trigger', '', '', ParamFlags.READWRITE, TYPE_OBJECT),
    ParamSpec.object('action', '', '', ParamFlags.READWRITE, TYPE_OBJECT),
    // A `GVariant`, which is none of the subset's value kinds; the accessor above takes it as it is.
    ParamSpec.object('arguments', '', '', ParamFlags.READWRITE, TYPE_OBJECT),
]);

// --- The controller --------------------------------------------------------------------------

/** The `Gio.ListModel` half `new_for_model` reads. */
export interface ShortcutModel {
    get_n_items(): number;
    get_item(position: number): unknown;
    connect?(signal: 'items-changed', handler: (model: unknown, ...change: number[]) => void): number;
}

interface ControllerState {
    readonly own: Shortcut[];
    model: ShortcutModel | null;
    widget: object | null;
    detach: (() => void) | null;
    lastActivated: number;
}

const CONTROLLERS = new WeakMap<object, ControllerState>();

export interface ShortcutControllerProps {
    scope?: number;
    mnemonic_modifiers?: number;
    mnemonicModifiers?: number;
    propagation_phase?: number;
    propagationPhase?: number;
    name?: string | null;
    model?: ShortcutModel | null;
}

/** `Gtk.ShortcutController`: runs its shortcuts for the keys its widget, or its window, gets. */
export class ShortcutController extends GObjectObject {
    static [GIR_TYPE] = 'Gtk.ShortcutController';

    declare name: string | null;
    declare scope: number;
    declare mnemonic_modifiers: number;
    declare mnemonicModifiers: number;
    declare propagation_phase: number;
    declare propagationPhase: number;
    declare readonly get_item: (position: number) => Shortcut | null;
    declare readonly get_item_type: () => GType;
    declare readonly get_n_items: () => number;
    declare readonly items_changed: (position: number, removed: number, added: number) => void;

    constructor(props: ShortcutControllerProps = {}) {
        // `model` is write-only in GTK; a construct-only ParamSpec here would make it readable.
        const { model = null, ...rest } = props;
        super(rest as Record<string, unknown>);
        CONTROLLERS.set(this, { own: [], model, widget: null, detach: null, lastActivated: -1 });
        model?.connect?.('items-changed', (_model, position, removed, added) =>
            this.#changed(position!, removed!, added!),
        );
    }

    static new(): ShortcutController {
        return new ShortcutController();
    }

    /** `gtk_shortcut_controller_new_for_model`: `add_shortcut` and `remove_shortcut` then do nothing. */
    static new_for_model(model: ShortcutModel): ShortcutController {
        requireArgument(model, 'model');
        return new ShortcutController({ model });
    }

    add_shortcut(shortcut: Shortcut): void {
        requireArgument(shortcut, 'shortcut');
        requireInstance(shortcut, Shortcut, 'GtkShortcut');
        const state = CONTROLLERS.get(this)!;
        if (state.model !== null) return;
        state.own.push(shortcut);
        this.#changed(state.own.length - 1, 0, 1);
    }

    remove_shortcut(shortcut: Shortcut): void {
        requireArgument(shortcut, 'shortcut');
        const state = CONTROLLERS.get(this)!;
        const at = state.own.indexOf(shortcut);
        if (at === -1) return;
        state.own.splice(at, 1);
        this.#changed(at, 1, 0);
    }

    #changed(position: number, removed: number, added: number): void {
        this.items_changed(position, removed, added);
        if (removed !== added) this.notify('n-items');
    }

    get n_items(): number {
        const state = CONTROLLERS.get(this)!;
        return state.model?.get_n_items() ?? state.own.length;
    }

    get item_type(): GType {
        return TYPE_OBJECT;
    }

    get widget(): object | null {
        return CONTROLLERS.get(this)!.widget;
    }

    get_widget(): object | null {
        return this.widget;
    }

    get_scope(): number {
        return this.scope;
    }

    set_scope(scope: number): void {
        this.scope = scope;
    }

    get_mnemonics_modifiers(): number {
        return this.mnemonic_modifiers;
    }

    set_mnemonics_modifiers(modifiers: number): void {
        this.mnemonic_modifiers = modifiers;
    }

    get_propagation_phase(): number {
        return this.propagation_phase;
    }

    set_propagation_phase(phase: number): void {
        this.propagation_phase = phase;
    }

    get_name(): string | null {
        return this.name;
    }

    set_name(name: string | null): void {
        this.name = name;
    }

    vfunc_get_item_type(): GType {
        return TYPE_OBJECT;
    }

    vfunc_get_n_items(): number {
        return this.n_items;
    }

    vfunc_get_item(position: number): object | null {
        const state = CONTROLLERS.get(this)!;
        return state.model === null ? (state.own[position] ?? null) : (state.model.get_item(position) as object | null);
    }

    /** @internal Moves the controller to `widget`, or takes it off for `null`. */
    static attach(controller: ShortcutController, host: ControllerHost, widget: object | null): void {
        const state = CONTROLLERS.get(controller)!;
        state.detach?.();
        state.detach = null;
        state.widget = null;
        if (widget === null) return;
        if (host.listenShortcuts === undefined) {
            throw new UnsupportedGObjectError(
                'Gtk.ShortcutController',
                'GtkShortcutController: this platform does not report these events.',
            );
        }
        state.widget = widget;
        state.detach = host.listenShortcuts(widget, controller);
    }
}

registerBaseClass(
    ShortcutController as never,
    'GtkShortcutController',
    {},
    [
        ParamSpec.string('name', '', '', ParamFlags.READWRITE, null),
        ParamSpec.object('widget', '', '', ParamFlags.READABLE, TYPE_OBJECT),
        ParamSpec.int('scope', '', '', ParamFlags.READWRITE, 0, 2, ShortcutScope.LOCAL),
        ParamSpec.uint('mnemonic-modifiers', '', '', ParamFlags.READWRITE, 0, MAXUINT32, ModifierType.ALT_MASK),
        ParamSpec.int('propagation-phase', '', '', ParamFlags.READWRITE, 0, 3, PropagationPhase.BUBBLE),
        ParamSpec.uint('n-items', '', '', ParamFlags.READABLE, 0, MAXUINT32, 0),
    ],
    [ListModel],
);

// --- Running ---------------------------------------------------------------------------------

/** Where the round robin of the mnemonics of a manager (a window's shortcuts) stands. */
export interface ShortcutRound {
    lastActivated: number;
}

/**
 * `gtk_shortcut_controller_run_controllers`: runs what `event` triggers among the shortcuts of
 * `controllers`, in order, until an action says it ran. Returns whether one did.
 *
 * One controller is a LOCAL one with its own mnemonic modifiers. A manager (a window) hands in all
 * its MANAGED and GLOBAL controllers at once, as one list, with the `round` it keeps: their own
 * mnemonic modifiers do not count, Alt does (gtkshortcutmanager.c).
 */
export function runShortcuts(
    controllers: readonly ShortcutController[],
    event: KeyPress,
    round: ShortcutRound | null = null,
): boolean {
    if (!event.pressed || controllers.length === 0) return false;
    const host = hostFor('Gtk.ShortcutController');
    const own = controllers[0]!;
    const cycle = round ?? CONTROLLERS.get(own)!;
    const mnemonicModifiers = round === null ? own.mnemonic_modifiers : ModifierType.ALT_MASK;
    const mnemonics = (event.state & ~consumedModifiers(event) & DEFAULT_MOD_MASK) === mnemonicModifiers;

    const all: { shortcut: unknown; widget: object | null }[] = [];
    for (const controller of controllers) {
        for (let at = 0; at < controller.n_items; at++) {
            all.push({ shortcut: controller.get_item(at), widget: controller.widget });
        }
    }
    const found: { index: number; shortcut: Shortcut; widget: object }[] = [];
    for (let i = 0; i < all.length; i++) {
        // Only mnemonics go round: the next press of a shared key starts behind the last one run.
        const index = mnemonics ? (cycle.lastActivated + 1 + i) % all.length : i;
        const { shortcut, widget } = all[index]!;
        if (!(shortcut instanceof Shortcut) || widget === null) continue;
        if (!shortcut.trigger._matches(event, mnemonics) || !host.isRunnable(widget)) continue;
        found.push({ index, shortcut, widget });
    }
    for (const [i, { index, shortcut, widget }] of found.entries()) {
        const flags = i === found.length - 1 ? ShortcutActionFlags.EXCLUSIVE : 0;
        if (!shortcut.action.activate(flags, widget, shortcut.arguments)) continue;
        cycle.lastActivated = index;
        return true;
    }
    return false;
}
