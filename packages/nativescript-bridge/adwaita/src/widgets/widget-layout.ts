// The `GtkWidget` properties every widget of this port answers to — `halign`, `valign`,
// `hexpand`, `vexpand`, `margin-start`, `margin-end`, and the five BASE properties
// `visible`, `sensitive`, `name`, `width-request` and `height-request` — under the names GTK
// gives them.
//
// WHY THEY WERE MISSING, AND WHAT IT COST. A GTK widget inherits these from `GtkWidget`, and
// every Blueprint that places anything writes them: the gallery's `Adw.BottomSheet` centres
// its button with `halign: center; valign: center;` and insets its sheet with four
// `margin-*` lines. This port had NativeScript's own `horizontalAlignment` /
// `verticalAlignment` / `marginLeft` / `marginRight` and none of the GTK names, so the
// shared-tree builder refused every such `.blp` — correctly, since a write to a name nothing
// declares is a dead own-property at exit 0 — and the same `<adw:Avatar halign="center">`
// failed on the XML door. ADR 0034 § Amendment 12 left the names open because answering them
// seemed to take "46 near-identical accessor pairs or a prototype patch". Neither is needed
// now: § Amendment 15 put ONE mixin on every class where the port meets the platform
// (`withSignals`, `signals.ts`), and this is applied there, so each accessor is written once
// and every widget, and every widget a later change adds, has it.
//
// THE PLATFORM PROPERTY STAYS THE SOURCE OF TRUTH. `halign` writes `horizontalAlignment` and
// reads it back; nothing is cached beside it, so a caller writing NativeScript's own name
// and a caller writing GTK's see one value. `margin-top` and `margin-bottom` are not here at
// all: `marginTop` / `marginBottom` are NativeScript's own names already, and a projected
// `.blp` reaches them through the case rule alone.
//
// WHAT EACH ONE MAPS TO, AND WHERE THE MAPPING STOPS.
//
//   · `halign` / `valign` go through `gtk-align.ts`'s tables — the same translation the
//     construct-props bag applies to the NativeScript names. The three baseline members are
//     refused, by name and with the reason, because nothing in @nativescript/core measures a
//     baseline. A value that is not a `Gtk.Align` is refused too, rather than passed
//     through: `halign="left"` is NativeScript's vocabulary written under GTK's name.
//   · `margin-start` / `margin-end` are LOGICAL edges and NativeScript's `Style` has only
//     physical ones (`gtk-align.ts` records that measurement: only ALIGNMENT is direction-relative). They resolve against the
//     view's text direction when written: `start` is the left edge in LTR and the right edge
//     in RTL, as `gtk_widget_set_margin_start` documents. A direction that changes AFTER the
//     write does not move the margin — the one thing this cannot follow.
//   · `hexpand` / `vexpand` are held and read back, and a change emits `notify::hexpand` /
//     `notify::vexpand` (`NOTIFY_HEXPAND`, `NOTIFY_VEXPAND`). In GTK they are a request the
//     parent's layout grants, and ONE parent in this port grants it: `Gtk.Box` plans a `*`
//     track for every child that expands along its axis and listens to these events to
//     re-plan (`box-layout.ts`). A box asks for its children too: one that was given no answer of
//     its own expands when a child inside it does, as `gtk_widget_compute_expand` passes it up.
//     The grid-based containers (`AdwToolbarView`'s content row,
//     `AdwViewStack`, `AdwBottomSheet`) already give their child the whole cell, which is what
//     an expanding child asks for there; `Gtk.Grid` places by cell and does not distribute.
//
// THE FIVE BASE PROPERTIES (ADR 0034 § Amendment 22), each over a platform property that
// stays the source of truth:
//
//   · `visible` is `visibility`: `true` is `'visible'`, `false` is `'collapse'` — out of
//     layout, which is what a hidden GTK widget is (it allocates nothing). `'hidden'`, which
//     keeps the space, reads back as not visible. A widget that drives `visibility` itself
//     (`Adw.Banner:revealed`, a `Gtk.Revealer`'s child) and a caller writing `visible` write
//     the same property; the last write wins, which is the one thing this cannot arbitrate.
//   · `sensitive` is `isEnabled`, NativeScript's own flag: a disabled view takes no input and
//     NativeScript puts it in the `:disabled` pseudo-state the Adwaita theme dims.
//   · `name` is the widget NAME GTK's CSS reads as `#name`. NativeScript's `#id` selector is
//     the same thing under another word, so a write also lands on `id` — unless the view
//     already has one, because the `id` a `.blp` declares is how code beside it finds the
//     view (`getViewById`) and the `name` is a second, independent fact. Either write order
//     gives the same result. Read back, an unnamed widget answers its class name, as
//     `gtk_widget_get_name` answers its GType name.
//   · `width-request` / `height-request` are `minWidth` / `minHeight`. GTK's `-1` means
//     "unset" and is what an unrequested size reads back as; `0` writes the same request. A
//     request is a MINIMUM, which is exactly what `min-width` is — and why neither is `width`,
//     which NativeScript takes as an exact size.
//
// All five are tolerant of NativeScript's unset reads: `minWidth` answers a `{value, unit}`
// object (its `zeroLength` default), `isEnabled` and `visibility` carry real defaults, and
// none of the five is in `status/nativescript-undefined-defaults.json` — measured against
// `@nativescript/core` 9.1.0-alpha.11, where each `Property` registers a `defaultValue`.
//
// NOT EVERY CLASS BEHIND THE MIXIN IS A VIEW. `withSignals` also wraps the two classes that
// extend `Observable` directly (`AdwAlertDialog`, and the page records a stack is authored
// with), and those have no layout to align. Their setters refuse instead of writing a
// property no layout pass reads.
//
// Reference: refs/gtk/gtk/gtkwidget.c (gtk_widget_set_halign, gtk_widget_set_margin_start,
//            gtk_widget_set_hexpand)
// Copyright (c) The GTK Team. LGPLv2.1+.

