// The GObject subset a GNOME component class needs, without GObject — ADR 0096 §§ 1–3.
//
// Renderer-free: a per-instance property store, the accessor rule of GJS's `_checkAccessors` /
// `_generateAccessors` (modules/core/_common.js), a signal registry, the binding engine, the
// meta reader behind `registerClass`, and the construction order of `Gtk.Widget.prototype._init`
// (modules/core/overrides/Gtk.js). What a port supplies is a {@link GObjectDoor}: how its
// widgets dispatch and listen for a named event, build a widget from a tree and take the built
// children. Real `gi://GObject` is the oracle of `@gjsify/adwaita-core/conformance`'s
// `GOBJECT_VECTORS`; a behaviour that is not in them is not claimed.
//
// THE SUBSET IS A BOUNDARY, NOT A DEFAULT: a meta key, a `vfunc_*` or a signal parameter type
// that ADR 0096 § 2 does not list is refused by name at registration, where GJS would accept it.
//
// THE STORE IS A SEAM (ADR 0105 § 2). Everything above is the subset's own and runs on every
// target. Where an instance's values and handlers actually LIVE is a {@link GObjectEngine}, and
// `createGObject(door, engine)` picks it; {@link PURE_JS_ENGINE} — the WeakMaps in this file — is
// the default on every target and the only one in the browser. Why the split is where it is, and
// what deliberately stays here rather than moving behind it: `engine.ts`.

import type { SharedTreeNode } from './conformance/shared-trees.js';
import { registerGObjectEngine, registeredEngine } from './engine.js';
import type { ForeignClassMeta, GObjectEngine } from './engine.js';

/** What `registerClass` accepts as `Template`: the projected tree of a `?template` import (ADR 0096 § 4). */
export type BlueprintTemplate = SharedTreeNode;

/** The subset asked for something it does not list. `feature` is the name that was refused. */
export class UnsupportedGObjectError extends Error {
    readonly feature: string;

    constructor(feature: string, message: string) {
        super(message);
        this.name = 'UnsupportedGObjectError';
        this.feature = feature;
    }
}

// --- Types and param specs -------------------------------------------------------------------

/** An opaque GType token: it names a type and proves nothing else. */
export interface GType {
    readonly name: string;
}

const KNOWN_TYPES = new WeakSet<object>();

function makeType(name: string): GType {
    const type = Object.freeze({ name });
    KNOWN_TYPES.add(type);
    return type;
}

const CLASS_TYPES = new WeakMap<object, GType>();

/** The token of a class a port ships itself, made once per class: its `$gtype`. */
export function gtypeOf(klass: { readonly name: string; readonly GTypeName?: string }): GType {
    let type = CLASS_TYPES.get(klass);
    if (type === undefined) CLASS_TYPES.set(klass, (type = makeType(klass.GTypeName ?? klass.name)));
    return type;
}

export const TYPE_STRING = makeType('gchararray');
export const TYPE_BOOLEAN = makeType('gboolean');
export const TYPE_INT = makeType('gint');
export const TYPE_UINT = makeType('guint');
export const TYPE_DOUBLE = makeType('gdouble');
/**
 * `G_TYPE_OBJECT` — the value type of an object-kind property that takes ANY GObject
 * ({@link ParamSpec.object}). A property that takes one interface names the interface instead.
 */
export const TYPE_OBJECT = makeType('GObject');

// --- Interfaces: a NAMED subset, not a mechanism (ADR 0122 § 2) -------------------------------
//
// `Implements` is the one meta key whose value decides whether it is in the subset: a class may
// implement `Gio.ListModel` and NOTHING else, and a second interface is refused BY NAME at
// registration, where GJS would accept it. The reason is the same one ADR 0096 § 2 gives for
// every other boundary — what is not in `ACCEPTED_INTERFACES` has no vector, and a mechanism that
// would accept any interface would be claiming behaviour nobody measured against real GJS.
//
// AN INTERFACE IS DATA HERE, NOT A TYPE. GJS installs an interface's methods on the implementor's
// prototype, routed to the `vfunc_*` the class defines, and its signals into the class's signal
// table; `instanceof` answers from the interface list. That is all a token below says, and all
// this file does with one. Measured against GJS 1.88.01: the methods and the emitter ARE
// installed, the interface's PROPERTIES are not, and a class that lists an interface without
// defining every one of its vfuncs throws at registration.

/** What an interface token carries; the token itself is {@link GInterface}. */
export interface GInterfaceInfo {
    /** The GIR spelling, as it reads in a refusal and in `items_changed`'s arity message. */
    readonly name: string;
    readonly gtype: GType;
    /** The `vfunc_*` an implementor MUST define. */
    readonly vfuncs: readonly string[];
    /** Instance method → the `vfunc_*` it calls through. */
    readonly methods: Readonly<Record<string, string>>;
    /** Instance method → the signal it emits, with that signal's arity enforced. */
    readonly emitters: Readonly<Record<string, string>>;
    /** The signals the interface brings into the implementor's own signal table. */
    readonly signals: Readonly<Record<string, readonly GType[]>>;
}

/**
 * One interface of the subset — the value a class puts in `Implements`, and the right-hand side
 * of `instanceof`.
 *
 * It is callable-shaped so `x instanceof ListModel` type-checks like any other `instanceof`;
 * calling or constructing it throws, because an interface is not a class.
 */
export type GInterface = GInterfaceInfo & (abstract new (...args: never[]) => object);

const INTERFACES = new WeakSet<object>();

function makeInterface(info: GInterfaceInfo): GInterface {
    const token = function () {
        throw new TypeError(`${info.name} is an interface; it cannot be constructed`);
    } as unknown as GInterface;
    for (const [key, value] of Object.entries(info)) {
        Object.defineProperty(token, key, { value, enumerable: true });
    }
    Object.defineProperty(token, Symbol.hasInstance, {
        value: (value: unknown): boolean =>
            typeof value === 'object' && value !== null && implementsInterface(value, token),
    });
    INTERFACES.add(token);
    return Object.freeze(token);
}

function isInterface(value: unknown): value is GInterface {
    return typeof value === 'function' && INTERFACES.has(value);
}

/**
 * `Gio.ListModel` — the portable list model's interface, and the whole of the subset's interface
 * support (ADR 0122 § 2).
 *
 * `items-changed` is an ordinary declared signal of every implementor, so an engine that knows
 * nothing about interfaces registers and emits it like any other; `items_changed()` is the
 * emitter GIR gives it, down to the arity message real GJS produces for a short call.
 */
export const ListModel: GInterface = makeInterface({
    name: 'Gio.ListModel',
    gtype: makeType('GListModel'),
    vfuncs: ['vfunc_get_item_type', 'vfunc_get_n_items', 'vfunc_get_item'],
    methods: {
        get_item_type: 'vfunc_get_item_type',
        get_n_items: 'vfunc_get_n_items',
        get_item: 'vfunc_get_item',
    },
    emitters: { items_changed: 'items-changed' },
    signals: { 'items-changed': [TYPE_UINT, TYPE_UINT, TYPE_UINT] },
});

/** Every interface a registered class may implement. One entry; the rest is refused by name. */
const ACCEPTED_INTERFACES: readonly GInterface[] = [ListModel];

/** Whether `instance`'s class chain declares `iface` — what `instanceof ListModel` answers. */
export function implementsInterface(instance: object, iface: GInterface): boolean {
    for (const info of chainOfInstance(instance)) {
        if (info.interfaces.includes(iface)) return true;
    }
    return false;
}

