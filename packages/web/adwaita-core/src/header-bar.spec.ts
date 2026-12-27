// Header-bar specs — driven by the shared conformance vectors in
// `./conformance/header-bar.js`.
//
// No renderer suite drives those tables yet; the tables say so themselves (CORE-ONLY GAP,
// #1343), and this suite is their only driver until the NativeScript and web header bars
// move onto `HeaderBarState`. That is a gap, not coverage. What stood here before was a
// promise about the other suites that the file itself contradicted four lines further
// down; it is gone rather than softened, and it is NOT restated here — quoting a false
// claim to retract it puts the claim back in the file, where the gate that reads this
// header cannot tell a quotation from an assertion. It caught exactly that.

import { describe, it, expect } from '@gjsify/unit';

import {
    headerBarBackTarget,
    headerBarShowsTitleButtons,
    HeaderBarState,
    resolveHeaderBarTitle,
    type HeaderBarSplitView,
} from './header-bar.js';
import {
    HEADER_BAR_PACK_VECTORS,
    HEADER_BAR_TITLE_SOURCE_VECTORS,
    HEADER_BAR_TITLE_WIDGET_VECTORS,
} from './conformance/header-bar.js';

/**
 * Dispatch one `start:a` / `end:a` vector call.
 *
 * ONE copy, run by the vector loop AND by the guard test below. Without the `else` a
 * typo'd slot fell into `packEnd` and the row still asserted — a table that reads as
 * driven while exercising the wrong method is the failure the conformance suite exists
 * to prevent — and a guard test holding its own second copy of the dispatch would keep
 * passing after the dispatch the vectors actually run had lost the `else`.
 */
const applyPackCall = (bar: HeaderBarState<string>, call: string): void => {
    const [slot, child] = call.split(':');
    if (slot === 'start') bar.packStart(child as string);
    else if (slot === 'end') bar.packEnd(child as string);
    else throw new Error(`unknown slot in pack vector call ${JSON.stringify(call)}`);
};

