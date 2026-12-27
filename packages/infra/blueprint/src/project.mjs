// The second, LOSSY exit of ADR 0053 clause 1: one AST, and `SharedNode` beside the XML.
//
// The ADR calls the projection "a second, LOSSY exit whose losses are exactly those six —
// named at the seam rather than discovered downstream". This is that seam. Every loss it
// takes is returned beside the tree, so nothing downstream has to discover one.
//
// FOUR OF THEM STOPPED BEING LOSSES, AND THAT IS WHAT MADE THE EXIT USABLE. ADR 0066 gave
// `template` and `object-id` a field each on the node. They are GtkBuilder's two ADDRESSING
// constructs — the class a tree DEFINES and the name a node is addressed BY — and dropping
// them is why no shipped `.blp` in this repository projected without loss: a file could
// declare a widget and not place one. ADR 0067 then gave the `_()` marking one, for the
// opposite reason: dropping it leaves a tree that looks FINISHED and whose captions
// `xgettext` can no longer see. ADR 0068 gave the STYLE CLASSES one, and closed the last
// loss any shipped `.blp` here reaches that is not a grammar: `styles [ ]` and
// `css-classes: [ ]` are two spellings of `GtkWidget:css-classes`, and both fill
// `styleClasses`. ADR 0072 gave the two value-carrying extensions one, `extensions`: a string
// list's items and an alert dialog's responses. `breakpoint` setters that are not scalars stay losses and stay
// declared; ADR 0067 § 3 says why each, and why the file-level `translation-domain` is not a
// node fact.
//
// WHAT THIS MAKES CHECKABLE, WHICH NOTHING WAS BEFORE
//
// `corpus/expectations.mjs` and `corpus/real-expectations.mjs` hold the hand-written
// `SharedNode` trees and their declared losses, written by reading the `.blp` before any
// parser existed. Until this file they were prose: the harness checked that they were
// STRUCTURALLY a `SharedNode` and that their line numbers were inside the file, and nothing
// checked that they were RIGHT. Stage D of `scripts/check-blueprint-corpus.mjs` runs this
// over the same files and compares, which turns the corpus's most expensive artefact
// into an oracle instead of a claim.
//
// TWO THINGS IT DELIBERATELY DOES NOT PRODUCE
//
// A loss's `detail` is prose for a human — "the id `labelOne`, which the setter on line 16
// needs" — and deriving it would either be a worse sentence or a template. Stage D compares
// kind and line, which is what a machine can be right about.
//
// The `comment` kind is not produced at all. Comments never reach the AST: the lexer skips
// them where they are legal, so there is nothing here to lose. `15-comments.blp` declares
// one anyway, because from the READER's side the loss is real, and stage D drops that kind
// before comparing rather than teaching this file to invent it.

/** @import { BlueprintFile, MenuItem, MenuNode, ObjectBody, ObjectNode, SourceLocation, TemplateNode, TypeRef, Value } from './ast.d.mts' */
/** @import { ProjectedLoss, ProjectedUse, SharedNode, SharedNodeProjection } from './shared-node.d.mts' */
import { numberLiteral } from './number-literal.mjs';

/**
 * The one seam through which introspection reaches this exit — the same `gtypeName` that
 * `emit-xml.mjs` declares, because a tag is the one thing the projection must spell right and
 * nothing in the syntax says how: `Gio.ListStore` is `GListStore`. Without it a tag is
 * namespace plus name, which is the C prefix of Gtk and Adw and of nothing else — so the
 * fallback is right for every corpus file and wrong for any third `using`, and stages D and E
 * hand in the resolver's seam rather than rely on that.
 *
 * @typedef {Object} ProjectOptions
 * @property {(type: TypeRef, where: SourceLocation, position?: 'object' | 'reference') => string} [gtypeName]
 */

/**
 * The GIR class name a tag is spelled with, through the seam where one is given.
 *
 * An unqualified type resolves against **Gtk alone** — measured on `blueprint-compiler`
 * 0.20.4, `Bin { }` under `using Adw 1;` is refused with "Namespace Gtk does not contain a
 * type called Bin". So the default is not "the first import", it is Gtk.
 *
 * `position` is what `src/resolve-ident.mjs` documents, and this exit defaults it the OTHER way
 * from that seam — to `'object'`, the stronger answer — because the seam is a public contract
 * handed in from outside and this is a private reader with two call sites, of which the object
 * one is the common one. The consequence is deliberate: the template parent here is the position
 * that has to say `'reference'` out loud, so dropping it fails stage D, while over in
 * `emit-xml.mjs` the object position is the one that has to say `'object'`, so dropping THAT
 * fails stage E. Between the two exits, each position is guarded at one of them.
 *
 * @param {ProjectOptions | undefined} options @param {string} file  the path a refusal names
 * @returns {(type: TypeRef, position?: 'object' | 'reference') => string}
 */
const tagReader =
    (options, file) =>
    /** @param {TypeRef} type @param {'object' | 'reference'} [position] */
    (type, position = 'object') => {
        if (options?.gtypeName !== undefined) return options.gtypeName(type, { file, line: type.line }, position);
        // An extern type has no namespace to default: `$MyWidget` is `MyWidget`, never
        // `GtkMyWidget`. The same correction the emitter's fallback takes, for the same reason.
        if (type.extern === true) return `${type.namespace ?? ''}${type.name}`;
        return `${type.namespace ?? 'Gtk'}${type.name}`;
    };