/** What a `Implements` entry is called in a refusal: the token's GIR name, else whatever it is. */
function describeInterface(value: unknown): string {
    if (isInterface(value)) return value.name;
    const named = (value as { name?: unknown } | null | undefined)?.name;
    return typeof named === 'string' && named.length > 0 ? named : String(value);
}

/** What a `Value` holds, readable by the other modules of this subset (`gdk.ts`) and by no port. */
const VALUE_STATE = new WeakMap<object, { type: GType; string: string | null }>();

/**
 * `GObject.Value`, string-only (ADR 0096 Amendment 2). `init` takes `TYPE_STRING`; any other type
 * is refused by name. Real GObject logs a CRITICAL for `get_*`/`set_*` on an uninitialised value and
 * returns the type's zero; this subset returns `null` / does nothing, without logging.
 */
export class Value {
    init(type: GType): this {
        if (type !== TYPE_STRING) {
            throw new UnsupportedGObjectError(
                `GObject.Value of ${describeType(type)}`,
                `GObject.Value holds only TYPE_STRING in this subset (ADR 0096 Amendment 2); '${describeType(type)}' is not supported`,
            );
        }
        VALUE_STATE.set(this, { type, string: null });
        return this;
    }

    set_string(value: string | null): void {
        const state = VALUE_STATE.get(this);
        if (value !== null && typeof value !== 'string') {
            throw new TypeError(`Expected type string for argument 'v_string' but got type ${typeof value}`);
        }
        if (state) state.string = value;
    }

    get_string(): string | null {
        return VALUE_STATE.get(this)?.string ?? null;
    }
}

/** The type and string of an initialised `Value`, or `null`: how `gdk.ts` copies one. */
export function readValue(value: unknown): { type: GType; string: string | null } | null {
    const state = typeof value === 'object' && value !== null ? VALUE_STATE.get(value) : undefined;
    return state ? { ...state } : null;
}

const SIGNAL_PARAM_TYPES: readonly GType[] = [TYPE_STRING, TYPE_BOOLEAN, TYPE_INT, TYPE_UINT, TYPE_DOUBLE];

export const ParamFlags = {
    READABLE: 1,
    WRITABLE: 2,
    READWRITE: 3,
    CONSTRUCT: 4,
    CONSTRUCT_ONLY: 8,
} as const;

export type ParamKind = 'boolean' | 'string' | 'int' | 'uint' | 'double' | 'object';

export class ParamSpec {
    readonly kind: ParamKind;
    readonly name: string;
    readonly nick: string;
    readonly blurb: string;
    readonly flags: number;
    readonly minimum?: number;
    readonly maximum?: number;
    /** An object-kind property's value type: {@link TYPE_OBJECT} or the one interface it takes. */
    readonly valueType?: GType | GInterface;
    private readonly defaultValue: unknown;

    private constructor(
        kind: ParamKind,
        name: string,
        nick: string,
        blurb: string,
        flags: number,
        defaultValue: unknown,
        minimum?: number,
        maximum?: number,
        valueType?: GType | GInterface,
    ) {
        this.kind = kind;
        this.name = name;
        this.nick = nick;
        this.blurb = blurb;
        this.flags = flags;
        this.defaultValue = defaultValue;
        this.minimum = minimum;
        this.maximum = maximum;
        this.valueType = valueType;
    }

    static boolean(name: string, nick: string, blurb: string, flags: number, defaultValue: boolean): ParamSpec {
        return new ParamSpec('boolean', name, nick, blurb, flags, defaultValue);
    }

    static string(name: string, nick: string, blurb: string, flags: number, defaultValue: string | null): ParamSpec {
        return new ParamSpec('string', name, nick, blurb, flags, defaultValue);
    }

    static int(
        name: string,
        nick: string,
        blurb: string,
        flags: number,
        minimum: number,
        maximum: number,
        defaultValue: number,
    ): ParamSpec {
        return new ParamSpec('int', name, nick, blurb, flags, defaultValue, minimum, maximum);
    }

    static uint(
        name: string,
        nick: string,
        blurb: string,
        flags: number,
        minimum: number,
        maximum: number,
        defaultValue: number,
    ): ParamSpec {
        return new ParamSpec('uint', name, nick, blurb, flags, defaultValue, minimum, maximum);
    }

    static double(
        name: string,
        nick: string,
        blurb: string,
        flags: number,
        minimum: number,
        maximum: number,
        defaultValue: number,
    ): ParamSpec {
        return new ParamSpec('double', name, nick, blurb, flags, defaultValue, minimum, maximum);
    }

    /**
     * `GObject.ParamSpec.object` — a property that holds another GObject, or `null`.
     *
     * `valueType` is {@link TYPE_OBJECT} for "any GObject" or an interface token for a property
     * that takes only implementors of it (`Adw.ComboRow:model`, which takes a `Gio.ListModel`).
     * The default is ALWAYS `null`: `g_param_spec_object` has no other, and a write that does
     * not satisfy `valueType` throws rather than being stored (ADR 0122 § 6).
     */
    static object(name: string, nick: string, blurb: string, flags: number, valueType: GType | GInterface): ParamSpec {
        if (valueType !== TYPE_OBJECT && !isInterface(valueType)) {
            throw new UnsupportedGObjectError(
                'ParamSpec.object',
                `GObject.ParamSpec.object('${name}'): the value type '${describeInterface(valueType)}' is outside the ` +
                    'GObject subset; an object property takes TYPE_OBJECT or one interface of the subset (ADR 0122 § 2).',
            );
        }
        return new ParamSpec('object', name, nick, blurb, flags, null, undefined, undefined, valueType);
    }

    get_default_value(): unknown {
        return this.defaultValue;
    }
}

/** How a `valueType` reads in GJS's own "expected" message: an interface by its GType name. */
function valueTypeName(valueType: GType | GInterface): string {
    return isInterface(valueType) ? valueType.gtype.name : valueType.name;
}

/**
 * The type check `g_object_set_property` does before a value reaches the store — the ONE place a
 * declared property refuses a value, so every object-kind property refuses the same way.
 *
 * Only object-kind specs have anything to check: the other five kinds take what GJS's generated
 * accessors take, which is anything (`_generateAccessors` stores without converting, and the
 * subset's vectors hold it to that). The messages are the ones real GJS produces for a C object
 * property, measured on `Gtk.DropDown:model` under GJS 1.88.01 / GTK 4.22.5 — a JS-registered
 * class is NOT an oracle for them, because GJS's auto-accessors skip the GValue conversion that
 * raises them. The pointer GJS prints in the "not a subclass" message is left out; nothing can
 * match it.
 */
export function checkPropertyValue(spec: ParamSpec, value: unknown): void {
    if (spec.kind !== 'object' || value === null) return;
    const expected = valueTypeName(spec.valueType ?? TYPE_OBJECT);
    if (typeof value !== 'object' && typeof value !== 'function') {
        throw new TypeError(`Wrong type ${typeof value}; object ${expected} expected`);
    }
    const chain = chainOfInstance(value as object);
    if (chain.length === 0) {
        const kind = (value as { constructor?: { name?: string } }).constructor?.name ?? 'Object';
        throw new TypeError(`Object is not a subclass of GObject_Object, it's a ${kind}`);
    }
    const valueType = spec.valueType ?? TYPE_OBJECT;
    if (isInterface(valueType) && !implementsInterface(value as object, valueType)) {
        throw new TypeError(`Object is of type ${chain[0]!.typeName} - cannot convert to ${expected}`);
    }
}

