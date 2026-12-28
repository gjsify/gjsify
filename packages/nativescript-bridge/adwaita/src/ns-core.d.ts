// Ambient minimal type surface for `@nativescript/core`.
//
// `@nativescript/core` is an OPTIONAL peer dependency: it is only present in a
// real NativeScript app (the runtime that exposes these UI classes), never in
// the gjsify workspace install. To keep `gjsify tsc` green without forcing the
// heavy NS toolchain into the workspace, we declare here the narrow slice of
// `@nativescript/core` this package actually touches. When a consumer installs
// the real `@nativescript/core`, its own (far richer) types take precedence —
// this declaration is only a fallback so the package type-checks standalone.
//
// This is the NativeScript analogue of how `packages/framework/*` lean on the
// generated `@girs/*` types for GNOME classes: we describe the native host API
// surface, we don't reimplement it.
//
// WHAT THIS FILE CANNOT CATCH. A member declared below makes a shadowing widget fail
// HERE; a member left out stays invisible until a consumer compiles. So this is a
// growing list, never a guarantee. The complete answer for GTK property names is held
// elsewhere: `scripts/check-gtk-host-member-clashes.mjs` intersects every port class's GIR
// properties with the members `@nativescript/core`'s own typings declare (the ledger
// `status/nativescript-base-members.json`) and holds the result against
// `widgets/shadowed-properties.ts` (ADR 0112). Under that rule no port class declares an
// accessor named `direction`, `modal`, `rows` or `columns`; the GTK properties of those
// names go through `get_<p>()` / `set_<p>()`. This file still leaves those members
// undeclared, as it leaves out every member nothing here reads.
// `tests/e2e/consumer-types-adwaita` merges the upstream shapes onto this slice and fails
// when a shipped declaration conflicts with one.
//
// AND THE OTHER DIRECTION IS NOT HELD AT ALL. `widgets/signals.ts` adds `connect` and
// `disconnect` to every widget, on the measurement that no view base of 9.1.0-alpha.11
// declares either; a future core that adds one would be shadowed by the mixin, and
// nothing here could say so — an ambient slice can only refuse names it DECLARES, and it
// cannot declare a member the package does not have. `status/open-todos/README.md` carries that
// limit.

declare module '@nativescript/core' {
    /** The selector helpers; only `createSelector` is read (`css-selector-source.ts`). */
    export const CSSHelper: { createSelector(selector: string): object };

    /** Payload shape for NativeScript's `Observable.notify` / event listeners. */
    export interface EventData {
        eventName: string;
        object: Observable;
    }

    /** Base of every NativeScript object — carries the event system. */
    export class Observable {
        /**
         * Declared here ONLY so a widget cannot shadow it. `@nativescript/core`
         * has `_emit(eventName: string): void` PUBLIC on `Observable`
         * (`data/observable/index.d.ts:199`), so a subclass that declares its own
         * `private _emit` both narrows the visibility and changes the signature.
         * This file left it out, which is why that went unseen until a consumer
         * compiled against the real package.
         */
        _emit(eventName: string): void;
        /** Subscribe to an event (e.g. `'checkedChange'`, `'notify::active'`). */
        addEventListener(
            eventName: string,
            callback: (data: EventData) => void,
            thisArg?: unknown,
            once?: boolean,
        ): void;
        /** Unsubscribe from an event. */
        removeEventListener(eventName: string, callback?: (data: EventData) => void, thisArg?: unknown): void;
        /** Emit an event to all listeners. */
        notify<T extends EventData>(data: T): void;
        /** Emit a `propertyChange` event (the NS equivalent of GObject `notify::`). */
        notifyPropertyChange(name: string, value: unknown, oldValue?: unknown): void;
        /** Set a property by name (used by the XML builder). */
        set(name: string, value: unknown): void;
        /** Read a property by name. */
        get(name: string): unknown;
    }