import type { Observable } from '@nativescript/core';

import { GTK_ALIGN, NS_HORIZONTAL_ALIGNMENT, NS_VERTICAL_ALIGNMENT } from './gtk-align.js';
import { cssTypeOf } from './css-names.js';
import { gtypeNameOfInstance } from './gtype-name.js';
import { installProvidedNameSelector } from '../name-selector.js';
import { nsAlignment } from './construct-props.js';
import { lengthValue, type NsLength } from './ns-length.js';
import { gtkBuilderInteger, xmlBoolean } from './xml-values.js';
import { activateWidgetAction, insertActionGroup } from './actions.js';
import { replaceClasses } from './chrome.js';
import { gtypeNames } from './shadowed-properties.js';
import { type AdwStyleClassesInput, normalizeStyleClasses, withCssClass, withoutCssClass } from './style-classes.js';
import { focusView, isViewFocused, naturalSizeOf } from '../window-source.js';
import { applyNativeTooltip } from './native-tooltip.js';
import { isMapped } from './widget-mapping.js';
import {
    type Binding,
    bindingFlagsOf,
    gtypeOf,
    type GType,
    bindProperties,
    type EventControllerKey,
    Point,
    Rect,
    type ActionGroupLike,
    type GObjectInstance,
    type WidgetEventController,
    widgetDisplayMembers,
} from '@gjsify/adwaita-core';
import { gdk } from '../namespace/gdk.js';
import { controllerMembers } from '../controller-host.js';
import { GTK_ACCESSIBLE_PROPERTIES } from '@gjsify/adwaita-core';

export { GTK_ACCESSIBLE_PROPERTIES };

/**
 * The slice of a NativeScript `View` these accessors read and write — what makes a class
 * behind the mixin something a parent lays out.
 */
interface LaidOut {
    isUserInteractionEnabled?: boolean;
    /** Layouts only: whether a touch on the layout or its children goes to what lies below. */
    isPassThroughParentEnabled?: boolean;
    horizontalAlignment: string;
    verticalAlignment: string;
    marginLeft: NsLength;
    marginRight: NsLength;
    visibility: string;
    isEnabled: boolean;
    className?: string | null;
    id: string | undefined;
    minWidth: NsLength;
    minHeight: NsLength;
    accessibilityHint?: string;
    readonly style: { direction?: 'ltr' | 'rtl' | null };
}

/**
 * A constructor the mixin can wrap — the same shape `withSignals` accepts, restated here so
 * this module does not import the one that applies it.
 */
// oxlint-disable-next-line typescript/no-explicit-any -- TS2545 admits no other spelling for a mixin base
type ObservableConstructor = abstract new (...args: any[]) => Observable;

/** The events a `hexpand` / `vexpand` change emits, so a parent that allocates by them can re-allocate. */
export const NOTIFY_HEXPAND = 'notify::hexpand';
export const NOTIFY_VEXPAND = 'notify::vexpand';

export const NOTIFY_SENSITIVE = 'notify::sensitive';
/** Emitted when `visible` changes. */
export const NOTIFY_VISIBLE = 'notify::visible';

const DISPLAY = widgetDisplayMembers(gdk);

/** The `View` member an accessible property lands on. The others say nothing a screen reader here asks for. */
const ACCESSIBLE_MEMBERS: Readonly<Record<string, 'accessibilityLabel' | 'accessibilityHint' | 'accessibilityValue'>> =
    {
        label: 'accessibilityLabel',
        description: 'accessibilityHint',
        'help-text': 'accessibilityHint',
        'value-text': 'accessibilityValue',
    };

/** `gtkwidget.c`'s margin pspecs: `0 … G_MAXINT16`. */
const MAX_MARGIN = 0x7fff;

/**
 * Whether `target` is a view — the `LaidOut` slice is there — or throw, naming the property.
 *
 * `horizontalAlignment` is the probe because every `View` has it (a registered style
 * property on the real platform, a field on the test double) and an `Observable` does not.
 */
function laidOut(target: object, property: string): LaidOut {
    const view = viewOf(target);
    if (view !== null) return view;
    throw new TypeError(
        `${target.constructor.name} is not laid out by a parent, so it has no '${property}'. ` +
            'The GtkWidget layout properties reach views only; this class extends Observable.',
    );
}

/**
 * The view behind `target` for a READ, or `null` when there is none — a getter answers the
 * GTK default rather than throwing, so a tree walk that reads every property of every node
 * (the devtools inspector does) is not broken by the two classes that are not views.
 */
function viewOf(target: object): LaidOut | null {
    return 'horizontalAlignment' in target ? (target as unknown as LaidOut) : null;
}

/** What the tree members read of a `View`: its parent, its children in order and its CSS direction. */
interface TreeNode {
    parent?: TreeNode | null;
    eachChildView?(callback: (child: TreeNode) => boolean): void;
    removeChild?(child: TreeNode): void;
    style?: { direction?: string };
    getLocationInWindow?(): { x: number; y: number };
    getActualSize?(): { width: number; height: number };
}

/** `Gtk.TextDirection`: NONE, LTR, RTL. */
const DIRECTIONS = [0, 1, 2];