/** GJS's own symbols, so a class written in the field form (`static [GObject.properties] = …`) registers. */
export const META_SYMBOLS = {
    GTypeName: Symbol('GType name'),
    GTypeFlags: Symbol('GType flags'),
    interfaces: Symbol('GType interfaces'),
    properties: Symbol('GObject properties'),
    signals: Symbol('GObject signals'),
    requires: Symbol('GObject interface requires'),
    template: Symbol('GTK widget template'),
    cssName: Symbol('GTK widget CSS name'),
    children: Symbol('GTK widget template children'),
    internalChildren: Symbol('GTK widget template internal children'),
} as const;

const ACCEPTED_META: Readonly<Record<string, symbol>> = {
    GTypeName: META_SYMBOLS.GTypeName,
    Template: META_SYMBOLS.template,
    InternalChildren: META_SYMBOLS.internalChildren,
    Properties: META_SYMBOLS.properties,
    Signals: META_SYMBOLS.signals,
    CssName: META_SYMBOLS.cssName,
    // Accepted as a KEY; its entries are held to ACCEPTED_INTERFACES one by one (ADR 0122 § 2).
    Implements: META_SYMBOLS.interfaces,
};

const REFUSED_META: Readonly<Record<string, symbol>> = {
    Children: META_SYMBOLS.children,
    Requires: META_SYMBOLS.requires,
    GTypeFlags: META_SYMBOLS.GTypeFlags,
};

// --- The door --------------------------------------------------------------------------------

/** What a port's widget tree gives back for one built template. */
export interface BuiltTemplate {
    /** The children to attach to the host, in order. */
    readonly children: readonly object[];
    /** Every object the template names with an `id`, for `InternalChildren`. */
    readonly objects: Readonly<Record<string, object>>;
}

export type BindingFlag = 'bidirectional' | 'sync-create' | 'invert-boolean';

/** `GObject.BindingFlags`. */
export const BindingFlags = Object.freeze({ DEFAULT: 0, BIDIRECTIONAL: 1, SYNC_CREATE: 2, INVERT_BOOLEAN: 4 } as const);

/** The `GObject.BindingFlags` bits as the names `bindProperties` takes. */
export function bindingFlagsOf(bits: number): BindingFlag[] {
    const flags: BindingFlag[] = [];
    if (bits & BindingFlags.BIDIRECTIONAL) flags.push('bidirectional');
    if (bits & BindingFlags.SYNC_CREATE) flags.push('sync-create');
    if (bits & BindingFlags.INVERT_BOOLEAN) flags.push('invert-boolean');
    return flags;
}

export interface Binding {
    unbind(): void;
}

/** What the builder of a port is handed: the instance, its handlers and the binding engine. */
export interface TemplateScope {
    /** The template instance — the scope of every handler and the `template` bind source. */
    readonly instance: object;
    /** `_createClosure`: looked up on the instance, bound to `options.object` or the instance. */
    handler(name: string, options?: { object?: object; flags?: readonly string[] }): (...args: unknown[]) => unknown;
    bind(
        source: GObjectInstance,
        sourceProperty: string,
        target: GObjectInstance,
        targetProperty: string,
        flags?: readonly BindingFlag[],
    ): Binding;
}

/** The one thing a port implements over its widget model (ADR 0096 § 1). */
export interface GObjectDoor {
    readonly name: string;
    /** Dispatches the named event on a widget that is not the core's to dispatch. */
    dispatch(target: object, event: string, args: readonly unknown[]): void;
    /** Listens for it; the handler is called `(target, ...args)`. Returns the disconnect. */
    listen(target: object, event: string, handler: (...args: unknown[]) => unknown): () => void;
    /** Creates the widgets of a template, wiring signals and binds through `scope`. */
    createFromTree(tree: BlueprintTemplate, scope: TemplateScope, host: object): BuiltTemplate;
    /** Gives the built children to the host. A port may defer the attach to its own lifecycle. */
    attach(host: object, built: BuiltTemplate): void;
    /** A class was registered: the port defines its element and its `$GTypeName` template entry. */
    register(klass: ClassLike, info: RegisteredClass): void;
}

// --- Registered classes ----------------------------------------------------------------------

export type ClassLike = abstract new (...args: never[]) => object;

export interface RegisteredClass {
    readonly klass: ClassLike;
    readonly typeName: string;
    readonly gtype: GType;
    readonly properties: readonly ParamSpec[];
    /** Signal name → its parameter types; an implemented interface's are merged in. */
    readonly signals: Readonly<Record<string, readonly GType[]>>;
    /** The interfaces of `Implements`, each one of {@link ACCEPTED_INTERFACES}. */
    readonly interfaces: readonly GInterface[];
    readonly template?: BlueprintTemplate;
    readonly internalChildren: readonly string[];
    readonly cssName?: string;
    readonly door: GObjectDoor;
    /** Where instances of this class keep their values and handlers (ADR 0105 § 2). */
    readonly engine: GObjectEngine;
}

const REGISTRY = new WeakMap<object, RegisteredClass>();

export function registeredClassOf(klass: object): RegisteredClass | undefined {
    return REGISTRY.get(klass);
}

/** The registered classes of a constructor's static chain, most derived first. */
function chainOf(klass: unknown): RegisteredClass[] {
    const found: RegisteredClass[] = [];
    for (let each = klass; typeof each === 'function'; each = Object.getPrototypeOf(each)) {
        const info = REGISTRY.get(each);
        if (info) found.push(info);
    }
    return found;
}

function chainOfInstance(instance: object): RegisteredClass[] {
    return chainOf((instance as { constructor: unknown }).constructor);
}

function typeNameOf(instance: object, chain: readonly RegisteredClass[]): string {
    return chain[0]?.typeName ?? (instance as { constructor: { name: string } }).constructor.name;
}

function aliasesOf(name: string): string[] {
    return [name, name.replace(/-/g, '_'), name.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase())];
}

function findProperty(chain: readonly RegisteredClass[], name: string): ParamSpec | undefined {
    for (const info of chain) {
        for (const spec of info.properties) {
            if (aliasesOf(spec.name).includes(name)) return spec;
        }
    }
    return undefined;
}

function findSignal(chain: readonly RegisteredClass[], name: string): readonly GType[] | undefined {
    for (const info of chain) {
        if (Object.prototype.hasOwnProperty.call(info.signals, name)) return info.signals[name];
    }
    return undefined;
}

// --- The instance: property store, signal registry -------------------------------------------

export type SignalHandler = (emitter: GObjectInstance, ...args: unknown[]) => unknown;

/** The instance surface of a registered class (ADR 0096 § 2, "instance API" row). */
export interface GObjectInstance {
    [key: string]: unknown;
    notify(name: string): void;
    connect(signal: string, handler: SignalHandler): number;
    disconnect(id: number): void;
    emit(signal: string, ...args: unknown[]): void;
}

function parseSignal(signal: string): { name: string; detail?: string } {
    const at = signal.indexOf('::');
    return at === -1 ? { name: signal } : { name: signal.slice(0, at), detail: signal.slice(at + 2) };
}

// --- The pure-JS engine: the store this file has always been ----------------------------------

interface InstanceState {
    readonly values: Map<string, unknown>;
    readonly handlers: Map<string, { id: number; handler: SignalHandler }[]>;
    readonly connections: Map<number, () => void>;
    /** The emissions in progress, innermost last: `signal_stop_emission_by_name` marks the last match. */
    readonly emissions: { readonly key: string; stopped: boolean }[];
}

const STATE = new WeakMap<object, InstanceState>();

function stateOf(instance: object): InstanceState {
    let state = STATE.get(instance);
    if (!state) {
        state = {
            values: new Map(),
            handlers: new Map(),
            connections: new Map(),
            emissions: [],
        };
        STATE.set(instance, state);
    }
    return state;
}