/** `Adw.Breakpoint` is dropped whole rather than projected — it is not a widget. */
const isBreakpoint = (node) =>
    node.kind === 'object' && node.type.namespace === 'Adw' && node.type.name === 'Breakpoint';

/**
 * A value `SharedNode['props']` can hold, or undefined where it cannot.
 *
 * A number arrives as its SOURCE SPELLING and leaves as a JavaScript number, so `1.0` and
 * `1` become one value here. That is not a projection loss but a limit of the language the
 * trees are written in, and it is why the `.ui` golden and not the projection is the oracle
 * for number formatting.
 *
 * @param {Value} value @param {(type: TypeRef, position?: 'object' | 'reference') => string} tag
 */
const scalarOf = (value, tag) => {
    if (value.kind === 'string') return value.value;
    // `typeof<Gtk.Label>` is a class NAME, which is the one thing this exit already spells
    // right — `tag` is the same seam `SharedNode.tag` takes, asked about a value rather than
    // about an object. So it is projected rather than declared lost. The REFERENCE position,
    // for the reason `41-template-parent-abstract.blp` records one screen up: `typeof` names
    // a type without instantiating it, and `typeof<Gtk.Orientation>` is an enum, which the
    // object position refuses by construction.
    if (value.kind === 'type') return tag(value.type, 'reference');
    if (value.kind === 'number') {
        // `Number()` alone read `1_000` as `NaN`, and after that was patched here, `-0x10` too:
        // `17-numeric-forms.blp` projected a `null` prop both times. One reader for both exits.
        const { negative, digits } = numberLiteral(value.raw);
        const magnitude = Number(digits);
        return negative ? -magnitude : magnitude;
    }
    if (value.kind === 'bool') return value.value;
    // An enum member keeps its SOURCE spelling. The XML carries the resolved number; these
    // are two exits from one AST and not two views of one set of values.
    if (value.kind === 'ident') return value.name;
    return undefined;
};

/**
 * The style classes a property carries, or `undefined` where the property is not a list of them.
 *
 * ONE FIELD FOR TWO SPELLINGS, because they are one GTK property. `styles ["flat"]` is a block
 * and `css-classes: ["flat"]` is a property value, and both set `GtkWidget:css-classes` — so
 * both fill `styleClasses` and neither is a loss any more.
 *
 * A non-string item is NOT a style class here. `styles [ flat ]` parses in this package and the
 * reference compiler refuses it outright ("Unexpected tokens"), and `css-classes: [flat]` is
 * refused by this package's own emitter — so an ident in either position is a construct with no
 * oracle behind it, and it leaves as `value-list` rather than under a `styles` kind that nothing
 * else would ever produce.
 *
 * ONE READER FOR BOTH SEAMS. `projectBody` fills the field from this and `lossesOf` asks it the
 * same question to decide whether the line is still a loss. A second copy of the condition would
 * let a class the tree KEEPS be declared lost on the same line, which is stage D's two arms
 * contradicting each other about one file.
 *
 * @param {ObjectBody['properties'][number]} property
 * @returns {string[] | undefined}
 */
const styleClassesOf = (property) => {
    if (property.value.kind !== 'list') return undefined;
    if (property.name !== 'styles' && property.name !== 'css-classes') return undefined;
    const items = property.value.items;
    if (!items.every((item) => item.kind === 'string')) return undefined;
    return items.map((item) => /** @type {{ value: string }} */ (item).value);
};

/**
 * A string with its `_()` marking beside it — the shape `SharedNode.translatable` holds per prop,
 * here per item. A fresh object, for the reason `projectBody` gives for a prop's marking.
 *
 * @param {import('./ast.d.mts').StringValue} value
 * @returns {{ translatable?: { context?: string } }}
 */
const markingOf = (value) => {
    if (value.translatable === undefined) return {};
    const { context } = value.translatable;
    return { translatable: context === undefined ? {} : { context } };
};

/**
 * The items of a `Gtk.StringList`, or `undefined` where the property is not a list of them.
 *
 * `strings [ ]` emits as `<items>` — not a property at all — and GtkBuilder fills the list
 * through `gtk_string_list_append`, one call per item. So the items are the list's CONTENT,
 * and they go to `extensions.strings` (ADR 0072) rather than into `props`. A non-string item
 * has no oracle behind it, as in `styleClassesOf`, and leaves as `value-list`.
 *
 * ONE READER FOR BOTH SEAMS, for `styleClassesOf`'s reason: `lossesOf` asks this too.
 *
 * @param {ObjectBody['properties'][number]} property
 * @returns {NonNullable<NonNullable<SharedNode['extensions']>['strings']> | undefined}
 */
const stringsOf = (property) => {
    if (property.value.kind !== 'list' || property.name !== 'strings') return undefined;
    const items = property.value.items;
    if (!items.every((item) => item.kind === 'string')) return undefined;
    return items.map((item) => {
        const string = /** @type {import('./ast.d.mts').StringValue} */ (item);
        return { value: string.value, ...markingOf(string) };
    });
};

