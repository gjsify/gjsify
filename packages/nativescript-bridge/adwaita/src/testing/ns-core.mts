// A RUNTIME DOUBLE OF THE NATIVESCRIPT PLATFORM, so this port's widget classes can be
// constructed off a device — the one thing that stood between the corpus of ADR 0051 and a
// driver on this surface.
//
// WHAT THE OBSTACLE ACTUALLY IS. Every widget module here opens with a value import from
// `@nativescript/core` because each class EXTENDS an NS view, and that package ships no
// platform-neutral module for one: `ui/label/`, `ui/core/view/` and `ui/layouts/grid-layout/`
// each hold `index.android.js`, `index.ios.js` and a `*-common.js`, and no `index.js`.
// Choosing between the two flavours is NativeScript's own platform-aware resolution, not
// Node's and not a bundler's. So `class AdwBanner extends GridLayout` has no base class in
// any runtime that is not a device — which is why every spec in this package drives a pure
// sibling instead, and why ADR 0051 § Amendment 1 withdrew the NativeScript tree driver.
//
// WHY A DOUBLE IS NOT A SECOND IMPLEMENTATION OF ANYTHING. The package ALREADY carries a
// hand-written contract with that platform: `src/ns-core.d.ts`, an ambient `declare module
// '@nativescript/core'` holding the narrow slice these widgets touch, which `gjsify tsc`
// holds every widget against on every run — and which WINS over the real package even when a
// consumer installs it. This file is the runtime half of that declaration: it implements the
// part of that slice the port REACHES off a device, so the port's own composition can run.
//
// WHAT HOLDS THE TWO TOGETHER is the bundler, and it is worth knowing which half it holds.
// `--alias @nativescript/core=…` makes every widget's bare import resolve HERE, so a name the
// port imports that this file does not export fails the build — measured, by renaming
// `Button` away: rolldown answers `MISSING_EXPORT "Button" is not exported by ns-core.mts`,
// exit 1, no bundle. That is the reachable slice held exactly. The other direction is not
// held by anything: `ListPicker` is in the `.d.ts` and deliberately absent here, because the
// only modules importing it are `*.android.ts` / `*.ios.ts`, which no off-device bundle
// resolves. If it ever moves into a platform-neutral module the build will say so on the next
// run, as `Screen` did when the icon lookup started asking for the device scale.
//
// WHAT IT IS NOT, and the driver's header says this again where a reader of the result will
// look: it is not a device and it is not a measurement of NativeScript. It carries no layout
// pass, no CSS engine, no native view, no animation clock. What it makes measurable is the
// port's OWN tree — which widget it builds, whether a child reaches the tree at all and in
// which order, which value survives the setter it went through. It does NOT make WHICH SLOT
// a child landed in measurable, and the driver's header carries the two mutations that
// establish that. Anything whose answer belongs to Android or iOS (a rasterised icon, a
// dialog, a measured size) is either absent here or answers the same null the
// unsupported-platform module already answers off-device.
//
// Reference: @nativescript/core 9.1.x — ui/core/view-base, ui/core/view, ui/layouts/*.
// Copyright (c) NativeScript contributors. Apache-2.0. Reimplemented, not copied.

/** Payload shape for `Observable.notify` and every event listener. */
export interface EventData {
    eventName: string;
    object: Observable;
    [key: string]: unknown;
}

type Listener = (data: EventData) => void;

/**
 * The event system every NativeScript object carries.
 *
 * Listeners are kept in a module-level `WeakMap` rather than an instance field, for the
 * reason `widgets/signals.ts` gives for the same choice: an own property here is a name a
 * widget could collide with, and it would show up in the key set the construct-props bag
 * derives from a class's members.
 */
const LISTENERS = new WeakMap<object, Map<string, Listener[]>>();

const listenersOf = (target: object): Map<string, Listener[]> => {
    let map = LISTENERS.get(target);
    if (map === undefined) {
        map = new Map();
        LISTENERS.set(target, map);
    }
    return map;
};

export class Observable {
    addEventListener(eventName: string, callback: Listener): void {
        const map = listenersOf(this);
        const existing = map.get(eventName);
        if (existing === undefined) map.set(eventName, [callback]);
        else existing.push(callback);
    }

    removeEventListener(eventName: string, callback?: Listener): void {
        const map = listenersOf(this);
        if (callback === undefined) {
            map.delete(eventName);
            return;
        }
        const existing = map.get(eventName);
        if (existing === undefined) return;
        const at = existing.indexOf(callback);
        if (at !== -1) existing.splice(at, 1);
    }

    notify<T extends EventData>(data: T): void {
        // Over a COPY, because a listener may disconnect itself — `widgets/signals.ts`'s
        // `disconnect` does exactly that, and splicing the live array under the loop would
        // skip the listener after it.
        const listeners = listenersOf(this).get(data.eventName)?.slice();
        if (listeners === undefined) return;
        for (const listener of listeners) listener(data);
    }

    notifyPropertyChange(name: string, value: unknown, oldValue?: unknown): void {
        this.notify({ eventName: `${name}Change`, object: this, propertyName: name, value, oldValue });
    }

    _emit(eventName: string): void {
        this.notify({ eventName, object: this });
    }

    set(name: string, value: unknown): void {
        (this as unknown as Record<string, unknown>)[name] = value;
    }

    get(name: string): unknown {
        return (this as unknown as Record<string, unknown>)[name];
    }
}

/** An `(x, y)` pair — a translate/scale animation target. */
export interface Pair {
    x: number;
    y: number;
}

/** An async operation that can be cancelled mid-flight. */
export interface Cancelable {
    cancel(): void;
}

/** A running animation: a `Promise` that is also {@link Cancelable}. */
export type AnimationPromise = Promise<void> & Cancelable;