function runHandlers(instance: GObjectInstance, key: string, args: readonly unknown[]): void {
    const state = stateOf(instance);
    const emission = { key, stopped: false };
    state.emissions.push(emission);
    try {
        // A copy: a handler may connect or disconnect during the emission.
        for (const { id, handler } of (state.handlers.get(key) ?? []).slice()) {
            if (emission.stopped) break;
            // A handler disconnected by an earlier one of the same emission must not run.
            if (state.connections.has(id)) handler(instance, ...args);
        }
    } finally {
        state.emissions.pop();
    }
}

/**
 * `Implements` on a foreign-parent class: refused by name, on EVERY engine (ADR 0122 § 4). It is
 * the core's refusal rather than each engine's so that route D says the same thing on the engine
 * that could never do it and on the one that merely does not.
 */
export function refuseForeignInterfaces(meta: ForeignClassMeta): void {
    if (meta.Implements === undefined) return;
    throw new UnsupportedGObjectError(
        'Implements',
        `GObject.registerClass: ${meta.GTypeName} uses 'Implements' over a foreign parent class, which route D ` +
            'does not have (ADR 0122 § 4): there is no GType of its own to add an interface to. A widget that ' +
            'needs a Gio.ListModel takes one as a property instead of implementing it.',
    );
}

/**
 * The default {@link GObjectEngine}: per-instance `Map`s behind a `WeakMap`, the only one the
 * browser can have. Registration needs nothing of it — a `$gtype` here is a token, not a GType.
 */
export const PURE_JS_ENGINE: GObjectEngine = {
    name: 'pure-js',

    supportsForeignParentClasses: false,

    registerForeignClass(klass, meta) {
        refuseForeignInterfaces(meta);
        throw new TypeError(
            `The pure-JS GObject engine cannot register '${meta.GTypeName}' (${(klass as { name?: string }).name ?? 'anonymous'}) ` +
                'over a foreign parent class: there is no GType to register it as. Check ' +
                'supportsForeignParentClasses before calling — a caller that reaches this is one that ' +
                'would otherwise have fallen back silently, which is what ADR 0105 refuses.',
        );
    },

    register() {},

    getValue(instance, spec) {
        const { values } = stateOf(instance);
        if (!values.has(spec.name)) values.set(spec.name, spec.get_default_value());
        return values.get(spec.name);
    },

    setValue(instance, spec, value) {
        const { values } = stateOf(instance);
        // An unset slot reads as `undefined`, so the first assignment of a property nobody has
        // read yet counts as a change even when it equals the default — as `_generateAccessors` does.
        const changed = value !== values.get(spec.name);
        values.set(spec.name, value);
        return changed;
    },

    addHandler(instance, id, key, handler) {
        const state = stateOf(instance);
        const list = state.handlers.get(key) ?? [];
        list.push({ id, handler });
        state.handlers.set(key, list);
        state.connections.set(id, () => {
            list.splice(
                list.findIndex((each) => each.id === id),
                1,
            );
        });
    },

    removeHandler(instance, id) {
        const state = stateOf(instance);
        const remove = state.connections.get(id);
        if (!remove) return false;
        state.connections.delete(id);
        remove();
        return true;
    },

    emit(instance, key, args) {
        runHandlers(instance, key, args);
    },

    notify(instance, spec) {
        runHandlers(instance, `notify::${spec.name}`, [spec]);
    },

    stopEmission(instance, key) {
        const { emissions } = stateOf(instance);
        for (let index = emissions.length - 1; index >= 0; index--) {
            const emission = emissions[index]!;
            if (emission.key === key && !emission.stopped) {
                emission.stopped = true;
                return true;
            }
        }
        return false;
    },

    bind(source, sourceProperty, target, targetProperty, flags) {
        return bindProperties(source, sourceProperty, target, targetProperty, flags);
    },
};

/**
 * THE OPT-OUT (ADR 0110 § 1): puts {@link PURE_JS_ENGINE} in the slot, deliberately and in app
 * code, so a target whose default is real GObject runs on the subset instead. Returns it, so a
 * caller that wants to assert on `engine.name` can.
 *
 * It exists because "registered nothing" and "chose the subset" have to be different states on
 * Android, where the first one is a build mistake — see `engine.ts` § "What an EMPTY slot means".
 * Everywhere else it is a no-op in effect and still worth calling: it makes the choice readable,
 * and it freezes the slot against a later opt-in that would then silently not apply.
 *
 * Same placement rule as `useRealGObjectEngine`: a module imported BEFORE the port's.
 */
export function usePureJsGObjectEngine(): GObjectEngine {
    registerGObjectEngine(PURE_JS_ENGINE);
    return PURE_JS_ENGINE;
}

// --- Which engine an instance uses, and the core's own connection book ------------------------

/**
 * Memoised per instance: the engine of its MOST DERIVED registered class, so one instance has one
 * store even where a hierarchy mixes engines. Unregistered objects (a port widget reached through
 * the door) answer the default — they have no properties of their own to hold.
 */
const ENGINES = new WeakMap<object, GObjectEngine>();

function engineOf(instance: object): GObjectEngine {
    let engine = ENGINES.get(instance);
    if (!engine) {
        engine = chainOfInstance(instance)[0]?.engine ?? PURE_JS_ENGINE;
        ENGINES.set(instance, engine);
    }
    return engine;
}

let nextHandlerId = 0;

/**
 * The connections that are NOT the engine's: a signal the subset does not know, listened to on the
 * port's own event system through the door. They share the engine's id space, because
 * `disconnect(id)` is one call that must find either.
 */
const FOREIGN = new WeakMap<object, Map<number, () => void>>();

/**
 * How an object that is no registered class (the GtkSource buffer and view) takes part in
 * `signal_stop_emission_by_name`: it keeps its own emissions and stops the innermost one of the
 * named signal. A registered symbol, so a package that cannot depend on this one can still define it.
 */
export const STOP_EMISSION: unique symbol = Symbol.for('@gjsify/adwaita-core/stop-emission') as never;

export interface StoppableEmitter {
    [STOP_EMISSION](detailedSignal: string): void;
}

function isStoppable(instance: object): instance is StoppableEmitter {
    return typeof (instance as Partial<StoppableEmitter>)[STOP_EMISSION] === 'function';
}

/**
 * `GObject.signal_stop_emission_by_name`: stops the innermost emission in progress of the signal on the
 * instance, so the handlers after the current one do not run. With none in progress GLib warns and
 * does nothing (`g_signal_stop_emission`: "no emission of signal ... to stop").
 */
export function stopEmissionByName(instance: GObjectInstance, detailedSignal: string): void {
    if (typeof instance !== 'object' || instance === null) {
        throw new TypeError('GObject.signal_stop_emission_by_name: not a GObject instance');
    }
    if (isStoppable(instance)) {
        instance[STOP_EMISSION](detailedSignal);
        return;
    }
    const chain = chainOfInstance(instance);
    const typeName = typeNameOf(instance, chain);
    const { name, detail } = parseSignal(detailedSignal);
    let key: string | undefined;
    if (name === 'notify' && detail !== undefined) {
        const spec = findProperty(chain, detail);
        if (spec) key = `notify::${spec.name}`;
    } else if (detail === undefined && findSignal(chain, name)) key = name;
    if (key === undefined) {
        if (!chain[0])
            throw new UnsupportedGObjectError(
                'signal_stop_emission_by_name',
                `'${detailedSignal}' on '${typeName}' is not a signal of a registered class; only those can be stopped.`,
            );
        console.warn(`signal '${detailedSignal}' is invalid for instance of type '${typeName}'`);
        return;
    }
    if (engineOf(instance).stopEmission(instance, key)) return;
    console.warn(`no emission of signal "${detailedSignal}" to stop for instance of type '${typeName}'`);
}