export default async () => {
    await describe('HeaderBarState packing', async () => {
        for (const vector of HEADER_BAR_PACK_VECTORS) {
            await it(`${vector.calls.join(', ') || '(no calls)'} — ${vector.rule}`, async () => {
                const bar = new HeaderBarState<string>();
                for (const call of vector.calls) applyPackCall(bar, call);
                expect(bar.state.start).toStrictEqual([...vector.start]);
                expect(bar.state.end).toStrictEqual([...vector.end]);
            });
        }

        await it('remove takes a child out of whichever slot holds it', async () => {
            const bar = new HeaderBarState<string>();
            bar.packStart('back');
            bar.packEnd('menu');
            bar.packEnd('search');
            expect(bar.remove('search')).toBe(true);
            expect(bar.state.end).toStrictEqual(['menu']);
            expect(bar.remove('back')).toBe(true);
            expect(bar.state.start).toStrictEqual([]);
        });

        await it('remove reports false for a child the bar never held', async () => {
            const bar = new HeaderBarState<string>();
            bar.packStart('back');
            expect(bar.remove('nothing')).toBe(false);
            expect(bar.state.start).toStrictEqual(['back']);
        });

        // A DIVERGENCE, not a derivation: `adw_header_bar_remove` empties the centre bin
        // and stops (:1144), leaving no label and a stale `title_widget`. See `remove`.
        await it('remove of the title widget restores the derived title — where C leaves the centre empty', async () => {
            const bar = new HeaderBarState<string>();
            bar.setTitle('Files');
            bar.setTitleWidget('entry');
            expect(bar.state.derivedTitle).toBe(null);
            expect(bar.remove('entry')).toBe(true);
            expect(bar.state.titleWidget).toBe(null);
            expect(bar.state.derivedTitle).toBe('Files');
        });

        await it('a pack vector naming an unknown slot fails instead of packing at the end', async () => {
            const bar = new HeaderBarState<string>();
            expect(() => applyPackCall(bar, 'strt:a')).toThrow('unknown slot');
            expect(bar.state.start).toStrictEqual([]);
            expect(bar.state.end).toStrictEqual([]);
        });

        // libadwaita cannot reach any of the next three: pack_start/pack_end refuse a child
        // that already has a parent (adw-header-bar.c:1081, :1104). `T` is opaque and carries
        // no parent, so core has to answer for the shape anyway — and the only answer a
        // caller cannot recover from is `true` with the child still on the bar.
        await it('remove takes out EVERY copy of a child packed twice into one slot', async () => {
            const bar = new HeaderBarState<string>();
            bar.packStart('x');
            bar.packStart('x');
            expect(bar.state.start).toStrictEqual(['x', 'x']);
            expect(bar.remove('x')).toBe(true);
            expect(bar.state.start).toStrictEqual([]);
        });

        await it('remove sweeps both slots, not just the first one holding the child', async () => {
            const bar = new HeaderBarState<string>();
            bar.packStart('x');
            bar.packEnd('x');
            expect(bar.remove('x')).toBe(true);
            expect(bar.state.start).toStrictEqual([]);
            expect(bar.state.end).toStrictEqual([]);
        });

        await it('remove of a child that is packed AND the centre clears both', async () => {
            const bar = new HeaderBarState<string>();
            bar.packStart('x');
            bar.setTitleWidget('x');
            expect(bar.remove('x')).toBe(true);
            expect(bar.state.start).toStrictEqual([]);
            expect(bar.state.titleWidget).toBe(null);
        });

        await it('removing a fresh wrapper matches nothing — T is compared by identity', async () => {
            const bar = new HeaderBarState<{ node: string }>();
            const packed = { node: 'back' };
            bar.packStart(packed);
            expect(bar.remove({ node: 'back' })).toBe(false);
            expect(bar.state.start).toStrictEqual([packed]);
            expect(bar.remove(packed)).toBe(true);
        });

        await it('the returned slot arrays are copies — mutating one does not reach the state', async () => {
            const bar = new HeaderBarState<string>();
            bar.packStart('back');
            const start = bar.state.start as string[];
            start.push('smuggled');
            expect(bar.state.start).toStrictEqual(['back']);
        });
    });

    await describe('HeaderBarState title widget', async () => {
        for (const vector of HEADER_BAR_TITLE_WIDGET_VECTORS) {
            await it(`${vector.calls.map((c) => c ?? 'null').join(' → ') || '(no calls)'} — ${vector.rule}`, async () => {
                const bar = new HeaderBarState<string>();
                const changed = vector.calls.map((call) => bar.setTitleWidget(call));
                expect(changed).toStrictEqual([...vector.changed]);
                expect(bar.state.titleWidget).toBe(vector.titleWidget);
                expect(bar.state.derivedTitle !== null).toBe(vector.derivedPresent);
            });
        }

        await it('the subtitle follows the derived title in and out of the centre', async () => {
            const bar = new HeaderBarState<string>();
            bar.setTitle('Files');
            bar.setSubtitle('/home');
            expect(bar.state.derivedSubtitle).toBe('/home');
            bar.setTitleWidget('entry');
            expect(bar.state.derivedSubtitle).toBe(null);
            bar.setTitleWidget(null);
            expect(bar.state.derivedSubtitle).toBe('/home');
        });

        await it('setTitle reports whether it changed, and a repeat does not', async () => {
            const bar = new HeaderBarState<string>();
            expect(bar.setTitle('Files')).toBe(true);
            expect(bar.setTitle('Files')).toBe(false);
            expect(bar.setTitle(null)).toBe(true);
            expect(bar.title).toBe('');
        });

        await it('setSubtitle reports whether it changed, and the getter reads it back', async () => {
            const bar = new HeaderBarState<string>();
            expect(bar.setSubtitle('/home')).toBe(true);
            expect(bar.subtitle).toBe('/home');
            expect(bar.setSubtitle('/home')).toBe(false);
            expect(bar.setSubtitle(null)).toBe(true);
            expect(bar.subtitle).toBe('');
        });

        await it('the titleWidget getter tracks the centre, like the snapshot', async () => {
            const bar = new HeaderBarState<string>();
            expect(bar.titleWidget).toBe(null);
            bar.setTitleWidget('entry');
            expect(bar.titleWidget).toBe('entry');
            expect(bar.remove('entry')).toBe(true);
            expect(bar.titleWidget).toBe(null);
        });
    });

    await describe('resolveHeaderBarTitle', async () => {
        for (const vector of HEADER_BAR_TITLE_SOURCE_VECTORS) {
            await it(vector.rule, async () => {
                expect(resolveHeaderBarTitle(vector.sources)).toBe(vector.title);
            });
        }

        await it('an explicitly set title wins over the resolved chain', async () => {
            const bar = new HeaderBarState<string>();
            bar.setTitleSources({ windowTitle: 'Window' });
            expect(bar.state.derivedTitle).toBe('Window');
            bar.setTitle('Explicit');
            expect(bar.state.derivedTitle).toBe('Explicit');
        });

        await it('setTitleSources reports a change only when the RESOLVED title moves', async () => {
            const bar = new HeaderBarState<string>();
            expect(bar.setTitleSources({ windowTitle: 'Files' })).toBe(true);
            // A different source, same answer: the walk short-circuits above it.
            expect(bar.setTitleSources({ windowTitle: 'Files', applicationName: 'Other' })).toBe(false);
            expect(bar.setTitleSources({ windowTitle: 'Photos' })).toBe(true);
        });

        await it('a masked source change reports true, and its false never hides a moved title', async () => {
            const bar = new HeaderBarState<string>();
            bar.setTitleSources({ windowTitle: 'Window' });
            bar.setTitle('Explicit');
            // Reported over the CHAIN, so this is true while `derivedTitle` does not move.
            // Costing a spurious repaint is the safe direction; the other way round would
            // lose one.
            expect(bar.setTitleSources({ windowTitle: 'Other' })).toBe(true);
            expect(bar.state.derivedTitle).toBe('Explicit');
            // And where it reports false, the rendered title is genuinely unchanged.
            const before = bar.state.derivedTitle;
            expect(bar.setTitleSources({ windowTitle: 'Other', programName: 'p' })).toBe(false);
            expect(bar.state.derivedTitle).toBe(before);
        });

        await it('setTitle("") is "unset", so installed sources take the centre back', async () => {
            const bar = new HeaderBarState<string>();
            bar.setTitleSources({ windowTitle: 'Window' });
            bar.setTitle('Explicit');
            expect(bar.state.derivedTitle).toBe('Explicit');
            // `''` is the bar having no title of its own — the state Adw.HeaderBar is always
            // in — NOT a request for a blank centre. Clearing the sources is that request.
            expect(bar.setTitle('')).toBe(true);
            expect(bar.state.derivedTitle).toBe('Window');
            expect(bar.setTitleSources({})).toBe(true);
            expect(bar.state.derivedTitle).toBe('');
        });
    });

    await describe('headerBarShowsTitleButtons', async () => {
        const nav = (over: Partial<HeaderBarSplitView>): HeaderBarSplitView => ({
            kind: 'navigation',
            inSidebar: false,
            collapsed: false,
            sidebarPosition: 'start',
            ...over,
        });
        const overlay = (over: Partial<HeaderBarSplitView>) => nav({ kind: 'overlay', showSidebar: true, ...over });

        await it('follows its own property outside a split view', async () => {
            expect(headerBarShowsTitleButtons('end', true, [])).toBe(true);
            expect(headerBarShowsTitleButtons('end', false, [])).toBe(false);
        });

        await it('gives the end buttons to the pane at the end of the window', async () => {
            expect(headerBarShowsTitleButtons('end', true, [nav({})])).toBe(true);
            expect(headerBarShowsTitleButtons('end', true, [nav({ inSidebar: true })])).toBe(false);
            expect(headerBarShowsTitleButtons('start', true, [nav({})])).toBe(false);
            expect(headerBarShowsTitleButtons('start', true, [nav({ inSidebar: true })])).toBe(true);
            expect(headerBarShowsTitleButtons('end', true, [nav({ inSidebar: true, sidebarPosition: 'end' })])).toBe(
                true,
            );
        });

        await it('gives them to every page of a collapsed navigation split view', async () => {
            for (const inSidebar of [true, false]) {
                for (const side of ['start', 'end'] as const) {
                    expect(headerBarShowsTitleButtons(side, true, [nav({ collapsed: true, inSidebar })])).toBe(true);
                }
            }
        });

        await it('keeps an overlay sidebar at its own edge when it collapses', async () => {
            expect(headerBarShowsTitleButtons('end', true, [overlay({ collapsed: true, inSidebar: true })])).toBe(
                false,
            );
            expect(headerBarShowsTitleButtons('start', true, [overlay({ collapsed: true })])).toBe(true);
            expect(headerBarShowsTitleButtons('start', true, [overlay({})])).toBe(false);
            expect(headerBarShowsTitleButtons('start', true, [overlay({ showSidebar: false })])).toBe(true);
        });

        await it('asks every split view around the bar', async () => {
            expect(headerBarShowsTitleButtons('end', true, [nav({}), nav({ inSidebar: true })])).toBe(false);
        });
    });

    await describe('headerBarBackTarget', async () => {
        const at = (container: string, previousTitle: string | null, canPop = true) => ({
            container,
            previousTitle,
            canPop,
        });

        await it('has no button on a root page', async () => {
            expect(headerBarBackTarget([])).toBeNull();
            expect(headerBarBackTarget([at('view', null)])).toBeNull();
        });

        await it('pops the innermost view that has a page to go back to', async () => {
            expect(headerBarBackTarget([at('inner', 'List'), at('outer', 'Home')])).toStrictEqual({
                container: 'inner',
                title: 'List',
            });
            expect(headerBarBackTarget([at('inner', null), at('outer', 'Home')])).toStrictEqual({
                container: 'outer',
                title: 'Home',
            });
        });

        await it('stops at a page that cannot be popped, also for the views around it', async () => {
            expect(headerBarBackTarget([at('inner', 'List', false), at('outer', 'Home')])).toBeNull();
            expect(headerBarBackTarget([at('inner', null, false), at('outer', 'Home')])).toBeNull();
        });

        await it('keeps an untitled previous page as a target', async () => {
            expect(headerBarBackTarget([at('view', '')])).toStrictEqual({ container: 'view', title: '' });
        });
    });
};