/** The slice of NativeScript's animation definition the Adwaita widgets use. */
export interface AnimationDefinition {
    target?: View;
    opacity?: number;
    backgroundColor?: string;
    translate?: Pair;
    scale?: Pair;
    width?: number | string;
    height?: number | string;
    rotate?: number;
    duration?: number;
    delay?: number;
    iterations?: number;
    curve?: string;
}

/** The payload of the `'touch'` gesture. */
export interface TouchGestureEventData extends EventData {
    action: 'down' | 'up' | 'move' | 'cancel';
    getX(): number;
    getY(): number;
}

/** Parent links, written by {@link LayoutBase} and read back through {@link View.parent}. */
const PARENTS = new WeakMap<object, View>();

/** The views that are loaded — upstream's `_isLoaded`, kept off the instance for the reason {@link View.isLoaded} gives. */
const LOADED = new WeakSet<object>();

/** `ViewBase.loadView` / `unloadView`: a child follows its parent into and out of the tree. */
function loadView(view: View): void {
    if (view && !LOADED.has(view)) view.callLoaded();
}

function unloadView(view: View): void {
    if (view && LOADED.has(view)) view.callUnloaded();
}

/**
 * `ui/styling/style/index.ts`'s `Style` is an `Observable`, and a CSS property's setter notifies
 * `<name>Change` on it (`CssProperty`, `ui/core/properties/index.ts`) — never on the view.
 */
export class Style extends Observable {
    direction?: 'ltr' | 'rtl' | null = null;
    /** In DIPs, and unset until written: `fontSizeProperty` carries no `defaultValue`. */
    fontSize?: number;
    readonly viewRef: WeakRef<View>;
    #visibility = 'visible';
    #width: number | string = 'auto';
    #height: number | string = 'auto';

    constructor(view: View) {
        super();
        this.viewRef = new WeakRef(view);
    }

    get visibility(): string {
        return this.#visibility;
    }

    set visibility(value: string) {
        const oldValue = this.#visibility;
        if (value === oldValue) return;
        this.#visibility = value;
        this.notify({ eventName: 'visibilityChange', object: this, propertyName: 'visibility', value, oldValue });
    }

    /**
     * The inline width, in DIPs or as a percentage string, `'auto'` until written — and the
     * `widthChange` a one-child container listens for. A CSS property notifies on the style
     * and not on the view, which is the whole reason this pair lives here.
     */
    get width(): number | string {
        return this.#width;
    }

    set width(value: number | string) {
        const oldValue = this.#width;
        if (value === oldValue) return;
        this.#width = value;
        this.notify({ eventName: 'widthChange', object: this, propertyName: 'width', value, oldValue });
    }

    get height(): number | string {
        return this.#height;
    }

    set height(value: number | string) {
        const oldValue = this.#height;
        if (value === oldValue) return;
        this.#height = value;
        this.notify({ eventName: 'heightChange', object: this, propertyName: 'height', value, oldValue });
    }
}

export class View extends Observable {
    /** `View.focus()` — the double has no focus chain, so it only says it was asked. */
    focus(): boolean {
        return true;
    }

    /**
     * `View` keeps its `Style` in `_style` and answers it from `style`: a subclass field of that
     * name replaces it, and every inherited-CSS pass then reads `viewRef` off the wrong object
     * (`Cannot read properties of undefined (reading 'get')`, measured on a device).
     */
    _style: Style = new Style(this);

    get style(): Style {
        return this._style;
    }

    /**
     * UNSET, NOT EMPTY — a view nobody has written a class onto reads `undefined`.
     *
     * This field held `''` and the setter coerced `value ?? ''`, which made the suite
     * STRUCTURALLY BLIND to the whole class of defect that reads a `className` as if it
     * were always a string: on a device `Adw.Clamp` with a classless child dies at
     * startup with `TypeError: … reading 'split'`, and every test here passed because the
     * double answered `''` to the one question a device answers `undefined`.
     *
     * The real semantics, measured against `@nativescript/core` 9.1.2 by registering
     * `classNameProperty`'s own options on a bare class: the property carries no
     * `defaultValue`, its getter is `key in this ? this[key] : defaultValue`, so it reads
     * `undefined` until written; `undefined` is not `unsetValue`, so writing it stores
     * `undefined` rather than resetting; and `valueChanged` feeds `cssClasses` only from
     * `typeof newValue === 'string' && newValue !== ''`.
     *
     * A DOUBLE THAT SMOOTHS AN EDGE OFF THE PLATFORM CANNOT REPORT THAT EDGE. It is the
     * only reason this file may differ from a convenient JS object at all.
     */
    private _className: string | undefined;
    /**
     * The live class set the CSS engine matches against, rebuilt from `className` on every
     * write. Reproduced because it is a name a port widget must NOT take: ADR 0049 first
     * spelled the style-class list `cssClasses`, and the shadowing accessor left the Set
     * missing so the first `className` write died inside a constructor.
     */
    readonly cssClasses: Set<string> = new Set();
    /**
     * The real `View.cssType` derives `typeName.toLowerCase()` on first read and keeps it in
     * `_cssType`; a subclass accessor wins over both, which is what a port widget relies on.
     */
    get cssType(): string | undefined {
        return this.constructor.name.toLowerCase();
    }

    set cssType(_value: string | undefined) {}

    /**
     * `'auto'` until written, and HELD ON THE {@link Style} as `widthProperty` /
     * `heightProperty` are (`ui/styling/style-properties.ts` registers both on `Style`;
     * `view-common.ts`'s `get width()` is a one-line forward to `this.style.width`).
     *
     * This double held them as plain fields on the view, which made it STRUCTURALLY BLIND to
     * the one thing a reader needs from them: the notification. `AdwSingleChildBase` learns
     * that a parent settled its width from `widthChange` on the style — on a device the only
     * place it is emitted — and against a field there is no event at all, so a spec would
     * have passed while the widget sat waiting for a message that never came.
     */
    get width(): number | string {
        return this._style.width;
    }

    set width(value: number | string) {
        this._style.width = value;
    }

