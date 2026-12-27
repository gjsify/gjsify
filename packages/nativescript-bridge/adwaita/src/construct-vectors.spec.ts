// ADR 0093: this port's `./capabilities` table held to `CONSTRUCT_VECTORS` through its real
// tree builder. On the TREES entry for the reason `grid-layout.spec.ts` gives.

import {
    BREAKPOINT_VECTOR_SIZES,
    CONSTRUCT_VECTORS,
    EXTERN_VECTOR_CLASS,
    driveConstructVectors,
    type ConstructVector,
    type SharedTreeNode,
} from '@gjsify/adwaita-core/conformance';
import { describe, expect, it } from '@gjsify/unit';

import { applyBreakpoints, build, buildDialog, buildWithSiblings, registerTemplateClass } from './builder/index.js';
import { capabilities } from './capabilities.js';
import { GtkBox } from './widgets/gtk-box.js';
import { emittedSignalsOf } from './widgets/signals.js';
import type { GtkButton } from './widgets/gtk-button.js';
import type { AdwAlertDialog } from './widgets/adw-alert-dialog.js';
import type { AdwComboRow } from './widgets/adw-combo-row.js';

type Cell = { row: number; column: number; columnSpan: number };

class CorpusExtern extends GtkBox {}
registerTemplateClass(EXTERN_VECTOR_CLASS, CorpusExtern);

function observe(vector: ConstructVector): unknown {
    switch (vector.kind) {
        case 'layout': {
            const root = build(vector.tree) as unknown as { getViewById(id: string): Cell };
            return ['a', 'b'].map((id) => {
                const { row, column, columnSpan } = root.getViewById(id);
                return { row, column, columnSpan };
            });
        }
        case 'accessibility': {
            const root = build(vector.tree) as unknown as { getViewById(id: string): GtkButton };
            const { accessibilityLabel, accessibilityHint } = root.getViewById('described');
            return [{ label: accessibilityLabel, description: accessibilityHint }];
        }
        case 'widgets': {
            const group = buildWithSiblings(vector.tree).objects.get('group') as { get_widgets(): { id: string }[] };
            return group.get_widgets().map((widget) => widget.id);
        }
        case 'strings':
            return (build(vector.tree) as unknown as Pick<AdwComboRow, 'options'>).options.map(
                (option) => option.label,
            );
        case 'responses':
            return (buildDialog(vector.tree) as unknown as AdwAlertDialog).responses.map(
                ({ id, label, appearance, enabled }) => ({ id, label, appearance, enabled }),
            );
        case 'signal': {
            let calls = 0;
            const root = build(vector.tree, {
                scope: {
                    onClicked: () => {
                        calls++;
                    },
                },
            }) as unknown as { getViewById(id: string): GtkButton };
            root.getViewById('pressed').emit('clicked');
            return [{ handler: 'onClicked', calls }];
        }
        case 'bind': {
            const root = build(vector.tree) as unknown as {
                getViewById(id: string): { active: boolean };
            };
            const source = root.getViewById('source');
            const target = root.getViewById('target');
            const afterBuild = target.active;
            source.active = true;
            return { afterBuild, afterSourceOn: target.active };
        }
        case 'breakpoint': {
            let feed: ((size: { width: number; height: number }) => void) | undefined;
            const root = build(vector.tree, {
                observeSize: (_view, onSize) => {
                    feed = onSize;
                    return () => {};
                },
            }) as unknown as { getViewById(id: string): { label: string } };
            return BREAKPOINT_VECTOR_SIZES.map((size) => {
                feed!(size);
                return root.getViewById('caption').label;
            });
        }
        case 'sibling-object': {
            let feed: ((size: { width: number; height: number }) => void) | undefined;
            const { root, siblings } = buildWithSiblings(vector.tree, {
                observeSize: (_view, onSize) => {
                    feed = onSize;
                    return () => {};
                },
            });
            const beside = siblings.get('beside') as unknown as { label: string; parent?: unknown };
            const inside = (root as unknown as { getViewById(id: string): object | undefined }).getViewById('beside');
            return {
                insideRoot: inside !== undefined || beside.parent != null,
                label: BREAKPOINT_VECTOR_SIZES.map((size) => {
                    feed!(size);
                    return beside.label;
                }),
            };
        }
        case 'extern': {
            const root = build(vector.tree) as unknown as { getViewById(id: string): object | undefined };
            return [
                { id: 'registered', builtByRegisteredClass: root.getViewById('registered') instanceof CorpusExtern },
            ];
        }
        case 'page':
            // Refused, so the driver never asks for a reading; building must throw.
            build(vector.tree);
            return undefined;
    }
}

