// THE INSTANTIATION HALF OF ADR 0051, SHIPPED — the `adwaita-web` third of what #1726 did
// for `gtk-host` and #1729 did for `adwaita-nativescript`. Turning an
// `@gjsify/adwaita-core/conformance` `SharedTreeNode` into real `<adw-*>`/`<gtk-*>` custom
// elements is this renderer's OWN translation, not test code, and it lived only inside
// `shared-trees.spec.ts` — unreachable by a storybook fixture, a devtools probe replaying a
// gallery block, or a second suite, all of which would have had to import a `.spec.ts` file
// to reach it. `hostTagOf`/`attributeOf` moved to `@gjsify/adwaita-core/tags` for exactly
// this: a builder shipping FROM a package, not a dev-only driver reading `scripts/`, can
// depend on the two case rules without depending on `scripts/`, which cannot ship inside an
// npm package at all.
//
// TWO FUNCTIONS, NOT ONE WITH A FLAG — the split neither sibling builder needed.
// `gtk-host`'s `materialize`/`insert` and NativeScript's `_addChildFromBuilder` each fully
// REALISE a widget at construction; nothing later changes what it is. A Custom Element is
// not: most elements this package defines build their internals in `connectedCallback`
// (`shared-trees.spec.ts`'s own note: "these elements build on connect"), which runs only
// once the element is CONNECTED to a document. So `buildSharedTree` alone — `createElement`
// + `setAttribute`, recursing into children — is precisely the builder that ships dead
// nodes: it stays exported for a caller supplying its own attachment point (its result
// becomes live the moment ANYTHING connects it, same as a bare `document.createElement`
// always has), but the complete path most callers want is `mountSharedTree`: build, attach
// under a fresh host `<div>` in `document.body`, hand back the realised root.
//
// `unmount` IS PART OF THE SAME LIFECYCLE, NOT A TEST HOOK. `shared-trees.spec.ts`'s own
// `finally` block is test POLICY (never leave a red test's tree mounted for the next one to
// trip over); the ability to detach what was attached is a plain fact about anything with a
// `connectedCallback`, so `mountSharedTree` hands it back rather than making a caller reach
// into a host `<div>` it was never given.
//
// Placed flat under `src/`, at parity with this package's other single-purpose modules
// (`accent.ts`, `breakpoints.ts`, `icon-theme.ts`) rather than a new `conformance/` or
// `builder/` directory for one file: unlike `gtk-host`, this package has no existing
// `conformance/` home to add to. Exported through the existing barrel, `src/index.ts` — the
// package's `exports` map ships only `.`, and a new subpath would buy nothing for a module
// this small, most of which (the `SharedTreeNode` type) is erased at build anyway.

import {
    AdwBreakpoint,
    EventControllerFocus,
    EventControllerKey,
    GestureDrag,
    GtkTextBuffer,
    Shortcut,
    ShortcutController,
    shortcutObject,
    SpinnerPaintable,
    takeBuiltObject,
} from '@gjsify/adwaita-core';
import { webPlatformHost } from './platform-host.js';
import {
    buildMenu,
    createBreakpointDriver,
    menuAssignments,
    parseBreakpointCondition,
    registeredDefaultTranslate,
    translatedTree,
    type BindingFlag,
    type BreakpointSize,
    type GObjectInstance,
    type TemplateScope,
} from '@gjsify/adwaita-core';
import { assertTreeConstructs, type SharedTreeNode } from '@gjsify/adwaita-core/conformance';
import { attributeOf, hostTagOf, propertyOf } from '@gjsify/adwaita-core/tags';

import { observeAdaptiveSize } from './breakpoints.js';
import { capabilities } from './capabilities.mjs';
import { endpointOf, hasElementApi, installElementApi, installSensitive, installVisible } from './gobject-elements.js';
import { dispatchedSignalsOf } from './signals.js';
import { slottedChildrenOf } from './slotted-children.js';
import { newTemplateElement } from './template-classes.js';
import { isWritable, writeProp } from './write-prop.js';
import { GtkSizeGroup } from './namespace/size-group.js';
import type { SizeGroupModeNick } from '@gjsify/adwaita-core';

export { writeProp };

/** One authored placement, kept so {@link mountSharedTree} can hold the renderer to it. */
interface PlacedChild {
    parent: HTMLElement;
    child: HTMLElement;
    slot: string;
}

/** One node that authored `extensions`, kept so {@link mountSharedTree} can hold it too. */
interface ExtendedNode {
    el: HTMLElement;
    node: SharedTreeNode;
}

interface PendingReference {
    /** An element, or an object of the template that names a widget (`Adw.SpinnerPaintable:widget`). */
    readonly el: object;
    readonly prop: string;
    readonly id: string;
}

/** What one build collects for the checks that can only run once the tree is connected. */
interface BuildRecord {
    /** The size groups to fill once every id exists. */
    readonly groups: { group: GtkSizeGroup; ids: readonly string[] }[];
    /** The widgets named by a property, written once every id exists. */
    readonly references: PendingReference[];
    placed: PlacedChild[];
    extended: ExtendedNode[];
    /** Every authored id and the element it built, which a `bind` source is looked up in. */
    ids: Map<string, HTMLElement>;
    /** The `bindings` of every node, resolved once every id exists (a source may be built after its target). */
    binds: PendingBind[];
    /** The nodes that carry `breakpoints`, wired once every id exists (a setter may name a later sibling). */
    breakpointHosts: { el: HTMLElement; node: SharedTreeNode }[];
    /** Undoes what the build wired to the outside (the size observers); {@link mountSharedTree}'s `unmount` runs it. */
    disposers: (() => void)[];
    /** The size source a `breakpoints` node is driven from; a `ResizeObserver` unless the caller supplies one. */
    observeSize?: SizeSource;
    /** The object a signal handler's NAME is resolved against (ADR 0093 § 3), as `Gtk.BuilderScope` does. */
    scope?: Readonly<Record<string, unknown>>;
    /** The root menus of the tree (ADR 0097), which a `menu-model: id` anywhere below resolves against. */
    menus?: SharedTreeNode['menus'];
    /** Present when the tree is the template of a registered class (ADR 0096): handlers and binds go through it. */
    template?: TemplateScope;
    /** A template's handler connections, made once every id exists: `object=` may name a node built later. */
    connects?: (() => void)[];
}