export function connectInstance(instance: GObjectInstance, signal: string, handler: SignalHandler): number {
    const chain = chainOfInstance(instance);
    const typeName = typeNameOf(instance, chain);
    const { name, detail } = parseSignal(signal);
    const own = (key: string): number => {
        const id = ++nextHandlerId;
        engineOf(instance).addHandler(instance, id, key, handler);
        return id;
    };
    const foreign = (): number => {
        const door = chain[0]?.door;
        if (!door) throw new Error(`No signal '${signal}' on object '${typeName}'`);
        const id = ++nextHandlerId;
        const unlisten = door.listen(instance, signal, handler as (...args: unknown[]) => unknown);
        let book = FOREIGN.get(instance);
        if (!book) FOREIGN.set(instance, (book = new Map()));
        book.set(id, unlisten);
        return id;
    };
    if (name === 'notify') {
        if (detail === undefined) {
            throw new UnsupportedGObjectError(
                'connect("notify")',
                `connect('notify') without a property is outside the GObject subset; connect 'notify::<property>' on '${typeName}'.`,
            );
        }
        const spec = findProperty(chain, detail);
        return spec ? own(`notify::${spec.name}`) : foreign();
    }
    if (findSignal(chain, name)) {
        if (detail !== undefined) throw new Error(`Signal '${name}' on object '${typeName}' has no detail`);
        return own(name);
    }
    return foreign();
}

export function disconnectInstance(instance: GObjectInstance, id: number): void {
    const unlisten = FOREIGN.get(instance)?.get(id);
    if (unlisten) {
        FOREIGN.get(instance)!.delete(id);
        unlisten();
        return;
    }
    if (engineOf(instance).removeHandler(instance, id)) return;
    throw new Error(`No handler with id ${id} is connected to ${String(instance)}`);
}

export function emitInstance(instance: GObjectInstance, signal: string, ...args: unknown[]): void {
    const chain = chainOfInstance(instance);
    const typeName = typeNameOf(instance, chain);
    const types = findSignal(chain, signal);
    if (types) {
        if (args.length !== types.length) {
            throw new Error(`Signal '${signal}' on ${typeName} requires ${types.length} args got ${args.length}`);
        }
        engineOf(instance).emit(instance, signal, args);
        return;
    }
    const door = chain[0]?.door;
    if (!door) throw new Error(`No signal '${signal}' on object '${typeName}'`);
    door.dispatch(instance, signal, args);
}

export function notifyInstance(instance: GObjectInstance, name: string): void {
    const chain = chainOfInstance(instance);
    const spec = findProperty(chain, name);
    if (spec) {
        engineOf(instance).notify(instance, spec);
        return;
    }
    const door = chain[0]?.door;
    if (!door) throw new Error(`No property ${name} on ${typeNameOf(instance, chain)}`);
    door.dispatch(instance, `notify::${name}`, []);
}

// --- Accessors: GJS's `_checkAccessors` / `_generateAccessors` -------------------------------

function generateAccessors(spec: ParamSpec, existing: PropertyDescriptor | undefined): PropertyDescriptor {
    const { name, flags } = spec;
    const readable = flags & ParamFlags.READABLE;
    const writable = flags & ParamFlags.WRITABLE;
    const descriptor: PropertyDescriptor = existing ?? {
        configurable: true,
        enumerable: true,
    };

    if (readable && writable) {
        if (!descriptor.get && !descriptor.set) {
            descriptor.get = function (this: object) {
                return engineOf(this).getValue(this, spec);
            };
            descriptor.set = function (this: GObjectInstance, value: unknown) {
                checkPropertyValue(spec, value);
                // The engine answers whether that CHANGED anything; one notify per change.
                if (engineOf(this).setValue(this, spec, value)) this.notify(name);
            };
        } else if (!descriptor.get) {
            descriptor.get = function () {
                throw new Error(`setter defined without getter for property ${name}`);
            };
        } else if (!descriptor.set) {
            descriptor.set = function () {
                throw new Error(`getter defined without setter for property ${name}`);
            };
        }
    } else if (readable && !descriptor.get) {
        descriptor.get = function () {
            throw new Error(`missing getter for read-only property ${name}`);
        };
    } else if (writable && !descriptor.set) {
        descriptor.set = function () {
            throw new Error(`missing setter for write-only property ${name}`);
        };
    }
    return descriptor;
}

function checkAccessors(proto: object, spec: ParamSpec): void {
    const { name, flags } = spec;
    if (flags & ParamFlags.CONSTRUCT_ONLY) return;

    const [, underscoreName, camelName] = aliasesOf(name);
    const own = (key: string) => Object.getOwnPropertyDescriptor(proto, key);
    let descriptor = own(name);
    const dashDescriptor = descriptor;
    const isCompound = name.includes('-');
    let underscoreDescriptor: PropertyDescriptor | undefined;
    let camelDescriptor: PropertyDescriptor | undefined;
    if (isCompound) {
        underscoreDescriptor = own(underscoreName);
        camelDescriptor = own(camelName);
        descriptor ??= underscoreDescriptor;
        descriptor ??= camelDescriptor;
    }

    const readable = flags & ParamFlags.READABLE;
    const writable = flags & ParamFlags.WRITABLE;
    if (!descriptor || (readable && !descriptor.get) || (writable && !descriptor.set)) {
        descriptor = generateAccessors(spec, descriptor);
    }

    if (!dashDescriptor) Object.defineProperty(proto, name, descriptor);
    if (isCompound) {
        if (!underscoreDescriptor) Object.defineProperty(proto, underscoreName, descriptor);
        if (!camelDescriptor) Object.defineProperty(proto, camelName, descriptor);
    }
}

/** A construct-only property has no accessor on the class; the instance carries the value it was built with. */
function defineConstructOnly(instance: object, spec: ParamSpec, value: unknown): void {
    const engine = engineOf(instance);
    checkPropertyValue(spec, value);
    // The write itself notifies nothing: construction is not a change anyone could have seen.
    engine.setValue(instance, spec, value);
    for (const alias of new Set(aliasesOf(spec.name))) {
        Object.defineProperty(instance, alias, {
            get: () => engine.getValue(instance, spec),
            enumerable: true,
            configurable: true,
        });
    }
}

// --- Binding engine --------------------------------------------------------------------------

/**
 * `g_object_bind_property` for the three flags the template builders need. The target follows the
 * source on every `notify::<source property>`; `bidirectional` makes the source follow the target
 * back, `invert-boolean` negates what crosses, `sync-create` transfers once at bind time.
 */
export function bindProperties(
    source: GObjectInstance,
    sourceProperty: string,
    target: GObjectInstance,
    targetProperty: string,
    flags: readonly BindingFlag[] = [],
): Binding {
    const invert = flags.includes('invert-boolean');
    let transferring = false;
    const transfer = (from: GObjectInstance, fromProperty: string, to: GObjectInstance, toProperty: string) => () => {
        // The follower's own notification would otherwise come straight back.
        if (transferring) return;
        transferring = true;
        try {
            const value = from[fromProperty];
            to[toProperty] = invert ? !value : value;
        } finally {
            transferring = false;
        }
    };

    const forward = transfer(source, sourceProperty, target, targetProperty);
    const connections: [GObjectInstance, number][] = [[source, source.connect(`notify::${sourceProperty}`, forward)]];
    if (flags.includes('bidirectional')) {
        const back = transfer(target, targetProperty, source, sourceProperty);
        connections.push([target, target.connect(`notify::${targetProperty}`, back)]);
    }
    if (flags.includes('sync-create')) forward();

    return {
        unbind() {
            for (const [instance, id] of connections.splice(0)) instance.disconnect(id);
        },
    };
}

