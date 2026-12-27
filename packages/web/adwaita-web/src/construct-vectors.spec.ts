// ADR 0093: this renderer's `./capabilities` table held to `CONSTRUCT_VECTORS` through the real
// tree builder and the elements it mounts.

import {
    BREAKPOINT_VECTOR_SIZES,
    CONSTRUCT_VECTORS,
    EXTERN_VECTOR_CLASS,
    driveConstructVectors,
    type ConstructVector,
    type SharedTreeNode,
} from '@gjsify/adwaita-core/conformance';
import { GjsifyOptionList } from '@gjsify/adwaita-core';
import { describe, expect, it } from '@gjsify/unit';

import type { AdwAlertDialog } from './elements/adw-alert-dialog.js';
import { capabilities } from './capabilities.mjs';
import { buildSharedTree, buildWithSiblings, mountSharedTree } from './shared-tree-builder.js';
import { registerTemplateClass } from './template-classes.js';

const vector = (kind: string) => CONSTRUCT_VECTORS.find((each) => each.kind === kind)!.tree;

class CorpusExtern extends HTMLElement {}
customElements.define('corpus-extern', CorpusExtern);
registerTemplateClass(EXTERN_VECTOR_CLASS, 'corpus-extern');

function observe(vector: ConstructVector): unknown {
    if (vector.kind === 'sibling-object') {
        let feed: ((size: { width: number; height: number }) => void) | undefined;
        const { root, siblings } = buildWithSiblings(vector.tree, {
            observeSize: (_element, onSize) => {
                feed = onSize;
                return () => {};
            },
        });
        const beside = siblings.get('beside')!;
        return {
            insideRoot: root.contains(beside) || beside.parentElement !== null,
            label: BREAKPOINT_VECTOR_SIZES.map((size) => {
                feed!(size);
                return beside.getAttribute('label');
            }),
        };
    }
    if (vector.kind === 'widgets') {
        const group = buildWithSiblings(vector.tree).objects.get('group') as unknown as { get_widgets(): Element[] };
        return group.get_widgets().map((widget) => widget.id);
    }
    if (vector.kind === 'layout') {
        // CSS Grid lines count from 1, GTK cells from 0: `2 / span 2` is column 1, columnSpan 2.
        const start = (line: string) => Number(line.split(' / ')[0]) - 1;
        const span = (line: string) => Number(line.split('span ')[1]);
        return [...buildSharedTree(vector.tree).children].map((child) => {
            const { gridRow, gridColumn } = (child as HTMLElement).style;
            return { row: start(gridRow), column: start(gridColumn), columnSpan: span(gridColumn) };
        });
    }
    if (vector.kind === 'page') {
        const stack = buildSharedTree(vector.tree);
        return [{ name: stack.children[0]!.getAttribute('name'), title: stack.children[0]!.getAttribute('title') }];
    }
    if (vector.kind === 'signal') {
        let calls = 0;
        const { root, unmount } = mountSharedTree(vector.tree, {
            scope: {
                onClicked: () => {
                    calls++;
                },
            },
        });
        try {
            root.querySelector('#pressed')!.dispatchEvent(new Event('click'));
            return [{ handler: 'onClicked', calls }];
        } finally {
            unmount();
        }
    }
    if (vector.kind === 'bind') {
        const { root, unmount } = mountSharedTree(vector.tree);
        try {
            const source = root.querySelector('#source') as unknown as { active: boolean };
            const target = root.querySelector('#target') as unknown as { active: boolean };
            const afterBuild = target.active;
            source.active = true;
            return { afterBuild, afterSourceOn: target.active };
        } finally {
            unmount();
        }
    }
    if (vector.kind === 'breakpoint') {
        let feed: ((size: { width: number; height: number }) => void) | undefined;
        const { root, unmount } = mountSharedTree(vector.tree, {
            observeSize: (_element, onSize) => {
                feed = onSize;
                return () => {};
            },
        });
        try {
            return BREAKPOINT_VECTOR_SIZES.map((size) => {
                feed!(size);
                return root.querySelector('#caption')!.getAttribute('label');
            });
        } finally {
            unmount();
        }
    }
    if (vector.kind === 'extern') {
        return [...buildSharedTree(vector.tree).children].map((child) => ({
            id: child.id,
            builtByRegisteredClass: child instanceof CorpusExtern,
        }));
    }
    const { root, unmount } = mountSharedTree(vector.tree);
    try {
        if (vector.kind === 'accessibility') {
            // Read off the inner `<button>`, the one that carries the role and is announced.
            const control = (root.querySelector('#described') as unknown as { button: HTMLButtonElement }).button;
            return [
                { label: control.getAttribute('aria-label'), description: control.getAttribute('aria-description') },
            ];
        }
        if (vector.kind === 'strings') {
            return [...root.querySelectorAll('option, .adw-drop-down-item-label')].map((node) => node.textContent);
        }
        const dialog = root as unknown as AdwAlertDialog;
        return (vector.tree.extensions?.responses ?? []).map(({ id }) => ({
            id,
            label: dialog.get_response_label(id),
            appearance: dialog.get_response_appearance(id),
            enabled: dialog.get_response_enabled(id),
        }));
    } finally {
        unmount();
    }
}