/** Calls `onSize` with the host's measured size, now and on every change; returns its disposer. */
export type SizeSource = (element: Element, onSize: (size: BreakpointSize) => void) => () => void;

/** A window, which answers `current-breakpoint` for the breakpoints of its template. */
interface TemplateBreakpointHost {
    _applyTemplateBreakpoint(breakpoint: AdwBreakpoint | null): void;
}

interface PendingBind {
    el: HTMLElement;
    property: string;
    source: string;
    sourceProperty: string;
    flags: readonly string[];
}

/**
 * A `SharedTreeNode`, realised as a DETACHED element tree: a tag, its authored properties as
 * attributes, its style classes as classes, its extensions (ADR 0072) as the markup the element
 * reads, its placement as `slot=`, its children, in that order — recursive and total,
 * no tag list, no per-block case.
 *
 * BOOLEAN ATTRIBUTES are written per (widget, property), not per attribute name. The same
 * attribute name (e.g. `revealed`) can be VALUE-BASED for one widget (`gtk-action-bar`,
 * default TRUE) and PRESENCE-BASED for another (`adw-banner`, default FALSE). The
 * per-widget map in `@gjsify/adwaita-core/tags` ({@link isValueBasedBooleanAttr}) records this.
 *
 * - VALUE-BASED: `attr="false"` means false, absent means true (the GTK default).
 *   The builder writes `attr="true"|"false"` directly via {@link writeBooleanAttribute}.
 * - PRESENCE-BASED (style classes like `flat`, `round`, `compact`): `toggleAttribute`
 *   writes the bare attribute for `true`, removes it for `false`.
 *
 * EXCEPT an authored `false` on a NON-value-based, WRITABLE property: the property is set
 * directly (bypassing the attribute) because the element's setter will reflect it correctly.
 * A getter-only property of the same name (e.g. `AdwSplitButton.active`) falls back to the
 * presence rule since assignment would throw.
 *
 * THE SLOT IS WRITTEN AS THE ATTRIBUTE THIS RENDERER ALREADY ROUTES ON, not translated:
 * `src/slotted-children.ts` reads `slot=` off every light-DOM child and keeps the routing
 * live. This builder read `tag`, `props` and `children` and dropped `slot` silently until a
 * real `.blp` authored one — the `[top]` header bar landed in `adw-toolbar-view-content` and
 * the window title was then discarded by `<adw-header-bar>`'s own build, at exit 0.
 *
 * NOT YET LIVE — see the file header. Nothing here has run `connectedCallback` until
 * something connects it: {@link mountSharedTree} for the common case, or a caller's own
 * container. A DETACHED build therefore cannot check a slot either: an element that has not
 * upgraded has declared no slots yet, so the refusal below belongs to the mount.
 */
export function buildSharedTree(node: SharedTreeNode, record: BuildRecord = newRecord()): HTMLElement {
    refuseSiblings(node, 'buildSharedTree');
    return buildTree(translatedTree(node, registeredDefaultTranslate()), record).root;
}

/** What {@link buildWithSiblings} hands back: the root element and the objects built beside it. */
export interface BuiltTree {
    /** The element the tree roots at, as {@link buildSharedTree} returns it. */
    root: HTMLElement;
    /**
     * The sibling objects by id — `Adw.AlertDialog unsavedChangesDialog { }` or `$Learn learn { }`
     * written after the template. A sibling is built in the root's id scope (a setter or a bind
     * may name it) but is no child of the root: the code beside the file decides where, or
     * whether, it is placed.
     */
    siblings: ReadonlyMap<string, HTMLElement>;
    /** Every element the tree names by id, siblings included: what `GtkBuilder.get_object` answers for. */
    objects: ReadonlyMap<string, HTMLElement>;
}

/** What {@link buildWithSiblings} takes beside the tree. */
export interface BuildOptions {
    /** The object a handler NAME is looked up on (ADR 0093 § 3). */
    scope?: Readonly<Record<string, unknown>>;
    /** The size source a `breakpoints` node is driven from. */
    observeSize?: SizeSource;
}

/**
 * A tree with sibling roots (ADR 0093): the root element, and each sibling by id, all DETACHED
 * like {@link buildSharedTree}'s result.
 *
 * {@link buildSharedTree}, {@link mountSharedTree} and {@link buildTemplateTree} refuse such a
 * tree by name, because they return one element and the siblings would be built and then thrown
 * away. A sibling with no id is refused too: nothing could ever ask for it, which is how a
 * dropped object looks finished.
 */
export function buildWithSiblings(node: SharedTreeNode, options: BuildOptions = {}): BuiltTree {
    const record = newRecord(options.scope, options.observeSize);
    const built = buildTree(translatedTree(node, registeredDefaultTranslate()), record);
    // An element declares its slots when it is connected, so a detached tree cannot be checked
    // as it stands. It is connected for the length of the check and handed back detached, as
    // documented: a placement the renderer could not honour is refused here, like
    // `mountSharedTree` refuses it, instead of surfacing as a widget missing from the page.
    const probe = document.createElement('div');
    probe.hidden = true;
    probe.append(built.root, ...built.siblings.values());
    document.body.append(probe);
    try {
        refuseUnknownSlots(record.placed);
        refuseUnheldExtensions(record.extended);
    } catch (error) {
        for (const dispose of record.disposers) dispose();
        throw error;
    } finally {
        probe.remove();
        for (const el of [built.root, ...built.siblings.values()]) el.remove();
    }
    return built;
}