// --- Handlers: GJS's `_createClosure` --------------------------------------------------------

export function createClosure(
    thisArg: object,
    handlerName: string,
    swapped: boolean,
    connectObject?: object,
): (...args: unknown[]) => unknown {
    const target = connectObject ?? thisArg;
    if (swapped) throw new UnsupportedGObjectError('swapped', 'Unsupported template signal flag "swapped"');
    const handler = (thisArg as Record<string, unknown>)[handlerName];
    if (typeof handler === 'undefined') {
        throw new Error(`A handler called ${handlerName} was not defined on ${String(thisArg)}`);
    }
    return (handler as (...args: unknown[]) => unknown).bind(target);
}

function scopeOf(instance: object): TemplateScope {
    const engine = engineOf(instance);
    return {
        instance,
        handler: (name, options) =>
            createClosure(instance, name, options?.flags?.includes('swapped') ?? false, options?.object),
        bind: (source, sourceProperty, target, targetProperty, flags) =>
            engine.bind(source, sourceProperty, target, targetProperty, flags ?? []),
    };
}

// --- Construction: the order of `Gtk.Widget.prototype._init` ---------------------------------

/**
 * Runs ADR 0096 § 3 steps 4–5 for a registered instance, in GJS's order: every template of the
 * class chain is built first (base first), then the properties are set, and only then
 * is each `InternalChildren` id installed as `this._<id>`. So `this._x` is `undefined` inside a
 * property setter that runs during construction and defined once `super(params)` returns.
 *
 * Returns the params that are not declared properties, for the port's own construct bag.
 */
export function constructRegistered(
    instance: object,
    params: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
    const chain = chainOfInstance(instance);
    const rest: Record<string, unknown> = {};
    const given = new Map<ParamSpec, unknown>();
    for (const [key, value] of Object.entries(params)) {
        const spec = findProperty(chain, key);
        if (spec) given.set(spec, value);
        else rest[key] = value;
    }

    const built: [RegisteredClass, BuiltTemplate][] = [];
    for (const info of [...chain].reverse()) {
        if (info.template) {
            built.push([info, info.door.createFromTree(info.template, scopeOf(instance), instance)]);
        }
    }

    for (const info of chain) {
        for (const spec of info.properties) {
            if (spec.flags & ParamFlags.CONSTRUCT_ONLY) {
                defineConstructOnly(instance, spec, given.has(spec) ? given.get(spec) : spec.get_default_value());
            }
        }
    }
    // `g_object_new_internal` sets EVERY construct property — the given value, else the ParamSpec
    // default — base class first, in declaration order, so a class's own setter runs once even
    // when nothing was passed. The other given properties follow, in the order they were passed.
    for (const info of [...chain].reverse()) {
        for (const spec of info.properties) {
            if (spec.flags & ParamFlags.CONSTRUCT && !(spec.flags & ParamFlags.CONSTRUCT_ONLY)) {
                (instance as Record<string, unknown>)[spec.name] = given.has(spec)
                    ? given.get(spec)
                    : spec.get_default_value();
            }
        }
    }
    for (const [spec, value] of given) {
        if (!(spec.flags & (ParamFlags.CONSTRUCT | ParamFlags.CONSTRUCT_ONLY))) {
            (instance as Record<string, unknown>)[spec.name] = value;
        }
    }

    const children = new Set<string>();
    for (const [info, template] of built) {
        for (const id of info.internalChildren) {
            const child = template.objects[id];
            if (child === undefined) {
                throw new Error(`Template of ${info.typeName} has no child object '${id}' for InternalChildren`);
            }
            // A widget of a port is a JavaScript object with members of its own. In GJS none of them is
            // on the instance, so a child `sync` over the port's `_sync()` works there and breaks here.
            const member = `_${id.replace(/-/g, '_')}`;
            const taken = children.has(member) ? undefined : (instance as Record<string, unknown>)[member];
            if (typeof taken === 'function') {
                throw new Error(
                    `The child '${id}' of ${info.typeName} would replace the method ${member}() its widget is built with. ` +
                        'Give the child another id.',
                );
            }
            children.add(member);
            (instance as Record<string, unknown>)[member] = child;
        }
        info.door.attach(instance, template);
    }
    return rest;
}

// --- registerClass: the meta reader ----------------------------------------------------------

export interface SignalMeta {
    param_types?: readonly GType[];
    [refused: string]: unknown;
}

export interface ClassMeta {
    GTypeName?: string;
    Template?: unknown;
    InternalChildren?: readonly string[];
    Properties?: Readonly<Record<string, ParamSpec>>;
    Signals?: Readonly<Record<string, SignalMeta>>;
    CssName?: string;
    [refused: string]: unknown;
}

export interface RegisterClass {
    <T extends ClassLike>(meta: ClassMeta, klass: T): T;
    <T extends ClassLike>(klass: T): T;
}

type Klass = { prototype: object; name: string } & Record<PropertyKey, unknown>;

const own = (target: object, key: PropertyKey): boolean => Object.prototype.hasOwnProperty.call(target, key);

/** A core class declares the GIR type its `vfunc_*` are listed under in {@link UNLOCKED_VFUNCS}. */
export const GIR_TYPE = Symbol('GIR type');

/**
 * The `vfunc_*` a registered class may override (ADR 0098 § 1a), keyed by the GIR class that declares
 * them. Every other `vfunc_*` is refused by name. An entry needs a vector of `APPLICATION_VECTORS`
 * (`unlocks`) that holds on real GJS; `application.spec.ts` fails an entry without one.
 */
export const UNLOCKED_VFUNCS: Readonly<Record<string, readonly string[]>> = {
    'Gio.Application': ['vfunc_startup', 'vfunc_activate'],
    // Proven by the gutter paint vectors of `@gjsify/gtksource-core` (ADR 0103), against real GtkSource.
    'GtkSource.GutterRenderer': ['vfunc_query_data'],
};

/** The vfuncs unlocked for a class: the lists of every GIR type on its static chain, itself included. */
function unlockedVfuncsOf(klass: object): Set<string> {
    const found = new Set<string>();
    for (let each: unknown = klass; typeof each === 'function'; each = Object.getPrototypeOf(each)) {
        const girType = own(each, GIR_TYPE) ? (each as unknown as Record<symbol, unknown>)[GIR_TYPE] : undefined;
        if (typeof girType === 'string') for (const name of UNLOCKED_VFUNCS[girType] ?? []) found.add(name);
    }
    return found;
}

function refusal(className: string, feature: string, detail = ''): UnsupportedGObjectError {
    return new UnsupportedGObjectError(
        feature,
        `GObject.registerClass: ${className} uses '${feature}'${detail}, which is outside the GObject subset (ADR 0096 § 2).`,
    );
}

function describeType(type: unknown): string {
    return (type as { name?: unknown } | null | undefined)?.name?.toString() ?? String(type);
}