    /** Base view — every visual element. */
    export class View extends Observable {
        /** Lifecycle hook NativeScript calls once the native view is created and attached. */
        onLoaded(): void;
        /** Lifecycle hook NativeScript calls when the view leaves the visual tree. */
        onUnloaded(): void;
        /** Ask the platform to give this view the keyboard focus; `true` when it took it. */
        focus(): boolean;
        /** Upstream's `eachChildView`: visit direct children; return `false` from the callback to stop. */
        eachChildView(callback: (child: View) => boolean): void;
        /** The Android `Context`; defined once the view is attached to an activity. */
        _context: unknown;
        /** The platform view `createNativeView()` returned; `undefined` before attach and after dispose. */
        nativeViewProtected: unknown;
        createNativeView(): object;
        initNativeView(): void;
        disposeNativeView(): void;
        /**
         * The measure pass. On iOS every layout runs it in TypeScript; on Android the native
         * `org.nativescript.widgets` layout measures instead and this is never entered, so an
         * override here is an iOS-only correction by construction (`widgets/star-cell.ts`).
         */
        onMeasure(widthMeasureSpec: number, heightMeasureSpec: number): void;
        /** What the last {@link onMeasure} settled on, in device pixels. */
        getMeasuredWidth(): number;
        getMeasuredHeight(): number;
        /**
         * `ViewCommon` declares `private _measuredWidth`
         * (`ui/core/view/view-common.d.ts:80`). Declared here so a widget that
         * gives itself a field of that name fails to compile instead of colliding
         * silently — a private base member cannot be redeclared by a subclass at
         * any visibility.
         */
        private _measuredWidth: number;
        /**
         * CSS class list applied to this view (space-separated) — `undefined` until
         * something writes one.
         *
         * THE OPTIONAL HALF IS THE WHOLE POINT, and this slice is the only thing that can
         * state it: it is an ambient `declare module`, so it WINS over a real installed
         * `@nativescript/core` (measured), and upstream's own `.d.ts` says `string`
         * because `@nsProperty` generates the declaration from the class field, not from
         * the `Property` that backs it. `classNameProperty` is registered with NO
         * `defaultValue` (`ui/core/view-base/index.ts:1592`) and `Property`'s getter
         * answers `key in this ? this[key] : defaultValue`
         * (`ui/core/properties/index.ts:303`), so a fresh view reads `undefined` —
         * measured against `@nativescript/core` 9.1.2 by registering that exact property
         * on a bare class and reading it back, not inferred from the source.
         *
         * Declaring it `string` is what let `Adw.Clamp` hand a classless child's
         * `undefined` to `replaceClasses`, which killed Learn6502's Android port at
         * startup on a real emulator with `TypeError: … reading 'split'`. `gjsify tsc`
         * held the call CORRECT the whole time. Now it does not, and that is the guard:
         * every call that feeds this to something expecting a `string` is a type error
         * before it is a device crash.
         *
         * A classless view is ordinary here — `Gtk.Box` and `Gtk.Label` are transparent
         * and write no class, and neither does any plain `@nativescript/core` view a
         * consumer builds. `scripts/check-nativescript-ns-defaults.mjs` holds this
         * declaration, and every other member of this slice NativeScript leaves
         * undefined, against `status/nativescript-undefined-defaults.json`.
         */
        className: string | undefined;
        /**
         * The name `getViewById` finds this view by. `undefined` until written, for the same
         * reason as `className`: `idProperty` carries no `defaultValue`
         * (`ui/core/view-base/index.ts:1620`).
         */
        id: string | undefined;
        /**
         * The lower-case type name a CSS type selector (`button`) matches. NativeScript derives it from
         * the class name; a port widget answers its GTK css-name instead (`widgets/css-names.ts`).
         */
        get cssType(): string | undefined;
        set cssType(value: string | undefined);
        /** This view or the first descendant whose `id` matches, depth first. */
        getViewById<T extends View = View>(id: string): T | undefined;
        /**
         * The LIVE set of classes the CSS engine matches against, rebuilt from
         * `className` on every write (`ui/core/view-base/index.js:1140-1154`), and
         * assigned once in the `ViewBase` constructor (`:226`).
         *
         * Here because it is a NAME A PORT WIDGET MUST NOT TAKE, and nothing said so.
         * ADR 0049 first spelled the style-class list `cssClasses`, which is the GIR
         * name; a subclass accessor under that name shadows the constructor's
         * assignment, so the Set never exists and the first `className` write — the one
         * in `GtkButton`'s own constructor — dies on `cssClasses.has is not a function`.
         * The package could not see it: this slice is an ambient `declare module`, so it
         * WINS over the real `@nativescript/core` even when a consumer installs it
         * (measured), and every widget test drives a pure helper because `extends
         * FlexboxLayout` cannot be imported. Declaring the member is the whole guard —
         * `gjsify tsc` now answers TS2611 on any widget that shadows it.
         */
        readonly cssClasses: Set<string>;
        /** Inline width in DIPs or a percentage string. */
        width: number | string;
        /** Inline height in DIPs or a percentage string. */
        height: number | string;
        /**
         * Horizontal alignment
         * (`'start' | 'left' | 'center' | 'right' | 'end' | 'stretch'`).
         *
         * `start`/`end` are real members and are resolved against the view's own `direction`
         * by the shared layout pass — the four-value reading this comment used to carry is
         * the one ADR 0034 § Amendment 12 corrects, and `gtk-align.ts` maps GTK's `start`
         * and `end` onto them.
         */
        horizontalAlignment: string;
        /** Vertical alignment (`'top' | 'middle' | 'bottom' | 'stretch'`). */
        verticalAlignment: string;
        /** Inline background color (hex string or `Color`). */
        backgroundColor: string | undefined;
        /** Inline opacity in [0, 1]. */
        opacity: number;
        /**
         * Inline padding in DIPs, per edge.
         *
         * A LOCAL value, so it beats whatever the stylesheet says for this view —
         * which is why the window insets are applied here rather than through CSS.
         */
        paddingTop: number;
        paddingBottom: number;
        paddingLeft: number;
        paddingRight: number;
        /**
         * Inline margin in DIPs, per edge — the OUTSIDE of the same box.
         *
         * Here because a real view carries them and this slice is what tells a gate a
         * write is a NativeScript property rather than a dead one: the storybook's
         * shortcut-label grid spaces its rows with `marginBottom`, which read as a write
         * into nothing the moment anything looked.
         */
        marginTop: number;
        marginBottom: number;
        marginLeft: number;
        marginRight: number;
        /** Visibility (`'visible' | 'hidden' | 'collapse'`). */
        visibility: string;
        /**
         * Whether the view takes input — `isEnabledProperty` registers `defaultValue: true`
         * (`ui/core/view/view-common.ts`), so it is always present. `Gtk.Widget:sensitive`.
         */
        isEnabled: boolean;
        /**
         * Where a `GridLayout` parent places this view — `ui/layouts/grid-layout/
         * grid-layout-common.ts` registers `row`, `col`, `rowSpan` and `colSpan` on `View`
         * with defaults `0`, `0`, `1`, `1`, and defines `column` / `columnSpan` as accessors
         * over `col` / `colSpan`, so the GTK spellings (`GtkGridLayoutChild:column`,
         * `column-span`) are the platform's own and a plain write reaches them. A change
         * emits `rowChange` / `colChange` / `rowSpanChange` / `colSpanChange` and tells the
         * parent grid itself.
         */
        row: number;
        col: number;
        column: number;
        rowSpan: number;
        colSpan: number;
        columnSpan: number;
        /**
         * The smallest size the layout gives the view. Always present, and NOT a number until
         * written: `minWidthProperty` registers `defaultValue: zeroLength` (`{ value: 0, unit:
         * 'px' }`, `ui/styling/style-properties.ts`), so an unwritten read answers that object.
         * `Gtk.Widget:width-request` / `height-request`.
         */
        minWidth: number | string | { value: number; unit?: string };
        minHeight: number | string | { value: number; unit?: string };
        /** Whether the view responds to touch at all — NS's `gtk_widget_set_can_target`. */
        isUserInteractionEnabled: boolean;
        /** Horizontal translation offset in DIPs (animatable). */
        translateX: number;
        /** Vertical translation offset in DIPs (animatable). */
        translateY: number;
        /** Whether the view is currently loaded / attached to the visual tree.
         *  Off-screen (pre-load) transitions skip animation. */
        readonly isLoaded: boolean;
        /** The view this one is mounted in, or `null` at the root — the walk a
         *  nested widget offers an unhandled action up. */
        readonly parent: View | null;
        /** Ask the native layout to measure this view and its ancestors again. */
        requestLayout(): void;
        /** The `Page` this view is mounted in — `ViewBase.page` walks the parents and
         *  `Page` returns itself — or `null` while it is not mounted in one. */
        readonly page: Page | null;
        /**
         * Android only (`CoreTypes.AndroidOverflow`) — which window-inset edges this
         * view lets its content OVERFLOW instead of paying as padding. `'none'`, which
         * `Page` sets, pays every edge; `'top'` hands the top edge back to whatever is
         * inside. Written by `host-insets.android.ts`; a no-op on other platforms.
         */
        androidOverflowEdge: string;
        /** Accessibility role announced to the platform screen reader —
         *  NS's counterpart to `gtk_widget_class_set_accessible_role`. */
        accessibilityRole: string | undefined;
        /** What the screen reader says a range control stands at. */
        accessibilityValue: string | undefined;
        /** The view's resolved style. `direction` is an INHERITED CSS property
         *  (`ui/styling/style-properties`: `new InheritedCssProperty({ name:
         *  'direction', cssName: 'direction' })`, default null), which is the
         *  text direction `start`/`end` are resolved against. `Style` is an `Observable`
         *  (`ui/styling/style/index.ts`): a CSS property such as `visibility` notifies
         *  `<name>Change` on it, not on the view. `fontSize` is in DIPs and UNSET until
         *  something writes it (`fontSizeProperty` is registered with no `defaultValue`),
         *  so the theme's own size is not readable here — which is what makes pango's
         *  relative `<big>`/`<small>` unresolvable in the general case. */
        readonly style: Observable & {
            direction?: 'ltr' | 'rtl' | null;
            visibility?: string;
            fontSize?: number;
            /** The inline width `View.width` forwards to, and where `widthChange` is emitted. */
            width?: number | string;
            height?: number | string;
        };
        /** Accessibility state — NS's counterpart to `gtk_accessible_update_state`. */
        accessibilityState: string | undefined;
        /** The text a screen reader announces for this view — NS's counterpart
         *  to `gtk_accessible_update_property (…, DESCRIPTION, …)`. */
        accessibilityLabel: string | undefined;
        /** What activating this view does, read after its label — the half of GTK's
         *  `tooltip-text` a screen reader announces. */
        accessibilityHint: string | undefined;
        /** Animate one or more properties to their target values. Resolves when the
         *  animation finishes; the returned promise can also be `cancel()`ed. */
        animate(options: AnimationDefinition): AnimationPromise;
        /** Post-layout actual size in DIPs (`{ width, height }`). */
        getActualSize(): { width: number; height: number };
        /** Location of the view in the window's coordinate system, in DIPs. */
        getLocationInWindow(): { x: number; y: number };
        /** Location of the view in another view's coordinates, in DIPs; `undefined` before layout. */
        getLocationRelativeTo(other: View): { x: number; y: number } | undefined;
        /** Add a CSS pseudo-class (e.g. `'highlighted'`) and reapply matching
         *  style. NS aliases `highlighted` → `active`/`pressed`. */
        addPseudoClass(name: string): void;
        /** Remove a previously-added CSS pseudo-class and reapply style. */
        deletePseudoClass(name: string): void;
    }

