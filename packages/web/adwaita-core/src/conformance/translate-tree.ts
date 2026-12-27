// A template with a marked string in every place that may hold one, before and after the lookup.

import type { SharedTreeNode } from './shared-trees.js';

/** What the vectors look strings up with: the context, then the text in capitals. */
export const SHOUT = (text: string, context?: string): string => (context ?? '') + text.toUpperCase();

export const MARKED_TREE: SharedTreeNode = {
    tag: 'AdwActionRow',
    props: { title: 'Open', subtitle: 'open', 'icon-name': 'open' },
    translatable: { title: {}, subtitle: { context: 'state:' } },
    accessibility: { label: { value: 'name', translatable: {} }, description: { value: 'plain' } },
    breakpoints: [
        { condition: 'max-width: 1px', setters: [{ object: 'a', property: 'label', value: 'less', translatable: {} }] },
    ],
    children: [
        { tag: 'GtkStringList', extensions: { strings: [{ value: 'one', translatable: {} }, { value: 'two' }] } },
        {
            tag: 'AdwAlertDialog',
            extensions: { responses: [{ id: 'close', label: 'close', translatable: {}, appearance: 'suggested' }] },
        },
    ],
    siblings: [{ tag: 'GtkLabel', props: { label: 'beside' }, translatable: { label: {} } }],
};

/**
 * `MARKED_TREE` through `SHOUT`.
 *
 * CORE-ONLY: a renderer draws the outcome and never sees this tree; each builder has a spec for that.
 */
export const TRANSLATED_TREE: SharedTreeNode = {
    tag: 'AdwActionRow',
    props: { title: 'OPEN', subtitle: 'state:OPEN', 'icon-name': 'open' },
    accessibility: { label: { value: 'NAME' }, description: { value: 'plain' } },
    breakpoints: [{ condition: 'max-width: 1px', setters: [{ object: 'a', property: 'label', value: 'LESS' }] }],
    children: [
        { tag: 'GtkStringList', extensions: { strings: [{ value: 'ONE' }, { value: 'two' }] } },
        {
            tag: 'AdwAlertDialog',
            extensions: { responses: [{ id: 'close', label: 'CLOSE', appearance: 'suggested' }] },
        },
    ],
    siblings: [{ tag: 'GtkLabel', props: { label: 'BESIDE' } }],
};
