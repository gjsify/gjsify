// The observable doors of `Priel.ContextBin` and `Priel.RefreshView`. The SAME vectors run on
// real `gi://Priel` (the ORACLE: a vector that fails there is wrong, never a port bug) and on
// the web port.
//
// The pull itself (rubber band, 144px arm point) has no public door to drive, so it is not
// here; each renderer holds it in its own tests against Priel's design table.
//
// Reference: Priel `src/priel-context-bin.h`, `src/priel-refresh-view.h` and
// `docs/design/{context-bin,refresh-view}.md`.

import type { ConstructHarness } from './constructs.js';

export interface PrielContextBinLike {
    child: unknown;
    menu_model: unknown;
    popup(): void;
    popdown(): void;
    connect(signal: string, handler: () => void): number;
}

export interface PrielRefreshViewLike {
    child: unknown;
    refreshing: boolean;
    enabled: boolean;
    allow_mouse_drag: boolean;
    connect(signal: string, handler: () => void): number;
}

export interface PrielSubject {
    readonly name: string;
    readonly isOracle: boolean;
    /** An unshown, unconfigured widget: what the defaults are read from. */
    makeBareContextBin(): PrielContextBinLike;
    makeBareRefreshView(): PrielRefreshViewLike;
    /** A shown bin around a label, inside a `Gtk.ListBoxRow` when `inRow`. `host` is that row. */
    makeContextBin(inRow: boolean): { bin: PrielContextBinLike; host: unknown };
    /** A menu model with one item per label. */
    makeMenu(labels: readonly string[]): unknown;
    hasCssClass(widget: unknown, name: string): boolean;
    /** A shown view around a vertically scrolling child taller than itself. */
    makeRefreshView(): { view: PrielRefreshViewLike; child: unknown };
    /** How far below the view's top the child starts, and how much shorter than the view it is. */
    childInset(view: PrielRefreshViewLike, child: unknown): { top: number; shorterBy: number };
    /** Scroll the child away from its top. */
    scrollDown(child: unknown): void;
    /** Let layout, menus and a running spring finish. */
    settle(): Promise<void>;
    dispose(): void;
}

export interface PrielDoorVector {
    readonly row: string;
    readonly rule: string;
    readonly observe: (subject: PrielSubject) => unknown;
    readonly shows: unknown;
}

/** Open a bin's menu and report the `setup-menu` count and the host's class, then after `popdown`. */
async function openAndClose(s: PrielSubject, labels: readonly string[] | null, inRow: boolean): Promise<unknown[]> {
    const { bin, host } = s.makeContextBin(inRow);
    let setups = 0;
    bin.connect('setup-menu', () => setups++);
    if (labels !== null) bin.menu_model = s.makeMenu(labels);
    await s.settle();
    bin.popup();
    await s.settle();
    const open = inRow && s.hasCssClass(host, 'has-open-popup');
    bin.popdown();
    await s.settle();
    return [setups, open, inRow && s.hasCssClass(host, 'has-open-popup')];
}

/** Count `notify::refreshing` and `refresh-requested` while `act` runs. */
function countRefresh(view: PrielRefreshViewLike): { notify: number; requested: number } {
    const seen = { notify: 0, requested: 0 };
    view.connect('notify::refreshing', () => seen.notify++);
    view.connect('refresh-requested', () => seen.requested++);
    return seen;
}

export const PRIEL_DOOR_VECTORS: readonly PrielDoorVector[] = [
    {
        row: 'refresh-defaults',
        rule: 'a new view is not refreshing, is enabled and ignores mouse drags',
        observe(s) {
            const view = s.makeBareRefreshView();
            return [view.child, view.refreshing, view.enabled, view.allow_mouse_drag];
        },
        shows: [null, false, true, false],
    },
    {
        row: 'refresh-notify',
        rule: 'refreshing notifies on change only, and an app that sets it gets no refresh-requested',
        async observe(s) {
            const { view } = s.makeRefreshView();
            await s.settle();
            const seen = countRefresh(view);
            view.refreshing = true;
            view.refreshing = true;
            view.refreshing = false;
            view.refreshing = false;
            await s.settle();
            return [seen.notify, seen.requested];
        },
        shows: [2, 0],
    },
    {
        row: 'refresh-gap',
        rule: 'refreshing at the top holds a 48px gap; the child is that much shorter; false closes it',
        async observe(s) {
            const { view, child } = s.makeRefreshView();
            await s.settle();
            view.refreshing = true;
            await s.settle();
            const open = s.childInset(view, child);
            view.refreshing = false;
            await s.settle();
            return [open, s.childInset(view, child)];
        },
        shows: [
            { top: 48, shorterBy: 48 },
            { top: 0, shorterBy: 0 },
        ],
    },
    {
        row: 'refresh-scrolled',
        rule: 'refreshing with the content scrolled away from the top opens no gap',
        async observe(s) {
            const { view, child } = s.makeRefreshView();
            await s.settle();
            s.scrollDown(child);
            await s.settle();
            view.refreshing = true;
            await s.settle();
            return s.childInset(view, child);
        },
        shows: { top: 0, shorterBy: 0 },
    },
    {
        row: 'refresh-disabled',
        rule: 'enabled = false does not stop the app from showing a refresh',
        async observe(s) {
            const { view, child } = s.makeRefreshView();
            view.enabled = false;
            await s.settle();
            view.refreshing = true;
            await s.settle();
            return [view.refreshing, s.childInset(view, child).top];
        },
        shows: [true, 48],
    },
    {
        row: 'context-defaults',
        rule: 'a new bin has no child and no menu',
        observe(s) {
            const bin = s.makeBareContextBin();
            return [bin.child, bin.menu_model];
        },
        shows: [null, null],
    },
    {
        row: 'context-no-menu',
        rule: 'popup() without a menu emits no setup-menu and marks nothing',
        observe: (s) => openAndClose(s, null, true),
        shows: [0, false, false],
    },
    {
        row: 'context-empty-menu',
        rule: 'a model with no items is no menu',
        observe: (s) => openAndClose(s, [], true),
        shows: [0, false, false],
    },
    {
        row: 'context-row',
        rule: 'popup() emits setup-menu once; the host row wears has-open-popup until popdown()',
        observe: (s) => openAndClose(s, ['Reply', 'Delete'], true),
        shows: [1, true, false],
    },
    {
        row: 'context-no-row',
        rule: 'a bin outside a list opens its menu all the same',
        observe: (s) => openAndClose(s, ['Reply'], false),
        shows: [1, false, false],
    },
    {
        row: 'context-popdown-closed',
        rule: 'popdown() with nothing open does nothing',
        async observe(s) {
            const { bin, host } = s.makeContextBin(true);
            bin.menu_model = s.makeMenu(['Reply']);
            await s.settle();
            bin.popdown();
            return s.hasCssClass(host, 'has-open-popup');
        },
        shows: false,
    },
];

/** Runs `vectors` as `it` cases against one renderer. */
export async function drivePrielDoorVectors(
    subject: PrielSubject,
    { describe, it, expect }: ConstructHarness,
    vectors: readonly PrielDoorVector[],
): Promise<void> {
    await describe(`${subject.name}: Priel doors`, async () => {
        for (const vector of vectors) {
            await it(`${vector.row}: ${vector.rule}`, async () => {
                try {
                    expect(JSON.stringify(await vector.observe(subject))).toBe(JSON.stringify(vector.shows));
                } finally {
                    subject.dispose();
                }
            });
        }
    });
}