/** A GTK widget is a view that carries these members; plain NativeScript views (a scroller's inner `ScrollView`) are layout plumbing. */
function isWidget(node: object): boolean {
    if ((node as { _isPlumbing?: boolean })._isPlumbing === true) return false;
    return typeof (node as { get_first_child?: unknown }).get_first_child === 'function';
}

/** The widget children of `widget`, looking through plain views the way GTK has no such layer. */
function childrenOf(widget: object): TreeNode[] {
    const children: TreeNode[] = [];
    (widget as TreeNode).eachChildView?.((child) => {
        if (isWidget(child)) children.push(child);
        else children.push(...childrenOf(child));
        return true;
    });
    return children;
}

function parentOf(widget: object): TreeNode | null {
    let parent = (widget as TreeNode).parent ?? null;
    while (parent !== null && !isWidget(parent)) parent = parent.parent ?? null;
    return parent;
}

/** The view at the top of `view`'s parent chain: two views with the same top share a common ancestor. */
function topOf(view: TreeNode): TreeNode {
    let top = view;
    while (top.parent) top = top.parent;
    return top;
}

/**
 * `gtk_widget_compute_point`: the window locations NativeScript reports are DIPs, the unit
 * `getActualSize()` answers in. A view with no window location, or one whose tree does not reach
 * the target's, gives `[false, (0, 0)]` as GTK does for widgets without a common ancestor.
 */
function computePointOf(source: object, target: object, point: Point): [boolean, Point] {
    const from = source as TreeNode;
    const to = target as TreeNode;
    if (topOf(from) !== topOf(to)) return [false, new Point()];
    const here = from.getLocationInWindow?.();
    const there = to.getLocationInWindow?.();
    if (!here || !there) return [false, new Point()];
    return [true, new Point({ x: point.x + (here.x - there.x), y: point.y + (here.y - there.y) })];
}

function siblingOf(widget: object, offset: 1 | -1): TreeNode | null {
    const parent = parentOf(widget);
    if (parent === null) return null;
    const siblings = childrenOf(parent);
    return siblings[siblings.indexOf(widget as TreeNode) + offset] ?? null;
}

/** A `Gtk.Align` nick from a nick or a constant, or throw — never NativeScript's own words. */
function alignNick(value: unknown, property: 'halign' | 'valign'): string {
    if (typeof value === 'string' && Object.hasOwn(GTK_ALIGN, value)) return value;
    const constant = gtkBuilderInteger(value);
    if (constant !== undefined) {
        const nick = Object.keys(GTK_ALIGN).find((name) => GTK_ALIGN[name] === constant);
        if (nick !== undefined) return nick;
    }
    throw new TypeError(
        `'${String(value)}' is not a Gtk.Align, so it cannot be '${property}'. The members are ` +
            `${Object.keys(GTK_ALIGN).join(', ')}; NativeScript's own alignment words go to ` +
            `${property === 'halign' ? 'horizontalAlignment' : 'verticalAlignment'}.`,
    );
}

/**
 * The `Gtk.Align` a NativeScript alignment reads back as.
 *
 * The inverse of `gtk-align.ts`'s table, plus NativeScript's PHYSICAL horizontal words,
 * which a caller may have written under the platform's own name: `left` is the start edge
 * in LTR and the end edge in RTL. Anything the layout pass does not know is `fill`, because
 * that pass sends it to its `default:` arm, which stretches.
 */
function readAlign(value: string, table: Readonly<Record<string, string>>, rtl: boolean | null): string {
    for (const [nick, mapped] of Object.entries(table)) if (mapped === value) return nick;
    if (rtl !== null && value === 'left') return rtl ? 'end' : 'start';
    if (rtl !== null && value === 'right') return rtl ? 'start' : 'end';
    return 'fill';
}

/** A margin as GTK takes it: an integer in `0 … G_MAXINT16`, or throw. */
function marginOf(value: unknown, property: string): number {
    const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof parsed === 'number' && Number.isInteger(parsed) && parsed >= 0 && parsed <= MAX_MARGIN) {
        return parsed;
    }
    // `g_object_set` refuses an out-of-range value with a warning and keeps the old one; a
    // silent keep is the drop this port refuses everywhere else, so it is an error here.
    throw new TypeError(`'${String(value)}' is not a margin: '${property}' takes an integer from 0 to ${MAX_MARGIN}.`);
}

/** `gtkwidget.c`'s size-request pspecs: `-1 … G_MAXINT`. */
const MAX_SIZE_REQUEST = 0x7fffffff;

/** A size request as GTK takes it: an integer from -1 (unset) up, or throw. */
function sizeRequestOf(value: unknown, property: string): number {
    const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    if (typeof parsed === 'number' && Number.isInteger(parsed) && parsed >= -1 && parsed <= MAX_SIZE_REQUEST) {
        return parsed;
    }
    throw new TypeError(
        `'${String(value)}' is not a size request: '${property}' takes an integer from -1 (unset) upward.`,
    );
}

/**
 * The size request a NativeScript minimum reads back as — `-1` when nothing is requested.
 *
 * `minWidth` answers `{ value: 0, unit: 'px' }` until written, a number or `'120'`/`'120px'`
 * once someone wrote one; a percentage or `auto` is no request GTK has a number for.
 */
function readSizeRequest(length: NsLength): number {
    const parsed = lengthValue(length);
    return parsed !== null && parsed > 0 ? Math.round(parsed) : -1;
}

/** Per-instance `name`s, held beside the view because `id` may belong to a `.blp`. */
const NAMES = new WeakMap<object, string>();
const TOOLTIPS = new WeakMap<object, string>();
const FOCUSABLE = new WeakMap<object, boolean>();
const FOCUS_ON_CLICK = new WeakMap<object, boolean>();
const STYLE_CLASSES = new WeakMap<object, readonly string[]>();