    /** One screen. Declared for the two members `host-insets.android.ts` reaches. */
    export class Page extends View {}

    /** Payload of the `'touch'` gesture — fires repeatedly through a touch. */
    export interface TouchGestureEventData extends EventData {
        /** Touch phase: `'down'` on press, `'move'` while held, `'up'` on release,
         *  `'cancel'` when an ancestor (e.g. a scrolling `ScrollView`) claims the
         *  gesture. */
        action: 'down' | 'up' | 'move' | 'cancel';
        /** X coordinate relative to the view, in DIPs. */
        getX(): number;
        /** Y coordinate relative to the view, in DIPs. */
        getY(): number;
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
        /** Easing curve name — `'ease' | 'easeIn' | 'easeOut' | 'easeInOut' | 'linear' | 'spring'`. */
        curve?: string;
    }

    /** A view that can hold children. */
    export class LayoutBase extends View {
        /** A touch on the layout or on its children goes to what lies below it. */
        isPassThroughParentEnabled: boolean;
        addChild(view: View): void;
        /** Insert a child at a specific index (paint/stacking order). */
        insertChild(view: View, atIndex: number): boolean;
        removeChild(view: View): void;
        /** Detach every child at once — `adw_wrap_box_remove_all`'s counterpart. */
        removeChildren(): void;
        getChildAt(index: number): View;
        /** Position of a child, or `-1` when it is not one — the "is this mine?" test. */
        getChildIndex(child: View): number;
        getChildrenCount(): number;
    }

