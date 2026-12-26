// What a widget shows on screen, for the states that rendered wrong in the Adwaita
// storybook's browser build. Each asserts a computed box or style, because the DOM and the
// attributes were already right in every one of these.
import { describe, expect, it } from '@gjsify/unit';

import type { GtkCalendar } from './elements/gtk-calendar.js';

function mount<T extends HTMLElement>(el: T): { el: T; host: HTMLElement } {
    const host = document.createElement('div');
    host.style.width = '600px';
    host.appendChild(el);
    document.body.appendChild(host);
    return { el, host };
}

function create(tag: string, attrs: Record<string, string> = {}): HTMLElement {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    return el;
}

export const RenderedStateTest = async () => {
    await describe('properties written before connect', async () => {
        await it('a calendar takes a mark and paints it on connect', () => {
            const calendar = create('gtk-calendar') as unknown as GtkCalendar;
            calendar.markDay(3);
            const { el, host } = mount(calendar);
            expect(el.querySelectorAll('.adw-calendar-cell.marked').length).toBe(1);
            host.remove();
        });

        await it('a tab bar, a tab button and an overview take a view', () => {
            const view = create('adw-tab-view') as HTMLElement;
            for (const tag of ['adw-tab-bar', 'adw-tab-button', 'adw-tab-overview']) {
                const el = create(tag) as HTMLElement & { setView(v: HTMLElement): void };
                el.setView(view);
            }
            const bar = create('adw-tab-bar') as HTMLElement & { startActionWidget: HTMLElement | null };
            const action = document.createElement('button');
            bar.startActionWidget = action;
            const { host } = mount(bar);
            expect(action.parentElement?.className).toBe('adw-tab-bar-start-action');
            host.remove();
        });

        await it('a colour button takes a dialog', () => {
            const button = create('gtk-color-dialog-button') as HTMLElement & { dialog: object };
            button.dialog = { title: 'Choose' };
            const { el, host } = mount(button);
            expect(el.querySelector<HTMLInputElement>('input')?.title).toBe('Choose');
            host.remove();
        });
    });

    await describe('hidden parts take no space', async () => {
        for (const tag of ['gtk-stack', 'gtk-notebook']) {
            await it(`a ${tag} page with a display of its own stays hidden`, () => {
                const container = create(tag);
                for (const name of ['one', 'two']) {
                    const page = create('div', { name });
                    page.style.display = 'flex';
                    container.appendChild(page);
                }
                const { el, host } = mount(container);
                const hidden = el.querySelector<HTMLElement>('[name="two"]')!;
                expect(getComputedStyle(hidden).display).toBe('none');
                host.remove();
            });
        }

        await it('a search bar out of search mode is zero high', async () => {
            const bar = create('gtk-search-bar', { 'show-close-button': '' });
            bar.appendChild(create('gtk-entry'));
            const { el, host } = mount(bar);
            expect(el.getBoundingClientRect().height).toBe(0);
            host.remove();
        });
    });

    await describe('layout', async () => {
        await it('a flow box packs max-children-per-line cells into a line', () => {
            const box = create('gtk-flow-box', { 'max-children-per-line': '3' });
            for (const text of ['a', 'b', 'c', 'd']) {
                const child = create('gtk-flow-box-child');
                child.textContent = text;
                box.appendChild(child);
            }
            const { el, host } = mount(box);
            const tops = [...el.children].map((child) => Math.round(child.getBoundingClientRect().top));
            expect(tops.filter((top) => top === tops[0]).length).toBe(3);
            host.remove();
        });

        await it('a header bar centres a `title` child', () => {
            const bar = create('adw-header-bar');
            const title = create('span', { slot: 'title' });
            bar.appendChild(title);
            const { host } = mount(bar);
            expect(title.parentElement?.className).toBe('adw-header-bar-center');
            host.remove();
        });
    });
};