/**
 * The object ids of a `widgets [ ]`, or `undefined` where the property is not a list of them:
 * what a `Gtk.SizeGroup` groups, which GtkBuilder resolves once every object exists.
 *
 * ONE READER FOR BOTH SEAMS, for `styleClassesOf`'s reason.
 *
 * @param {ObjectBody['properties'][number]} property
 * @returns {string[] | undefined}
 */
const widgetsOf = (property) => {
    if (property.value.kind !== 'list' || property.name !== 'widgets') return undefined;
    const items = property.value.items;
    if (!items.every((item) => item.kind === 'ident')) return undefined;
    return items.map((item) => /** @type {import('./ast.d.mts').IdentValue} */ (item).name);
};

/**
 * The responses of an `Adw.AlertDialog`, as `adw_alert_dialog_add_response` receives them.
 *
 * The flags become what the oracle writes for them: `destructive`/`suggested` the
 * `appearance="…"` attribute, `disabled` `enabled="False"`. The parser already refuses a
 * non-string label and the two appearances together, so every `responses` block is carried
 * and the kind is no longer a loss.
 *
 * @param {import('./ast.d.mts').Extension} extension
 * @returns {NonNullable<NonNullable<SharedNode['extensions']>['responses']>}
 */
const responsesOf = (extension) =>
    extension.entries.map((entry) => {
        const label = /** @type {import('./ast.d.mts').StringValue} */ (entry.value);
        const flags = entry.flags ?? [];
        const appearance = flags.find((flag) => flag === 'destructive' || flag === 'suggested');
        return {
            id: entry.name,
            label: label.value,
            ...markingOf(label),
            ...(appearance === undefined ? {} : { appearance }),
            ...(flags.includes('disabled') ? { enabled: false } : {}),
        };
    });

/**
 * The entries of a `layout { }` block as `SharedNode.layout` holds them, or `undefined` where an
 * entry is not a scalar (ADR 0092).
 *
 * The values are NOT resolved through the widget: a layout entry belongs to the layout CHILD
 * (`GtkGridLayoutChild`), so `halign: center` stays `center` and `column: null` stays the
 * spelling `null`, exactly as the XML exit writes them (`19-layout`, `37-layout-untyped-ident`).
 *
 * ONE READER FOR BOTH SEAMS, for `styleClassesOf`'s reason: `lossesOf` asks this too.
 *
 * @param {import('./ast.d.mts').Extension} extension @param {(type: TypeRef, position?: 'object' | 'reference') => string} tag
 * @returns {Record<string, string | number | boolean> | undefined}
 */
const layoutOf = (extension, tag) => {
    /** @type {Record<string, string | number | boolean>} */
    const layout = {};
    for (const entry of extension.entries) {
        const scalar = scalarOf(entry.value, tag);
        if (scalar === undefined) return undefined;
        layout[entry.name] = scalar;
    }
    return layout;
};

/**
 * The entries of an `accessibility { }` block as `SharedNode.accessibility` holds them, or
 * `undefined` where an entry is not a scalar.
 *
 * Keyed by the ARIA name as the source spells it (`label`, `description`, `checked`), and NOT
 * folded into `props`: `label` here is the accessible name and `label` on a `GtkButton` is its
 * text, two different things under one word. Properties, relations and states share the field
 * because this exit has no ARIA table to tell them apart (only `gtypeName` reaches it); a
 * renderer refuses the names it has no door for. Values keep their source spelling, as
 * `layoutOf`'s do, so `pressed: mixed` stays `mixed`. A list value — `labelled-by: [a, b]`,
 * a relation to objects — has no spelling here, and the whole block stays a loss.
 *
 * ONE READER FOR BOTH SEAMS, for `styleClassesOf`'s reason: `lossesOf` and `usesOf` ask it too.
 *
 * @param {import('./ast.d.mts').Extension} extension @param {(type: TypeRef, position?: 'object' | 'reference') => string} tag
 * @returns {NonNullable<SharedNode['accessibility']> | undefined}
 */
const accessibilityOf = (extension, tag) => {
    /** @type {NonNullable<SharedNode['accessibility']>} */
    const accessibility = {};
    for (const entry of extension.entries) {
        const value = scalarOf(entry.value, tag);
        if (value === undefined) return undefined;
        accessibility[entry.name] = { value, ...(entry.value.kind === 'string' ? markingOf(entry.value) : {}) };
    }
    return accessibility;
};

/**
 * The simple form of a `bind`, as `SharedNode.bindings` holds it (ADR 0093), or `undefined` for
 * anything that is an expression.
 *
 * SIMPLE IS THE SHAPE THE ORACLE COLLAPSES INTO `bind-source`/`bind-property`: `bind` (not
 * `expr`), a lookup on a BARE identifier, under at most one cast. `emit-xml.mjs`'s
 * `simpleLookup` is the same predicate and the two must stay one, or the golden and the tree
 * disagree about which lines are bindings. A lookup chain, a closure, a parenthesis, a second
 * cast or `try` stays the loss `binding-expression`.
 *
 * ONE READER FOR BOTH SEAMS, for `styleClassesOf`'s reason: `lossesOf` and `usesOf` ask it too.
 *
 * @param {import('./ast.d.mts').BindingValue} value
 * @returns {NonNullable<SharedNode['bindings']>[string] | undefined}
 */
