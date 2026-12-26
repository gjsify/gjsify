// AdwNavigationView — a Libadwaita-style navigation stack for NativeScript.
//
// Renders a REAL NativeScript `GridLayout` that overlays its pages and shows only
// the top of the navigation stack. The stack machine itself is NOT here: it lives
// in `@gjsify/adwaita-core` (ADR 0004) and is reached through `navigation-stack.ts`,
// the `@nativescript/core`-free adapter that the spec suite can load off-device.
// This file is only the view-tree half — grid children, `visibility`, and turning
// stack changes into `notify()` events.
//
// FIDELITY: approximated. An NS `Frame` gives real native push/pop with the platform's
// slide animation but requires each page to be a `Page`/`Frame`-routed module — too
// heavy for a drop-in widget, and it imposes its own header chrome. This overlays plain
// `View`s in one `GridLayout` and shows the top via `visibility`. COMPROMISE: no
// slide/back-swipe animation or gesture (the CSS subset has no transition; an app can
// wrap this in `view.animate()` or use a `Frame`). The way back is libadwaita's: an
// `Adw.HeaderBar` in a page shows the button, and the window's back key pops
// (`header-bar-ancestry.ts`). The push/pop STACK SEMANTICS are faithful.
//
// Visual spec ported from `@gjsify/adwaita-web`'s `adw-navigation-view`.
// Reference: refs/libadwaita/src/adw-navigation-view.c
// Reference: refs/libadwaita/src/stylesheet/widgets/_misc.scss (navigation-view transition shadows)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { GridLayout, ItemSpec, type EventData, type View } from '@nativescript/core';
import { describeNavigationDiagnostic } from '@gjsify/adwaita-core';
import type { AdwNavigationPageProps, NavigationShortcutResult } from '@gjsify/adwaita-core';

import {
    NOTIFY_VISIBLE_PAGE,
    POPPED,
    PUSHED,
    REPLACED,
    NsNavigationStack,
    navigationPageClassName,
} from './navigation-stack.js';
import type { NsNavigationEvent } from './navigation-stack.js';
import { AdwNavigationPage } from './adw-navigation-page.js';
import { xmlBoolean } from './xml-values.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { withSignals } from './signals.js';

export { NOTIFY_VISIBLE_PAGE, POPPED, PUSHED, REPLACED };

/** Payload of every navigation signal — `pushed`, `popped`, `replaced`, `notify::visible-page`. */
export interface AdwNavigationEventData extends EventData {
    /** The page the signal is about, or `null` (`replaced`, or an emptied view). */
    page: View | null;
    /** That page's tag, or `null`. */
    tag: string | null;
    /** The current navigation stack depth. */
    depth: number;
}

/** Payload of the `notify::visible-page` event. */
export type NotifyVisiblePageEventData = AdwNavigationEventData;

/** What a page says about itself; nothing for a bare view, which carries none of the three. */
function ownPageProps(view: View): AdwNavigationPageProps {
    return view instanceof AdwNavigationPage ? { tag: view.tag, title: view.title, canPop: view.canPop } : {};
}

export class AdwNavigationView extends withSignals(GridLayout) {
    static readonly GTypeName: string = 'AdwNavigationView';

    private readonly _nav: NsNavigationStack;

    constructor(props?: ConstructProps<AdwNavigationView>) {
        super();

        this.className = 'adw-navigation-view';
        this.addColumn(new ItemSpec(1, 'star'));
        this.addRow(new ItemSpec(1, 'star'));

        this._nav = new NsNavigationStack(
            {
                attachPage: (view) => {
                    view.className = navigationPageClassName(view.className);
                    GridLayout.setColumn(view, 0);
                    GridLayout.setRow(view, 0);
                    if (view instanceof AdwNavigationPage) view._setOwner(this);
                    this.addChild(view);
                },
                detachPage: (view) => {
                    if (view instanceof AdwNavigationPage) view._setOwner(null);
                    this.removeChild(view);
                },
                setPageVisibility: (view, visibility) => {
                    view.visibility = visibility;
                },
                emit: (event) => this._emitNavigation(event),
            },
            {
                // The C prints these with g_critical; staying silent about a
                // rejected push or a duplicate tag is how the old copy hid them.
                onDiagnostic: (diagnostic) =>
                    console.warn(`[AdwNavigationView] ${describeNavigationDiagnostic(diagnostic)}`),
            },
        );

        applyConstructProps(this, props);
    }