    get height(): number | string {
        return this._style.height;
    }

    set height(value: number | string) {
        this._style.height = value;
    }
    horizontalAlignment = 'stretch';
    verticalAlignment = 'stretch';
    /**
     * UNSET like {@link View.className}, and for the same measured reason: the `Property`
     * behind it carries no `defaultValue`, so NativeScript answers `undefined` until
     * something writes one. Every member of this double that models such a property is
     * declared without an initialiser, and
     * `scripts/check-nativescript-ns-defaults.mjs` holds the list against
     * `status/nativescript-undefined-defaults.json`.
     */
    backgroundColor: string | undefined;
    /** Unset like {@link View.className}: `idProperty` carries no `defaultValue` either. */
    id: string | undefined;
    opacity = 1;
    paddingTop = 0;
    paddingBottom = 0;
    paddingLeft = 0;
    paddingRight = 0;
    marginTop = 0;
    marginBottom = 0;
    marginLeft = 0;
    marginRight = 0;
    /**
     * `'visible' | 'hidden' | 'collapse'` — NativeScript's own default is `'visible'`. A CSS
     * property, so `View` reads and writes it on its {@link Style}, which notifies the change.
     */
    get visibility(): string {
        return this._style.visibility;
    }

    set visibility(value: string) {
        this._style.visibility = value;
    }
    /** `isEnabledProperty` registers `defaultValue: true`. */
    isEnabled = true;
    /**
     * `minWidthProperty` registers `defaultValue: zeroLength`, so an unwritten read is the
     * `{ value, unit }` object and not a number — the edge a reader of it must be tolerant of.
     */
    minWidth: number | string | { value: number; unit?: string } = { value: 0, unit: 'px' };
    minHeight: number | string | { value: number; unit?: string } = { value: 0, unit: 'px' };
    /**
     * Grid placement, as the platform has it: `View.prototype.row/col/rowSpan/colSpan` are
     * properties of EVERY view, `column` / `columnSpan` accessors over `col` / `colSpan`
     * (`grid-layout-common.ts`), and a write emits `<name>Change` — which is what a grid
     * subclass listens to when a child moves after it was added.
     */
    get row(): number {
        return placementOf(this).row;
    }

    set row(value: number) {
        placementOf(this).row = Math.max(0, Math.trunc(Number(value)));
        this.notify({ eventName: 'rowChange', object: this });
    }

    get col(): number {
        return placementOf(this).column;
    }

    set col(value: number) {
        placementOf(this).column = Math.max(0, Math.trunc(Number(value)));
        this.notify({ eventName: 'colChange', object: this });
    }

    get column(): number {
        return this.col;
    }

    set column(value: number) {
        this.col = value;
    }

    get rowSpan(): number {
        return placementOf(this).rowSpan;
    }

    set rowSpan(value: number) {
        placementOf(this).rowSpan = Math.max(1, Math.trunc(Number(value)));
        this.notify({ eventName: 'rowSpanChange', object: this });
    }

    get colSpan(): number {
        return placementOf(this).columnSpan;
    }

    set colSpan(value: number) {
        placementOf(this).columnSpan = Math.max(1, Math.trunc(Number(value)));
        this.notify({ eventName: 'colSpanChange', object: this });
    }

    get columnSpan(): number {
        return this.colSpan;
    }

    set columnSpan(value: number) {
        this.colSpan = value;
    }

    isUserInteractionEnabled = true;
    translateX = 0;
    translateY = 0;
    /**
     * Loaded once something calls {@link onLoaded}: nothing mounts a view into a page without a
     * platform, so a spec calls it to stand in for the platform's. Read from {@link LOADED} and
     * not from this getter by the lifecycle, as upstream reads `_isLoaded`: a spec may pin the
     * getter with `Object.defineProperty`.
     */
    get isLoaded(): boolean {
        return LOADED.has(this);
    }

    /**
     * `ViewBase.onLoaded` (`ui/core/view-base/index.ts`): loads the children BEFORE it emits
     * `loaded` on itself, and a second call does nothing.
     */
    onLoaded(): void {
        if (LOADED.has(this)) return;
        LOADED.add(this);
        this.eachChildView((child) => {
            loadView(child);
            return true;
        });
        this._emit('loaded');
    }

    /** `ViewBase.onUnloaded`: unloads the children before it emits `unloaded` on itself. */
    onUnloaded(): void {
        if (!LOADED.has(this)) return;
        this.eachChildView((child) => {
            unloadView(child);
            return true;
        });
        LOADED.delete(this);
        this._emit('unloaded');
    }

    callLoaded(): void {
        this.onLoaded();
    }

    callUnloaded(): void {
        this.onUnloaded();
    }
    androidOverflowEdge = 'none';
    accessibilityRole: string | undefined;
    accessibilityState: string | undefined;
    accessibilityLabel: string | undefined;
    accessibilityHint: string | undefined;
    /** The pseudo-classes `attachRowPressFeedback` toggles — observable, not styled. */
    readonly pseudoClasses: Set<string> = new Set();

    get className(): string | undefined {
        return this._className;
    }

    set className(value: string | undefined) {
        this._className = value;
        this.cssClasses.clear();
        if (typeof value !== 'string') return;
        for (const token of value.split(/\s+/)) if (token !== '') this.cssClasses.add(token);
    }

    /** No layout pass here; counted so a spec can see that one was asked for. */
    layoutRequests = 0;
    requestLayout(): void {
        this.layoutRequests += 1;
        this.parent?.requestLayout();
    }

    get parent(): View | null {
        return PARENTS.get(this) ?? null;
    }

    /** No page exists without a platform, and nothing in the corpus asks for one. */
    get page(): View | null {
        return null;
    }

    /**
     * Resolves immediately and animates nothing.
     *
     * There is no clock and no compositor here, so the honest answer is that the END STATE
     * is reached at once — which is what the widgets that animate a reveal already fall back
     * to when the CSS subset cannot express one.
     */
    animate(_options: AnimationDefinition): AnimationPromise {
        const promise = Promise.resolve() as AnimationPromise;
        promise.cancel = () => {};
        return promise;
    }

