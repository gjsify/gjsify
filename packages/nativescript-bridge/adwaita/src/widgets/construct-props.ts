// The THIRD door into a widget of this package — an optional construct-props bag,
// beside the XML attribute and the XML child (`scripts/nativescript-xml-doors.mjs`).
//
// WHY IT EXISTS. On GJS a widget is built in one shot,
// `new Adw.Avatar({ size: 96, text: 'Ada Lovelace' })`, and the website's gallery had to
// print a second, longer NativeScript spelling beside every such block: `new Adw.Avatar()`
// and then one assignment per property. ADR 0034 § 4 closes the constructor half of that
// difference. It is an OPTIONAL parameter and nothing else: NativeScript's XML builder
// calls `new instanceType()` with no arguments at all
// (`ui/builder/component-builder/index.ts:96`, measured against @nativescript/core
// 9.0.21-next.15), so the XML door neither gains nor loses anything here.
//
// WHY IT IS A FUNCTION AND NOT A BASE CLASS. The 46 widget classes extend EIGHT different
// `@nativescript/core` bases — GridLayout (21), StackLayout (7), ScrollView (2),
// FlexboxLayout, Button, Image and Observable — so there is no single class to insert one
// into, and a mixin would have to re-declare each base's type surface. A base is also
// hostile territory: `ViewBase`'s own constructor ASSIGNS `this.cssClasses = new Set()`
// (`ui/core/view-base/index.ts:559-568`), so a subclass that shadows one of its members
// kills the widget inside its own constructor. The rule this file follows instead is that
// each class applies its OWN bag as the last statement of its OWN constructor and never
// forwards one to `super()` — a subclass of a subclass (`AdwPasswordEntryRow` over
// `AdwEntryRow` over `AdwActionRow`) would otherwise apply the same bag two or three times,
// once before its own children exist.
//
// WHY AN UNKNOWN KEY THROWS. `instance[key] = value` on a plain class with a key nothing
// declares adds a DEAD own-property and returns, at exit 0 — measured: applying
// `{ size: 96, text: 'Ada Lovelace', showInitals: true }` to a widget-shaped class leaves
// `Object.keys()` equal to `['showInitals']`, the typo silently the only thing that stuck.
// That is the same silent drop one door over that `xml-values.ts` exists for, and a bag
// that reproduced it would be a new surface for it rather than a convenience.

import type { AdwAdjustmentInput } from '@gjsify/adwaita-core';

import { GTK_ALIGN, gtkAlignRefusal, NS_HORIZONTAL_ALIGNMENT, NS_VERTICAL_ALIGNMENT } from './gtk-align.js';
import { iconSizeNickOf } from './gtk-icon-size.js';
import { gtkBuilderInteger } from './xml-values.js';
import { camelProperty, gtkPropertyDoor, type ShadowedName, writeGtkProperty } from './shadowed-properties.js';

/**
 * The keys a widget's construct-props bag accepts, derived from the widget itself.
 *
 * Methods are dropped; everything else a caller could assign stays, its type read off the
 * GETTER (so `size?: number` even though `set size(value: number | string)` also takes the
 * string XML hands over — the bag is the TypeScript door, the attribute is the string one),
 * except for the two keys {@link ValueProps} widens, where the setter takes a portable VALUE
 * the getter does not hand back.
 *
 * A read-only accessor survives this type and is refused at RUNTIME instead. The
 * `readonly`-detecting mapped type that would have caught `parent` at compile time was
 * measured to drop `size` as well — a getter/setter pair with different types does not
 * compare equal under it — and a type that silently loses real properties is worse than
 * one that admits two impossible ones and says so when they arrive.
 *
 * A name a NativeScript base owns (`shadowed-properties.ts`) is dropped whatever `T` inherits
 * under it — read off `T`, `direction` would be NativeScript's layout direction — and comes
 * back only through `Shadowed`, typed as the class's own `set_<p>` takes it:
 * `ConstructProps<AdwSplitButton, { direction: number }>`. The applier routes it to that verb.
 */
export type ConstructProps<T, Shadowed extends object = object> = Partial<
    WithSnakeCase<
        {
            [K in keyof T as T[K] extends (...args: never[]) => unknown
                ? never
                : K extends ShadowedName | keyof Shadowed
                  ? never
                  : K]: K extends EnumProp
                ? T[K] | number
                : K extends ValueProp
                  ? T[K] | ValueProps[K & ValueProp]
                  : K extends StyleClassesProp
                    ? T[K] | string
                    : T[K];
        } & Shadowed &
            CssClassesProp
    >
