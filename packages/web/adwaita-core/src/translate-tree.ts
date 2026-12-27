// The strings a `.blp` marks with `_()` / `C_()`, looked up before a renderer builds the tree.
//
// GtkBuilder translates while it parses (`_gtk_builder_parser_translate`, gtkbuilderparser.c), so no
// widget ever sees the source text. Done on the TREE and not where each value is written, a builder
// has one place to call and cannot forget one: props, accessible names, string lists, responses,
// breakpoint setters and menu labels.

import type { SharedTreeNode } from './conformance/shared-trees.js';
import type { DefaultTranslate } from './default-translate.js';

interface Marked {
    readonly translatable?: { readonly context?: string };
}

/** `entry` with the string at `key` looked up, and without the mark: a second pass changes nothing. */
function lookedUp<T extends Marked>(entry: T, key: keyof T, translate: DefaultTranslate): T {
    const { translatable, ...rest } = entry;
    const text = entry[key];
    if (translatable === undefined || typeof text !== 'string') return entry;
    return { ...rest, [key]: translate(text, translatable.context) } as unknown as T;
}

/** A projected menu with its labels looked up. */
export function translatedMenu(items: readonly unknown[], translate: DefaultTranslate): readonly unknown[] {
    return items.map((item) => {
        if (typeof item !== 'object' || item === null) return item;
        const node = lookedUp(item as Marked & { label?: string; items?: readonly unknown[] }, 'label', translate);
        return node.items === undefined ? node : { ...node, items: translatedMenu(node.items, translate) };
    });
}

function mapped<V>(record: Readonly<Record<string, V>>, map: (value: V, key: string) => V): Record<string, V> {
    const out: Record<string, V> = {};
    for (const key of Object.keys(record)) out[key] = map(record[key]!, key);
    return out;
}

function translatedNode(node: SharedTreeNode, translate: DefaultTranslate): SharedTreeNode {
    const { translatable, ...out } = { ...node } as { -readonly [K in keyof SharedTreeNode]: SharedTreeNode[K] };
    if (node.props !== undefined && translatable !== undefined) {
        out.props = mapped(node.props, (value, name) => {
            const mark = translatable[name];
            return mark && typeof value === 'string' ? translate(value, mark.context) : value;
        });
    }
    if (node.accessibility !== undefined) {
        out.accessibility = mapped(node.accessibility, (entry) => lookedUp(entry, 'value', translate));
    }
    if (node.extensions !== undefined) {
        const { strings, responses } = node.extensions;
        out.extensions = {
            ...node.extensions,
            ...(strings && { strings: strings.map((entry) => lookedUp(entry, 'value', translate)) }),
            ...(responses && { responses: responses.map((entry) => lookedUp(entry, 'label', translate)) }),
        };
    }
    if (node.breakpoints !== undefined) {
        out.breakpoints = node.breakpoints.map((breakpoint) => ({
            ...breakpoint,
            setters: breakpoint.setters.map((setter) => lookedUp(setter, 'value', translate)),
        }));
    }
    if (node.siblings !== undefined) out.siblings = node.siblings.map((sibling) => translatedNode(sibling, translate));
    if (node.children !== undefined) out.children = node.children.map((child) => translatedNode(child, translate));
    return out;
}

let cachedFor: DefaultTranslate | undefined;
let cache = new WeakMap<SharedTreeNode, SharedTreeNode>();

/**
 * `tree` with every marked string looked up through `translate`; the tree itself without one.
 *
 * Menus stay marked: `menuAssignments` looks them up for every renderer. Kept per tree, because a
 * template is built once per list row; another `translate` starts over.
 */
export function translatedTree(tree: SharedTreeNode, translate: DefaultTranslate | undefined): SharedTreeNode {
    if (translate === undefined) return tree;
    if (translate !== cachedFor) {
        cachedFor = translate;
        cache = new WeakMap();
    }
    let translated = cache.get(tree);
    if (translated === undefined) {
        translated = translatedNode(tree, translate);
        cache.set(tree, translated);
    }
    return translated;
}