    /** Vertical/horizontal stack of children — `<StackLayout>`. */
    export class StackLayout extends LayoutBase {
        orientation: 'horizontal' | 'vertical';
    }

    /**
     * Children docked to the four edges, the last one taking what is left —
     * `<DockLayout>`.
     *
     * DECLARED FOR ITS LAST CHILD, which is the only part this port uses: with
     * `stretchLastChild` (the platform default, `ui/layouts/dock-layout/dock-layout-common`)
     * the last child is laid out across the container's PADDING BOX — `DockLayout.java`'s
     * `onLayout` computes `remainingWidth = right - left - (paddingLeft + paddingRight)`
     * from the allocation it was given and hands exactly that to `layoutChild`. That is
     * what a GTK layout manager does with a single child, and it is the one thing a
     * one-star-cell `GridLayout` cannot do: a grid freezes its track lengths during
     * `onMeasure`, so a `minWidth` / `minHeight` floor — which is what the bridge makes of
     * `width-request` / `height-request` and of the theme's `min-*` — grows the VIEW after
     * the cells are settled and never reaches them (see `widgets/bin-layout.ts`).
     */
    export class DockLayout extends LayoutBase {
        /** Whether the last child is laid out across what the others left. Default `true`. */
        stretchLastChild: boolean;
    }

    /** A row/column sizing spec for {@link GridLayout}. */
    export class ItemSpec {
        constructor(value: number, type: GridUnitType);
        readonly gridUnitType: GridUnitType;
    }

    export type GridUnitType = 'auto' | 'star' | 'pixel';