>;

/**
 * `GtkWidget:css-classes`, which every widget takes. NativeScript owns the member of that name, so it
 * is no key of `T` and comes back here.
 */
export interface CssClassesProp {
    cssClasses: readonly string[] | string;
}

/** `closeResponse` → `close_response`, the spelling {@link camelProperty} undoes. */
export type SnakeCase<S extends string> = S extends `${infer Head}${infer Rest}`
    ? `${Head extends Lowercase<Head> ? Head : `_${Lowercase<Head>}`}${SnakeCase<Rest>}`
    : S;

/**
 * Every key of `Props` again under its snake_case twin, with the same value type — what a
 * `@girs` `ConstructorProps` declares, and what {@link applyConstructProps} takes at runtime.
 */
export type WithSnakeCase<Props> = Props & { [K in keyof Props as K extends string ? SnakeCase<K> : K]: Props[K] };

/**
 * The two properties whose SETTER takes a value the getter does not hand back, and what each
 * one accepts BEYOND its getter's type.
 *
 * THE GETTER TYPE IS NOT THE WHOLE DOOR HERE, and the difference is not an XML artifact like
 * `size`'s `| string`. `set adjustment` takes a PARTIAL and hands back a whole one, which is
 * what makes `adjustment: { upper: 20 }` move one bound. Read off the getter alone, the bag
 * refused `new Adw.SpinRow({ adjustment: { lower: 0, upper: 100 } })` — a spelling the website
 * gallery has published on every such block — with `TS2322` while the runtime took it:
 * `applyConstructProps` assigns through the setter, so nothing could fail.
 *
 * `model` IS NARROWER THAN IT WAS, and the narrowing is the point. It used to widen to
 * `AdwListModelInput`, arrays included, which was right while a `Gtk.StringList` WAS an array;
 * since ADR 0122 § 4 `model` is an object property over `Gio.ListModel`, so
 * `new Adw.ComboRow({ model: ['Blue', 'Teal'] })` is a `TypeError` at runtime and has to be one
 * at compile time too — a bag that still admitted it would only move the failure to the first
 * person who ran it. What is left to widen is the STRING: `model='[…]'` is the XML attribute's
 * JSON door, which a `Gio.ListModel` has no attribute spelling for, and the getter hands back a
 * model rather than the string it parsed.
 *
 * TWO KEY NAMES AND FOUR ACCESSORS: `model` on `AdwComboRow` and `GtkDropDown`, `adjustment`
 * on `AdwSpinRow` and `AdwSliderRow`, each pair declaring the same input type as the other.
 * Keyed by NAME like {@link ALIGNMENT_AXES}, because a widget that grows one of these
 * properties grows it with that meaning or the vocabulary gate refuses the name.
 *
 * It is held by `gtk-value-doors.spec.ts`, which writes every accepted spelling — a
 * `Gtk.StringList`, an object literal and a `Gtk.Adjustment` — through this door and asserts
 * the array as the refusal it became, and is type-checked with the rest of the package, so
 * narrowing this table further stops that file compiling.
 */
export interface ValueProps {
    model: string;
    adjustment: AdwAdjustmentInput;
}

/**
 * `styleClasses` is the one key whose getter hands back a LIST (`string[]`, GTK's `css-classes`)
 * while the setter takes the STRING the XML attribute carries (`AdwStyleClassesInput`). Read off
 * the getter alone the bag admitted only the array, so `new Gtk.ListBox({ styleClasses: 'boxed-list' })`
 * — the spelling the setter was written for — was `TS2322` while an array compiled and then threw
 * `e.split is not a function` at runtime. The bag therefore admits BOTH and {@link applyConstructProps}
 * joins the array into the string the setter reads; the setter itself stays string-only, because
 * widening it would drag an array into the ATTRIBUTE door, which has no coercer for one.
 */
export type StyleClassesProp = 'styleClasses';

/** The keys {@link ValueProps} declares — {@link ConstructProps} widens exactly these. */
export type ValueProp = keyof ValueProps;

/**
 * Every key this bag reads as a GIR ENUM, so `| number` is admitted for exactly those and
 * nowhere else. ADR 0034 § 4's second spelling: a nick is what an XML attribute can carry,
 * and the constant is what a snippet ported off GJS carries.
 */
export type EnumProp = AlignmentProp | GtkAlignProp | IconSizeProp;