const bindingOf = (value) => {
    if (value.form !== 'bind') return undefined;
    const lookup = value.expression.kind === 'cast' ? value.expression.of : value.expression;
    if (lookup.kind !== 'lookup' || lookup.of.kind !== 'ident') return undefined;
    return {
        source: lookup.of.name,
        property: lookup.name,
        ...(value.flags.length === 0 ? {} : { flags: [...value.flags] }),
    };
};

/**
 * An `Adw.Breakpoint` child as `SharedNode.breakpoints` holds it (ADR 0093), or `undefined` where
 * a setter has no spelling the tree can carry.
 *
 * The values are NOT resolved through the target widget, as `layoutOf` does not: an enum member
 * keeps its source spelling and the renderer writes it as it writes any prop. A `null` setter
 * stays a loss, because the identifier `null` is an object reference or the null literal only
 * once the ids are known, and `36-setter-null` pins that the oracle writes an empty element.
 *
 * ONE READER FOR BOTH SEAMS, for `styleClassesOf`'s reason: `lossesOf` and `usesOf` ask it too.
 *
 * @param {ObjectNode} object @param {(type: TypeRef, position?: 'object' | 'reference') => string} tag
 * @returns {NonNullable<SharedNode['breakpoints']>[number] | undefined}
 */
const breakpointOf = (object, tag) => {
    let condition;
    /** @type {NonNullable<SharedNode['breakpoints']>[number]['setters']} */
    const setters = [];
    for (const extension of object.body.extensions) {
        if (extension.name === 'condition') {
            const argument = extension.argument ?? '';
            const quote = argument.charAt(0);
            if (argument.length < 2 || (quote !== '"' && quote !== "'") || !argument.endsWith(quote)) return undefined;
            const body = argument.slice(1, -1);
            if (body.includes('\\')) return undefined;
            condition = body;
        } else if (extension.name === 'setters') {
            for (const entry of extension.entries) {
                const dot = entry.name.indexOf('.');
                if (dot <= 0 || (entry.value.kind === 'ident' && entry.value.name === 'null')) return undefined;
                const value = scalarOf(entry.value, tag);
                if (value === undefined) return undefined;
                setters.push({
                    object: entry.name.slice(0, dot),
                    property: entry.name.slice(dot + 1),
                    value,
                    ...(entry.value.kind === 'string' ? markingOf(entry.value) : {}),
                });
            }
        } else return undefined;
    }
    if (condition === undefined) return undefined;
    return { ...(object.id === undefined ? {} : { id: object.id }), condition, setters };
};

/**
 * The signal handlers of a body as `SharedNode.signals` holds them (ADR 0093): the handler is a
 * NAME, never code, and `object` and the flags are spelled as the source wrote them. A body with
 * none yields `undefined` so the field is absent rather than empty.
 *
 * @param {ObjectBody} body
 * @returns {SharedNode['signals']}
 */
const signalsOf = (body) => {
    if (body.signals.length === 0) return undefined;
    return body.signals.map((signal) => ({
        name: signal.name,
        ...(signal.detail === undefined ? {} : { detail: signal.detail }),
        handler: signal.handler,
        ...(signal.object === undefined ? {} : { object: signal.object }),
        ...(signal.flags.length === 0 ? {} : { flags: [...signal.flags] }),
    }));
};

/**
 * @param {ObjectBody} body @param {(type: TypeRef) => string} tag
 * @returns {Omit<SharedNode, 'tag' | 'id' | 'template' | 'slot'>}
 */