    /** Grid of children addressed by row/column — `<GridLayout>`. */
    export class GridLayout extends LayoutBase {
        /**
         * `GridLayoutBase` declares `protected _rows: Array<ItemSpec>`
         * (`ui/layouts/grid-layout/grid-layout-common.d.ts:24`) and its constructor
         * assigns `this._rows = new Array()`, with `addRow`/`removeRow`/`getRows`
         * reading it. A subclass field of the same name is not only a type error:
         * its initialiser runs AFTER the base constructor and replaces that array,
         * so both sides then write the same slot with incompatible element types.
         */
        protected _rows: ItemSpec[];
        addColumn(itemSpec: ItemSpec): void;
        addRow(itemSpec: ItemSpec): void;
        /** Copies, in order. */
        getRows(): ItemSpec[];
        getColumns(): ItemSpec[];
        /**
         * `GridLayoutBase.removeRow(itemSpec: ItemSpec)`
         * (`ui/layouts/grid-layout/grid-layout-common.d.ts:41`). While this file listed
         * only `removeRows()`, a widget could narrow `removeRow` and nothing here
         * objected — `AdwExpanderRow` took a `View`, and only a consumer saw it.
         */
        removeRow(itemSpec: ItemSpec): void;
        /**
         * `GridLayoutBase.removeColumn(itemSpec: ItemSpec)`
         * (`ui/layouts/grid-layout/grid-layout-common.d.ts:42`) — BY SPEC like
         * `removeRow`, which is why a track list is dropped from the END backwards:
         * removing a leading column renumbers the specs still to remove.
         */
        removeColumn(itemSpec: ItemSpec): void;
        /** Remove every column definition (lets a layout re-declare its columns,
         *  e.g. to flip the fixed/expanding column for a trailing sidebar). */
        removeColumns(): void;
        /** Remove every row definition — the row counterpart, for a layout whose
         *  row COUNT is data-driven (one row per data-grid line). A child whose
         *  row index exceeds the declared rows is clamped into the last one, so
         *  a shrinking grid has to drop the rows it no longer fills. */
        removeRows(): void;
        static getColumn(view: View): number;
        static getRow(view: View): number;
        static getColumnSpan(view: View): number;
        static getRowSpan(view: View): number;
        static setColumn(view: View, value: number): void;
        static setRow(view: View, value: number): void;
        static setColumnSpan(view: View, value: number): void;
        static setRowSpan(view: View, value: number): void;
    }

    /**
     * One styled stretch of a `FormattedString` — `<Span>`.
     *
     * Upstream it is `Span extends ViewBase`, which this slice does not declare; what the
     * port reaches for is the event system, so `Observable` is the base here. The
     * font/decoration members are SPAN'S OWN accessors forwarding to `style`
     * (`ui/text-base/span.ts`), not inherited ones — `verticalAlignment` is the exception
     * and has no such shortcut, because `View` is where that one lives and `Span` is not
     * a `View`.
     */
    export class Span extends Observable {
        /** `'linkTap'` — emitted when a tappable span is activated. */
        static readonly linkTapEvent: string;
        /** The span's text. NS unescapes `\n` and `\t` on write. */
        text: string;
        fontFamily: string | undefined;
        /** In DIPs, ABSOLUTE — NS has no relative size, which is why `<big>`/`<small>`
         *  are resolved against the label's own `style.fontSize`. */
        fontSize: number | undefined;
        fontStyle: string | undefined;
        fontWeight: string | undefined;
        textDecoration: string | undefined;
        /**
         * `verticalAlignment` is narrowed to `VerticalAlignmentType` in upstream's
         * `ui/styling/style/index.d.ts:27,120`, but the property is REGISTERED with
         * `CoreTypes.VerticalAlignmentText.parse`
         * (`ui/styling/style-properties.js:463-470`), which also accepts `'sup'`,
         * `'sub'`, `'text-top'` and `'text-bottom'` — and both platforms honour them
         * (Android `BaselineAdjustedSpanImpl.updateState`, iOS `getBaselineOffset`).
         * So that is an upstream `.d.ts`/runtime divergence, and the wider type is the
         * one that matches what runs.
         */
        readonly style: Observable & { verticalAlignment?: string; fontSize?: number };
        /** Derived, never written: NS flips it from `addEventListener`/
         *  `removeEventListener` to `hasListeners(Span.linkTapEvent)`, and only a
         *  tappable span gets the native `ClickableSpan`. */
        readonly tappable: boolean;
    }