function refuseSiblings(node: SharedTreeNode, door: string): void {
    // A size group with no id is nothing a caller could ask for, so it is not lost.
    const asked = (node.siblings ?? []).filter((sibling) => !isSizeGroup(sibling) || sibling.id !== undefined);
    if (asked.length === 0) return;
    throw new Error(
        `\`${node.tag}\` carries ${asked.length} sibling object(s), and \`${door}\` returns one object ` +
            'so they would be built and lost. Use `buildWithSiblings`, which hands them back by id.',
    );
}

/** A `Gtk.SizeGroup` beside the root: it acts on its widgets, so it needs no id to be of use. */
const isSizeGroup = (node: SharedTreeNode): boolean =>
    node.tag === 'GtkSizeGroup' && node.extensions?.widgets !== undefined;

/** Builds one size group; its widgets are added once every id of the file exists. */
function buildSizeGroup(node: SharedTreeNode, record: BuildRecord): GtkSizeGroup {
    const group = new GtkSizeGroup(node.props as { mode?: SizeGroupModeNick });
    record.groups.push({ group, ids: node.extensions?.widgets ?? [] });
    return group;
}

function fillSizeGroups(record: BuildRecord): void {
    for (const { group, ids } of record.groups) {
        for (const id of ids) {
            const widget = record.ids.get(id);
            if (widget === undefined) throw new Error(`\`widgets\` names '${id}', which no object of this tree has.`);
            group.add_widget(widget);
        }
    }
}

/** The sibling objects of `node` built in `record`'s id scope, by id; each has to have one, or nothing could ask for it. */
function buildSiblings(node: SharedTreeNode, record: BuildRecord): Map<string, HTMLElement> {
    const siblings = new Map<string, HTMLElement>();
    for (const sibling of node.siblings ?? []) {
        if (isSizeGroup(sibling)) {
            const group = buildSizeGroup(sibling, record) as unknown as HTMLElement;
            // Named in `objects`, and not among the siblings: it is no element a caller could place.
            if (sibling.id !== undefined) record.ids.set(sibling.id, group);
            continue;
        }
        if (sibling.id === undefined) {
            throw new Error(
                `the sibling \`${sibling.tag}\` has no id, so nothing could ever ask for it: give it one in the .blp.`,
            );
        }
        siblings.set(sibling.id, buildNode(sibling, record));
    }
    return siblings;
}

/** Every node, its siblings in the same id scope, then the binds and breakpoints that name them. */
function buildTree(node: SharedTreeNode, record: BuildRecord): BuiltTree {
    // ADR 0093 § 2: the whole tree is checked against the capability table before an element is
    // created. A refused `layout` is named with its node and the reason the table gives.
    assertTreeConstructs('adwaita-web', capabilities, node, Object.keys(ARIA_OF));
    if (node.menus !== undefined) record.menus = node.menus;
    const root = buildNode(node, record);
    const siblings = buildSiblings(node, record);
    fillSizeGroups(record);
    for (const reference of record.references) writeReference(reference, record);
    for (const bind of record.binds) bindProperty(bind, record);
    for (const host of record.breakpointHosts) bindBreakpoints(host.el, host.node, record);
    return { root, siblings, objects: new Map(record.ids) };
}

/** A fresh record, with the scope when the caller has one. */
function newRecord(
    scope?: Readonly<Record<string, unknown>>,
    observeSize?: SizeSource,
    template?: TemplateScope,
): BuildRecord {
    return {
        placed: [],
        groups: [],
        references: [],
        extended: [],
        ids: new Map(),
        binds: [],
        breakpointHosts: [],
        disposers: [],
        ...(scope === undefined ? {} : { scope }),
        ...(observeSize === undefined ? {} : { observeSize }),
        ...(template === undefined ? {} : { template, connects: [] }),
    };
}

/** What a setter's target held before any breakpoint wrote it: the member's value or the attribute's. */
type Original = { member: unknown } | { attribute: string | null };

/**
 * ADR 0093's `breakpoints`: each setter's `object` resolves to the element built for that id and
 * the write is the one an authored prop takes. The parent's own box is the size source (a
 * `ResizeObserver`; an Adwaita condition is written against the window, which a page rarely is),
 * and `adwaita-core` picks the breakpoint and the restores.
 *
 * Refused by name, never dropped: a setter whose object is not an id of this tree (`template`
 * included) and a condition the grammar cannot read, which libadwaita would drop silently.
 */
function bindBreakpoints(el: HTMLElement, node: SharedTreeNode, record: BuildRecord): void {
    const definitions = (node.breakpoints ?? []).map((breakpoint) => {
        if (parseBreakpointCondition(breakpoint.condition) === null) {
            throw new Error(
                `<${el.localName}> \`condition ("${breakpoint.condition}")\` is not an Adwaita breakpoint condition.`,
            );
        }
        return {
            condition: breakpoint.condition,
            setters: breakpoint.setters.map((setter) => {
                const object = record.ids.get(setter.object);
                if (object === undefined) {
                    throw new Error(
                        `<${el.localName}> breakpoint setter \`${setter.object}.${setter.property}\` names no object: ` +
                            `nothing in this tree has the id '${setter.object}'.`,
                    );
                }
                return { object, property: setter.property, value: setter.value };
            }),
        };
    });
    const driver = createBreakpointDriver<HTMLElement>(definitions, {
        read(target, property) {
            const member = propertyOf(property);
            const current = (target as unknown as Record<string, unknown>)[member];
            if (typeof current === 'boolean' && isWritable(target, member))
                return { member: current } satisfies Original;
            return { attribute: target.getAttribute(attributeOf(property)) } satisfies Original;
        },
        write(target, property, value) {
            const member = propertyOf(property);
            if (typeof value === 'object' && value !== null && 'member' in value) {
                (target as unknown as Record<string, unknown>)[member] = (value as { member: unknown }).member;
            } else if (typeof value === 'object' && value !== null && 'attribute' in value) {
                const attribute = (value as { attribute: string | null }).attribute;
                if (attribute === null) target.removeAttribute(attributeOf(property));
                else target.setAttribute(attributeOf(property), attribute);
            } else if (typeof value === 'boolean' && isWritable(target, member)) {
                (target as unknown as Record<string, unknown>)[member] = value;
            } else writeProp(target, property, value as string | number | boolean);
        },
    });
    // One `Adw.Breakpoint` per definition, under its id: what a template child is and what
    // `current-breakpoint` answers. The driver does the writes, so these carry no handlers.
    const objects = definitions.map(({ condition }) => new AdwBreakpoint(condition, { onApply: () => {} }));
    for (const [index, { id }] of (node.breakpoints ?? []).entries()) {
        if (id === undefined) continue;
        if (record.ids.has(id))
            throw new Error(`Two objects of this tree carry the id '${id}'; GtkBuilder refuses a duplicate id.`);
        record.ids.set(id, objects[index] as unknown as HTMLElement);
    }
    const window = el as Partial<TemplateBreakpointHost>;
    record.disposers.push(
        (record.observeSize ?? observeAdaptiveSize)(el, (size) => {
            driver.evaluate(size);
            window._applyTemplateBreakpoint?.(driver.current === null ? null : (objects[driver.current] ?? null));
        }),
    );
}