    /**
     * Register a page (optionally with a tag for `push(tag)`). A page added while
     * the stack is EMPTY is pushed automatically, so the view is never blank —
     * which also re-arms after `replace([])`.
     *
     * An {@link AdwNavigationPage} brings its own `tag`, `title` and `can-pop`, as
     * `adw_navigation_view_add` reads them off the page; what is passed beside it wins.
     */
    add(view: View, tag: string | null = null, options: Omit<AdwNavigationPageProps, 'tag'> = {}): boolean {
        const own = ownPageProps(view);
        return this._nav.add(view, tag ?? own.tag ?? null, { title: own.title, canPop: own.canPop, ...options });
    }

    /**
     * An XML child is a PAGE, registered in document order — so the first one is
     * pushed and the rest wait behind it, exactly as `add` already promises.
     *
     * An {@link AdwNavigationPage} brings its own `tag`, `title` and `can-pop`, which is
     * what `adw_navigation_view_add` reads off an `AdwNavigationPage` in C
     * (adw-navigation-view.c:2192), and it keeps a handle on this view so a later write
     * to one of them reaches the stack. Any other view is still accepted and registered
     * untagged: this port let a bare view be a page before the page class existed, and
     * dropping it — the C's `g_warning` — would empty every template written that way.
     */
    _addChildFromBuilder(_name: string, view: View): void {
        this.add(view);
    }

    /**
     * Remove a page — `adw_navigation_view_remove`. One that is on the stack is
     * removed once it is POPPED.
     *
     * This was `removePage`, "so the widget never shadows a member of NativeScript's
     * own `ViewBase`, the same reason `@gjsify/adwaita-web` avoids
     * `HTMLElement.remove()`". The web half is true; the NativeScript half was never
     * measured. Against `@nativescript/core@9.1.0-alpha.11` no view base declares a
     * `remove` at all — the one `remove(` in the package is `ImageCache.remove(key)` —
     * and `AdwWrapBox` and `AdwPreferencesDialog` had carried the name the whole time
     * without incident. The same shape as the `openState` reasoning ADR 0034
     * § Amendment 11 keeps: a collision ruled a name out, and the collision was assumed.
     */
    remove(view: View): boolean {
        return this._nav.remove(view);
    }

    /** Push a page (a previously-registered tag, or a fresh view) onto the stack. */
    push(viewOrTag: View | string, options: AdwNavigationPageProps = {}): boolean {
        if (typeof viewOrTag === 'string') return this._nav.push(viewOrTag);
        return this._nav.push(viewOrTag, { ...ownPageProps(viewOrTag), ...options });
    }

    /** Push the page carrying `tag` — `adw_navigation_view_push_by_tag`. */
    push_by_tag(tag: string): boolean {
        return this._nav.pushByTag(tag);
    }

    /**
     * Pop the top page. Returns `true` if a page was popped (the stack keeps ≥1).
     * `can-pop` does NOT gate this — it gates {@link popFromShortcut} and the back
     * button, exactly as libadwaita documents.
     */
    pop(): boolean {
        return this._nav.pop();
    }

    /** Pop until `view` is visible, in ONE transition — `adw_navigation_view_pop_to_page`. */
    pop_to_page(view: View): boolean {
        return this._nav.popToPage(view);
    }