/** The per-instance expand flags, kept off the instance so the mixin adds no own property. */
/** `hSet` / `vSet` are `hexpand-set` / `vexpand-set`: whether the flag was ever written. */
interface ExpandFlags {
    h: boolean;
    v: boolean;
    hSet: boolean;
    vSet: boolean;
}

const EXPAND = new WeakMap<object, ExpandFlags>();

function expandOf(target: object): ExpandFlags {
    let flags = EXPAND.get(target);
    if (flags === undefined) {
        flags = { h: false, v: false, hSet: false, vSet: false };
        EXPAND.set(target, flags);
    }
    return flags;
}

/**
 * What a container answers for its children, `[horizontal, vertical]`: GTK's `compute_expand`. A
 * container that has none of these keeps its request to itself.
 */
export const CHILDREN_EXPAND: unique symbol = Symbol('gjsify:children-expand');

/** Emitted when {@link CHILDREN_EXPAND} answers something else than before. */
export const CHILDREN_EXPAND_CHANGED = 'childrenExpandChanged';

/**
 * `gtk_widget_compute_expand`: a flag that was written decides, also a `false`; otherwise the widget
 * expands when something in it does.
 */
export function computesExpand(target: object, axis: 'horizontal' | 'vertical'): boolean {
    const flags = EXPAND.get(target);
    const horizontal = axis === 'horizontal';
    if (flags && (horizontal ? flags.hSet : flags.vSet)) return horizontal ? flags.h : flags.v;
    const children = (target as { readonly [CHILDREN_EXPAND]?: readonly [boolean, boolean] })[CHILDREN_EXPAND];
    return children?.[horizontal ? 0 : 1] ?? false;
}

/** The six accessors the mixin adds. Named so a consumer can annotate with it. */
export interface GtkWidgetLayout {
    /** `GtkWidget:halign` — a `Gtk.Align` nick, read back from `horizontalAlignment`. */
    halign: string;
    /** `GtkWidget:valign` — a `Gtk.Align` nick, read back from `verticalAlignment`. */
    valign: string;
    /** `GtkWidget:hexpand` — held; see the file header for which parents grant it. */
    hexpand: boolean;
    /** `GtkWidget:vexpand` — held; see the file header for which parents grant it. */
    vexpand: boolean;
    /** `GtkWidget:margin-start` — the leading edge, resolved against the text direction. */
    marginStart: number;
    /** `GtkWidget:margin-end` — the trailing edge, resolved against the text direction. */
    marginEnd: number;
    /** `GtkWidget:visible` — `visibility`; `false` takes the widget out of layout. */
    visible: boolean;
    /** `GtkWidget:sensitive` — `isEnabled`. */
    sensitive: boolean;
    /** `GtkWidget:name` — the CSS `#name`, written through to `id` when the view has none. */
    name: string;
    /** `GtkWidget:tooltip-text` — the accessibility hint, plus a native long-press tooltip on Android. */
    tooltipText: string;
    /** `GtkWidget:tooltip-text` under its GObject spelling — the same value as `tooltipText`. */
    tooltip_text: string;
    /** `GtkWidget:width-request` — `minWidth`; `-1` is unset. */
    widthRequest: number;
    /** `GtkWidget:height-request` — `minHeight`; `-1` is unset. */
    heightRequest: number;
    width_request: number;
    height_request: number;
}

/**
 * Everything the mixin adds to an instance, spelled out so the emitted declaration names it.
 *
 * Left to inference, `tsc` re-inlines the anonymous mixin class into every subclass's `.d.ts`
 * and writes each setter as `set x(v): any`, which TS1095 rejects in a consumer that checks
 * library files. A `declare class`, not an interface: interface accessors count as properties,
 * and a subclass overriding one with an accessor is then TS2611.
 * The accessors keep their wider setter types (TS 5.1 unrelated accessor types).
 */