    /**
     * The rich-text value of a `Label` — a FLAT list of spans, no nesting.
     *
     * `spans` is an `ObservableArray<Span>` upstream and NOT an array, which is a
     * difference with teeth: it reads by `getItem(pos)` and `spans[0]` is `undefined` on a
     * device. So the members declared here are the four that collection really has
     * (`data/observable-array/index.d.ts`), and index access is deliberately not among
     * them — a caller that wants one span asks for it by `getItem`.
     */
    export class FormattedString extends Observable {
        readonly spans: {
            /** Appends, and answers the new length, as `ObservableArray.push` does. */
            push(span: Span): number;
            length: number;
            /** The only read door; a negative `pos` counts from the end. */
            getItem(pos: number): Span;
            [Symbol.iterator](): Iterator<Span>;
        };
    }

    /** A text label — `<Label>`. */
    export class Label extends View {
        text: string;
        /**
         * Rich text, and while it is set it WINS: `[textProperty.setNative]` returns
         * early (`ui/text-base/index.android.js:192-195`), so writing `text` first is a
         * no-op natively. Clearing it is the inverse — `[formattedTextProperty.setNative]`
         * calls `textProperty.nativeValueChange(this, '')`, so the plain path has to
         * clear this BEFORE it writes `text`.
         *
         * UNSET until something writes it, like {@link View.className}:
         * `formattedTextProperty` carries no `defaultValue`
         * (`ui/text-base/text-base-common.ts:194`), so a label that was never given rich
         * text reads `undefined` rather than `null` — the ledger
         * `status/nativescript-undefined-defaults.json` holds that.
         */
        formattedText: FormattedString | null | undefined;
        /**
         * `TextBase._setNativeText(reset)` — the ONE place every write path ends in: it
         * reads `formattedText` or `text`, and hands the result to the native text view
         * (`ui/text-base/index.android.js:437`). `[textProperty.setNative]`,
         * `[formattedTextProperty.setNative]` and the font/stroke properties all call it,
         * which is what makes it the seam a surface can draw its own styled text at
         * without a `FormattedString` — `label-markup-native.ts` holds why that is worth
         * 460 ms on a 146-label page.
         *
         * `_`-prefixed and therefore NOT part of the method vocabulary the alignment
         * check holds (`publicMethodsOf` in `scripts/nativescript-xml-doors.mjs` skips
         * it): it is NativeScript's own convention for a member the framework calls.
         */
        _setNativeText(reset?: boolean): void;
        textWrap: boolean;
        /** Horizontal text alignment (`'left' | 'center' | 'right' | 'justify' | 'initial'`). */
        textAlignment: string;
        /**
         * `'clip' | 'ellipsis'` (`core-types/index.d.ts` `TextOverflowType`). Acts only
         * while `textWrap` is off — measured in `ui/text-base/index.android.js`'s
         * `adjustLineBreak()`, which sets the native ellipsize ONLY inside the
         * `whiteSpace === 'nowrap'` branch.
         */
        textOverflow: string;
        /**
         * A line cap: `value > 0` caps the text AND force-sets a native end-ellipsize,
         * independent of `textOverflow`. `value <= 0` is meant as "unlimited" and crashes
         * Android; `widgets/line-limit.ts` has the measurement and is the way to lift a cap.
         *
         * UNSET LIKE {@link View.className}, and for the same measured reason:
         * `maxLinesProperty` (`ui/text-base/text-base-common.ts`) is registered with NO
         * `defaultValue`, so it reads `undefined` until the first write.
         * `scripts/check-nativescript-ns-defaults.mjs` holds this against
         * `status/nativescript-undefined-defaults.json`.
         */
        maxLines: number | undefined;
    }

    /** A toggle switch — `<Switch>`. */
    export class Switch extends View {
        checked: boolean;
    }

    /** A horizontal slider — `<Slider>`. Fires `'valueChange'` as it moves. */
    export class Slider extends View {
        value: number;
        minValue: number;
        maxValue: number;
    }

    /** A single-line text input — `<TextField>`. */
    export class TextField extends View {
        text: string;
        /** Placeholder text shown when empty. */
        hint: string;
        /** Mask the input (password fields). */
        secure: boolean;
        /** Soft-keyboard layout; `undefined` is the platform default. */
        keyboardType: 'datetime' | 'phone' | 'number' | 'url' | 'email' | 'integer' | undefined;
        /** Auto-capitalisation; `undefined` is the platform default. */
        autocapitalizationType: 'none' | 'words' | 'sentences' | 'allcharacters' | undefined;
        /** Auto-correction; `undefined` is the platform default. */
        autocorrect: boolean | undefined;
        /** Whether the field accepts edits. */
        editable: boolean;
        /** What the keyboard's return key says; `returnPress` reports the press. */
        returnKeyType: 'done' | 'next' | 'go' | 'search' | 'send' | undefined;
        textAlignment: 'initial' | 'left' | 'center' | 'right' | 'justify';
    }