/**
 * ADR 0093's `bindings`, the simple form: the target property takes the source's value now and
 * again on every `notify::<property>` the source dispatches (`G_BINDING_SYNC_CREATE`, which is
 * what GtkBuilder's `bind-flags` default means).
 *
 * Refused by name, never dropped: a source that is not an id of this tree (`template` included),
 * a source element that does not dispatch `notify::<property>`, a target without a writable
 * property, and any flag, which this first slice has not verified. An element dispatches
 * `notify::…` only while connected, so a tree built but never attached follows once, at build.
 */
function bindProperty(bind: PendingBind, record: BuildRecord): void {
    if (record.template !== undefined) return bindThroughEngine(bind, record.template, record);
    const { el, property, source, sourceProperty, flags } = bind;
    const where = `<${el.localName}> \`${property}: bind ${source}.${sourceProperty}\``;
    const from = record.ids.get(source);
    if (from === undefined) {
        throw new Error(`${where} names no object: nothing in this tree has the id '${source}'.`);
    }
    if (flags.length > 0) {
        throw new Error(
            `${where} carries ${flags.join(', ')}: adwaita-web binds the plain form only until each flag is ` +
                'verified against GObject.',
        );
    }
    const notification = `notify::${sourceProperty}`;
    const declared = dispatchedSignalsOf(from);
    const event = declared[notification];
    if (event === undefined) {
        throw new Error(
            `${where}: <${from.localName}> dispatches no '${notification}', so the target would follow the source ` +
                `once and never again. It dispatches: ${Object.keys(declared).join(', ') || 'none'}.`,
        );
    }
    const targetMember = propertyOf(property);
    const sourceMember = propertyOf(sourceProperty);
    if (!isWritable(el, targetMember)) {
        throw new Error(`${where}: <${el.localName}> has no writable property '${targetMember}'.`);
    }
    const follow = () => {
        (el as unknown as Record<string, unknown>)[targetMember] = (from as unknown as Record<string, unknown>)[
            sourceMember
        ];
    };
    follow();
    from.addEventListener(event, follow);
}

/**
 * ADR 0096's `bind` inside the template of a registered class: the `template` source, the flags
 * `bidirectional`, `inverted` and `no-sync-create`, all through the core's engine, which is
 * per-instance and does not care whether an element is connected. An element end is wrapped so
 * a GTK property name reaches its camelCase member ({@link endpointOf}), and a `notify::` on it
 * is made to fire before the first connect (`ensureNotifying`).
 */
function bindThroughEngine(bind: PendingBind, template: TemplateScope, record: BuildRecord): void {
    const { el, property, source, sourceProperty, flags } = bind;
    const where = `<${el.localName}> \`${property}: bind ${source}.${sourceProperty}\``;
    const from = source === 'template' ? template.instance : record.ids.get(source);
    if (from === undefined) {
        throw new Error(`${where} names no object: nothing in this tree has the id '${source}'.`);
    }
    const known = ['bidirectional', 'inverted', 'no-sync-create'];
    const unknown = flags.filter((flag) => !known.includes(flag));
    if (unknown.length > 0) throw new Error(`${where} carries ${unknown.join(', ')}, which is not a bind flag.`);
    if (hasElementApi(el) && !isWritable(el, propertyOf(property))) {
        throw new Error(`${where}: <${el.localName}> has no writable property '${propertyOf(property)}'.`);
    }
    const engineFlags: BindingFlag[] = [];
    if (flags.includes('bidirectional')) engineFlags.push('bidirectional');
    if (flags.includes('inverted')) engineFlags.push('invert-boolean');
    if (!flags.includes('no-sync-create')) engineFlags.push('sync-create');
    template.bind(
        endpointOf(from as HTMLElement) as unknown as GObjectInstance,
        sourceProperty,
        endpointOf(el) as unknown as GObjectInstance,
        property,
        engineFlags,
    );
}

function buildNode(node: SharedTreeNode, record: BuildRecord): HTMLElement {
    // An `extern` node is built by the class the application registered under its name (ADR 0093).
    // `new` and not `createElement`: that one refuses an element whose constructor gave it a class or a
    // child, which is what the constructor of a GTK class does.
    const el = node.extern === true ? newTemplateElement(node.tag) : document.createElement(hostTagOf(node.tag));
    // A template's children talk GObject to the template: `connect`, `emit`, `notify` (ADR 0096).
    if (record.template !== undefined) installElementApi(el);
    // `Gtk.Widget:visible`, which no element spells: a setter's target and an authored `false` need it.
    installVisible(el);
    // The id is how the TypeScript beside a `.blp` reaches this element
    // (`root.querySelector('#…')`), the counterpart of `InternalChildren` on GTK.
    if (node.id !== undefined) {
        if (record.ids.has(node.id)) {
            throw new Error(`Two nodes of this tree carry the id '${node.id}'; GtkBuilder refuses a duplicate id.`);
        }
        el.id = node.id;
        record.ids.set(node.id, el);
    }
    collectNode(el, node, record);
    writeLook(el, node, record);
    bindSignals(el, node, record);
    if (node.extensions !== undefined) record.extended.push({ el, node });
    for (const child of buildChildren(el, node, record)) el.append(child);
    return el;
}