export declare abstract class GtkWidgetLayoutMembers {
    get cssType(): string | undefined;
    set cssType(value: string | undefined);
    get halign(): string;
    set halign(value: string | number);
    get valign(): string;
    set valign(value: string | number);
    get hexpand(): boolean;
    set hexpand(value: boolean | string);
    get vexpand(): boolean;
    set vexpand(value: boolean | string);
    get marginStart(): number;
    set marginStart(value: number | string);
    get marginEnd(): number;
    set marginEnd(value: number | string);
    get visible(): boolean;
    set visible(value: boolean | string);
    get sensitive(): boolean;
    set sensitive(value: boolean | string);
    get name(): string;
    set name(value: string | null);
    get tooltipText(): string;
    set tooltipText(value: string);
    get tooltip_text(): string;
    set tooltip_text(value: string);
    get widthRequest(): number;
    set widthRequest(value: number | string);
    get heightRequest(): number;
    set heightRequest(value: number | string);
    /** GJS spelling of `widthRequest`. */
    get width_request(): number;
    set width_request(value: number | string);
    /** GJS spelling of `heightRequest`. */
    get height_request(): number;
    set height_request(value: number | string);
    /** `gtk_widget_get_visible`: the `visible` property. */
    get_visible(): boolean;
    /** `gtk_widget_set_visible`: the `visible` property. */
    set_visible(visible: boolean): void;
    /** `gtk_widget_get_mapped`: loaded, and visible with every ancestor. */
    get_mapped(): boolean;
    /** `gtk_widget_get_tooltip_text`: the `tooltipText` property. */
    get_tooltip_text(): string;
    /** `gtk_widget_set_tooltip_text`: the `tooltipText` property. */
    set_tooltip_text(text: string): void;
    /** `gtk_widget_set_direction`: written to the CSS `direction` a view resolves its margins by; NONE clears it. */
    set_direction(direction: number): void;
    /** `gtk_widget_get_direction`: LTR until set. */
    get_direction(): number;
    get_first_child(): object | null;
    get_last_child(): object | null;
    get_next_sibling(): object | null;
    get_prev_sibling(): object | null;
    get_parent(): object | null;
    /** `gtk_widget_get_ancestor`: the nearest one of the type, the widget itself included, or `null`. */
    get_ancestor(type: GType): object | null;
    /** `gtk_widget_get_allocated_width`, the older name of {@link get_width}. */
    get_allocated_width(): number;
    /** `gtk_widget_get_allocated_height`, the older name of {@link get_height}. */
    get_allocated_height(): number;
    /** `gtk_widget_get_width`: the allocated width in DIPs; 0 until a layout pass ran. */
    get_width(): number;
    /** `gtk_widget_get_height`: the allocated height in DIPs; 0 until a layout pass ran. */
    get_height(): number;
    /** `gtk_widget_compute_point`: `[false, (0, 0)]` when the two views share no tree. */
    compute_point(target: object, point: Point): [boolean, Point];
    /** `gtk_widget_compute_bounds`: this widget's box in the coordinates of `target`; `[false, empty]` as above. */
    compute_bounds(target: object): [boolean, Rect];
    /**
     * `gtk_widget_measure`: `[minimum, natural, -1, -1]` along `orientation`, for `forSize` across it (`-1` is any).
     * The minimum is the size request: the platform knows how large a view wants to be, not how small it can get.
     */
    measure(orientation: number, forSize: number): [number, number, number, number];
    /** `gtk_widget_insert_action_group`: `null` removes the group of `prefix`. */
    insert_action_group(prefix: string, group: ActionGroupLike | null): void;
    get focusable(): boolean;
    set focusable(value: boolean | string);
    /** `GtkWidget:can-target`: `false` lets a tap through this widget and everything in it. */
    get canTarget(): boolean;
    set canTarget(value: boolean | string);
    get_can_target(): boolean;
    set_can_target(canTarget: boolean): void;
    get focusOnClick(): boolean;
    set focusOnClick(value: boolean | string);
    get_focus_on_click(): boolean;
    set_focus_on_click(focusOnClick: boolean): void;
    /** `gtk_widget_grab_focus`: asks the platform to move focus here; answers whether it now holds it. */
    grab_focus(): boolean;
    /** `Gtk.Widget:has-focus`: whether this very widget holds the input focus. A property in GJS too, where it hides the method. */
    get hasFocus(): boolean;
    get has_focus(): boolean;
    /** `GtkWidget:css-classes` under the port's name (`style-classes.ts`), for a widget with no list of its own. */
    get styleClasses(): string[];
    set styleClasses(value: AdwStyleClassesInput);
    /** `gtk_widget_add_css_class`. */
    add_css_class(name: string): void;
    /** `gtk_widget_remove_css_class`. */
    remove_css_class(name: string): void;
    /** `gtk_widget_has_css_class`. */
    has_css_class(name: string): boolean;
    /** `gtk_widget_get_css_classes`. */
    get_css_classes(): string[];
    /** `gtk_widget_set_css_classes`. */
    set_css_classes(names: readonly string[]): void;
    /** `gtk_widget_get_root`: the window the widget is in, or `null`. */
    get_root(): object | null;
    /** `gtk_widget_unparent`: leaves the parent; nothing happens without one. */
    unparent(): void;
    /** `gtk_widget_set_size_request`: both minimum sizes at once, `-1` for unset. */
    set_size_request(width: number, height: number): void;
    /** `gtk_widget_get_size_request`: `[width, height]`. */
    get_size_request(): [number, number];
    /** `gtk_widget_add_controller`. */
    add_controller(controller: EventControllerKey | WidgetEventController): void;
    /** `gtk_widget_remove_controller`. */
    remove_controller(controller: EventControllerKey | WidgetEventController): void;
    /** `gtk_widget_get_display`: a port is always on its one display. */
    get_display(): ReturnType<typeof DISPLAY.get_display>;
    /** `gtk_widget_get_clipboard`. */
    get_clipboard(): ReturnType<typeof DISPLAY.get_clipboard>;
    /** `g_object_bind_property`: `flags` are `GObject.BindingFlags`. */
    bind_property(source_property: string, target: object, target_property: string, flags: number): Binding;
    /** `gtk_accessible_update_property`: label, description, help text and value text reach the screen reader. */
    update_property(properties: readonly number[], values: readonly unknown[]): void;
    /** `gtk_widget_activate_action`: looks `group.name` up from here outwards; false when nothing answers. */
    activate_action(name: string, parameter?: unknown): boolean;
}

/**
 * `g_type_is_a` for a view: whether its class, or one it extends, has the token `type`. The TOKENS are
 * compared, not their names: over real GObject a `$gtype` is node-gi's handle, which has no `name`.
 */
function isOfType(view: object, type: GType): boolean {
    for (let at: unknown = view.constructor; typeof at === 'function'; at = Object.getPrototypeOf(at)) {
        if ((at as { readonly $gtype?: GType }).$gtype === type) return true;
    }
    return false;
}

/**
 * Give a `@nativescript/core` base GTK's widget layout properties.
 *
 * Applied by `withSignals` and nowhere else, so it reaches exactly the classes that meet the
 * platform — the rule arm 6 of `check-nativescript-xml-doors.mjs` already holds for that
 * mixin — and a subclass of a port class inherits it like any other accessor.
 */