/**
 * `GtkWidget:halign` / `valign` under GTK's own names (`widget-layout.ts`). Their setters read a
 * nick or a constant themselves, so unlike {@link AlignmentProp} the bag translates nothing
 * for them — the widening is the type half alone.
 */
export type GtkAlignProp = 'halign' | 'valign';

/**
 * The NativeScript properties whose value this package reads as a `Gtk.Align`.
 *
 * `horizontalAlignment` and `verticalAlignment` are NativeScript's own — declared by
 * `View`, never re-declared by a widget here — so this is a WIDENING of what they accept
 * and not a second vocabulary: every NativeScript spelling passes through untouched, and
 * only the GTK-side ones are translated.
 *
 * WHERE THIS DOOR AND THE ATTRIBUTE DOOR DISAGREE, exactly. NativeScript's `verticalAlignment`
 * is `'top' | 'middle' | 'bottom' | 'stretch'`, and its layout pass sends anything else to the
 * `default:` arm, which is `stretch`
 * (`ui/core/view/view-helper/view-helper-common.ts`, both platforms). So the three GTK
 * spellings this table TRANSLATES on that axis — `center`, `start`, `end` — reach the widget
 * as `middle`/`top`/`bottom` through the bag and as themselves through
 * `<adw:Avatar verticalAlignment="center">`, where they silently stretch. The horizontal axis
 * has no such gap: `start`, `end` and `center` are NativeScript's own words, and `fill` maps
 * to `stretch`, which is also what the `default:` arm does with it. Nothing here closes the
 * vertical three — the attribute door has no coercer to hang this on and a per-widget
 * `set verticalAlignment` would shadow `View`'s, which is the hazard arm 2 of
 * `check-nativescript-xml-doors.mjs` exists for — so it stays a declared divergence on
 * NativeScript's OWN name. The door that agrees everywhere is GTK's: `valign="center"` and
 * `halign` are accessors on every widget (`widget-layout.ts`), so the attribute, the bag and a
 * projected `.blp` all translate the same way through them.
 */
const ALIGNMENT_AXES = {
    horizontalAlignment: 'horizontal',
    verticalAlignment: 'vertical',
} as const satisfies Readonly<Record<string, 'horizontal' | 'vertical'>>;

/**
 * The keys the bag reads as a `Gtk.Align` — the runtime table's OWN key set, so the type
 * cannot admit one the applier does not translate or refuse one it does.
 *
 * {@link ConstructProps} widens exactly these to `| number`. Without it the constant spelling
 * was reachable at runtime and refused by the compiler: `new AdwAvatar({ horizontalAlignment:
 * Gtk.Align.CENTER })` was `TS2322: Type 'number' is not assignable to type 'string'`, which
 * is the one caller the second spelling exists for.
 */
export type AlignmentProp = keyof typeof ALIGNMENT_AXES;

/**
 * The keys the bag reads as a `Gtk.IconSize` — the port's OWN property, unlike the two
 * alignment axes, which are NativeScript's.
 *
 * A table of one, and it is a table for the same reason `ALIGNMENT_AXES` is: the runtime key
 * set and the type widening are derived from ONE declaration, so the type cannot admit a key
 * the applier does not coerce, nor refuse one it does. `GtkImage` and `AdwImageButton` both
 * spell it `iconSize` (#1584), and no other widget on this surface has a key of that name.
 */
const ICON_SIZE_PROPS = { iconSize: true } as const satisfies Readonly<Record<string, true>>;

/** The keys {@link ICON_SIZE_PROPS} declares — {@link ConstructProps} widens exactly these. */
export type IconSizeProp = keyof typeof ICON_SIZE_PROPS;

/** How an assignment to `key` would land, or `null` when it would land nowhere. */
function settableDoor(target: object, key: string): 'accessor' | 'data' | null {
    for (let owner: object | null = target; owner !== null; owner = Object.getPrototypeOf(owner)) {
        const descriptor = Object.getOwnPropertyDescriptor(owner, key);
        if (descriptor === undefined) continue;
        if (descriptor.set !== undefined) return 'accessor';
        // A getter with no setter: the descriptor carries `set: undefined`, so the
        // assignment throws in strict mode — which every NativeScript bundle is — and is a
        // silent no-op anywhere else. Neither is a property this bag can carry.
        if (descriptor.get !== undefined) return null;
        return descriptor.writable === true ? 'data' : null;
    }
    return null;
}