/** `Implements` → the interfaces of the subset, refusing every other entry BY NAME. */
function readInterfaces(className: string, declared: unknown): readonly GInterface[] {
    if (declared === undefined) return [];
    if (!Array.isArray(declared)) {
        throw refusal(className, 'Implements', ' with a value that is not an array of interfaces');
    }
    const accepted = ACCEPTED_INTERFACES.map((each) => each.name).join(', ');
    return declared.map((entry: unknown) => {
        if (!ACCEPTED_INTERFACES.includes(entry as GInterface)) {
            throw refusal(
                className,
                'Implements',
                ` with the interface '${describeInterface(entry)}' (only ${accepted})`,
            );
        }
        return entry as GInterface;
    });
}

/**
 * An implementor must DEFINE every vfunc of the interface it lists — the subset's own check, and
 * one of the few places it is deliberately NOT GJS-identical.
 *
 * Measured on GJS 1.88.01 / GTK 4.22.5: a class that lists `Gio.ListModel` and omits
 * `vfunc_get_n_items` REGISTERS, and the first `get_n_items()` call SEGFAULTS the process — the
 * interface vtable slot stays null and the C caller jumps through it. There is no behaviour there
 * to be identical to, so the subset refuses at registration instead, naming the interface and the
 * vfunc.
 *
 * Not GJS's `Could not find definition of virtual function X` either, which reads like this one
 * and means the opposite: GJS raises THAT when a class declares a `vfunc_X` no virtual function X
 * matches (measured on a plain `GObject.Object` with `vfunc_get_n_items` and no `Implements`).
 * {@link registerWith}'s UNLOCKED_VFUNCS check is the one that speaks those words here.
 */
function requireInterfaceVfuncs(className: string, proto: object, interfaces: readonly GInterface[]): void {
    for (const iface of interfaces) {
        for (const vfunc of iface.vfuncs) {
            if (typeof (proto as Record<string, unknown>)[vfunc] !== 'function') {
                throw new TypeError(
                    `GObject.registerClass: ${className} implements ${iface.name} without defining ${vfunc}; ` +
                        'every vfunc of an implemented interface must be defined (ADR 0122 § 2).',
                );
            }
        }
    }
}

/**
 * The interface surface on the implementor's prototype: each method calling through to the class's
 * own `vfunc_*`, each emitter emitting the interface's signal with the arity GIR gives it. A class
 * that already has a member of that name keeps it, as GJS's own installation does.
 *
 * The interface's PROPERTIES are deliberately absent — measured on GJS 1.88.01, a JS implementor
 * of `Gio.ListModel` has neither `n_items` nor `item_type`. A type that wants them declares them,
 * which is what `Gtk.StringList` does.
 */
function installInterfaces(proto: object, interfaces: readonly GInterface[]): void {
    const define = (name: string, value: (...args: never[]) => unknown) => {
        if (own(proto, name)) return;
        Object.defineProperty(proto, name, { value, writable: true, configurable: true, enumerable: false });
    };
    for (const iface of interfaces) {
        for (const [method, vfunc] of Object.entries(iface.methods)) {
            define(method, function (this: Record<string, unknown>, ...args: unknown[]) {
                return (this[vfunc] as (...rest: unknown[]) => unknown).apply(this, args);
            } as (...args: never[]) => unknown);
        }
        for (const [method, signal] of Object.entries(iface.emitters)) {
            const arity = iface.signals[signal]?.length ?? 0;
            define(method, function (this: GObjectInstance, ...args: unknown[]) {
                if (args.length < arity) {
                    throw new Error(
                        `method ${iface.name}.${method}: At least ${arity} arguments required, but only ${args.length} passed`,
                    );
                }
                this.emit(signal, ...args.slice(0, arity));
            } as (...args: never[]) => unknown);
        }
    }
}

let anonymousClasses = 0;

function registerWith(door: GObjectDoor, engine: GObjectEngine, args: readonly unknown[]): ClassLike {
    const given = args.length === 2 ? args[1] : args[0];
    if (typeof given !== 'function') throw new TypeError('GObject.registerClass() needs a class');
    const klass = given as unknown as Klass;
    const className = klass.name || 'anonymous class';

    if (args.length === 2) {
        const meta = args[0] as ClassMeta;
        for (const key of Object.keys(meta)) {
            if (!own(ACCEPTED_META, key)) throw refusal(className, key);
        }
        for (const [key, symbol] of Object.entries(ACCEPTED_META)) {
            if (key in meta) klass[symbol] = meta[key];
        }
    }
    for (const [feature, symbol] of Object.entries(REFUSED_META)) {
        if (own(klass, symbol)) throw refusal(className, feature);
    }
    const interfaces = readInterfaces(
        className,
        own(klass, META_SYMBOLS.interfaces) ? klass[META_SYMBOLS.interfaces] : undefined,
    );
    const unlocked = unlockedVfuncsOf(klass);
    for (const iface of interfaces) for (const name of iface.vfuncs) unlocked.add(name);
    for (const target of [klass as object, klass.prototype]) {
        for (const key of Object.getOwnPropertyNames(target)) {
            if (
                key.startsWith('vfunc_') &&
                typeof Object.getOwnPropertyDescriptor(target, key)?.value === 'function' &&
                !unlocked.has(key)
            ) {
                throw refusal(
                    className,
                    key,
                    ' (a virtual function override that UNLOCKED_VFUNCS does not list, ADR 0098 § 1a)',
                );
            }
        }
    }

    requireInterfaceVfuncs(className, klass.prototype, interfaces);

    const declared = (symbol: symbol) => (own(klass, symbol) ? klass[symbol] : undefined);

    const rawName = declared(META_SYMBOLS.GTypeName);
    const typeName = String(rawName ?? `Gjs_${klass.name || `anonymous_${++anonymousClasses}`}`).replace(
        /[^a-z0-9+_-]/gi,
        '_',
    );

    const properties = Object.values((declared(META_SYMBOLS.properties) ?? {}) as Record<string, unknown>).map(
        (spec) => {
            if (!(spec instanceof ParamSpec)) {
                throw new TypeError(`GObject.registerClass: ${className} declares a property that is not a ParamSpec`);
            }
            return spec;
        },
    );

    // An interface's signals are the implementor's own, so they resolve through the registry and
    // the engine registers them like any other — nothing below the core learns the word interface.
    const signals: Record<string, readonly GType[]> = {};
    for (const iface of interfaces) Object.assign(signals, iface.signals);
    for (const [name, meta] of Object.entries((declared(META_SYMBOLS.signals) ?? {}) as Record<string, SignalMeta>)) {
        for (const key of Object.keys(meta)) {
            if (key !== 'param_types') throw refusal(className, `Signals.${name}.${key}`);
        }
        const types = meta.param_types ?? [];
        for (const type of types) {
            if (!SIGNAL_PARAM_TYPES.includes(type)) {
                throw refusal(
                    className,
                    `Signals.${name}.param_types`,
                    ` with the type '${describeType(type)}' (only TYPE_STRING, TYPE_BOOLEAN, TYPE_INT, TYPE_UINT and TYPE_DOUBLE)`,
                );
            }
        }
        signals[name] = types;
    }

    const template = declared(META_SYMBOLS.template);
    if (template !== undefined && (typeof template !== 'object' || template === null)) {
        throw new UnsupportedGObjectError(
            'Template',
            `GObject.registerClass: ${className} has a Template that is not a '?template' value; a string, URI or bytes stay GJS-only (ADR 0096 § 4).`,
        );
    }

    const gtype = makeType(typeName);
    const info: RegisteredClass = {
        klass: klass as unknown as ClassLike,
        typeName,
        gtype,
        properties,
        signals,
        interfaces,
        template: template as BlueprintTemplate | undefined,
        internalChildren: (declared(META_SYMBOLS.internalChildren) ?? []) as readonly string[],
        cssName: declared(META_SYMBOLS.cssName) as string | undefined,
        door,
        engine,
    };

    Object.defineProperty(klass, '$gtype', {
        get: () => gtype,
        enumerable: false,
        configurable: false,
    });
    for (const spec of properties) checkAccessors(klass.prototype, spec);
    installInstanceApi(klass.prototype);
    installInterfaces(klass.prototype, interfaces);
    REGISTRY.set(klass, info);
    // The engine first: the door's `register` may already build objects of this class.
    engine.register(info);
    door.register(info.klass, info);
    return info.klass;
}