export const AdwConstructVectorsNsTest = async () => {
    await driveConstructVectors(
        { name: 'adwaita-nativescript', capabilities, vectors: CONSTRUCT_VECTORS, observe },
        { describe, it, expect },
    );
    await describe('adwaita-nativescript: template classes (ADR 0093)', async () => {
        await it('refuses an extern name nothing registered, naming it', () => {
            expect(() => build({ tag: 'GtkBox', children: [{ tag: 'NobodyRegisteredThis', extern: true }] })).toThrow(
                "'$NobodyRegisteredThis'",
            );
        });
        await it('refuses a second class under a registered name', () => {
            expect(() => registerTemplateClass(EXTERN_VECTOR_CLASS, class extends GtkBox {})).toThrow(
                'already registered',
            );
        });
        await it('refuses a signal handler the scope lacks, naming it', () => {
            const tree = CONSTRUCT_VECTORS.find((each) => each.kind === 'signal')!.tree;
            expect(() => build(tree)).toThrow("'onClicked'");
            expect(() => build(tree, { scope: {} })).toThrow('has no such function');
        });
        await it('refuses a signal the class does not emit, and the forms it has not verified', () => {
            const on = (signal: NonNullable<SharedTreeNode['signals']>[number]): SharedTreeNode => ({
                tag: 'GtkBox',
                children: [{ tag: 'GtkButton', signals: [signal] }],
            });
            const scope = { onX: () => {} };
            expect(() => build(on({ name: 'toggled', handler: 'onX' }), { scope })).toThrow("no signal 'toggled'");
            expect(() => build(on({ name: 'clicked', handler: 'onX', flags: ['swapped'] }), { scope })).toThrow(
                'plain handlers only',
            );
        });
        await it('runs a CheckButton `toggled` handler on every change of `active`', () => {
            let calls = 0;
            const root = build(
                {
                    tag: 'GtkBox',
                    children: [
                        { tag: 'GtkCheckButton', id: 'box', signals: [{ name: 'toggled', handler: 'onToggled' }] },
                    ],
                },
                { scope: { onToggled: () => calls++ } },
            ) as unknown as { getViewById(id: string): { active: boolean } };
            const box = root.getViewById('box');
            box.active = true;
            box.active = false;
            expect(calls).toBe(2);
        });
        await it('makes a bind follow a CheckButton `active`', () => {
            const root = build({
                tag: 'GtkBox',
                children: [
                    { tag: 'GtkCheckButton', id: 'box' },
                    {
                        tag: 'GtkToggleButton',
                        id: 'target',
                        bindings: { active: { source: 'box', property: 'active' } },
                    },
                ],
            }) as unknown as { getViewById(id: string): { active: boolean } };
            const target = root.getViewById('target');
            expect(target.active).toBe(false);
            root.getViewById('box').active = true;
            expect(target.active).toBe(true);
        });
        await it('runs an Entry `changed` and `notify::text` handler on a text change', () => {
            const seen: string[] = [];
            const root = build(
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
            ) as unknown as { getViewById(id: string): { text: string } };
            const entry = root.getViewById('entry');
            entry.text = 'set';
            entry.text = 'set';
            expect(seen.join()).toBe('changed,notify::text');
        });
        await it('declares the signals a ViewStack emits', () => {
            const stack = build({ tag: 'AdwViewStack' });
            expect(emittedSignalsOf(stack.constructor).join()).toBe(
                'map,unmap,notify::root,notify::sensitive,notify::visible,notify::visible-child,notify::visible-child-name,notify::pages',
            );
        });
        await it('declares the signals Entry, DropDown and Stack emit', () => {
            const emitted = (tag: string) =>
                (
                    build({ tag: 'GtkBox', children: [{ tag, id: 'x' }] }) as unknown as {
                        getViewById(id: string): { constructor: { emittedSignals: readonly string[] } };
                    }
                )
                    .getViewById('x')
                    .constructor.emittedSignals.join();
            // Entry, drop-down and stack declare their properties at the seam, so the list each
            // carries is the seam's own: every widget signal, then the declared signals, then one
            // `notify::` per declared property, in declaration order.
            expect(emitted('GtkEntry')).toBe(
                'map,unmap,notify::root,notify::sensitive,notify::visible,changed,activate,notify::text,notify::text-length,notify::max-length,notify::placeholder-text,notify::width-chars,notify::max-width-chars,notify::input-purpose,notify::input-hints,notify::activates-default,notify::editable',
            );
            expect(emitted('GtkDropDown')).toBe(
                'map,unmap,notify::root,notify::sensitive,notify::visible,notify::model,notify::selected,notify::selected-item',
            );
            expect(emitted('GtkStack')).toBe(
                'map,unmap,notify::root,notify::sensitive,notify::visible,notify::visible-child,notify::visible-child-name',
            );
        });
        await it('declares notify::active on a SwitchRow, so a bidirectional bind can be built', () => {
            const row = build({ tag: 'AdwSwitchRow' }) as unknown as {
                constructor: { emittedSignals: readonly string[] };
            };
            expect(row.constructor.emittedSignals.join()).toBe('notify::active');
        });
        await it('answers get_visible_page_tag on a NavigationView', () => {
            const view = build({ tag: 'AdwNavigationView' }) as unknown as { get_visible_page_tag(): string | null };
            expect(view.get_visible_page_tag()).toBe(null);
        });
        await it('holds GtkMenuButton primary, takes an ActionRow icon-name, and a Label justify', () => {
            const button = build({ tag: 'GtkMenuButton' }) as unknown as { primary: boolean };
            expect(button.primary).toBe(false);
            button.primary = true;
            expect(button.primary).toBe(true);
            const row = build({ tag: 'AdwActionRow' }) as unknown as { iconName: string; prefix: unknown };
            expect(row.iconName).toBe('');
            row.iconName = 'list-add-symbolic';
            expect(row.iconName).toBe('list-add-symbolic');
            expect(row.prefix).not.toBe(null);
            row.iconName = '';
            expect(row.prefix).toBe(null);
            const label = build({ tag: 'GtkLabel' }) as unknown as { justify: number | string };
            expect(label.justify).toBe('left');
            label.justify = 'center';
            expect(label.justify).toBe('center');
            expect(() => {
                label.justify = 'middle';
            }).toThrow('is not a Gtk.Justification');
        });
        await it('refuses a bind to an id nothing has, to a source that emits no notify, and the flags', () => {
            const bound = (binding: NonNullable<SharedTreeNode['bindings']>[string], sourceTag = 'GtkToggleButton') =>
                ({
                    tag: 'GtkBox',
                    children: [
                        { tag: sourceTag, id: 'source' },
                        { tag: 'GtkToggleButton', bindings: { active: binding } },
                    ],
                }) as SharedTreeNode;
            expect(() => build(bound({ source: 'nobody', property: 'active' }))).toThrow("id 'nobody'");
            expect(() => build(bound({ source: 'template', property: 'active' }))).toThrow("id 'template'");
            expect(() => build(bound({ source: 'source', property: 'active' }, 'GtkLabel'))).toThrow(
                "does not emit 'notify::active'",
            );
            expect(() => build(bound({ source: 'source', property: 'active', flags: ['inverted'] }))).toThrow(
                'plain form only',
            );
        });
        await it('refuses a breakpoint setter that names no object or no property, and a condition nobody can read', () => {
            const withBreakpoint = (object: string, property = 'label', condition = 'max-width: 400px') =>
                ({
                    tag: 'GtkBox',
                    children: [{ tag: 'GtkLabel', id: 'caption' }],
                    breakpoints: [{ condition, setters: [{ object, property, value: 'x' }] }],
                }) as SharedTreeNode;
            expect(() => build(withBreakpoint('nobody'))).toThrow("id 'nobody'");
            expect(() => build(withBreakpoint('template'))).toThrow("id 'template'");
            expect(() => build(withBreakpoint('caption', 'no-such-property'))).toThrow("declares no 'noSuchProperty'");
            expect(() => build(withBreakpoint('caption', 'label', 'wide please'))).toThrow('breakpoint condition');
        });
        await it('applies breakpoints to views the application built itself', () => {
            const root = build({
                tag: 'GtkBox',
                children: [{ tag: 'GtkLabel', id: 'caption', props: { label: 'wide' } }],
            }) as unknown as {
                getViewById(id: string): { label: string };
            };
            let feed: ((size: { width: number; height: number }) => void) | undefined;
            applyBreakpoints(
                root as never,
                [
                    {
                        condition: 'max-width: 400px',
                        setters: [{ object: 'caption', property: 'label', value: 'narrow' }],
                    },
                ],
                { caption: root.getViewById('caption') as never },
                {
                    observeSize: (_view, onSize) => {
                        feed = onSize;
                        return () => {};
                    },
                },
            );
            feed!({ width: 300, height: 600 });
            expect(root.getViewById('caption').label).toBe('narrow');
            feed!({ width: 900, height: 600 });
            expect(root.getViewById('caption').label).toBe('wide');
            expect(() =>
                applyBreakpoints(
                    root as never,
                    [{ condition: 'max-width: 400px', setters: [{ object: 'x', property: 'label', value: 'y' }] }],
                    {},
                ),
            ).toThrow("id 'x'");
        });
        await it('hands a sibling back by id, a dialog included, and builds none of them into the root', () => {
            const tree: SharedTreeNode = {
                tag: 'AdwApplicationWindow',
                template: 'Shell',
                children: [{ tag: 'GtkLabel', id: 'inside' }],
                siblings: [
                    { tag: 'AdwAlertDialog', id: 'confirm', props: { heading: 'Save?' } },
                    { tag: EXTERN_VECTOR_CLASS, extern: true, id: 'screen' },
                ],
            };
            const { root, siblings } = buildWithSiblings(tree);
            expect([...siblings.keys()].join()).toBe('confirm,screen');
            expect(siblings.get('screen') instanceof CorpusExtern).toBe(true);
            expect((siblings.get('confirm') as unknown as AdwAlertDialog).heading).toBe('Save?');
            expect((root as unknown as { getViewById(id: string): object | undefined }).getViewById('screen')).toBe(
                undefined,
            );
        });
        await it('refuses siblings through build and buildDialog, a sibling without an id, and a duplicate id', () => {
            const withSiblings = (siblings: SharedTreeNode[]): SharedTreeNode => ({
                tag: 'GtkBox',
                children: [{ tag: 'GtkLabel', id: 'taken' }],
                siblings,
            });
            const labelled = withSiblings([{ tag: 'GtkLabel', id: 'beside' }]);
            expect(() => build(labelled)).toThrow('buildWithSiblings');
            expect(() => buildDialog(labelled)).toThrow('buildWithSiblings');
            expect(() => buildWithSiblings(withSiblings([{ tag: 'GtkLabel' }]))).toThrow('has no id');
            expect(() => buildWithSiblings(withSiblings([{ tag: 'GtkLabel', id: 'taken' }]))).toThrow("id 'taken'");
        });
        await it('refuses a breakpoint setter that names a sibling the tree does not carry', () => {
            const tree = CONSTRUCT_VECTORS.find((each) => each.kind === 'sibling-object')!.tree;
            expect(() => buildWithSiblings({ ...tree, siblings: [] })).toThrow("id 'beside'");
        });
        await it('lets an authored description beat the tooltip, which keeps its own text', () => {
            const root = build({
                tag: 'GtkBox',
                children: [
                    {
                        tag: 'GtkButton',
                        id: 'copy',
                        props: { 'tooltip-text': 'Copy' },
                        accessibility: { description: { value: 'Copies the link' } },
                    },
                    {
                        tag: 'GtkLabel',
                        id: 'caption',
                        props: { 'tooltip-text': 'Hint' },
                        accessibility: { description: { value: 'The caption' } },
                    },
                ],
            }) as unknown as { getViewById(id: string): { tooltipText: string; accessibilityHint?: string } };
            const copy = root.getViewById('copy');
            expect(copy.accessibilityHint).toBe('Copies the link');
            copy.tooltipText = 'Copy now';
            expect(copy.tooltipText).toBe('Copy now');
            expect(copy.accessibilityHint).toBe('Copies the link');
            const caption = root.getViewById('caption');
            caption.tooltipText = 'Other';
            expect(caption.accessibilityHint).toBe('The caption');
        });
        await it('translates a marked accessibility label, and refuses a name it has no door for', () => {
            const root = build(
                {
                    tag: 'GtkBox',
                    children: [
                        {
                            tag: 'GtkCheckButton',
                            id: 'dark',
                            accessibility: { label: { value: 'Dark', translatable: { context: 'theme' } } },
                        },
                    ],
                },
                { translate: (text, context) => `${context}:${text}!` },
            ) as unknown as { getViewById(id: string): { accessibilityLabel?: string } };
            expect(root.getViewById('dark').accessibilityLabel).toBe('theme:Dark!');
            expect(() =>
                build({
                    tag: 'GtkBox',
                    children: [{ tag: 'GtkCheckButton', accessibility: { checked: { value: true } } }],
                }),
            ).toThrow("'checked'");
        });
        await it('builds the registered class with its own props and children, as for any widget', () => {
            const root = build({
                tag: 'GtkBox',
                children: [
                    { tag: EXTERN_VECTOR_CLASS, extern: true, id: 'e', children: [{ tag: 'GtkLabel', id: 'inner' }] },
                ],
            }) as unknown as { getViewById(id: string): object | undefined };
            expect(root.getViewById('e') instanceof CorpusExtern).toBe(true);
            expect(root.getViewById('inner') !== undefined).toBe(true);
        });
    });
};