    /** Pop until the page carrying `tag` is visible — `adw_navigation_view_pop_to_tag`. */
    pop_to_tag(tag: string): boolean {
        return this._nav.popToTag(tag);
    }

    /** Replace the whole stack; the last entry becomes visible. Never animates. */
    replace(entries: ReadonlyArray<View | string | null>): void {
        this._nav.replace(entries, ownPageProps);
    }

    /** Replace the stack with the pages carrying `tags` — `adw_navigation_view_replace_with_tags`. */
    replace_with_tags(tags: readonly string[]): void {
        this._nav.replaceWithTags(tags);
    }

    /** The page with this tag, or `null` — `adw_navigation_view_find_page`. */
    find_page(tag: string): View | null {
        return this._nav.findPage(tag);
    }

    /** The page popping `view` would reveal, or `null` — `adw_navigation_view_get_previous_page`. */
    get_previous_page(view: View): View | null {
        return this._nav.getPreviousPage(view);
    }

    /** Set a page's tag. Rejected when another page already owns it. */
    setPageTag(view: View, tag: string | null): boolean {
        return this._nav.setTag(view, tag);
    }

    /** Set a page's title — used as the NEXT page's back-button tooltip. */
    setPageTitle(view: View, title: string): boolean {
        return this._nav.setTitle(view, title);
    }

    /** Set a page's `can-pop`, gating the shortcuts and a back button. */
    setPageCanPop(view: View, canPop: boolean): boolean {
        return this._nav.setCanPop(view, canPop);
    }

    /** Whether a back button belongs on the visible page. */
    canGoBack(): boolean {
        return this._nav.canGoBack();
    }

    /** The back button's label/tooltip — the previous page's title, or `null` when there is none. */
    backButtonTooltip(fallback?: string): string | null {
        return this._nav.backButtonTooltip(fallback);
    }

    /** The `can-pop`-aware pop, for a hardware/software back button. */
    popFromShortcut(): NavigationShortcutResult {
        return this._nav.popFromShortcut();
    }

    /** Escape-to-pop, gated on {@link popOnEscape}. */
    popFromEscape(): NavigationShortcutResult {
        return this._nav.popFromEscape();
    }

    /** The currently-visible page view, or `null`. */
    get visiblePage(): View | null {
        return this._nav.visiblePage;
    }

    /** The currently-visible page tag, or `null`. */
    get visiblePageTag(): string | null {
        return this._nav.visiblePageTag;
    }

    /** `adw_navigation_view_get_visible_page_tag`. */
    get_visible_page_tag(): string | null {
        return this._nav.visiblePageTag;
    }

    /** The current navigation stack depth. */
    get depth(): number {
        return this._nav.depth;
    }

    /** The navigation stack, bottom-first. */
    get navigationStack(): readonly View[] {
        return this._nav.stack;
    }

    /** Every registered page — static and dynamically pushed. */
    get pages(): readonly View[] {
        return this._nav.pages;
    }

    /**
     * `Adw.NavigationView:animate-transitions`. Kept for API parity: the NS CSS
     * subset has no transition, so the swap is instant either way.
     */
    get animateTransitions(): boolean {
        return this._nav.animateTransitions;
    }

    set animateTransitions(raw: boolean | string) {
        const value = xmlBoolean(raw, this.animateTransitions);
        this._nav.setAnimateTransitions(value);
    }

    /** `Adw.NavigationView:pop-on-escape` — consulted by {@link popFromEscape}. */
    get popOnEscape(): boolean {
        return this._nav.popOnEscape;
    }

    set popOnEscape(raw: boolean | string) {
        const value = xmlBoolean(raw, this.popOnEscape);
        this._nav.setPopOnEscape(value);
    }

    private _emitNavigation(event: NsNavigationEvent): void {
        const data: AdwNavigationEventData = {
            eventName: event.name,
            object: this,
            page: event.page,
            tag: event.tag,
            depth: event.depth,
        };
        this.notify(data);
    }
}
