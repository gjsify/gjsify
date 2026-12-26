// `Priel.ContextBin` and `Priel.RefreshView` on the web: the doors libpriel answers the same way
// (`PRIEL_DOOR_VECTORS`), then the input no door can drive — the pull, the presses and the keys.

import { describe, expect, it } from '@gjsify/unit';
import { buildMenu, prielRefreshSpring, prielRefreshTravel } from '@gjsify/adwaita-core';
import {
    drivePrielDoorVectors,
    PRIEL_DOOR_VECTORS,
    type PrielContextBinLike,
    type PrielRefreshViewLike,
    type PrielSubject,
} from '@gjsify/adwaita-core/conformance';

import { Gio, Priel } from './index.js';
import type { WidgetElement } from './widget-element.js';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function makeBin(inRow: boolean): { bin: InstanceType<typeof Priel.ContextBin>; host: HTMLElement | null } {
    const bin = new Priel.ContextBin();
    const label = document.createElement('gtk-label');
    label.setAttribute('label', 'Message');
    bin.child = label;
    if (!inRow) {
        document.body.appendChild(bin);
        return { bin, host: null };
    }
    const list = document.createElement('gtk-list-box');
    const row = document.createElement('gtk-list-box-row');
    row.appendChild(bin);
    list.appendChild(row);
    document.body.appendChild(list);
    return { bin, host: row };
}

function makeView(): { view: InstanceType<typeof Priel.RefreshView>; child: HTMLElement } {
    const view = new Priel.RefreshView();
    view.style.height = '300px';
    view.style.width = '320px';
    const child = document.createElement('div');
    child.style.overflow = 'auto';
    child.innerHTML = '<div style="height: 1000px">rows</div>';
    view.child = child;
    document.body.appendChild(view);
    return { view, child };
}

function drag(view: HTMLElement, pull: number): void {
    const target = view.firstElementChild!;
    const at = (type: string, y: number) =>
        target.dispatchEvent(
            new PointerEvent(type, { bubbles: true, pointerType: 'mouse', pointerId: 1, button: 0, clientY: y }),
        );
    at('pointerdown', 100);
    at('pointermove', 100 + pull);
    at('pointerup', 100 + pull);
}

const subject: PrielSubject = {
    name: 'web',
    isOracle: false,
    makeBareContextBin: () => new Priel.ContextBin() as PrielContextBinLike,
    makeBareRefreshView: () => new Priel.RefreshView() as PrielRefreshViewLike,
    makeContextBin: (inRow) => makeBin(inRow),
    makeMenu: (labels) => buildMenu(labels.map((label) => ({ label }))),
    hasCssClass: (widget, name) => (widget as Element).classList.contains(name),
    makeRefreshView: () => makeView(),
    childInset(view, child) {
        const outer = (view as unknown as HTMLElement).getBoundingClientRect();
        const inner = (child as HTMLElement).getBoundingClientRect();
        return { top: Math.round(inner.top - outer.top), shorterBy: Math.round(outer.height - inner.height) };
    },
    scrollDown(child) {
        (child as HTMLElement).scrollTop = 100;
    },
    async settle() {
        await wait(600);
    },
    dispose() {
        for (const el of document.querySelectorAll(
            'body > priel-context-bin, body > priel-refresh-view, body > gtk-list-box',
        ))
            el.remove();
    },
};