/** What a node asks to be wired once every id exists: its binds and its breakpoints. */
function collectNode(el: HTMLElement, node: SharedTreeNode, record: BuildRecord): void {
    for (const [property, binding] of Object.entries(node.bindings ?? {})) {
        if (property === 'sensitive') installSensitive(el);
        record.binds.push({
            el,
            property,
            source: binding.source,
            sourceProperty: binding.property,
            flags: binding.flags ?? [],
        });
    }
    if (node.breakpoints !== undefined) record.breakpointHosts.push({ el, node });
}

/** The properties whose value is another widget, which a `.blp` names by its id. */
const WIDGET_PROPERTIES: ReadonlySet<string> = new Set([
    'activatable-widget',
    'default-widget',
    'focus-widget',
    'group',
    'key-capture-widget',
    'mnemonic-widget',
    'stack',
]);

/**
 * `stack: pages;` as the widget itself. The id alone would be looked up in the document, where every
 * instance of the template has one of that name, and an element that takes no string would throw.
 */
function writeReference({ el, prop, id }: PendingReference, record: BuildRecord): void {
    const widget = record.ids.get(id);
    const element = el instanceof HTMLElement ? el : null;
    if (widget === undefined) {
        const holder = element === null ? el.constructor.name : `<${element.localName}>`;
        throw new Error(`${holder} \`${prop}: ${id}\` names nothing in this tree.`);
    }
    const member = propertyOf(prop);
    // A tree outside a template is in the document once, and its markup says the same id.
    if (element === null || (record.template !== undefined && isWritable(el, member)))
        (el as Record<string, unknown>)[member] = widget;
    else writeProp(element, prop, id);
}

/**
 * What a node looks like: its authored properties, style classes and extensions. Separate from the
 * rest because a custom element may not gain attributes or children in its constructor, which is
 * where a registered class's host is built (see {@link buildTemplateTree}).
 */
function writeLook(el: HTMLElement, node: SharedTreeNode, record: BuildRecord, built = false): void {
    const { menus } = record;
    // A menu is a value, not an attribute: the id the projection keeps would parse as no menu.
    for (const [prop, value] of Object.entries(node.props ?? {})) {
        if (prop === 'menu-model') continue;
        if (typeof value === 'string' && WIDGET_PROPERTIES.has(prop)) {
            const reference = { el, prop, id: value };
            if (built) writeReference(reference, record);
            else record.references.push(reference);
            continue;
        }
        writeProp(el, prop, value);
    }
    // `buildMenu`, because since ADR 0128 `menuModel` is a real `Gio.MenuModel` and a tree
    // written at it is refused the way GJS refuses one. `menuAssignments` stays a tree walker
    // — it resolves a `menu-model: id` against the file's `menus` — so the model is built
    // here, at the one place the resolved tree becomes a widget's property.
    for (const [prop, model] of menuAssignments(node, menus)) {
        (el as unknown as Record<string, unknown>)[propertyOf(prop)] = buildMenu(model);
    }
    // `styleClasses` is `GtkWidget:css-classes`, and this renderer's door for it is the
    // `class` attribute — what `.title-1`, `.dimmed` and `.card` select on. Unread, a
    // `.blp`'s `styles ["title-1"]` reached the tree and never the page.
    if (node.styleClasses !== undefined && node.styleClasses.length > 0) el.classList.add(...node.styleClasses);
    writeExtensions(el, node);
    writeAccessibility(el, node);
}

/**
 * The `accessibility { }` names this renderer has a door for, and the ARIA attribute each is.
 * The rest (states, relations, `row-index`, …) are refused by name before the build, in
 * {@link assertTreeConstructs}: no element here reads them, so they would be dropped.
 */
const ARIA_OF: Readonly<Record<string, string>> = {
    label: 'aria-label',
    description: 'aria-description',
};

/**
 * `accessibility { label; description; }` as the host's `aria-label` / `aria-description`.
 * Written after the props, so an element that derives a name from its tooltip sees the
 * authored one first; an element whose role lives on an inner control forwards both
 * (`accessible.ts`).
 */
function writeAccessibility(el: HTMLElement, node: SharedTreeNode): void {
    for (const [name, entry] of Object.entries(node.accessibility ?? {})) {
        el.setAttribute(ARIA_OF[name], String(entry.value));
    }
}

/** The `GtkGridLayoutChild` properties `layout { }` may carry, and the CSS Grid line each one is. */
const GRID_CELL: Readonly<Record<string, { property: 'gridRow' | 'gridColumn'; span: boolean }>> = {
    row: { property: 'gridRow', span: false },
    column: { property: 'gridColumn', span: false },
    'row-span': { property: 'gridRow', span: true },
    'column-span': { property: 'gridColumn', span: true },
};

/**
 * ADR 0092's `layout { }`: the child's cell in a `Gtk.Grid`. GTK counts from 0 and CSS Grid from 1,
 * and a span is `span N` after the start line. The one layout manager here is the grid, so a
 * layout under any other parent, a key the grid child has no spelling for, or a value that is not
 * a whole number is REFUSED by name: the cell would otherwise be dropped at exit 0.
 */