/**
 * A `Gtk.Align` value — the nick, or the constant a GJS caller's `Gtk.Align.CENTER` is —
 * as the NativeScript alignment for `axis`. Any other value is NativeScript's own and is
 * returned unchanged.
 *
 * The number spelling is resolved through {@link GTK_ALIGN} rather than assumed, because
 * the constants are NOT the positions in the nick list: `GTK_ALIGN_BASELINE` was
 * deprecated in GTK 4.12 and made an ALIAS of `GTK_ALIGN_BASELINE_FILL`, so both are 4 and
 * `GTK_ALIGN_BASELINE_CENTER` is 5 where its position says 6.
 */
export function nsAlignment(value: unknown, axis: 'horizontal' | 'vertical'): unknown {
    const table = axis === 'horizontal' ? NS_HORIZONTAL_ALIGNMENT : NS_VERTICAL_ALIGNMENT;
    let nick: string | null = null;
    const constant =
        typeof value === 'number' ? value : typeof value === 'string' ? gtkBuilderInteger(value) : undefined;
    if (constant !== undefined) {
        nick = Object.keys(GTK_ALIGN).find((name) => GTK_ALIGN[name] === constant) ?? null;
        if (nick === null) {
            throw new TypeError(
                `${constant} is not a Gtk.Align constant. The seven members are ` +
                    `${Object.keys(GTK_ALIGN).join(', ')}, holding the values ` +
                    `${[...new Set(Object.values(GTK_ALIGN))].join(', ')}.`,
            );
        }
    } else if (typeof value === 'string' && Object.hasOwn(GTK_ALIGN, value)) {
        nick = value;
    }
    if (nick === null) return value;
    const mapped = table[nick];
    if (mapped !== undefined) return mapped;
    throw new TypeError(
        `Gtk.Align '${nick}' has no ${axis} counterpart in NativeScript: ${gtkAlignRefusal(nick)} ` +
            `The ${axis} alignments that do are ${Object.keys(table).join(', ')}.`,
    );
}

/**
 * Apply a construct-props bag through the target's declared setters.
 *
 * Called as the LAST statement of a widget's own constructor, so the bag wins over whatever
 * that constructor set up — which is the point of a construct property.
 *
 * An `undefined` VALUE is skipped rather than assigned: every key of a `Partial` is
 * optional, so `{ title: maybeTitle }` is the ordinary spelling of "set it if I have one",
 * and assigning `undefined` there would clear a default the constructor had just chosen. An
 * unknown KEY still throws — the key is what the caller got wrong.
 *
 * The parameter is a bare record rather than `ConstructProps<T>` because inside a
 * constructor `this` has the POLYMORPHIC this-type: a generic `<T extends object>(target: T,
 * props?: ConstructProps<T>)` infers `T` as `this`, and `ConstructProps<AdwAvatar>` is not
 * assignable to `ConstructProps<this>` — 46 of 46 call sites failed to compile that way. The
 * typed door is the widget's own constructor signature; this is what it hands over.
 */
export function applyConstructProps(target: object, props?: Readonly<Record<string, unknown>>): void {
    if (props === undefined || props === null) return;
    // GJS takes a property in either spelling (`close_response`, `closeResponse`); the members are camel case.
    for (const [spelled, value] of Object.entries(props)) {
        const key = camelProperty(spelled);
        const shadowed = gtkPropertyDoor(target, key);
        if (shadowed.kind === 'refused') throw new TypeError(`${target.constructor.name}: ${shadowed.why}`);
        if (shadowed.kind === 'verbs') {
            if (value !== undefined) writeGtkProperty(target, key, value);
            continue;
        }
        if (settableDoor(target, key) === null) {
            throw new TypeError(
                `${target.constructor.name} has no settable '${key}'. A construct-props bag goes through the ` +
                    'declared setters, so a key nothing declares is refused here rather than left as a dead ' +
                    'own-property that renders nothing — the silent drop `xml-values.ts` exists for one door over.',
            );
        }
        if (value === undefined) continue;
        const coerced = key === 'styleClasses' && Array.isArray(value) ? value.join(' ') : value;
        const axis = (ALIGNMENT_AXES as Readonly<Record<string, 'horizontal' | 'vertical' | undefined>>)[key];
        (target as Record<string, unknown>)[key] =
            axis !== undefined
                ? nsAlignment(value, axis)
                : Object.hasOwn(ICON_SIZE_PROPS, key)
                  ? iconSizeNickOf(value)
                  : coerced;
    }
}