export const PrielTest = async () => {
    await drivePrielDoorVectors(subject, { describe, it, expect }, PRIEL_DOOR_VECTORS);

    await describe('adwaita-web: Priel.RefreshView pull', async () => {
        await it('follows the rubber band Priel measured', async () => {
            const travel = [0, 24, 48, 72, 144, 200, 400].map((p) => prielRefreshTravel(p, 294).toFixed(2));
            expect(travel.join(' ')).toBe('0.00 12.63 24.22 34.90 62.39 80.05 125.84');
        });

        await it('settles without overshooting', async () => {
            expect(prielRefreshSpring(0, 48, 3000, 0.05) <= 48).toBeTruthy();
            expect(Math.abs(prielRefreshSpring(48, 0, 0, 0.5)) < 0.5).toBeTruthy();
        });

        await it('refreshes at 144px of travel and not at 143', async () => {
            const { view } = makeView();
            view.allow_mouse_drag = true;
            let requested = 0;
            let refreshingThen = false;
            view.connect('refresh-requested', () => {
                requested++;
                refreshingThen = view.refreshing;
            });
            drag(view, 143);
            expect(requested).toBe(0);
            await wait(600);
            drag(view, 144);
            expect(requested).toBe(1);
            expect(refreshingThen).toBeTruthy();
            subject.dispose();
        });

        await it('ignores a mouse drag unless allowed, and any drag while disabled', async () => {
            const { view } = makeView();
            drag(view, 200);
            view.allow_mouse_drag = true;
            view.enabled = false;
            drag(view, 200);
            expect(view.refreshing).toBeFalsy();
            subject.dispose();
        });

        await it('floats the spinner over scrolled content and marks the child busy', async () => {
            const { view, child } = makeView();
            child.scrollTop = 100;
            view.refreshing = true;
            expect(view.querySelector('.priel-refresh-floating')!.classList.contains('revealed')).toBeTruthy();
            expect(child.getAttribute('aria-busy')).toBe('true');
            view.refreshing = false;
            expect(child.hasAttribute('aria-busy')).toBeFalsy();
            subject.dispose();
        });
    });

    await describe('adwaita-web: Priel.ContextBin input', async () => {
        const withMenu = (inRow = true) => {
            const made = makeBin(inRow);
            made.bin.menu_model = buildMenu([{ label: 'Reply' }]);
            return made;
        };
        const menu = (bin: HTMLElement) =>
            bin.querySelector('gtk-popover-menu') as (HTMLElement & { open: boolean }) | null;
        const rightClick = (el: Element) => {
            const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 10 });
            el.dispatchEvent(event);
            return event.defaultPrevented;
        };

        await it('opens on a secondary click and keeps the browser menu away', async () => {
            const { bin } = withMenu();
            expect(rightClick(bin.child!)).toBeTruthy();
            expect(menu(bin)!.open).toBeTruthy();
            subject.dispose();
        });

        await it('resolves the menu actions in the group its row carries', async () => {
            const { bin, host } = makeBin(true);
            const group = new Gio.SimpleActionGroup();
            const action = new Gio.SimpleAction({ name: 'reply' });
            let activated = 0;
            action.connect('activate', () => activated++);
            group.add_action(action);
            (host as WidgetElement).insert_action_group('row', group);
            bin.menu_model = buildMenu([{ label: 'Reply', action: 'row.reply' }]);
            bin.popup();
            (menu(bin)!.querySelector('.adw-popover-menu-item') as HTMLElement).click();
            expect(activated).toBe(1);
            subject.dispose();
        });

        await it('claims nothing without a menu', async () => {
            const { bin } = makeBin(true);
            expect(rightClick(bin.child!)).toBeFalsy();
            subject.dispose();
        });

        await it('opens on the keys its host row gets', async () => {
            const { bin, host } = withMenu();
            host!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true }));
            expect(menu(bin)!.open).toBeTruthy();
            host!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true }));
            expect(menu(bin)!.open).toBeFalsy();
            subject.dispose();
        });

        await it('opens on a touch long press, and the release activates nothing', async () => {
            const { bin } = withMenu();
            let clicks = 0;
            bin.child!.addEventListener('click', () => clicks++);
            bin.child!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }));
            await wait(600);
            bin.child!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' }));
            (bin.child as HTMLElement).click();
            expect(menu(bin)!.open).toBeTruthy();
            expect(clicks).toBe(0);
            subject.dispose();
        });
    });
};