function writeGridCell(parent: HTMLElement, childEl: HTMLElement, child: SharedTreeNode): void {
    const layout = child.layout ?? {};
    if (parent.localName !== 'gtk-grid') {
        throw new Error(
            `layout (${Object.keys(layout).join(', ')}) on \`${child.tag}\` under \`${parent.localName}\`: ` +
                "this renderer's only layout manager is the grid, so the placement would be dropped.",
        );
    }
    const cell = { row: 0, column: 0, 'row-span': 1, 'column-span': 1 } as Record<string, number>;
    for (const [key, value] of Object.entries(layout)) {
        if (GRID_CELL[key] === undefined) {
            throw new Error(
                `layout \`${key}\` on \`${child.tag}\` reaches nothing: a grid child takes ` +
                    `${Object.keys(GRID_CELL).join(', ')}.`,
            );
        }
        if (typeof value !== 'number' || !Number.isInteger(value)) {
            throw new Error(`layout \`${key}: ${String(value)}\` on \`${child.tag}\` is not a whole number.`);
        }
        cell[key] = value;
    }
    childEl.style.gridRow = `${cell.row + 1} / span ${cell['row-span']}`;
    childEl.style.gridColumn = `${cell.column + 1} / span ${cell['column-span']}`;
}

interface ObjectClass {
    new (): object;
    readonly emittedSignals?: readonly string[];
}

/** The nodes that are objects a widget takes, not elements (`takeBuiltObject`). */
const OBJECT_CLASSES: Readonly<Record<string, ObjectClass>> = {
    AdwSpinnerPaintable: SpinnerPaintable,
    GtkEventControllerFocus: EventControllerFocus,
    GtkEventControllerKey: EventControllerKey,
    GtkGestureDrag: GestureDrag,
    GtkShortcut: Shortcut,
    GtkShortcutController: ShortcutController,
    GtkTextBuffer: GtkTextBuffer,
};

/** The object a node is, with the properties a template writes on one of its class. */
function constructObject(objectClass: ObjectClass, node: SharedTreeNode, record: BuildRecord): object {
    const { children = [], props = {} } = node;
    const refused = Object.keys({ ...node.bindings, ...node.extensions });
    const shortcut = shortcutObject(node.tag, props);
    const object = shortcut ?? new objectClass();
    if (object instanceof SpinnerPaintable) {
        for (const [prop, id] of Object.entries(props)) {
            if (prop === 'widget') record.references.push({ el: object, prop, id: String(id) });
            else refused.push(prop);
        }
    } else if (shortcut === null) refused.push(...Object.keys(props));
    // `gtk_shortcut_controller_add_child`: its children are the shortcuts it holds.
    if (object instanceof ShortcutController && children.every((child) => child.tag === 'GtkShortcut')) {
        for (const child of children) object.add_shortcut(buildObject(Shortcut, child, record) as Shortcut);
    } else if (children.length > 0) refused.push('children');
    if (refused.length > 0) {
        throw new Error(`\`${node.tag}\` takes a signal handler and an id here, not ${refused.join(', ')}.`);
    }
    return object;
}

/** An object of the template that is no element: its properties, its id and its handlers. */
function buildObject(objectClass: ObjectClass, node: SharedTreeNode, record: BuildRecord): object {
    const object = constructObject(objectClass, node, record);
    if (node.id !== undefined) {
        if (record.ids.has(node.id)) {
            throw new Error(`Two nodes of this tree carry the id '${node.id}'; GtkBuilder refuses a duplicate id.`);
        }
        // The id map is how `InternalChildren` reaches any object of a template, element or not.
        record.ids.set(node.id, object as unknown as HTMLElement);
    }
    for (const signal of node.signals ?? []) {
        // A GObject class refuses an unknown signal in `connect` itself.
        if (objectClass.emittedSignals?.includes(signal.name) === false) {
            throw new Error(`\`${node.tag}\` declares no signal '${signal.name}'.`);
        }
        const connectable = object as { connect(name: string, handler: (...args: unknown[]) => unknown): number };
        if (record.template !== undefined) {
            connectable.connect(signal.name, record.template.handler(signal.handler, { flags: signal.flags }));
            continue;
        }
        const handler = record.scope?.[signal.handler];
        if (typeof handler !== 'function') {
            throw new Error(`the tree binds the handler '${signal.handler}', which the scope does not have.`);
        }
        connectable.connect(signal.name, (...args) => handler.apply(record.scope, args));
    }
    return object;
}

/** The built children of `node`, placed (`page`, `slot`) but not yet appended to `el`. */
function buildChildren(el: HTMLElement, node: SharedTreeNode, record: BuildRecord): HTMLElement[] {
    const built: HTMLElement[] = [];
    for (const child of node.children ?? []) {
        const objectClass = OBJECT_CLASSES[child.tag];
        if (objectClass !== undefined) {
            const object = buildObject(objectClass, child, record);
            if (!takeBuiltObject(el, object, child.slot, webPlatformHost)) {
                throw new Error(`\`${child.tag}\` has no place in <${el.localName}>.`);
            }
            continue;
        }
        const childEl = buildNode(child, record);
        if (child.layout !== undefined) writeGridCell(el, childEl, child);
        if (child.page !== undefined) writePage(el, childEl, child);
        if (child.slot !== undefined) {
            childEl.setAttribute('slot', child.slot);
            record.placed.push({ parent: el, child: childEl, slot: child.slot });
        }
        built.push(childEl);
    }
    return built;
}

/** A template tree built for a registered class: its children are not attached, its look is not written. */
export interface BuiltTemplateTree {
    readonly children: HTMLElement[];
    /** Every object the template names with an `id`. */
    readonly objects: Record<string, HTMLElement>;
    /** Writes the root's own properties, classes and extensions onto the host — at its first connect. */
    finish(): void;
}

/**
 * The template of a registered class (ADR 0096 § 3), built into `host`: children created and wired
 * to their handlers and binds through `scope`, none appended and nothing written to `host`'s
 * attributes, because `host` is still inside its constructor. `finish` and the caller's own append
 * belong to the first `connectedCallback`.
 *
 * Objects written beside the template (`Adw.AlertDialog dialog { }`, `$Learn learn { }`) are built in
 * the same id scope and named in `objects`, which is what `InternalChildren` and `Children` read —
 * `gtk_widget_class_bind_template_child` reaches any object id of the template's builder. They are
 * not in `children`: a sibling is an independent object, placed by the class or not at all.
 */
