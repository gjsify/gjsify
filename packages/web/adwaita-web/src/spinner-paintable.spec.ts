// `Adw.SpinnerPaintable` and the widgets that show a paintable, on the page: the shared vectors, the ring
// each widget draws, when it turns, and the templates that name one.

import { describe, expect, it } from '@gjsify/unit';
import {
    driveSpinnerPaintableVectors,
    SPINNER_PAINTABLE_VECTORS,
    type SharedTreeNode,
} from '@gjsify/adwaita-core/conformance';

import { Adw, buildWithSiblings, Gdk, GLib, Gtk, mountSharedTree } from './index.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const texture = () => Gdk.Texture.new_from_bytes(new GLib.Bytes(GLib.base64_decode(PNG)));

const frames = async (count: number) => {
    for (let at = 0; at < count; at++) await new Promise(requestAnimationFrame);
};

function mounted<T extends HTMLElement>(widget: T): T {
    document.body.append(widget);
    return widget;
}

const ringOf = (host: Element) => host.querySelector('svg')!;
const arcOf = (host: Element) => ringOf(host).lastElementChild!.getAttribute('stroke-dashoffset');

/** Whether the ring of `host` moves within a few frames. */
async function turns(host: Element): Promise<boolean> {
    // The change that starts or stops it is seen by an observer first.
    await frames(2);
    const before = arcOf(host);
    await frames(4);
    return arcOf(host) !== before;
}

export const SpinnerPaintableTest = async () => {
    await driveSpinnerPaintableVectors(
        {
            name: 'adwaita-web',
            isOracle: false,
            SpinnerPaintable: Adw.SpinnerPaintable as never,
            widget: () => new Gtk.Label(),
            hosts: { statusPage: () => new Adw.StatusPage() as never, image: () => new Gtk.Image() as never },
        },
        { describe, it, expect },
        SPINNER_PAINTABLE_VECTORS,
    );

    await describe('adwaita-web: a widget that shows a paintable', async () => {
        await it('a status page draws a 64px ring and turns it while it is mapped', async () => {
            const page = new Adw.StatusPage();
            page.paintable = Adw.SpinnerPaintable.new(page);
            mounted(page);
            const icon = page.querySelector<HTMLElement>('.adw-status-page-icon')!;
            expect(icon.hidden).toBe(false);
            expect(icon.getBoundingClientRect().width).toBe(64);
            expect(ringOf(page).getAttribute('width')).toBe('64');
            // `-gtk-icon-weight: 267` thins the 8px stroke of a 64px ring to 6px.
            expect(Number(ringOf(page).firstElementChild!.getAttribute('stroke-width')).toFixed(3)).toBe('6.000');
            expect(page.classList.contains('spinner')).toBe(true);
            expect(await turns(page)).toBe(true);
            page.hidden = true;
            expect(await turns(page)).toBe(false);
            page.hidden = false;
            expect(await turns(page)).toBe(true);
            page.paintable = null;
            expect(page.classList.contains('spinner')).toBe(false);
            expect(page.querySelector('svg')).toBeNull();
            expect(icon.hidden).toBe(true);
            page.remove();
        });

        await it('stands still without a widget, and turns once it has one', async () => {
            const paintable = new Adw.SpinnerPaintable();
            const image = mounted(Gtk.Image.new_from_paintable(paintable));
            Object.assign(image, { pixelSize: 32 });
            expect(await turns(image)).toBe(false);
            expect(ringOf(image).getAttribute('width')).toBe('32');
            paintable.widget = image;
            expect(await turns(image)).toBe(true);
            paintable.widget = null;
            expect(await turns(image)).toBe(false);
            image.remove();
        });

        await it('draws a texture as it is, where the icon was', async () => {
            const image = mounted(new Gtk.Image({ icon_name: 'go-next-symbolic' }));
            image.set_from_paintable(texture());
            const picture = image.querySelector('img')!;
            await picture.decode();
            expect(picture.getBoundingClientRect().width).toBe(16);
            expect(getComputedStyle(image).maskImage).toBe('none');
            image.iconName = 'go-next-symbolic';
            expect(image.querySelector('img')).toBeNull();
            expect(getComputedStyle(image).maskImage === 'none').toBe(false);
            image.remove();
        });

        await it('a picture centres the ring, capped at 64px, in its own box', async () => {
            const picture = mounted(new Gtk.Picture());
            picture.style.width = '200px';
            picture.style.height = '100px';
            picture.paintable = Adw.SpinnerPaintable.new(picture);
            await frames(2);
            const box = picture.getBoundingClientRect();
            const ring = ringOf(picture).getBoundingClientRect();
            expect(ring.width).toBe(64);
            expect(Math.round(ring.left - box.left)).toBe(68);
            expect(Math.round(ring.top - box.top)).toBe(18);
            picture.remove();
        });

        await it('refuses a paintable that draws itself, and keeps what it showed', () => {
            const own = { get_intrinsic_width: () => 1, get_intrinsic_height: () => 1 };
            for (const widget of [new Gtk.Image(), new Gtk.Picture(), new Adw.StatusPage()]) {
                const spinner = new Adw.SpinnerPaintable();
                widget.paintable = spinner;
                expect(() => {
                    widget.paintable = own;
                }).toThrow();
                expect(widget.paintable).toBe(spinner);
            }
        });
    });

    await describe('adwaita-web: Adw.SpinnerPaintable in a template', async () => {
        const page = (props: SharedTreeNode['props']): SharedTreeNode =>
            ({
                tag: 'AdwStatusPage',
                id: 'page',
                children: [{ tag: 'AdwSpinnerPaintable', id: 'spinner', slot: 'paintable', props }],
            }) as SharedTreeNode;

        await it('is the paintable of its parent, with the widget its id names', () => {
            const { root, objects } = buildWithSiblings(page({ widget: 'page' }));
            const paintable = (root as Adw.StatusPage).paintable as Adw.SpinnerPaintable;
            expect(paintable instanceof Adw.SpinnerPaintable).toBe(true);
            expect(paintable.widget).toBe(root);
            expect(objects.get('spinner') as unknown).toBe(paintable);
        });

        await it('an unknown id and an unknown property are refused', () => {
            expect(() => mountSharedTree(page({ widget: 'nowhere' }))).toThrow();
            expect(() => mountSharedTree(page({ size: 3 }))).toThrow();
        });
    });
};