    /** No layout pass ran, so there is no size to report. */
    getActualSize(): { width: number; height: number } {
        return { width: 0, height: 0 };
    }

    /** Nor a place. */
    getLocationRelativeTo(_other: View): { x: number; y: number } | undefined {
        return undefined;
    }

    /** Upstream's `eachChildView`: a leaf has none. Return `false` from the callback to stop. */
    eachChildView(_callback: (child: View) => boolean): void {}

    /**
     * `getViewById` as `ui/core/view-base/index.ts:134` walks it: this view first, then its
     * descendants depth first through `eachChildView`, the first match wins.
     */
    getViewById<T extends View = View>(id: string): T | undefined {
        if (this.id === id) return this as unknown as T;
        let found: View | undefined;
        this.eachChildView((child) => {
            found = child.getViewById(id);
            return found === undefined;
        });
        return found as T | undefined;
    }

    addPseudoClass(name: string): void {
        this.pseudoClasses.add(name);
    }

    deletePseudoClass(name: string): void {
        this.pseudoClasses.delete(name);
    }
}

/** One screen. Declared because the ambient slice declares it; nothing here builds one. */
export class Page extends View {}

export class LayoutBase extends View {
    isPassThroughParentEnabled = false;
    // Hard-private for the reason `#adopt` below gives. This was `private _childViews`, an
    // OWN field, and `AdwWrapBox`/`GtkBox` declare a `_childViews()` METHOD: the field
    // shadowed it, so either widget threw "this._childViews is not a function" the moment
    // a built tree gave it a child. Upstream keeps its list as `_subViews`.
    readonly #children: View[] = [];

    /**
     * THE THREE REFUSALS `ViewBase._addView` MAKES, reproduced rather than simplified away.
     *
     * An insertion path that cannot fail is the failure mode a double HAS: every placement
     * mistake then builds a tree, here, and only a device would ever say otherwise. Upstream
     * throws on a falsy child, on a non-view, and — the one that matters — on a child that
     * ALREADY HAS A PARENT (`ui/core/view-base/index.ts`: "View already has a parent"),
     * because a view lives in exactly one native hierarchy. A port that parents a view twice
     * ships a tree no device can hold, and without this it composes it quietly.
     *
     * A HARD-PRIVATE `#` METHOD, and that is not style. This was `private _adopt`, which
     * TypeScript erases: a widget declaring its own `_adopt` SHADOWS it on the prototype, so
     * `addChild` below called the SUBCLASS's method instead — measured, `GtkButton._adopt`
     * (which ends in `this.addChild`) recursed until the stack ran out, the moment a corpus
     * block first put a button in a row's suffix. Upstream's own name is `_addView` and is
     * not in the ambient slice, so the double may not take an underscored name at all: `#`
     * is unreachable from a subclass by construction and cannot be collided with.
     */
    #adopt(view: View): void {
        if (!view) throw new Error('Expecting a valid View instance.');
        if (!(view instanceof View)) throw new Error(`${String(view)} is not a valid View instance.`);
        const parent = PARENTS.get(view);
        if (parent !== undefined) {
            throw new Error(
                `View already has a parent. View: ${view.constructor.name} Parent: ${parent.constructor.name}`,
            );
        }
        PARENTS.set(view, this);
    }

    /** `_addViewCore` loads a child added to a loaded parent; `_removeView` unloads it first. */
    addChild(view: View): void {
        this.#adopt(view);
        this.#children.push(view);
        if (LOADED.has(this)) loadView(view);
    }

    insertChild(view: View, atIndex: number): void {
        this.#adopt(view);
        this.#children.splice(atIndex, 0, view);
        if (LOADED.has(this)) loadView(view);
    }

    /** `_removeView` refuses a view that is not this parent's; a silent no-op would hide it. */
    removeChild(view: View): void {
        if (PARENTS.get(view) !== this) {
            throw new Error(`View not added to this instance. View: ${view?.constructor.name}`);
        }
        unloadView(view);
        this.#children.splice(this.#children.indexOf(view), 1);
        PARENTS.delete(view);
    }

    removeChildren(): void {
        for (const view of this.#children) {
            unloadView(view);
            PARENTS.delete(view);
        }
        this.#children.length = 0;
    }

    getChildAt(index: number): View {
        return this.#children[index];
    }

    getChildIndex(child: View): number {
        return this.#children.indexOf(child);
    }

    getChildrenCount(): number {
        return this.#children.length;
    }

    eachChildView(callback: (child: View) => boolean): void {
        for (const view of this.#children) if (callback(view) === false) return;
    }

    /**
     * THE INHERITED XML-CHILD DOOR, and the reason this class is worth doubling at all.
     *
     * `LayoutBaseCommon._addChildFromBuilder(name, view)` IGNORES `name` and calls
     * `addChild` — which drops a template's child into the composed widget's first cell
     * instead of into the slot it asked for. Every placement rule in this package is an
     * override of exactly this method (`widgets/builder-slots.ts`), so a double that
     * quietly did something smarter here would test the driver's manners rather than the
     * port's.
     *
     * ONE DELIBERATE DIVERGENCE, so it is not read later as an oversight. Upstream guards
     * `if (value instanceof View)` and DROPS anything else, silently; here the non-view
     * reaches `#adopt` and throws. Stricter than the platform on purpose: a child door
     * handed a non-view is a port defect either way, and this surface's whole problem is
     * that its two doors fail without saying anything.
     */
    _addChildFromBuilder(_name: string, view: View): void {
        this.addChild(view);
    }
}

export class StackLayout extends LayoutBase {
    orientation: 'horizontal' | 'vertical' = 'vertical';
}