    /** A multi-line text input — `<TextView>`. Fires `'textChange'` as it is edited. */
    export class TextView extends View {
        text: string;
        /** Placeholder text shown when empty. */
        hint: string;
        /** Whether the view accepts edits. */
        editable: boolean;
    }

    /** A push button — `<Button>`. */
    export class Button extends View {
        text: string;
    }

    /** A scrollable single-child container — `<ScrollView>`. */
    export class ScrollView extends View {
        orientation: 'horizontal' | 'vertical';
        content: View;
        /** Programmatically scroll to a horizontal offset (DIPs). */
        scrollToHorizontalOffset(value: number, animated: boolean): void;
        /** Programmatically scroll to a vertical offset (DIPs). */
        scrollToVerticalOffset(value: number, animated: boolean): void;
        /** Current horizontal scroll offset, in DIPs. */
        readonly horizontalOffset: number;
        /** Current vertical scroll offset, in DIPs. */
        readonly verticalOffset: number;
    }

    /** A single-child container — `<ContentView>`. */
    export class ContentView extends LayoutBase {
        content: View | null;
    }

    /** A wheel/list picker — `<ListPicker>`. */
    export class ListPicker extends View {
        items: unknown[] | undefined;
        selectedIndex: number;
    }

    /** A flowing wrap container — `<WrapLayout>`. Children flow to the next line. */
    export class WrapLayout extends LayoutBase {
        orientation: 'horizontal' | 'vertical';
        /** Fixed slot width for each item, in DIPs (optional). */
        itemWidth: number;
        /** Fixed slot height for each item, in DIPs (optional). */
        itemHeight: number;
    }

    /**
     * A flexbox container — `<FlexboxLayout>`. The wrapping container with real
     * main-axis knobs, which is what `Adw.WrapBox` needs and `WrapLayout` (three
     * properties, none of them about distribution) cannot give it.
     */
    export class FlexboxLayout extends LayoutBase {
        flexDirection: 'row' | 'row-reverse' | 'column' | 'column-reverse';
        flexWrap: 'nowrap' | 'wrap' | 'wrap-reverse';
        justifyContent: 'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around';
        alignItems: 'flex-start' | 'flex-end' | 'center' | 'baseline' | 'stretch';
        alignContent: 'flex-start' | 'flex-end' | 'center' | 'space-between' | 'space-around' | 'stretch';
        /** Per-child: whether it absorbs a line's leftover space (`justify: fill`). */
        static setFlexGrow(view: View, grow: number): void;
        /** Per-child: whether an overflowing line may squeeze it (`wrap-policy`). */
        static setFlexShrink(view: View, shrink: number): void;
        /** Per-child: force a line break before this child (`max-children-per-line`). */
        static setFlexWrapBefore(view: View, wrap: boolean): void;
        static getFlexGrow(view: View): number;
        static getFlexWrapBefore(view: View): boolean;
    }

    /** A layout whose children are positioned by absolute left/top — `<AbsoluteLayout>`. */
    export class AbsoluteLayout extends LayoutBase {
        static setLeft(view: View, value: number): void;
        static setTop(view: View, value: number): void;
        static getLeft(view: View): number;
        static getTop(view: View): number;
    }

    /** A spinning busy indicator — `<ActivityIndicator>`. */
    export class ActivityIndicator extends View {
        /** Whether the indicator spins. */
        busy: boolean;
    }

    /** A decoded native image (wraps an `android.graphics.Bitmap` / `UIImage`). */
    export class ImageSource {
        /** Wrap a native bitmap/image source (e.g. an `android.graphics.Bitmap`). */
        constructor(nativeSource?: unknown);
        readonly width: number;
        readonly height: number;
        /** Decode a base64 PNG/JPEG. */
        static fromBase64Sync(source: string): ImageSource;
    }

    /** An image view — `<Image>`. */
    export class Image extends View {
        /** Image source: a URI, `data:` URL, `~/`-relative path, or `res://` resource. */
        src: string | ImageSource | undefined;
        /** A pre-decoded native image source (preferred for in-memory bitmaps). */
        imageSource: ImageSource | undefined;
        /** Stretch mode (`'none' | 'aspectFill' | 'aspectFit' | 'fill'`). */
        stretch: string;
        /** Recolours every opaque pixel (hex string or `Color`); `undefined` draws the image as it is. */
        tintColor: string | undefined;
    }