export function buildTemplateTree(source: SharedTreeNode, scope: TemplateScope, host: HTMLElement): BuiltTemplateTree {
    const tree = translatedTree(source, registeredDefaultTranslate());
    assertTreeConstructs('adwaita-web', capabilities, tree, Object.keys(ARIA_OF));
    const record = newRecord(undefined, undefined, scope);
    record.menus = tree.menus;
    if (tree.id !== undefined) record.ids.set(tree.id, host);
    collectNode(host, tree, record);
    bindSignals(host, tree, record);
    const children = buildChildren(host, tree, record);
    buildSiblings(tree, record);
    fillSizeGroups(record);
    for (const reference of record.references) writeReference(reference, record);
    for (const connect of record.connects ?? []) connect();
    for (const bind of record.binds) bindProperty(bind, record);
    for (const breakpointHost of record.breakpointHosts) {
        bindBreakpoints(breakpointHost.el, breakpointHost.node, record);
    }
    return { children, objects: Object.fromEntries(record.ids), finish: () => writeLook(host, tree, record, true) };
}

/**
 * ADR 0093's `signals`: each handler NAME is looked up on the scope the builder was handed and
 * listened for as the DOM event the element declares for that GTK signal.
 *
 * Refused by name, never dropped: a missing scope or handler (as `Gtk.Builder` refuses one), a
 * signal the element does not declare, and the `swapped`, `after` and `object` forms, which this
 * first slice has not verified against GTK's argument order and emission phase.
 */
function bindSignals(el: HTMLElement, node: SharedTreeNode, record: BuildRecord): void {
    const declared = dispatchedSignalsOf(el);
    for (const signal of node.signals ?? []) {
        const name = signal.detail === undefined ? signal.name : `${signal.name}::${signal.detail}`;
        const event = declared[name];
        if (event === undefined) {
            throw new Error(
                `<${el.localName}> declares no signal '${name}', so the handler '${signal.handler}' would never ` +
                    `run. It dispatches: ${Object.keys(declared).join(', ') || 'none'}.`,
            );
        }
        if (record.template !== undefined) {
            if (signal.flags?.includes('after') === true) {
                throw new Error(
                    `the handler '${signal.handler}' for '${name}' uses after, which is not in the GObject subset.`,
                );
            }
            const template = record.template;
            // `object=` is resolved when the whole tree exists, as `gtk_builder_connect_signals` does: it may
            // name a node built after this one, or a sibling object written beside the template.
            record.connects!.push(() => {
                const object =
                    signal.object === undefined
                        ? undefined
                        : signal.object === 'template'
                          ? template.instance
                          : record.ids.get(signal.object);
                if (signal.object !== undefined && object === undefined) {
                    throw new Error(
                        `the handler '${signal.handler}' for '${name}' names the object '${signal.object}', which nothing in this tree has.`,
                    );
                }
                (el as unknown as GObjectInstance).connect(
                    name,
                    template.handler(signal.handler, { object, flags: signal.flags }),
                );
            });
            continue;
        }
        if (signal.object !== undefined || (signal.flags?.length ?? 0) > 0) {
            throw new Error(
                `the handler '${signal.handler}' for '${name}' uses ${signal.object === undefined ? '' : 'an object '}` +
                    `${(signal.flags ?? []).join(', ')}: adwaita-web binds plain handlers only until each of those ` +
                    'is verified against GTK.',
            );
        }
        const handler = record.scope?.[signal.handler];
        if (typeof handler !== 'function') {
            throw new Error(
                `the tree binds the handler '${signal.handler}' for '${name}', and the scope ` +
                    `${record.scope === undefined ? 'was not given (pass `scope`)' : 'has no such function'}.`,
            );
        }
        el.addEventListener(event, (domEvent) => handler.call(record.scope, domEvent));
    }
}

/**
 * ADR 0072's `extensions`, written in the markup this package already reads for each.
 *
 * `strings` is the `strings` attribute, a JSON array — `Gtk.StringList:strings` is a real
 * property, and JSON is how `model` is written on the two elements that take the list (see
 * `string-list-slot.ts`). `responses` are `<adw-alert-response>` children, the markup
 * spelling of GtkBuilder's `<response>` that `<adw-alert-dialog>` consumes at connect. A
 * translatable string was looked up before the build (`translatedTree`).
 */
function writeExtensions(el: HTMLElement, node: SharedTreeNode): void {
    const strings = node.extensions?.strings;
    if (strings !== undefined) el.setAttribute('strings', JSON.stringify(strings.map((string) => string.value)));
    for (const response of node.extensions?.responses ?? []) {
        const responseEl = document.createElement('adw-alert-response');
        responseEl.id = response.id;
        if (response.appearance !== undefined) responseEl.setAttribute('appearance', response.appearance);
        if (response.enabled === false) responseEl.setAttribute('enabled', 'false');
        responseEl.textContent = response.label;
        el.append(responseEl);
    }
}

/** The response API an element answers to — `<adw-alert-dialog>`'s, named after libadwaita's. */
interface ResponseReader {
    get_response_label(id: string): string | null;
    get_response_appearance(id: string): string | null;
    get_response_enabled(id: string): boolean;
}

/**
 * An extension the realised element did not take is refused, after connect, like a slot.
 *
 * Both doors are markup the ELEMENT consumes, so writing them proves nothing: an element that
 * has no `model` slot, or is not a dialog, leaves the list or the responses where the builder
 * put them, and the widget renders empty at exit 0. So each is read back off the element. A
 * string list must have been consumed (it is data and leaves the tree when taken); every
 * response must be registered with the label, appearance and enabled state the tree authored.
 */