export const AdwConstructVectorsTest = async () => {
    await driveConstructVectors(
        { name: 'adwaita-web', capabilities, vectors: CONSTRUCT_VECTORS, observe },
        { describe, it, expect },
    );
    await describe('adwaita-web: template classes and handlers (ADR 0093)', async () => {
        await it('refuses an extern name nothing registered, naming it', () => {
            expect(() =>
                buildSharedTree({ tag: 'GtkBox', children: [{ tag: 'NobodyRegisteredThis', extern: true }] }),
            ).toThrow("'$NobodyRegisteredThis'");
        });
        await it('refuses a second tag under a registered name', () => {
            expect(() => registerTemplateClass(EXTERN_VECTOR_CLASS, 'corpus-extern-two')).toThrow('already registered');
        });
        await it('refuses a registered tag nothing defined, naming it', () => {
            registerTemplateClass('CorpusUndefinedTag', 'corpus-undefined-tag');
            expect(() =>
                buildSharedTree({ tag: 'GtkBox', children: [{ tag: 'CorpusUndefinedTag', extern: true }] }),
            ).toThrow('nothing has defined');
        });
        await it('refuses a signal handler the scope lacks, naming it', () => {
            const tree = vector('signal');
            expect(() => mountSharedTree(tree)).toThrow("'onClicked'");
            expect(() => mountSharedTree(tree, { scope: {} })).toThrow('has no such function');
        });
        await it('refuses a signal the element does not declare, and the forms it has not verified', () => {
            const on = (signal: NonNullable<SharedTreeNode['signals']>[number]): SharedTreeNode => ({
                tag: 'GtkBox',
                children: [{ tag: 'GtkButton', signals: [signal] }],
            });
            const scope = { onX: () => {} };
            expect(() => mountSharedTree(on({ name: 'toggled', handler: 'onX' }), { scope })).toThrow(
                "no signal 'toggled'",
            );
            expect(() => mountSharedTree(on({ name: 'clicked', handler: 'onX', flags: ['after'] }), { scope })).toThrow(
                'plain handlers only',
            );
            expect(() => mountSharedTree(on({ name: 'clicked', handler: 'onX', object: 'a' }), { scope })).toThrow(
                'plain handlers only',
            );
        });
        await it('runs a CheckButton `toggled` handler on a click and on a programmatic change', () => {
            let calls = 0;
            const { root, unmount } = mountSharedTree(
                {
                    tag: 'GtkBox',
                    children: [
                        { tag: 'GtkCheckButton', id: 'box', signals: [{ name: 'toggled', handler: 'onToggled' }] },
                    ],
                },
                { scope: { onToggled: () => calls++ } },
            );
            try {
                const box = root.querySelector('#box') as unknown as HTMLElement & { active: boolean };
                box.click();
                expect(box.active).toBe(true);
                box.active = false;
                expect(calls).toBe(2);
            } finally {
                unmount();
            }
        });
        await it('makes a bind follow a CheckButton `active`', () => {
            const { root, unmount } = mountSharedTree({
                tag: 'GtkBox',
                children: [
                    { tag: 'GtkCheckButton', id: 'box' },
                    {
                        tag: 'GtkToggleButton',
                        id: 'target',
                        bindings: { active: { source: 'box', property: 'active' } },
                    },
                ],
            });
            try {
                const target = root.querySelector('#target') as unknown as { active: boolean };
                expect(target.active).toBe(false);
                (root.querySelector('#box') as HTMLElement).click();
                expect(target.active).toBe(true);
            } finally {
                unmount();
            }
        });
        await it('makes a bind follow a Switch `active`', () => {
            const { root, unmount } = mountSharedTree({
                tag: 'GtkBox',
                children: [
                    { tag: 'GtkSwitch', id: 'source' },
                    { tag: 'GtkSwitch', id: 'target', bindings: { active: { source: 'source', property: 'active' } } },
                ],
            });
            try {
                const target = root.querySelector('#target') as unknown as { active: boolean };
                (root.querySelector('#source') as unknown as { active: boolean }).active = true;
                expect(target.active).toBe(true);
            } finally {
                unmount();
            }
        });
        await it('runs an Entry `changed` and `notify::text` handler on typing and on a programmatic set', () => {
            const seen: string[] = [];
            const { root, unmount } = mountSharedTree(
                {
                    tag: 'GtkBox',
                    children: [
                        {
                            tag: 'GtkEntry',
                            id: 'entry',
                            signals: [
                                { name: 'changed', handler: 'onChanged' },
                                { name: 'notify::text', handler: 'onText' },
                            ],
                        },
                    ],
                },
                { scope: { onChanged: () => seen.push('changed'), onText: () => seen.push('notify::text') } },
            );
            try {
                const entry = root.querySelector('#entry') as unknown as HTMLElement & {
                    text: string;
                    input: HTMLInputElement;
                };
                entry.input.value = 'typed';
                entry.input.dispatchEvent(new Event('input'));
                entry.text = 'set';
                entry.text = 'set';
                expect(seen.join()).toBe('changed,notify::text,changed,notify::text');
            } finally {
                unmount();
            }
        });
        await it('dispatches ViewStack `notify::visible-child-name` when the visible page changes', () => {
            const stack = document.createElement('adw-view-stack') as HTMLElement & {
                addTitled(c: HTMLElement, name: string, title: string): unknown;
                visibleChildName: string;
            };
            const names: string[] = [];
            stack.addEventListener('notify::visible-child-name', (e) =>
                names.push((e as CustomEvent).detail['visible-child-name']),
            );
            document.body.append(stack);
            try {
                stack.addTitled(document.createElement('div'), 'a', 'A');
                stack.addTitled(document.createElement('div'), 'b', 'B');
                stack.visibleChildName = 'b';
                expect(names.join()).toBe('a,b');
            } finally {
                stack.remove();
            }
        });
        await it('dispatches DropDown `notify::selected-item` after `notify::selected`, on a real change only', () => {
            const dropDown = document.createElement('gtk-drop-down') as HTMLElement & {
                model: unknown;
                selected: number;
            };
            const seen: string[] = [];
            for (const name of ['notify::selected', 'notify::selected-item'])
                dropDown.addEventListener(name, () => seen.push(name));
            document.body.append(dropDown);
            try {
                // `model` takes a real list model, never an array (ADR 0122 § 4).
                dropDown.model = GjsifyOptionList.new(['a', 'b']);
                seen.length = 0;
                dropDown.selected = 1;
                dropDown.selected = 1;
                expect(seen.join()).toBe('notify::selected,notify::selected-item');
            } finally {
                dropDown.remove();
            }
        });
        await it('dispatches Stack `notify::visible-child` before `notify::visible-child-name`', () => {
            const stack = document.createElement('gtk-stack') as HTMLElement & { visibleChildName: string | null };
            const a = document.createElement('div');
            a.setAttribute('name', 'a');
            const b = document.createElement('div');
            b.setAttribute('name', 'b');
            stack.append(a, b);
            document.body.append(stack);
            try {
                const seen: string[] = [];
                for (const name of ['notify::visible-child', 'notify::visible-child-name'])
                    stack.addEventListener(name, () => seen.push(name));
                stack.visibleChildName = 'b';
                expect(seen.join()).toBe('notify::visible-child,notify::visible-child-name');
            } finally {
                stack.remove();
            }
        });
        await it('declares the notify each of DropDown, Stack and Switch dispatches', () => {
            const declared = (tag: string) =>
                (customElements.get(tag) as unknown as { signals: Record<string, string> }).signals;
            expect(declared('gtk-drop-down')['notify::selected']).toBe('notify::selected');
            expect(declared('gtk-drop-down')['notify::selected-item']).toBe('notify::selected-item');
            expect(declared('gtk-stack')['notify::visible-child']).toBe('notify::visible-child');
            expect(declared('gtk-stack')['notify::visible-child-name']).toBe('notify::visible-child-name');
            expect(declared('gtk-switch')['notify::active']).toBe('notify::active');
        });
        await it('refuses a bind to an id nothing has, to a source that dispatches no notify, and the flags', () => {
            const bound = (binding: NonNullable<SharedTreeNode['bindings']>[string], sourceTag = 'GtkToggleButton') =>
                ({
                    tag: 'GtkBox',
                    children: [
                        { tag: sourceTag, id: 'source' },
                        { tag: 'GtkToggleButton', bindings: { active: binding } },
                    ],
                }) as SharedTreeNode;
            expect(() => mountSharedTree(bound({ source: 'nobody', property: 'active' }))).toThrow("id 'nobody'");
            expect(() => mountSharedTree(bound({ source: 'template', property: 'active' }))).toThrow("id 'template'");
            expect(() => mountSharedTree(bound({ source: 'source', property: 'active' }, 'GtkLabel'))).toThrow(
                "dispatches no 'notify::active'",
            );
            expect(() => mountSharedTree(bound({ source: 'source', property: 'active', flags: ['inverted'] }))).toThrow(
                'plain form only',
            );
        });
        await it('refuses a breakpoint setter that names no object, and a condition nobody can read', () => {
            const withBreakpoint = (object: string, condition = 'max-width: 400px') =>
                ({
                    tag: 'GtkBox',
                    children: [{ tag: 'GtkLabel', id: 'caption' }],
                    breakpoints: [{ condition, setters: [{ object, property: 'label', value: 'x' }] }],
                }) as SharedTreeNode;
            expect(() => mountSharedTree(withBreakpoint('nobody'))).toThrow("id 'nobody'");
            expect(() => mountSharedTree(withBreakpoint('template'))).toThrow("id 'template'");
            expect(() => mountSharedTree(withBreakpoint('caption', 'wide please'))).toThrow('breakpoint condition');
        });
        await it('hands a sibling back by id, a dialog included, and builds none of them into the root', () => {
            const tree: SharedTreeNode = {
                tag: 'GtkBox',
                children: [{ tag: 'GtkLabel', id: 'inside' }],
                siblings: [
                    { tag: 'AdwAlertDialog', id: 'confirm', props: { heading: 'Save?' } },
                    { tag: EXTERN_VECTOR_CLASS, extern: true, id: 'screen' },
                ],
            };
            const { root, siblings, objects } = buildWithSiblings(tree);
            expect([...siblings.keys()].join()).toBe('confirm,screen');
            expect(siblings.get('screen') instanceof CorpusExtern).toBe(true);
            expect(siblings.get('confirm')!.localName).toBe('adw-alert-dialog');
            expect(siblings.get('confirm')!.getAttribute('heading')).toBe('Save?');
            expect(root.querySelector('#screen')).toBe(null);
            expect([...objects.keys()].sort().join()).toBe('confirm,inside,screen');
        });
        await it('refuses siblings through every one-root door, a sibling without an id, and a duplicate id', () => {
            const withSiblings = (siblings: SharedTreeNode[]): SharedTreeNode => ({
                tag: 'GtkBox',
                children: [{ tag: 'GtkLabel', id: 'taken' }],
                siblings,
            });
            const labelled = withSiblings([{ tag: 'GtkLabel', id: 'beside' }]);
            expect(() => buildSharedTree(labelled)).toThrow('buildWithSiblings');
            expect(() => mountSharedTree(labelled)).toThrow('buildWithSiblings');
            expect(() => buildWithSiblings(withSiblings([{ tag: 'GtkLabel' }]))).toThrow('has no id');
            expect(() => buildWithSiblings(withSiblings([{ tag: 'GtkLabel', id: 'taken' }]))).toThrow("id 'taken'");
        });
        await it('refuses a breakpoint setter that names a sibling the tree does not carry', () => {
            expect(() => buildWithSiblings({ ...vector('sibling-object'), siblings: [] })).toThrow("id 'beside'");
        });
        await it('names a check button on its input, and lets an authored name beat the icon fallback', () => {
            const { root, unmount } = mountSharedTree({
                tag: 'GtkBox',
                children: [
                    { tag: 'GtkCheckButton', id: 'check', accessibility: { label: { value: 'Dark' } } },
                    {
                        tag: 'GtkButton',
                        id: 'icon',
                        props: { 'icon-name': 'edit-copy-symbolic', 'tooltip-text': 'Copy' },
                        accessibility: { label: { value: 'Copy the link' } },
                    },
                ],
            });
            try {
                const check = root.querySelector('#check')!;
                const input = check.querySelector('.adw-check-input')!;
                expect(input.getAttribute('aria-label')).toBe('Dark');
                expect(input.hasAttribute('aria-description')).toBe(false);
                check.removeAttribute('aria-label');
                expect(input.hasAttribute('aria-label')).toBe(false);
                const icon = root.querySelector('#icon') as unknown as HTMLElement & { button: HTMLButtonElement };
                expect(icon.button.getAttribute('aria-label')).toBe('Copy the link');
                icon.removeAttribute('aria-label');
                expect(icon.button.getAttribute('aria-label')).toBe('Copy');
            } finally {
                unmount();
            }
        });
        await it('refuses an accessibility name it has no door for, naming it', () => {
            const tree: SharedTreeNode = {
                tag: 'GtkBox',
                children: [{ tag: 'GtkCheckButton', accessibility: { checked: { value: true } } }],
            };
            expect(() => buildSharedTree(tree)).toThrow("'checked'");
            expect(() => mountSharedTree(tree)).toThrow('cannot be rendered by adwaita-web');
        });
        await it('does not read a registered name for a node that is not extern', () => {
            const el = buildSharedTree({ tag: 'GtkBox', children: [{ tag: 'GtkLabel' }] });
            expect(el.children[0]!.localName).toBe('gtk-label');
        });
    });
};