const projectBody = (body, tag) => {
    /** @type {Record<string, string | number | boolean>} */
    const props = {};
    /** @type {Record<string, { context?: string }>} */
    const translatable = {};
    /** @type {string[]} */
    const styleClasses = [];
    /** @type {NonNullable<SharedNode['extensions']>} */
    const extensions = {};
    /** @type {NonNullable<SharedNode['bindings']>} */
    const bindings = {};
    /** @type {NonNullable<SharedNode['menuModels']>} */
    const menuModels = {};
    /** @type {SharedNode['layout']} */
    let layout;
    /** @type {SharedNode['accessibility']} */
    let accessibility;
    /** @type {{ line: number, order: number, slot?: string, object: ObjectNode }[]} */
    const placed = [];

    for (const property of body.properties) {
        // An object-valued property becomes a slotted child. `[start]` becomes one too, and
        // `SharedNode` has one field for both — the conflation is declared in the header of
        // `corpus/expectations.mjs`, and this is the single line that performs it.
        if (property.value.kind === 'object') {
            placed.push({
                line: property.line,
                order: property.order,
                slot: property.name,
                object: property.value.object,
            });
            continue;
        }
        // Appended in BODY ORDER, which is the order the golden writes them in, and concatenated
        // where one node writes both spellings: they are one property, so the node carries the
        // union the file wrote. No corpus file writes both, and picking a winner would be a rule
        // nothing holds.
        if (property.value.kind === 'list') {
            styleClasses.push(...(styleClassesOf(property) ?? []));
            const strings = stringsOf(property);
            // Concatenated like the style classes: two `<items>` blocks append to one list.
            if (strings !== undefined) extensions.strings = [...(extensions.strings ?? []), ...strings];
            const widgets = widgetsOf(property);
            if (widgets !== undefined) extensions.widgets = [...(extensions.widgets ?? []), ...widgets];
            continue;
        }
        if (property.value.kind === 'binding') {
            const binding = bindingOf(property.value);
            if (binding !== undefined) bindings[property.name] = binding;
            continue;
        }
        if (property.value.kind === 'menu') {
            // A menu written at the property is the model itself, id or not (ADR 0097 § 1);
            // `menus` holds root menus only.
            menuModels[property.name] = property.value.menu.items.map(menuNodeOf);
            continue;
        }
        const scalar = scalarOf(property.value, tag);
        if (scalar === undefined) continue;
        props[property.name] = scalar;
        // The marking travels with the prop and is keyed by the same name, so the two cannot
        // come apart. A fresh object rather than the AST's own: the tree is handed to
        // consumers that may keep it, and sharing the parser's node would let one of them
        // reach back into the parse. Absent `context` stays absent — `{}` is "marked, no
        // context", which is what `_()` means beside `C_()`.
        if (property.value.kind === 'string' && property.value.translatable !== undefined) {
            const { context } = property.value.translatable;
            translatable[property.name] = context === undefined ? {} : { context };
        }
    }
    for (const extension of body.extensions) {
        if (extension.name === 'layout') {
            const carried = layoutOf(extension, tag);
            if (carried !== undefined) layout = { ...layout, ...carried };
        }
        if (extension.name === 'accessibility') {
            const carried = accessibilityOf(extension, tag);
            if (carried !== undefined) accessibility = { ...accessibility, ...carried };
        }
        if (extension.name !== 'responses') continue;
        extensions.responses = [...(extensions.responses ?? []), ...responsesOf(extension)];
    }
    for (const child of body.children) {
        placed.push({
            line: child.line,
            order: child.order,
            slot: child.slot,
            object: /** @type {ObjectNode} */ (child.object),
        });
    }

    // Source order, across both arrays. `toolbar-view.blp` interleaves a `[top]` bracket, a
    // `content:` property and a `[bottom]` bracket, so concatenating the two arrays gets the
    // order wrong. `line` recovers it until two members share one — legal, and pinned by
    // `26-one-line-members.blp` — which is what `order` is for.
    placed.sort((a, b) => a.line - b.line || a.order - b.order);

    const children = placed
        .filter((entry) => !isBreakpoint(entry.object))
        .map((entry) => projectObject(entry.object, entry.slot, tag));
    const breakpoints = placed
        .filter((entry) => isBreakpoint(entry.object))
        .map((entry) => breakpointOf(entry.object, tag))
        .filter((entry) => entry !== undefined);
    const signals = signalsOf(body);

    return {
        ...(Object.keys(props).length > 0 ? { props } : {}),
        ...(Object.keys(translatable).length > 0 ? { translatable } : {}),
        ...(styleClasses.length > 0 ? { styleClasses } : {}),
        ...(Object.keys(extensions).length > 0 ? { extensions } : {}),
        ...(layout !== undefined && Object.keys(layout).length > 0 ? { layout } : {}),
        ...(accessibility !== undefined && Object.keys(accessibility).length > 0 ? { accessibility } : {}),
        ...(signals === undefined ? {} : { signals }),
        ...(Object.keys(bindings).length > 0 ? { bindings } : {}),
        ...(Object.keys(menuModels).length > 0 ? { menuModels } : {}),
        ...(breakpoints.length > 0 ? { breakpoints } : {}),
        ...(children.length > 0 ? { children } : {}),
    };
};

/**
 * @param {ObjectNode} object @param {string | undefined} slot @param {(type: TypeRef) => string} tag
 * @returns {SharedNode}
 */
const projectObject = (object, slot, tag) => {
    const body = projectBody(object.body, tag);
    return {
        tag: tag(object.type),
        // `$Name` is a class the application registers, in no GIR (ADR 0093): the tag is spelled
        // right and a renderer looks it up in its own registry rather than in the toolkit.
        ...(object.type.extern === true ? { extern: true } : {}),
        // The id is the node's NAME and not a property of it, which is why it is a field and
        // not a prop: `Gtk.Box canvasContainer { }` emits `<object class="GtkBox"
        // id="canvasContainer">`, an attribute beside the class rather than a value inside it.
        // And it is worth carrying although `bind` stays a loss: measured in ADR 0066, EVERY id
        // in this repository's shipped `.blp` is read from the sibling TypeScript through
        // `InternalChildren` and NONE by a `bind` inside the file, so the name is the
        // component's public addressing surface rather than an input to the binding language.
        ...(object.id === undefined ? {} : { id: object.id }),
        ...(slot === undefined ? {} : { slot }),
        ...body,
    };
};

// ------------------------------------------------------------------ menus (ADR 0097 § 1)

/** Item attributes `AdwMenuItem` has a field for, by their GMenu name. */
const MENU_ITEM_FIELDS = {
    label: 'label',
    action: 'action',
    icon: 'icon',
    'verb-icon': 'verbIcon',
    accel: 'accel',
    'hidden-when': 'hiddenWhen',
    custom: 'custom',
    'use-markup': 'useMarkup',
};
const MENU_SECTION_FIELDS = { label: 'label', 'display-hint': 'displayHint', 'text-direction': 'textDirection' };
const MENU_SUBMENU_FIELDS = {
    label: 'label',
    icon: 'icon',
    'submenu-action': 'submenuAction',
    'gtk-macos-special': 'macosSpecial',
};