/**
 * Registers a core class that is no widget and has no template (`Gio.Application`), so its signals
 * resolve through the registry like a registered class's own. The door is one that names the
 * missing widget model: such a class has no event system to fall through to.
 */
export function registerBaseClass(
    klass: ClassLike,
    typeName: string,
    signals: Readonly<Record<string, readonly GType[]>>,
    properties: readonly ParamSpec[] = [],
    interfaces: readonly GInterface[] = [],
    engine: GObjectEngine = PURE_JS_ENGINE,
): void {
    const missing = (event: string): never => {
        throw new Error(`No signal '${event}' on object '${typeName}'`);
    };
    const gtype = makeType(typeName);
    Object.defineProperty(klass, '$gtype', {
        get: () => gtype,
        enumerable: false,
        configurable: false,
    });
    const checked = readInterfaces(typeName, interfaces.length > 0 ? interfaces : undefined);
    requireInterfaceVfuncs(typeName, klass.prototype, checked);
    const withInterfaceSignals: Record<string, readonly GType[]> = {};
    for (const iface of checked) Object.assign(withInterfaceSignals, iface.signals);
    Object.assign(withInterfaceSignals, signals);
    for (const spec of properties) checkAccessors(klass.prototype, spec);
    installInterfaces(klass.prototype, checked);
    const info: RegisteredClass = {
        klass,
        typeName,
        gtype,
        properties,
        signals: withInterfaceSignals,
        interfaces: checked,
        internalChildren: [],
        engine,
        door: {
            name: typeName,
            dispatch: (_target, event) => missing(event),
            listen: (_target, event) => missing(event),
            createFromTree: () => missing('template'),
            attach() {},
            register() {},
        },
    };
    REGISTRY.set(klass, info);
    engine.register(info);
}

// --- The base class and the namespace --------------------------------------------------------

export type GObjectConstructor = new (params?: Record<string, unknown>) => GObjectInstance;

/** `GObject.Object` for a registered class with no widget model beneath it. */
export class GObjectObject {
    [key: string]: unknown;

    constructor(params?: Record<string, unknown>) {
        const rest = constructRegistered(this, params);
        const unknownKey = Object.keys(rest)[0];
        if (unknownKey !== undefined) {
            throw new Error(`No property ${unknownKey} on ${typeNameOf(this, chainOfInstance(this))}`);
        }
    }

    notify(name: string): void {
        notifyInstance(this as unknown as GObjectInstance, name);
    }

    connect(signal: string, handler: SignalHandler): number {
        return connectInstance(this as unknown as GObjectInstance, signal, handler);
    }

    disconnect(id: number): void {
        disconnectInstance(this as unknown as GObjectInstance, id);
    }

    emit(signal: string, ...args: unknown[]): void {
        emitInstance(this as unknown as GObjectInstance, signal, ...args);
    }
}

/** A port widget that has no `connect` of its own gets the registry's; one that has keeps it. */
function installInstanceApi(proto: object): void {
    for (const name of ['notify', 'connect', 'disconnect', 'emit'] as const) {
        if (typeof (proto as Record<string, unknown>)[name] === 'function') continue;
        Object.defineProperty(proto, name, {
            value: GObjectObject.prototype[name],
            writable: true,
            configurable: true,
            enumerable: false,
        });
    }
}

export interface GObjectNamespace {
    /**
     * Names the {@link GObjectEngine} THIS namespace was built on — `'pure-js'` for the default.
     * The answer to "what actually backs the subset in this app", asked of the only thing that
     * cannot be wrong about it; {@link gobjectEngineName} is the same answer without a handle.
     */
    readonly engineName: string;
    readonly Object: GObjectConstructor;
    readonly registerClass: RegisterClass;
    readonly ParamSpec: typeof ParamSpec;
    readonly ParamFlags: typeof ParamFlags;
    readonly Value: typeof Value;
    readonly TYPE_STRING: GType;
    readonly TYPE_BOOLEAN: GType;
    readonly TYPE_INT: GType;
    readonly TYPE_UINT: GType;
    readonly TYPE_DOUBLE: GType;
    readonly TYPE_OBJECT: GType;
    readonly GTypeName: symbol;
    readonly GTypeFlags: symbol;
    readonly interfaces: symbol;
    readonly properties: symbol;
    readonly signals: symbol;
    readonly requires: symbol;
    readonly __gtkTemplate__: symbol;
    readonly __gtkCssName__: symbol;
    readonly __gtkChildren__: symbol;
    readonly __gtkInternalChildren__: symbol;
    type_ensure(gtype: GType): void;
    signal_stop_emission_by_name(instance: GObjectInstance, detailedSignal: string): void;
}

/**
 * The `GObject` namespace of a port: `registerClass` registers against `door`, and instances of
 * what it registers keep their values and handlers in `engine` (ADR 0105 § 2) — the pure-JS one
 * unless a port passes another. There is no `bind_property` here until a consumer calls it
 * (ADR 0096 § 2); the binding engine is the engine's `bind`, {@link bindProperties} by default.
 */
export function createGObject(door: GObjectDoor, engine: GObjectEngine = PURE_JS_ENGINE): GObjectNamespace {
    return {
        engineName: engine.name,
        Object: GObjectObject as unknown as GObjectConstructor,
        registerClass: ((...args: unknown[]) => registerWith(door, engine, args)) as RegisterClass,
        ParamSpec,
        ParamFlags,
        Value,
        TYPE_STRING,
        TYPE_BOOLEAN,
        TYPE_INT,
        TYPE_UINT,
        TYPE_DOUBLE,
        TYPE_OBJECT,
        GTypeName: META_SYMBOLS.GTypeName,
        GTypeFlags: META_SYMBOLS.GTypeFlags,
        interfaces: META_SYMBOLS.interfaces,
        properties: META_SYMBOLS.properties,
        signals: META_SYMBOLS.signals,
        requires: META_SYMBOLS.requires,
        __gtkTemplate__: META_SYMBOLS.template,
        __gtkCssName__: META_SYMBOLS.cssName,
        __gtkChildren__: META_SYMBOLS.children,
        __gtkInternalChildren__: META_SYMBOLS.internalChildren,
        // `$gtype` is a token; evaluating the class module is all `type_ensure` can prove here.
        type_ensure(gtype) {
            if (!KNOWN_TYPES.has(gtype)) throw new TypeError('GObject.type_ensure: not a GType of this GObject');
        },
        signal_stop_emission_by_name: stopEmissionByName,
    };
}

/**
 * Which engine a namespace built from here would be on — `'pure-js'` unless something called
 * `registerGObjectEngine`. The runtime answer to "is the subset backed by real GObject in this
 * build", for an app that wants to log it or a test that wants to assert it, and the reason no
 * caller ever needs a try/catch to find out.
 *
 * Asking FREEZES the slot, exactly as a port's read does: an answer a later registration would
 * turn into a lie is worse than no answer. See `engine.ts` § "The slot".
 */
export function gobjectEngineName(): string {
    return registeredEngine()?.name ?? PURE_JS_ENGINE.name;
}