export function withGtkWidgetLayout<TBase extends ObservableConstructor>(
    Base: TBase,
    // oxlint-disable-next-line typescript/no-explicit-any -- TS2545 admits no other spelling for a mixin base
): (abstract new (...args: any[]) => GtkWidgetLayoutMembers) & { readonly $gtype: GType } & TBase {
    abstract class WithGtkWidgetLayout extends Base implements GtkWidgetLayout {
        /** The type token of the class; a class registered with an engine brings its own. */
        static get $gtype(): GType {
            return gtypeOf(this);
        }

        /**
         * The type selector this widget answers to: its GTK css-name (`button`, `revealer`), so a
         * stylesheet written for GTK matches. A class outside the table keeps what the base says.
         */
        get cssType(): string | undefined {
            return cssTypeOf(this.constructor) ?? (Reflect.get(Base.prototype, 'cssType', this) as string | undefined);
        }

        set cssType(_value: string | undefined) {}

        get halign(): string {
            const view = viewOf(this);
            if (view === null) return 'fill';
            return readAlign(view.horizontalAlignment, NS_HORIZONTAL_ALIGNMENT, view.style?.direction === 'rtl');
        }

        set halign(value: string | number) {
            const view = laidOut(this, 'halign');
            view.horizontalAlignment = nsAlignment(alignNick(value, 'halign'), 'horizontal') as string;
        }

        get valign(): string {
            const view = viewOf(this);
            return view === null ? 'fill' : readAlign(view.verticalAlignment, NS_VERTICAL_ALIGNMENT, null);
        }

        set valign(value: string | number) {
            const view = laidOut(this, 'valign');
            view.verticalAlignment = nsAlignment(alignNick(value, 'valign'), 'vertical') as string;
        }

        get hexpand(): boolean {
            return EXPAND.get(this)?.h ?? false;
        }

        set hexpand(value: boolean | string) {
            laidOut(this, 'hexpand');
            const flags = expandOf(this);
            const next = xmlBoolean(value, flags.h);
            const known = flags.hSet;
            flags.hSet = true;
            if (next === flags.h && known) return;
            flags.h = next;
            this.notify({ eventName: NOTIFY_HEXPAND, object: this });
        }

        get vexpand(): boolean {
            return EXPAND.get(this)?.v ?? false;
        }

        set vexpand(value: boolean | string) {
            laidOut(this, 'vexpand');
            const flags = expandOf(this);
            const next = xmlBoolean(value, flags.v);
            const known = flags.vSet;
            flags.vSet = true;
            if (next === flags.v && known) return;
            flags.v = next;
            this.notify({ eventName: NOTIFY_VEXPAND, object: this });
        }

        get marginStart(): number {
            const view = viewOf(this);
            if (view === null) return 0;
            return lengthValue(view.style?.direction === 'rtl' ? view.marginRight : view.marginLeft) ?? 0;
        }

        set marginStart(value: number | string) {
            const view = laidOut(this, 'marginStart');
            const margin = marginOf(value, 'marginStart');
            if (view.style?.direction === 'rtl') view.marginRight = margin;
            else view.marginLeft = margin;
        }

        get marginEnd(): number {
            const view = viewOf(this);
            if (view === null) return 0;
            return lengthValue(view.style?.direction === 'rtl' ? view.marginLeft : view.marginRight) ?? 0;
        }

        set marginEnd(value: number | string) {
            const view = laidOut(this, 'marginEnd');
            const margin = marginOf(value, 'marginEnd');
            if (view.style?.direction === 'rtl') view.marginLeft = margin;
            else view.marginRight = margin;
        }

        get visible(): boolean {
            const view = viewOf(this);
            return view === null ? true : view.visibility === 'visible';
        }

        set visible(value: boolean | string) {
            const view = laidOut(this, 'visible');
            const before = this.visible;
            view.visibility = xmlBoolean(value, before) ? 'visible' : 'collapse';
            if (this.visible !== before) this.notify({ eventName: NOTIFY_VISIBLE, object: this });
        }

        get sensitive(): boolean {
            const view = viewOf(this);
            return view === null ? true : view.isEnabled !== false;
        }

        set sensitive(value: boolean | string) {
            const view = laidOut(this, 'sensitive');
            const before = this.sensitive;
            view.isEnabled = xmlBoolean(value, before);
            if (this.sensitive !== before) this.notify({ eventName: NOTIFY_SENSITIVE, object: this });
        }

        get name(): string {
            return NAMES.get(this) ?? gtypeNameOfInstance(this);
        }

        set name(value: string | null) {
            const view = laidOut(this, 'name');
            installProvidedNameSelector();
            const previous = NAMES.get(this);
            const next = value ?? '';
            if (next === '') NAMES.delete(this);
            else NAMES.set(this, next);
            // `id` follows the name only while it IS the name (or nothing): an id someone else
            // wrote is a different fact and stays.
            if (view.id === undefined || view.id === previous) view.id = next === '' ? undefined : next;
        }

        /** `gtk_widget_get_visible`. */
        get_visible(): boolean {
            return this.visible;
        }

        /** `gtk_widget_set_visible`. */
        set_visible(visible: boolean): void {
            this.visible = visible;
        }

        /** `gtk_widget_get_mapped` (`widget-mapping.ts`). */
        get_mapped(): boolean {
            return isMapped(this);
        }

        /** `gtk_widget_set_direction`: written to the CSS `direction` a view resolves its margins by; NONE clears it. */
        set_direction(direction: number): void {
            if (!DIRECTIONS.includes(direction)) {
                throw new TypeError(`${direction} is not a valid value for enum argument dir`);
            }
            const style = (this as unknown as TreeNode).style;
            if (style === undefined) return;
            style.direction = direction === 0 ? '' : direction === 2 ? 'rtl' : 'ltr';
        }

        /** `gtk_widget_get_direction`: LTR until set. */
        get_direction(): number {
            const direction = (this as unknown as TreeNode).style?.direction;
            return direction === 'rtl' ? 2 : 1;
        }

        get_first_child(): object | null {
            return childrenOf(this)[0] ?? null;
        }

        get_last_child(): object | null {
            return childrenOf(this).at(-1) ?? null;
        }

        get_next_sibling(): object | null {
            return siblingOf(this, 1);
        }

        get_prev_sibling(): object | null {
            return siblingOf(this, -1);
        }

        get_parent(): object | null {
            return parentOf(this);
        }

        get_allocated_width(): number {
            return this.get_width();
        }

        get_allocated_height(): number {
            return this.get_height();
        }

        get_width(): number {
            return Math.round((this as unknown as TreeNode).getActualSize?.().width ?? 0);
        }

        get_height(): number {
            return Math.round((this as unknown as TreeNode).getActualSize?.().height ?? 0);
        }

        compute_point(target: object, point: Point): [boolean, Point] {
            return computePointOf(this, target, point);
        }

        compute_bounds(target: object): [boolean, Rect] {
            const [ok, origin] = computePointOf(this, target, new Point());
            const size = (this as unknown as TreeNode).getActualSize?.();
            if (!ok || !size) return [false, new Rect()];
            return [true, new Rect().init(origin.x, origin.y, size.width, size.height)];
        }

        measure(orientation: number, forSize: number): [number, number, number, number] {
            const view = laidOut(this, 'measure');
            const horizontal = orientation === 0;
            const natural = naturalSizeOf(view as unknown as Parameters<typeof naturalSizeOf>[0], {
                width: horizontal ? -1 : forSize,
                height: horizontal ? forSize : -1,
            });
            const wanted = Math.ceil(horizontal ? natural.width : natural.height);
            const request = lengthValue(horizontal ? view.minWidth : view.minHeight) ?? 0;
            return [request, Math.max(request, wanted), -1, -1];
        }

        /** `gtk_widget_insert_action_group`: `null` removes the group of `prefix`. */
        insert_action_group(prefix: string, group: ActionGroupLike | null): void {
            insertActionGroup(this as unknown as Parameters<typeof insertActionGroup>[0], prefix, group);
        }

        get focusable(): boolean {
            return FOCUSABLE.get(this) ?? false;
        }

        set focusable(value: boolean | string) {
            const view = laidOut(this, 'focusable');
            const next = xmlBoolean(value, FOCUSABLE.get(this) ?? false);
            FOCUSABLE.set(this, next);
            (
                view as unknown as { nativeViewProtected?: { setFocusable?(on: boolean): void } }
            ).nativeViewProtected?.setFocusable?.(next);
        }

        /**
         * A layout has to pass its own touches on too: `isUserInteractionEnabled` alone leaves its
         * children tappable on Android, where GTK picks neither the widget nor anything below it.
         */
        get canTarget(): boolean {
            return viewOf(this)?.isUserInteractionEnabled !== false;
        }

        set canTarget(value: boolean | string) {
            const view = laidOut(this, 'canTarget');
            const next = xmlBoolean(value, this.canTarget);
            view.isUserInteractionEnabled = next;
            if ('isPassThroughParentEnabled' in view) view.isPassThroughParentEnabled = !next;
        }

        get_can_target(): boolean {
            return this.canTarget;
        }

        set_can_target(canTarget: boolean): void {
            this.canTarget = canTarget;
        }

        /**
         * `GtkWidget:focus-on-click`, held. A tap in Android's touch mode moves focus to no
         * button — the platform's own way, since `focusableInTouchMode` would spend the first
         * tap on focus and not on the click — so `false` is what a tap does here either way.
         */
        get focusOnClick(): boolean {
            return FOCUS_ON_CLICK.get(this) ?? true;
        }

        set focusOnClick(value: boolean | string) {
            FOCUS_ON_CLICK.set(this, xmlBoolean(value, FOCUS_ON_CLICK.get(this) ?? true));
        }

        get_focus_on_click(): boolean {
            return this.focusOnClick;
        }

        set_focus_on_click(focusOnClick: boolean): void {
            this.focusOnClick = focusOnClick;
        }

        grab_focus(): boolean {
            const view = laidOut(this, 'grab_focus') as unknown as Parameters<typeof focusView>[0];
            focusView(view);
            return isViewFocused(view);
        }

        get tooltipText(): string {
            return TOOLTIPS.get(this) ?? '';
        }

        set tooltipText(value: string) {
            const view = laidOut(this, 'tooltipText');
            const next = value ?? '';
            // The tooltip is the description only until a `.blp`'s `accessibility { description }`
            // writes its own, as GTK's tooltip is the fallback for an unset description.
            if ((view.accessibilityHint ?? '') === (TOOLTIPS.get(this) ?? '')) view.accessibilityHint = next;
            TOOLTIPS.set(this, next);
            applyNativeTooltip(this, next);
        }

        get tooltip_text(): string {
            return this.tooltipText;
        }

        set tooltip_text(value: string) {
            this.tooltipText = value;
        }

        /** `gtk_widget_get_tooltip_text`. */
        get_tooltip_text(): string {
            return this.tooltipText;
        }

        /** `gtk_widget_set_tooltip_text`. */
        set_tooltip_text(text: string): void {
            this.tooltipText = text;
        }

        get has_focus(): boolean {
            return this.hasFocus;
        }

        get hasFocus(): boolean {
            return viewOf(this) !== null && isViewFocused(this as unknown as Parameters<typeof isViewFocused>[0]);
        }

        // THE STYLE CLASSES OF A WIDGET THAT KEEPS NO LIST ITSELF. Every GtkWidget has `css-classes`;
        // the classes with a `styleClasses` of their own override all six members together. The
        // rest wear theirs beside the class they gave themselves, so only what a caller added
        // is ever taken away again.
        get styleClasses(): string[] {
            return [...(STYLE_CLASSES.get(this) ?? [])];
        }

        set styleClasses(value: AdwStyleClassesInput) {
            this._wear(normalizeStyleClasses(value));
        }

        /** `gtk_widget_add_css_class`. */
        add_css_class(name: string): void {
            this._wear(withCssClass(this.styleClasses, name));
        }

        /** `gtk_widget_remove_css_class`. */
        remove_css_class(name: string): void {
            this._wear(withoutCssClass(this.styleClasses, name));
        }

        /** `gtk_widget_has_css_class`. */
        has_css_class(name: string): boolean {
            return this.styleClasses.includes((name ?? '').trim());
        }

        /** `gtk_widget_get_css_classes`. */
        get_css_classes(): string[] {
            return this.styleClasses;
        }

        /** `gtk_widget_set_css_classes`. */
        set_css_classes(names: readonly string[]): void {
            this._wear(normalizeStyleClasses([...names].join(' ')));
        }

        private _wear(classes: readonly string[]): void {
            const view = laidOut(this, 'cssClasses');
            view.className = replaceClasses(view.className, STYLE_CLASSES.get(this) ?? [], classes);
            STYLE_CLASSES.set(this, classes);
        }

        /** `gtk_widget_get_ancestor`: the nearest one of `type`, the widget itself included. */
        get_ancestor(type: GType): object | null {
            for (let at = this as unknown as object | null; at !== null; at = parentOf(at)) {
                if (isOfType(at, type)) return at;
            }
            return null;
        }

        /** `gtk_widget_get_root`: the window the widget is in, or `null`. */
        get_root(): object | null {
            for (let at: TreeNode | null = this as unknown as TreeNode; at !== null; at = at.parent ?? null) {
                if (gtypeNames(at).includes('GtkWindow')) return at;
            }
            return null;
        }

        /** `gtk_widget_unparent`. */
        unparent(): void {
            const parent = (this as unknown as TreeNode).parent;
            parent?.removeChild?.(this as unknown as TreeNode);
        }

        /** `gtk_widget_set_size_request`. */
        set_size_request(width: number, height: number): void {
            this.widthRequest = width;
            this.heightRequest = height;
        }

        /** `gtk_widget_get_size_request`. */
        get_size_request(): [number, number] {
            return [this.widthRequest, this.heightRequest];
        }

        add_controller(controller: EventControllerKey | WidgetEventController): void {
            controllerMembers().add_controller.call(this, controller);
        }

        remove_controller(controller: EventControllerKey | WidgetEventController): void {
            controllerMembers().remove_controller.call(this, controller);
        }

        get_display(): ReturnType<typeof DISPLAY.get_display> {
            return DISPLAY.get_display();
        }

        get_clipboard(): ReturnType<typeof DISPLAY.get_clipboard> {
            return DISPLAY.get_clipboard();
        }

        bind_property(source: string, target: object, targetProperty: string, flags: number): Binding {
            const ends = [this, target] as unknown as [GObjectInstance, GObjectInstance];
            return bindProperties(ends[0], source, ends[1], targetProperty, bindingFlagsOf(flags));
        }

        update_property(properties: readonly number[], values: readonly unknown[]): void {
            const view = laidOut(this, 'update_property') as unknown as Record<string, unknown>;
            properties.forEach((property, index) => {
                const member = ACCESSIBLE_MEMBERS[GTK_ACCESSIBLE_PROPERTIES[property] ?? ''];
                if (member !== undefined) view[member] = String(values[index]);
            });
        }

        /** `gtk_widget_activate_action`. */
        activate_action(name: string, parameter: unknown = null): boolean {
            return activateWidgetAction(this as unknown as Parameters<typeof activateWidgetAction>[0], name, parameter);
        }

        get widthRequest(): number {
            const view = viewOf(this);
            return view === null ? -1 : readSizeRequest(view.minWidth);
        }

        set widthRequest(value: number | string) {
            const view = laidOut(this, 'widthRequest');
            view.minWidth = Math.max(0, sizeRequestOf(value, 'widthRequest'));
        }

        get heightRequest(): number {
            const view = viewOf(this);
            return view === null ? -1 : readSizeRequest(view.minHeight);
        }

        set heightRequest(value: number | string) {
            const view = laidOut(this, 'heightRequest');
            view.minHeight = Math.max(0, sizeRequestOf(value, 'heightRequest'));
        }

        // GJS spells these `width_request` / `height_request`; without the twins a script
        // written for GJS assigns a plain property that nothing reads (MEASURED on a Galaxy
        // S9: Learn6502's `SourceView.height = 150` did nothing).
        get width_request(): number {
            return this.widthRequest;
        }

        set width_request(value: number | string) {
            this.widthRequest = value;
        }

        get height_request(): number {
            return this.heightRequest;
        }

        set height_request(value: number | string) {
            this.heightRequest = value;
        }
    }
    return WithGtkWidgetLayout as unknown as ReturnType<typeof withGtkWidgetLayout<TBase>>;
}