/**
 * `app.view` + target `'list'` → `app.view::list`, and any other GVariant text → `app.view(2)`.
 * No field is added for the target (ADR 0042 § 3): the detailed name is the one string GIO reads.
 *
 * @param {string} action @param {string} target
 */
const detailedActionOf = (action, target) => {
    const quoted = /^'([^'\\]*)'$/.exec(target);
    return quoted === null ? `${action}(${target})` : `${action}::${quoted[1]}`;
};

/**
 * One menu member as the `AdwMenuNode` a renderer takes. An attribute `AdwMenuNode` has no field
 * for is refused by name and line, never dropped (ADR 0097 § 1).
 *
 * @param {MenuItem} member @returns {Record<string, unknown>}
 */
const menuNodeOf = (member) => {
    const fields =
        member.kind === 'item'
            ? MENU_ITEM_FIELDS
            : member.kind === 'section'
              ? MENU_SECTION_FIELDS
              : MENU_SUBMENU_FIELDS;
    /** @type {Record<string, unknown>} */
    const node = { kind: member.kind };
    let target;
    for (const attribute of member.attributes) {
        if (attribute.name === 'target' && member.kind === 'item') {
            target = attribute;
            continue;
        }
        const field = /** @type {Record<string, string>} */ (fields)[attribute.name];
        if (field === undefined) {
            throw new Error(
                `line ${attribute.line}: the menu ${member.kind} attribute '${attribute.name}' has no field in the ` +
                    'portable menu model (ADR 0042), so it would be dropped; refused instead (ADR 0097 § 1).',
            );
        }
        node[field] = field === 'useMarkup' ? attribute.value.value === 'true' : attribute.value.value;
        // `label` is the one member attribute a person reads, so the mark needs no key.
        if (field === 'label') Object.assign(node, markingOf(attribute.value));
    }
    if (target !== undefined) {
        if (typeof node.action !== 'string') {
            throw new Error(`line ${target.line}: a menu item has a 'target' and no 'action' for it to belong to.`);
        }
        node.action = detailedActionOf(node.action, target.value.value);
    }
    if (member.kind !== 'item') node.items = member.items.map(menuNodeOf);
    if (member.kind === 'submenu' && node.label === undefined) node.label = '';
    return node;
};

/**
 * The menus a file names by id (ADR 0097 § 1): each root `menu id { }`, and every named `section`
 * or `submenu` inside one, because GtkBuilder makes each of those an object `menu-model: id` can
 * point at (measured with `Gtk.Builder.get_object` on corpus file 56). An inline menu is not here:
 * it is the tree at its property (`menuModels`).
 *
 * @param {BlueprintFile} file @returns {Record<string, unknown[]> | undefined}
 */
const menusOf = (file) => {
    /** @type {Record<string, unknown[]>} */
    const menus = {};
    /** @param {MenuNode | MenuItem} menu @param {unknown[]} nodes the projected `menu.items` */
    const register = (menu, nodes) => {
        if (menu.id !== undefined) menus[menu.id] = nodes;
        menu.items.forEach((member, index) => {
            if (member.kind === 'item') return;
            register(member, /** @type {{ items: unknown[] }} */ (nodes[index]).items);
        });
    };
    for (const root of file.roots) {
        if (root.kind === 'menu') register(root, root.items.map(menuNodeOf));
    }
    return Object.keys(menus).length > 0 ? menus : undefined;
};

/** @param {BlueprintFile} file */
const menusField = (file) => {
    const menus = menusOf(file);
    return menus === undefined ? {} : { menus };
};

/**
 * The object roots a file declares beside its kept widget root (ADR 0093): what the projection
 * carries as `siblings`. A `menu` has its own loss kind and a second `template` stays a loss.
 *
 * @param {BlueprintFile} file @param {BlueprintFile['roots'][number] | undefined} kept
 * @returns {ObjectNode[]}
 */
const siblingRootsOf = (file, kept) =>
    /** @type {ObjectNode[]} */ (
        file.roots.filter(
            (candidate) => candidate !== kept && candidate.kind !== 'menu' && candidate.kind !== 'template',
        )
    );

/**
 * The `siblings` field a root node carries, or nothing where the file has no second object root.
 *
 * @param {BlueprintFile} file @param {BlueprintFile['roots'][number]} kept @param {(type: TypeRef) => string} tag
 * @returns {{ siblings?: SharedNode[] }}
 */
const siblingsOf = (file, kept, tag) => {
    const siblings = siblingRootsOf(file, kept).map((sibling) => projectObject(sibling, undefined, tag));
    return siblings.length > 0 ? { siblings } : {};
};

/**
 * What the projection drops, by kind and line.
 *
 * @param {BlueprintFile} file
 * @returns {ProjectedLoss[]}
 */