/**
 * Upstream's `DockLayout`, of which only `stretchLastChild` is state a spec can read — the
 * docking itself is `onLayout`'s arithmetic on a real allocation and happens nowhere off a
 * device. `true` is the platform default (`ui/layouts/dock-layout/dock-layout-common`), and a
 * double that started at `false` would let `widgets/bin-layout.ts` rely on a default it does
 * not have.
 */
export class DockLayout extends LayoutBase {
    stretchLastChild: boolean = true;
}

export type GridUnitType = 'auto' | 'star' | 'pixel';

export class ItemSpec {
    readonly value: number;
    readonly gridUnitType: GridUnitType;

    constructor(value: number, gridUnitType: GridUnitType) {
        this.value = value;
        this.gridUnitType = gridUnitType;
    }
}

/** Per-child grid placement — an own property on a widget is a name it could collide with. */
const GRID_PLACEMENT = new WeakMap<object, { row: number; column: number; rowSpan: number; columnSpan: number }>();

const placementOf = (view: View) => {
    let placement = GRID_PLACEMENT.get(view);
    if (placement === undefined) {
        placement = { row: 0, column: 0, rowSpan: 1, columnSpan: 1 };
        GRID_PLACEMENT.set(view, placement);
    }
    return placement;
};

export class GridLayout extends LayoutBase {
    protected _rows: ItemSpec[] = [];
    // `_cols`, as `GridLayoutBase` names it. The double said `_columns`, and `AdwDataGrid`'s own
    // `_columns` (its data) received every track spec here and nowhere on a device.
    protected _cols: ItemSpec[] = [];

    addColumn(itemSpec: ItemSpec): void {
        this._cols.push(itemSpec);
    }

    addRow(itemSpec: ItemSpec): void {
        this._rows.push(itemSpec);
    }

    removeRow(itemSpec: ItemSpec): void {
        const at = this._rows.indexOf(itemSpec);
        if (at !== -1) this._rows.splice(at, 1);
    }

    /** `GridLayoutBase.removeColumn` — BY SPEC, like `removeRow`, not by index. */
    removeColumn(itemSpec: ItemSpec): void {
        const at = this._cols.indexOf(itemSpec);
        if (at !== -1) this._cols.splice(at, 1);
    }

    /** `GridLayoutBase.getColumns` — a copy, as on a device. */
    getColumns(): ItemSpec[] {
        return [...this._cols];
    }

    /** `GridLayoutBase.getRows` — the same read on the other axis. */
    getRows(): ItemSpec[] {
        return [...this._rows];
    }

    removeColumns(): void {
        this._cols.length = 0;
    }

    removeRows(): void {
        this._rows.length = 0;
    }

    /** Where a child was placed — the read-back the `set*` statics have on a device. */
    static placementOf(view: View): { row: number; column: number; rowSpan: number; columnSpan: number } {
        return { ...placementOf(view) };
    }

    static getColumn(view: View): number {
        return view.col;
    }

    static getRow(view: View): number {
        return view.row;
    }

    static getColumnSpan(view: View): number {
        return view.colSpan;
    }

    static getRowSpan(view: View): number {
        return view.rowSpan;
    }

    static setColumn(view: View, value: number): void {
        view.col = value;
    }

    static setRow(view: View, value: number): void {
        view.row = value;
    }

    static setColumnSpan(view: View, value: number): void {
        view.colSpan = value;
    }

    static setRowSpan(view: View, value: number): void {
        view.rowSpan = value;
    }
}

/**
 * A `Span`'s style — NOT a {@link View}'s {@link Style}.
 *
 * `Span extends ViewBase` upstream, so it has none of `View`'s shortcuts and carries only
 * what a span can be given. Every member is unset until written, which is what the font
 * properties answer on a device: `fontSizeProperty` and `fontFamilyProperty` are registered
 * with no `defaultValue` (`ui/styling/style-properties.ts`).
 */
export class SpanStyle extends Observable {
    fontFamily: string | undefined;
    fontSize: number | undefined;
    fontStyle: string | undefined;
    fontWeight: string | undefined;
    textDecoration: string | undefined;
    verticalAlignment: string | undefined;
}

/**
 * One styled stretch of a {@link FormattedString}.
 *
 * The font and decoration members are ACCESSORS OVER `style`, as `ui/text-base/span.ts`
 * has them — a double that made them own fields could not report a widget that wrote one
 * and expected the other to see it.
 */
export class Span extends Observable {
    static readonly linkTapEvent = 'linkTap';

    readonly _style: SpanStyle = new SpanStyle();

    get style(): SpanStyle {
        return this._style;
    }

    /** NativeScript unescapes the two whitespace spellings a markup file can carry. */
    private _text = '';

    get text(): string {
        return this._text;
    }

    set text(value: string) {
        this._text = String(value ?? '')
            .replace(/\\n/g, '\n')
            .replace(/\\t/g, '\t');
    }

    get fontFamily(): string | undefined {
        return this._style.fontFamily;
    }

    set fontFamily(value: string | undefined) {
        this._style.fontFamily = value;
    }

    get fontSize(): number | undefined {
        return this._style.fontSize;
    }

    set fontSize(value: number | undefined) {
        this._style.fontSize = value;
    }

    get fontStyle(): string | undefined {
        return this._style.fontStyle;
    }

    set fontStyle(value: string | undefined) {
        this._style.fontStyle = value;
    }

    get fontWeight(): string | undefined {
        return this._style.fontWeight;
    }

    set fontWeight(value: string | undefined) {
        this._style.fontWeight = value;
    }

    get textDecoration(): string | undefined {
        return this._style.textDecoration;
    }

    set textDecoration(value: string | undefined) {
        this._style.textDecoration = value;
    }

    /**
     * DERIVED, never written — upstream flips it from `addEventListener` /
     * `removeEventListener` through `_setTappable(this.hasListeners(Span.linkTapEvent))`,
     * and `setSpanModifiers` attaches the native `ClickableSpan` only for a tappable span.
     * So subscribing IS what makes a span a link, and this reads the listeners rather than
     * a flag a caller could set without one.
     */
    get tappable(): boolean {
        return (listenersOf(this).get(Span.linkTapEvent)?.length ?? 0) > 0;
    }
}