function refuseUnheldExtensions(extended: readonly ExtendedNode[]): void {
    for (const { el, node } of extended) {
        if (node.extensions?.strings !== undefined && el.isConnected) {
            const parent = el.parentElement?.localName ?? 'nothing';
            throw new Error(
                `<${parent}> did not take the <${el.localName}> authored at "${el.getAttribute('slot') ?? ''}", so ` +
                    `its ${node.extensions.strings.length} string(s) reach no list.`,
            );
        }
        const reader = el as unknown as Partial<ResponseReader>;
        for (const response of node.extensions?.responses ?? []) {
            const held =
                typeof reader.get_response_label === 'function' &&
                reader.get_response_label(response.id) === response.label &&
                reader.get_response_appearance?.(response.id) === (response.appearance ?? 'default') &&
                reader.get_response_enabled?.(response.id) === (response.enabled ?? true);
            if (!held) {
                throw new Error(
                    `<${el.localName}> did not register the response "${response.id}" as authored, so the ` +
                        'dialog would show without it.',
                );
            }
        }
    }
}

/**
 * A placement the element has no destination for is refused BY NAME, after connect.
 *
 * `bindSlottedChildren` copies the NATIVE assignment algorithm — an unmatched `slot=` name
 * is assigned nowhere and the child visibly stays put — which is right for hand-written
 * markup and is not a report. An authored tree is a claim about where a widget goes, so the
 * builder that realises one has to say when the renderer could not honour it; a widget
 * silently left beside its destination is the defect this whole path was measured on.
 *
 * The element's own `slots` declaration is the answer, never a list kept here: an element
 * that binds a slot enrols itself in this refusal, and one that stops binding drops out of
 * it visibly.
 *
 * AN ELEMENT THIS PACKAGE DOES NOT DEFINE IS NOT REFUSED, and that exemption is narrow on
 * purpose. An undefined element has exactly ONE destination — itself — so a placement
 * cannot land anywhere but where the tree authored it; what such a tree is really missing
 * is the WIDGET, which is a wider gap than a slot and not this refusal's claim to make.
 * (It was `AdwApplicationWindow`, which `showcases/gtk/effect-adw-services/src/window.blp`
 * roots at while this package had no element for it. That element now exists, so the live
 * case is the opposite one: `<adw-window>` and `<adw-application-window>` both declare
 * `content`, which is what that file's `content:` becomes.) A DEFINED element that routes
 * no named slot is refused like any other: it built a structure and chose not to route
 * into it, so a name it does not have would leave the child beside that structure.
 */
function refuseUnknownSlots(placed: readonly PlacedChild[]): void {
    for (const { parent, child, slot } of placed) {
        if (customElements.get(parent.localName) === undefined) continue;
        const binding = slottedChildrenOf(parent);
        const known = (binding?.slots ?? []).map((declared) => declared.name).filter((name) => name !== undefined);
        if (known.includes(slot)) continue;
        throw new Error(
            `<${parent.localName}> has no slot "${slot}", so the authored <${child.localName}> has nowhere ` +
                `to go. Known slots: ${known.length > 0 ? known.join(', ') : 'none — it routes no named slot'}.`,
        );
    }
}

/** A tree {@link mountSharedTree} built and connected. */
export interface MountedSharedTree {
    /** The authored root — connected, so every custom element under it has upgraded and run. */
    root: HTMLElement;
    /** Disconnects the tree, and discards the mount point when this call made one. */
    unmount: () => void;
}

/** What {@link mountSharedTree} takes beside the tree. */
export interface MountOptions {
    /** The object a handler NAME is looked up on (ADR 0093 § 3). */
    scope?: Readonly<Record<string, unknown>>;
    /** The size source a `breakpoints` node is driven from. */
    observeSize?: SizeSource;
    /**
     * Where the root is appended — a showcase's own container, which then lays the window out.
     * Without it the tree gets a fresh host `<div>` in `document.body`, discarded on `unmount`.
     */
    into?: HTMLElement;
}

/**
 * {@link buildSharedTree}, attached under a fresh host `<div>` in `document.body` so the tree
 * — and every custom element in it — is REAL rather than merely constructed. This is the
 * instantiation half a caller reading the corpus's elements normally wants; a bare
 * `buildSharedTree` is for a caller that already has somewhere of its own to attach it.
 */
export function mountSharedTree(node: SharedTreeNode, options: MountOptions = {}): MountedSharedTree {
    refuseSiblings(node, 'mountSharedTree');
    const { into } = options;
    const host = into ?? document.createElement('div');
    const record = newRecord(options.scope, options.observeSize);
    const root = buildSharedTree(node, record);
    host.append(root);
    if (into === undefined) document.body.append(host);
    const discard = () => (into === undefined ? host : root).remove();
    // After the append, because that is what upgrades the elements and runs the binds the
    // refusal reads; before the return, because a caller handed a tree back has no way left
    // to tell a placement that was honoured from one that was dropped.
    try {
        refuseUnknownSlots(record.placed);
        refuseUnheldExtensions(record.extended);
    } catch (error) {
        for (const dispose of record.disposers) dispose();
        discard();
        throw error;
    }
    return {
        root,
        unmount: () => {
            for (const dispose of record.disposers) dispose();
            discard();
        },
    };
}

/**
 * A `page` as the attributes `<gtk-notebook>` (`tab-label`) and `<gtk-stack>` (`name`, `title`)
 * read off their children. Any other parent is refused by name: the attributes would be written
 * and read by nobody.
 */
function writePage(parent: HTMLElement, child: HTMLElement, node: SharedTreeNode): void {
    const { page } = node;
    if (parent.localName === 'gtk-notebook') {
        if (page?.label !== undefined) child.setAttribute('tab-label', page.label);
    } else if (parent.localName === 'gtk-stack') {
        if (page?.name !== undefined) child.setAttribute('name', page.name);
        if (page?.label !== undefined) child.setAttribute('title', page.label);
    } else {
        throw new Error(
            `adwaita-web's shared-tree builder: <${node.tag}> has a page, and <${parent.localName}> has no pages.`,
        );
    }
}