const lossesOf = (file, tag) => {
    /** @type {ProjectedLoss[]} */
    const lost = [];

    /** @param {ObjectBody} body */
    const walkBody = (body) => {
        for (const property of body.properties) {
            const value = property.value;
            if (value.kind === 'binding') {
                // The simple form is carried since ADR 0093; what is left is an expression.
                if (bindingOf(value) === undefined) lost.push({ kind: 'binding-expression', line: property.line });
            } else if (value.kind === 'list') {
                // Style classes are carried since ADR 0068 and string-list items since ADR 0072,
                // and `widgets [ ]` references as ids, each through the one reader above. What is
                // still a loss is an item of any other kind.
                const carried = styleClassesOf(property) ?? stringsOf(property) ?? widgetsOf(property);
                if (carried === undefined) {
                    lost.push({ kind: 'value-list', line: property.line });
                }
            } else if (value.kind === 'object') walkObject(value.object);
        }
        // `responses` is carried in `extensions` (ADR 0072), a scalar `layout` in `layout`
        // (ADR 0092) and a scalar `accessibility` in `accessibility`; every other block is
        // still lost.
        for (const extension of body.extensions) {
            if (extension.name === 'layout' && layoutOf(extension, tag) !== undefined) continue;
            if (extension.name === 'accessibility' && accessibilityOf(extension, tag) !== undefined) continue;
            if (extension.name !== 'responses') lost.push({ kind: extension.name, line: extension.line });
        }
        // Each list by its own NAME, the way a block extension is, because that is the name a
        // reader of the loss goes looking for. Six kinds for one mechanism is the honest count:
        // a consumer told `marks` was dropped learns something a consumer told `extension-list`
        // was dropped does not.
        for (const list of body.extensionLists) lost.push({ kind: list.name, line: list.line });
        // A whole SECOND document, and `SharedNode` is one tree: there is no nesting form for
        // a sub-document with its own id scope, so the block is declared lost rather than
        // flattened into the parent. Flattening would be worse than dropping it — the ids
        // inside are allowed to collide with the outer file's, so a merged tree could carry
        // two different objects under one name and no consumer could tell.
        if (body.inlineTemplate !== undefined) {
            lost.push({ kind: 'inline-template', line: body.inlineTemplate.line });
        }
        for (const child of body.children) {
            // `<child internal-child="…">` is a DIFFERENT element from `<child type="…">`, and
            // `SharedNode.slot` carries the second. A renderer handed the first as a slot would
            // put the object in the wrong place, so the annotation is dropped and declared.
            if (child.internalChild !== undefined) lost.push({ kind: 'internal-child', line: child.line });
            // The widget survives and its ROLE does not: `SharedNode` has no dialog-response
            // form, and a renderer handed the button without it would show a dialog whose
            // buttons answer nothing.
            if (child.response !== undefined) lost.push({ kind: 'action-widget', line: child.line });
            if (isBreakpoint(child.object)) {
                // Named on the OBJECT line, never on the bracket above it — the convention
                // stated once in the header of `corpus/expectations.mjs`.
                if (breakpointOf(child.object, tag) === undefined) {
                    lost.push({ kind: 'breakpoint', line: child.object.line });
                }
                continue;
            }
            walkObject(child.object);
        }
    };

    /** @param {ObjectNode} object */
    const walkObject = (object) => {
        // An extern type is no loss since ADR 0093: the node carries `extern` and the renderer
        // answers for the class itself, so what is left to walk is the object's body.
        walkBody(object.body);
    };

    // The gettext domain is a fact about the FILE and `SharedNode` is a tree: there is nowhere
    // for it to go, and a renderer that translated against the wrong domain would be wrong
    // silently.
    if (file.translationDomain !== undefined) lost.push({ kind: 'translation-domain', line: 1 });

    // `SharedNode` is ONE tree and a file may hold several roots, so the projection keeps
    // the first widget one and carries every further OBJECT root beside it as `siblings` (ADR
    // 0093). A `menu` is a loss by its own kind, because ADR 0042 already made menus a portable
    // value and gives that loss a different future, and so is a second `template`, which has no
    // spelling in a tree that has one `template` field.
    let keptWidget = false;
    for (const root of file.roots) {
        if (root.kind === 'menu') continue;
        if (keptWidget) {
            if (root.kind === 'template') lost.push({ kind: 'sibling-object', line: root.line });
            else walkObject(/** @type {ObjectNode} */ (root));
            continue;
        }
        keptWidget = true;
        if (root.kind === 'template') {
            // The class the template DEFINES is `SharedNode.template` since ADR 0066, and an
            // extern class or parent is carried as `extern` since ADR 0093: neither is a loss.
            walkBody(root.body);
        } else walkObject(root);
    }
    return lost;
};

/**
 * Every occurrence of a CARRIED construct, by kind and line (ADR 0093 § 2).
 *
 * The kinds are the ones `SharedNode` has a field for and a renderer may refuse: `layout`,
 * `accessibility`, `strings`, `responses`, `extern`, `signal`, `bind` and `breakpoint`. A `page` has no Blueprint spelling that reaches this exit. Each
 * question goes to the reader the projection itself fills the field with, so a construct the
 * tree KEEPS is a use here and never a loss, and the two lists cannot disagree about a line.
 *
 * @param {BlueprintFile} file @param {(type: TypeRef, position?: 'object' | 'reference') => string} tag
 * @returns {ProjectedUse[]}
 */