/**
 * The `ObservableArray<Span>` behind {@link FormattedString.spans}, as the four members
 * that collection really offers.
 *
 * NOT A PLAIN ARRAY, and a double that used one would be the easier lie: `ObservableArray`
 * reads by `getItem(pos)` and has no index access at all, so `spans[0]` is `undefined` on a
 * device. A spec written against an array would pass here and read nothing there.
 */
export class SpanList {
    private readonly _items: Span[] = [];

    get length(): number {
        return this._items.length;
    }

    push(span: Span): number {
        return this._items.push(span);
    }

    /** A negative `pos` counts from the end, as upstream's does. */
    getItem(pos: number): Span {
        return this._items[pos < 0 ? this._items.length + pos : pos]!;
    }

    *[Symbol.iterator](): Generator<Span, void, unknown> {
        yield* this._items;
    }
}

/** The rich-text value of a {@link Label} — a FLAT list of spans, no nesting. */
export class FormattedString extends Observable {
    readonly spans: SpanList = new SpanList();

    /** `formatted-string.ts`: the span texts concatenated, nothing between them. */
    toString(): string {
        let text = '';
        for (const span of this.spans) text += span.text;
        return text;
    }
}

export class Label extends View {
    private _text = '';
    private _formattedText: FormattedString | null | undefined;

    /**
     * A write is a NO-OP while {@link formattedText} is set, as on a device:
     * `[textProperty.setNative]` returns early when the label carries rich text
     * (`ui/text-base/index.android.ts:192-195`), so the spans are what shows and this
     * property is whatever the spans last said.
     */
    get text(): string {
        return this._text;
    }

    set text(value: string) {
        if (this._formattedText === null || this._formattedText === undefined) this._text = value;
    }

    /**
     * Unset until something writes it — `formattedTextProperty` carries no `defaultValue`
     * (`ui/text-base/text-base-common.ts:194`), so a label that was never given rich text
     * reads `undefined`, not `null`.
     */
    get formattedText(): FormattedString | null | undefined {
        return this._formattedText;
    }

    set formattedText(value: FormattedString | null | undefined) {
        this._formattedText = value;
        // The device re-derives the plain text from the spans on BOTH legs:
        // `[formattedTextProperty.setNative]` calls
        // `textProperty.nativeValueChange(this, value?.toString() ?? '')`, which is why a
        // `text` written BEFORE the clear would be wiped to the empty string.
        this._text = value?.toString() ?? '';
    }

    /**
     * `TextBase._setNativeText` — the framework's sink for every text write, and the seam
     * the native markup path draws at (`widgets/label-markup-native.ts`). There is no
     * native text view off a device, so this records nothing: it exists because the port
     * overrides it and `super._setNativeText()` has to be callable.
     */
    _setNativeText(_reset = false): void {}

    textWrap = false;
    textAlignment = 'initial';
    textOverflow = 'initial';
    /**
     * Unset like {@link View.className}, and for the same measured reason: `maxLinesProperty`
     * (`ui/text-base/text-base-common.ts`) carries no `defaultValue`.
     * `scripts/check-nativescript-ns-defaults.mjs` holds this against
     * `status/nativescript-undefined-defaults.json`.
     */
    maxLines: number | undefined;
}

export class Switch extends View {
    private _checked = false;

    get checked(): boolean {
        return this._checked;
    }

    /**
     * A write fires `checkedChange`, as the platform's own property does for a
     * PROGRAMMATIC write and not only for a drag — which is the re-entry `AdwSwitchRow`'s
     * single funnel exists to stop. A double that only fired on a gesture would leave that
     * funnel untested and the row green by absence.
     */
    set checked(value: boolean) {
        if (this._checked === value) return;
        this._checked = value;
        this.notify({ eventName: 'checkedChange', object: this, value });
    }
}

export class Slider extends View {
    value = 0;
    minValue = 0;
    maxValue = 100;
}

export class TextField extends View {
    private _text = '';
    hint = '';
    secure = false;
    editable = true;
    keyboardType: 'datetime' | 'phone' | 'number' | 'url' | 'email' | 'integer' | undefined;
    autocapitalizationType: 'none' | 'words' | 'sentences' | 'allcharacters' | undefined;
    autocorrect: boolean | undefined;

    get text(): string {
        return this._text;
    }

    /** `textChange` for a programmatic write too — same reasoning as `Switch.checked`. */
    set text(value: string) {
        if (this._text === value) return;
        this._text = value;
        this.notify({ eventName: 'textChange', object: this, value });
    }
}

export class TextView extends View {
    private _text = '';
    hint = '';
    editable = true;

    get text(): string {
        return this._text;
    }

    /** `textChange` for a programmatic write too — same reasoning as `TextField.text`. */
    set text(value: string) {
        if (this._text === value) return;
        this._text = value;
        this.notify({ eventName: 'textChange', object: this, value });
    }
}

export class Button extends View {
    text = '';
}

/**
 * Upstream's `content` setter (`ui/content-view/index.ts`) `_removeView`s the old view and
 * `_addView`s the new one, and `eachChildView` answers that one view — so the tree members see
 * through it and a view already parented elsewhere is refused, as on a device.
 */
export class ContentView extends LayoutBase {
    #content: View | null = null;

    get content(): View | null {
        return this.#content;
    }

