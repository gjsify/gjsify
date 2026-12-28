// What `Gtk.Image`, `Gtk.Picture` and `Adw.StatusPage` show a paintable with: an `<img>` for a
// `Gdk.Texture`, the turning ring for an `Adw.SpinnerPaintable`. A paintable the page wrote itself draws
// into a `Gtk.Snapshot`, which a browser has none of, so it is refused where it is set.
//
// Reference: GTK gdk/gdkpaintable.c, libadwaita src/adw-spinner-paintable.c
// Copyright (c) GNOME contributors (GTK, libadwaita). LGPLv2.1+.

import { GdkTexture, SpinnerPaintable, textureBytes, type PaintableLike } from '@gjsify/adwaita-core';

import { SpinnerRing } from './spinner-ring.js';
import { isMapped, watchMapping } from './widget-mapping.js';

/** What draws one paintable, for as long as the widget showing it is in the document. */
export interface PaintableView {
    readonly element: HTMLElement;
    start(): void;
    stop(): void;
}

/** A data URL rather than an object URL: nothing has to revoke it when the picture goes. */
export function textureUrl(texture: GdkTexture): string {
    const data = textureBytes(texture);
    const type = data[0] === 0x89 ? 'png' : data[0] === 0x47 ? 'gif' : 'jpeg';
    let binary = '';
    for (let at = 0; at < data.length; at += 0x8000) binary += String.fromCharCode(...data.subarray(at, at + 0x8000));
    return `data:image/${type};base64,${btoa(binary)}`;
}

function textureView(texture: GdkTexture): PaintableView {
    const element = document.createElement('img');
    element.alt = '';
    element.src = textureUrl(texture);
    return { element, start() {}, stop() {} };
}

/** The ring, in the box the widget gives it. It turns while the paintable's `widget` is mapped. */
class SpinnerView implements PaintableView {
    readonly element = document.createElement('span');
    readonly #ring = new SpinnerRing();
    readonly #paintable: SpinnerPaintable;
    readonly #resize: ResizeObserver;
    #handler: number | null = null;
    #unfollow: (() => void) | null = null;

    constructor(paintable: SpinnerPaintable) {
        this.#paintable = paintable;
        this.element.className = 'adw-spinner-paintable';
        this.element.append(this.#ring.svg);
        this.#resize = new ResizeObserver(() => this.#measure());
    }

    start(): void {
        if (this.#handler !== null) return;
        this.#measure();
        this.#resize.observe(this.element);
        this.#handler = this.#paintable.connect('notify::widget', () => this.#follow());
        this.#follow();
    }

    stop(): void {
        if (this.#handler === null) return;
        this.#paintable.disconnect(this.#handler);
        this.#handler = null;
        this.#resize.disconnect();
        this.#unfollow?.();
        this.#unfollow = null;
        this.#ring.stop();
    }

    #measure(): void {
        const weight = Number.parseFloat(getComputedStyle(this.element).getPropertyValue('--gtk-icon-weight'));
        this.#ring.resize(this.element.clientWidth, this.element.clientHeight, Number.isNaN(weight) ? 400 : weight);
    }

    #follow(): void {
        this.#unfollow?.();
        this.#unfollow = null;
        const { widget } = this.#paintable;
        if (!(widget instanceof HTMLElement)) {
            this.#ring.rest();
            return;
        }
        const map = () => this.#ring.start();
        const unmap = () => this.#ring.stop();
        const unwatch = watchMapping(widget);
        // `map` does not bubble, so these are the widget's own.
        widget.addEventListener('map', map);
        widget.addEventListener('unmap', unmap);
        this.#unfollow = () => {
            widget.removeEventListener('map', map);
            widget.removeEventListener('unmap', unmap);
            unwatch();
        };
        if (isMapped(widget)) map();
        else unmap();
    }
}

/** Holds the paintable of `host` and keeps its view in `host`; `host` says when it is connected. */
export class PaintableSlot {
    readonly #host: HTMLElement;
    #paintable: PaintableLike | null = null;
    #view: PaintableView | null = null;

    constructor(host: HTMLElement) {
        this.#host = host;
    }

    get paintable(): PaintableLike | null {
        return this.#paintable;
    }

    set(paintable: PaintableLike | null): void {
        const view = paintable === null ? null : viewOf(paintable, this.#host);
        this.clear();
        this.#paintable = paintable;
        this.#view = view;
        if (view === null) return;
        this.#host.append(view.element);
        if (this.#host.isConnected) view.start();
    }

    clear(): void {
        this.#view?.stop();
        this.#view?.element.remove();
        this.#view = null;
        this.#paintable = null;
    }

    connected(): void {
        this.#view?.start();
    }

    disconnected(): void {
        this.#view?.stop();
    }
}

/** Refuses a paintable no view draws, before anything is changed. */
export function assertDrawable(paintable: unknown, host: Element): void {
    if (paintable === null || paintable instanceof GdkTexture || paintable instanceof SpinnerPaintable) return;
    throw new TypeError(
        `<${host.localName}>.paintable: only a Gdk.Texture and an Adw.SpinnerPaintable can be drawn on this platform.`,
    );
}

function viewOf(paintable: PaintableLike, host: Element): PaintableView {
    assertDrawable(paintable, host);
    return paintable instanceof SpinnerPaintable ? new SpinnerView(paintable) : textureView(paintable as GdkTexture);
}