    /**
     * The measure-spec encoding `View.onMeasure` speaks, as `@nativescript/core/utils` owns it.
     *
     * Only re-exported here, never reimplemented: a mode and a size packed into one int is the
     * platform's own encoding, and a second copy of the packing would be a second truth about
     * a number this port does not define.
     */
    export const Utils: {
        /** Opens a local file with the application that shows its type; answers whether one took it. */
        openFile(path: string): boolean;
        readonly layout: {
            /** The three `MeasureSpec` modes, with `@nativescript/core`'s own values. */
            readonly UNSPECIFIED: number;
            readonly EXACTLY: number;
            readonly AT_MOST: number;
            makeMeasureSpec(size: number, mode: number): number;
            toDevicePixels(dips: number): number;
            toDeviceIndependentPixels(pixels: number): number;
            getMeasureSpecMode(spec: number): number;
            getMeasureSpecSize(spec: number): number;
        };
    };

    /** A connected display. */
    export interface ScreenMetrics {
        /** Device pixel density (logical→physical scale factor). */
        readonly scale: number;
        readonly widthDIPs: number;
        readonly heightDIPs: number;
    }

    /** Static access to the device's screen(s). */
    export const Screen: { readonly mainScreen: ScreenMetrics };

    /** One segment of a {@link SegmentedBar}. */
    export class SegmentedBarItem extends Observable {
        title: string;
    }

    /** A segmented (linked) control — `<SegmentedBar>`. Exactly one item is selected. */
    export class SegmentedBar extends View {
        items: SegmentedBarItem[] | undefined;
        selectedIndex: number;
    }

    /** Options accepted by the {@link confirm} dialog. */
    export interface ConfirmOptions {
        title?: string;
        message?: string;
        okButtonText?: string;
        cancelButtonText?: string;
        neutralButtonText?: string;
        cancelable?: boolean;
    }

    /**
     * Show a native confirm dialog. Resolves `true` (OK), `false` (cancel, and
     * on Android a tap beside the dialog or the back key too), or `undefined` (neutral). NativeScript free function.
     */
    export function confirm(options: ConfirmOptions): Promise<boolean | undefined>;

    /** Bitmask of gesture types (only `tap` is used here). */
    export enum GestureTypes {
        tap = 1,
    }

    /** Options accepted by the {@link action} dialog. */
    export interface ActionOptions {
        title?: string;
        message?: string;
        cancelButtonText?: string;
        actions: string[];
        cancelable?: boolean;
    }

    /**
     * Show a native action-sheet / list dialog. Resolves to the tapped action's
     * label (or the cancel-button text). NativeScript free function.
     */
    export function action(options: ActionOptions): Promise<string>;

    /** App-level services: the stylesheet, the lifecycle, and the two native hosts. */
    export namespace Application {
        /**
         * Append CSS to the application stylesheet and re-apply style to the live
         * view tree.
         *
         * The ONLY way to change an accent at runtime on this platform: the NS CSS
         * subset has no custom properties, so `theme/adwaita.css` inlines the accent
         * as a literal and there is nothing to reassign. Appended rules come last,
         * which is how an override of equal specificity wins.
         */
        export function addCss(cssText: string, attributeScoped?: boolean): void;

        /**
         * Start the application: `create` is called when the platform is ready and returns the
         * root view. The entry is the one field of `NavigationEntry` this package uses.
         */
        export function run(entry: { create: () => View }): void;

        /** The root view the application runs, once it exists. */
        export function getRootView(): View | undefined;

        /** The system's light/dark preference, `null` where the platform cannot tell. */
        export function systemAppearance(): 'dark' | 'light' | null;

        /** Subscribe to an application lifecycle event (`resume`, `suspend`, …). */
        export function on(event: string, callback: (args: unknown) => void): void;
        /** Drop a subscription made with {@link on}. */
        export function off(event: string, callback: (args: unknown) => void): void;

        /**
         * The Android host, absent on every other platform.
         *
         * Declared only as far as the window-inset source reaches — the Activity, its
         * Window, its decor view — because those are the one place both edges' insets
         * are dispatched. Every hop is optional: `foregroundActivity` is null between
         * activities, and a widget's `loaded` can fire in that window.
         */
        export const android:
            | {
                  readonly foregroundActivity?: AndroidActivityLike | null;
                  readonly startActivity?: AndroidActivityLike | null;
                  /** The application `Context`. */
                  readonly context?: unknown;
                  /** `AndroidApplication` events; `activityBackPressed` carries `cancel`. */
                  on(event: string, callback: (args: unknown) => void): void;
                  off(event: string, callback: (args: unknown) => void): void;
              }
            | undefined;

        /** The iOS host, absent on every other platform. */
        export const ios: unknown | undefined;
    }

    /** As much of `android.app.Activity` as the inset source needs. */
    export interface AndroidActivityLike {
        getWindow?(): AndroidWindowLike | null;
        finish?(): void;
        getSystemService?(name: unknown): unknown;
    }

    /** As much of `android.view.Window` as the inset source needs. */
    export interface AndroidWindowLike {
        getDecorView?(): unknown;
    }
}