    set content(value: View | null) {
        if (this.#content !== null) {
            unloadView(this.#content);
            PARENTS.delete(this.#content);
        }
        this.#content = null;
        if (value) {
            const parent = PARENTS.get(value);
            if (parent !== undefined) {
                throw new Error(
                    `View already has a parent. View: ${value.constructor.name} Parent: ${parent.constructor.name}`,
                );
            }
            PARENTS.set(value, this);
            this.#content = value;
            if (LOADED.has(this)) loadView(value);
        }
    }

    eachChildView(callback: (child: View) => boolean): void {
        if (this.#content !== null) callback(this.#content);
    }
}

/** Upstream's `ScrollView` is a `ContentView`: its content is `_addView`ed, so it has the scroller as its parent. */
export class ScrollView extends ContentView {
    orientation: 'horizontal' | 'vertical' = 'vertical';
    horizontalOffset: number = 0;
    verticalOffset: number = 0;

    scrollToHorizontalOffset(value: number, _animated: boolean): void {
        this.horizontalOffset = value;
        this.notify({ eventName: 'scroll', object: this, scrollX: value, scrollY: this.verticalOffset });
    }

    scrollToVerticalOffset(value: number, _animated: boolean): void {
        this.verticalOffset = value;
        this.notify({ eventName: 'scroll', object: this, scrollX: this.horizontalOffset, scrollY: value });
    }
}

export class WrapLayout extends LayoutBase {
    orientation: 'horizontal' | 'vertical' = 'horizontal';
    itemWidth = 0;
    itemHeight = 0;
}

/** Per-child flex hints — same WeakMap reasoning as the grid placement above. */
const FLEX_CHILD = new WeakMap<object, { grow: number; shrink: number; wrapBefore: boolean }>();

const flexOf = (view: View) => {
    let flex = FLEX_CHILD.get(view);
    if (flex === undefined) {
        flex = { grow: 0, shrink: 1, wrapBefore: false };
        FLEX_CHILD.set(view, flex);
    }
    return flex;
};

export class FlexboxLayout extends LayoutBase {
    flexDirection: 'row' | 'row-reverse' | 'column' | 'column-reverse' = 'row';
    flexWrap: 'nowrap' | 'wrap' | 'wrap-reverse' = 'nowrap';
    justifyContent: 'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around' = 'flex-start';
    alignItems: 'flex-start' | 'flex-end' | 'center' | 'baseline' | 'stretch' = 'stretch';
    alignContent: 'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around' | 'stretch' = 'stretch';

    static setFlexGrow(view: View, grow: number): void {
        flexOf(view).grow = grow;
    }

    static setFlexShrink(view: View, shrink: number): void {
        flexOf(view).shrink = shrink;
    }

    static setFlexWrapBefore(view: View, wrap: boolean): void {
        flexOf(view).wrapBefore = wrap;
    }

    static getFlexGrow(view: View): number {
        return flexOf(view).grow;
    }

    static getFlexWrapBefore(view: View): boolean {
        return flexOf(view).wrapBefore;
    }
}

export class AbsoluteLayout extends LayoutBase {
    private static readonly _left = new WeakMap<object, number>();
    private static readonly _top = new WeakMap<object, number>();

    static setLeft(view: View, value: number): void {
        AbsoluteLayout._left.set(view, value);
    }

    static setTop(view: View, value: number): void {
        AbsoluteLayout._top.set(view, value);
    }

    static getLeft(view: View): number {
        return AbsoluteLayout._left.get(view) ?? 0;
    }

    static getTop(view: View): number {
        return AbsoluteLayout._top.get(view) ?? 0;
    }
}

export class ActivityIndicator extends View {
    busy = false;
}

/**
 * A decoded native image.
 *
 * Constructible and inert: the only producer on this surface is `renderSymbolicIcon`, whose
 * platform-neutral module already returns `null` off a device, so nothing here ever holds a
 * bitmap. Its dimensions are zero for the same reason `getActualSize` reports zero.
 */
export class ImageSource {
    readonly width: number = 0;
    readonly height: number = 0;

    readonly nativeSource?: unknown;

    constructor(nativeSource?: unknown) {
        this.nativeSource = nativeSource;
    }

    /** Decodes nothing: the source keeps the base64 it was given, for a spec to read back. */
    static fromBase64Sync(source: string): ImageSource {
        return new ImageSource({ base64: source });
    }
}

export class Image extends View {
    src: string | ImageSource | undefined;
    imageSource: ImageSource | undefined;
    stretch = 'aspectFit';
    tintColor: string | undefined;
}

/** One screen at scale 1, the density the port's own sizes are written in. */
export const Screen = { mainScreen: { scale: 1, widthDIPs: 0, heightDIPs: 0 } };

/**
 * `@nativescript/core`'s own measure-spec packing, which the tree driver never exercises —
 * it runs no layout pass — but must be able to RESOLVE, because a widget module reaches it
 * (`widgets/star-cell.ts`). Mode in the top two bits, size in the low thirty, as upstream.
 */
export const Utils = {
    openFile: (_path: string): boolean => false,
    layout: {
        UNSPECIFIED: 0 << 30,
        EXACTLY: 1 << 30,
        AT_MOST: 2 << 30,
        toDevicePixels: (dips: number): number => dips,
        toDeviceIndependentPixels: (pixels: number): number => pixels,
        makeMeasureSpec: (size: number, mode: number): number => (size & ~(3 << 30)) | (mode & (3 << 30)),
        getMeasureSpecMode: (spec: number): number => spec & (3 << 30),
        getMeasureSpecSize: (spec: number): number => spec & ~(3 << 30),
    },
};

export class SegmentedBarItem extends Observable {
    title = '';
}

export class SegmentedBar extends View {
    items: SegmentedBarItem[] | undefined;
    selectedIndex = 0;
}

export const GestureTypes = { tap: 1 } as const;
export type GestureTypes = (typeof GestureTypes)[keyof typeof GestureTypes];

export interface ConfirmOptions {
    title?: string;
    message?: string;
    okButtonText?: string;
    cancelButtonText?: string;
    neutralButtonText?: string;
    cancelable?: boolean;
}

export interface ActionOptions {
    title?: string;
    message?: string;
    cancelButtonText?: string;
    actions: string[];
    cancelable?: boolean;
}

/**
 * The two dialog functions REFUSE rather than resolve.
 *
 * A native dialog is the one thing on this list whose answer belongs to the user and to the
 * platform. Resolving a default would let a suite assert a choice nobody made, so a caller
 * that reaches one off a device is told so instead — the same refusal `applyConstructProps`
 * makes for a key nothing declares, and for the same reason. A suite that plays the person says
 * what they do with {@link personAnswers}.
 */
const noDialog = (name: string): never => {
    throw new Error(
        `${name}() needs a native dialog, which this platform double does not have. A flow that reaches one ` +
            'cannot be measured off a device; drive the widget that raises it instead.',
    );
};

/** What a person does with a native dialog: press the button with this label, or leave it. */
type DialogAnswer = { readonly press: string } | 'dismiss';

let nextAnswer: DialogAnswer | null = null;

/** Answer the next native dialog this way. */
export function personAnswers(answer: DialogAnswer): void {
    nextAnswer = answer;
}

function takeAnswer(name: string): DialogAnswer {
    const answer = nextAnswer ?? noDialog(name);
    nextAnswer = null;
    return answer;
}

function mustOffer(label: string, offered: readonly (string | undefined)[]): void {
    if (!offered.includes(label)) throw new Error(`The dialog offers no '${label}', only: ${offered.join(', ')}`);
}

/** As on Android, where the dismiss listener answers what the cancel button answers. */
export async function confirm(options: ConfirmOptions): Promise<boolean | undefined> {
    const answer = takeAnswer('confirm');
    if (answer === 'dismiss') return false;
    mustOffer(answer.press, [options.okButtonText, options.cancelButtonText, options.neutralButtonText]);
    if (answer.press === options.okButtonText) return true;
    return answer.press === options.cancelButtonText ? false : undefined;
}

export async function action(options: ActionOptions): Promise<string> {
    const answer = takeAnswer('action');
    if (answer === 'dismiss') return options.cancelButtonText ?? '';
    mustOffer(answer.press, [...options.actions, options.cancelButtonText]);
    return answer.press;
}

/** Every stylesheet fragment {@link Application.addCss} was handed, newest last. */
const APPLIED_CSS: string[] = [];

const LIFECYCLE = new Map<string, ((args: unknown) => void)[]>();

const SYSTEM_APPEARANCE: { value: 'dark' | 'light' | null } = { value: null };

// An object, not a `namespace`: the gi-renderer-arms e2e loads this file with Node's strip-only
// type removal, which refuses every non-erasable construct.
export const Application = {
    addCss(cssText: string, _attributeScoped?: boolean): void {
        APPLIED_CSS.push(cssText);
    },

    /** What the accent layer appended — the read-back a device gives through the engine. */
    appliedCss(): readonly string[] {
        return [...APPLIED_CSS];
    },

    /** The double never boots an application, so there is no root view. */
    getRootView(): View | undefined {
        return undefined;
    },

    /** Like the platform, `create` runs once it is ready — here, the next microtask. */
    run(entry: { create: () => View }): void {
        queueMicrotask(() => {
            entry.create();
        });
    },

    on(event: string, callback: (args: unknown) => void): void {
        const existing = LIFECYCLE.get(event);
        if (existing === undefined) LIFECYCLE.set(event, [callback]);
        else existing.push(callback);
    },

    off(event: string, callback: (args: unknown) => void): void {
        const existing = LIFECYCLE.get(event);
        if (existing === undefined) return;
        const at = existing.indexOf(callback);
        if (at !== -1) existing.splice(at, 1);
    },

    /** The double has no configuration to read, so it cannot tell — until a spec says otherwise. */
    systemAppearance(): 'dark' | 'light' | null {
        return SYSTEM_APPEARANCE.value;
    },

    /** Change the system's appearance and deliver `systemAppearanceChanged`, as the platform does. */
    emitSystemAppearance(value: 'dark' | 'light'): void {
        SYSTEM_APPEARANCE.value = value;
        for (const callback of (LIFECYCLE.get('systemAppearanceChanged') ?? []).slice()) {
            callback({ eventName: 'systemAppearanceChanged', newValue: value });
        }
    },

    /** Deliver a lifecycle event (`resume`, `suspend`) to its subscribers, as the platform does. */
    emitLifecycle(event: string): void {
        for (const callback of (LIFECYCLE.get(event) ?? []).slice()) callback({ eventName: event });
    },

    /** Absent, as on every platform that is not Android — and this is not Android. */
    android: undefined as undefined,
    /** Absent, as on every platform that is not iOS — and this is not iOS. */
    ios: undefined as undefined,
};

/** An in-memory `ApplicationSettings`, the store `@gjsify/app-settings` reads on a device. */
const SETTINGS = new Map<string, boolean | string | number>();

export const ApplicationSettings = {
    hasKey(key: string): boolean {
        return SETTINGS.has(key);
    },
    getBoolean(key: string): boolean {
        return SETTINGS.get(key) as boolean;
    },
    getString(key: string): string {
        return SETTINGS.get(key) as string;
    },
    getNumber(key: string): number {
        return SETTINGS.get(key) as number;
    },
    setBoolean(key: string, value: boolean): void {
        SETTINGS.set(key, value);
    },
    setString(key: string, value: string): void {
        SETTINGS.set(key, value);
    },
    setNumber(key: string, value: number): void {
        SETTINGS.set(key, value);
    },
};

/** `CSSHelper.createSelector('#x')` answers an `IdSelector`; the double is the stock one's shape. */
class MockIdSelector {
    id: string | undefined;
    constructor(id: string) {
        this.id = id;
    }
    match(node: { id?: string }): boolean {
        return node.id === this.id;
    }
    lookupSort(sorter: { sortAsUniversal(selector: unknown): void }, base?: unknown): void {
        sorter.sortAsUniversal(base ?? this);
    }
}

export const CSSHelper = {
    createSelector: (selector: string): object => new MockIdSelector(selector.slice(1)),
};