const usesOf = (file, tag) => {
    /** @type {ProjectedUse[]} */
    const uses = [];

    /** @param {ObjectBody} body */
    const walkBody = (body) => {
        for (const property of body.properties) {
            if (property.value.kind === 'binding' && bindingOf(property.value) !== undefined) {
                uses.push({ kind: 'bind', line: property.line });
            } else if (property.value.kind === 'list' && stringsOf(property) !== undefined) {
                uses.push({ kind: 'strings', line: property.line });
            } else if (property.value.kind === 'list' && widgetsOf(property) !== undefined) {
                uses.push({ kind: 'widgets', line: property.line });
            } else if (property.value.kind === 'object') walkObject(property.value.object);
        }
        for (const extension of body.extensions) {
            if (extension.name === 'layout' && layoutOf(extension, tag) !== undefined) {
                uses.push({ kind: 'layout', line: extension.line });
            }
            if (extension.name === 'accessibility' && accessibilityOf(extension, tag) !== undefined) {
                uses.push({ kind: 'accessibility', line: extension.line });
            }
            if (extension.name === 'responses') uses.push({ kind: 'responses', line: extension.line });
        }
        // The handler bindings, one use each (ADR 0093).
        for (const signal of body.signals) uses.push({ kind: 'signal', line: signal.line });
        for (const child of body.children) {
            if (!isBreakpoint(child.object)) walkObject(child.object);
            else if (breakpointOf(child.object, tag) !== undefined) {
                uses.push({ kind: 'breakpoint', line: child.object.line });
            }
        }
    };

    /** @param {ObjectNode} object */
    const walkObject = (object) => {
        if (object.type.extern === true) uses.push({ kind: 'extern', line: object.line });
        walkBody(object.body);
    };

    const root = file.roots.find((candidate) => candidate.kind !== 'menu');
    for (const sibling of siblingRootsOf(file, root)) {
        uses.push({ kind: 'sibling-object', line: sibling.line });
        walkObject(sibling);
    }
    if (root?.kind === 'template') {
        // The root tag is the template's PARENT, or, with none, the class it defines. So the
        // `extern` use sits on the parent's line when the parent is extern, and on the
        // template's own line when it has no parent and its class is a `$Name` (a named TYPE
        // — `template ListItem` — is a real GType and nothing is extern).
        if (root.parent === undefined && (root.classType === undefined || root.classType.extern === true)) {
            uses.push({ kind: 'extern', line: root.line });
        } else if (root.parent?.extern === true) uses.push({ kind: 'extern', line: root.parent.line });
        walkBody(root.body);
    } else if (root !== undefined) walkObject(root);
    return uses;
};

/**
 * Project a parsed `.blp` into the node shape ADR 0051's renderers consume.
 *
 * @param {BlueprintFile} file @param {ProjectOptions} [options]
 * @returns {SharedNodeProjection}
 */
export function projectToSharedNode(file, options) {
    const tag = tagReader(options, file.file);
    const root = file.roots.find((candidate) => candidate.kind !== 'menu');
    if (root === undefined) {
        // Every corpus file has one. A file of nothing but menus would need a projection
        // with no tree, and `SharedNode` has no empty form — refusing beats inventing a root.
        throw new Error('this file declares no widget root, so it has no SharedNode projection');
    }
    if (root.kind === 'template') {
        // The PARENT type becomes the root tag and the class being defined goes beside it in
        // `template`. `header-bar.blp` is why both are needed: the file is about an
        // `AdwHeaderBar` and its root tag is `AdwBin`, because `AdwHeaderBar` is final and
        // cannot be a template parent — so the tag alone never named the subject.
        const template = /** @type {TemplateNode} */ (root);
        // Parentless: there is no parent to become the tag, and the class being DEFINED is
        // the only name the file states. It is extern by construction, which is exactly the
        // shape `tag` already spells without a namespace default — `$MyWidget` is
        // `MyWidget`, never `GtkMyWidget`.
        // Three sources, in the order the file decides: a parent type, the TYPE the template
        // names, or the `$Name` it defines. The third is extern by construction; the second is
        // not, and projecting its spelling where the XML writes its GType would make the two
        // exits disagree about one file — `template ListItem` is `<template class="GtkListItem">`
        // and must not be a `ListItem` tag here.
        const rootType = template.parent ??
            template.classType ?? /** @type {TypeRef} */ ({
                extern: true,
                name: template.className,
                line: template.line,
            });
        // The class being defined, spelled exactly as `<template class="…">` writes it —
        // `findTemplateClass` in `emit-xml.mjs` is the same two lines, and they must stay the
        // same two: `template ListItem` is `<template class="GtkListItem">`, so reading the
        // SPELLING here while the XML reads the GType is how one file came out saying two
        // different things about one class. Stage D's addressing arm holds the two exits
        // together on this value rather than trusting the comment.
        const templateClass =
            template.classType === undefined ? template.className : tag(template.classType, 'reference');
        return {
            node: {
                tag: tag(rootType, 'reference'),
                ...(rootType.extern === true ? { extern: true } : {}),
                template: templateClass,
                ...projectBody(template.body, tag),
                ...siblingsOf(file, root, tag),
                ...menusField(file),
            },
            lost: lossesOf(file, tag),
            uses: usesOf(file, tag),
        };
    }
    return {
        node: {
            ...projectObject(/** @type {ObjectNode} */ (root), undefined, tag),
            ...siblingsOf(file, root, tag),
            ...menusField(file),
        },
        lost: lossesOf(file, tag),
        uses: usesOf(file, tag),
    };
}
