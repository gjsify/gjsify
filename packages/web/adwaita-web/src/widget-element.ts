// `Gtk.Widget`'s `visible` and `tooltip-text` on the element classes, once, so the types of every
// widget carry them and so does a plain `document.createElement()`, not only a built tree.
//
// `WidgetElement` is `HTMLElement` plus `gtk_widget_get_visible` / `gtk_widget_set_visible` over
// the DOM's `hidden` attribute, TRUE until hidden as GtkWidget's default is, and the `map` /
// `unmap` signals with `gtk_widget_get_mapped` (`widget-mapping.ts`); `installVisible`
// (`gobject-elements.ts`) gives the same to a class that does not extend it. It notifies only
// where the element declares `notify::visible`. A subclass with its own `visible`
// (`<gtk-stack-page>`, `<adw-sidebar>`) keeps its own.
//
// `TooltipElement` adds `Gtk.Widget:tooltip-text` for the elements that render the
// `tooltip-text` attribute: a button, and the rows (`row-tooltip.ts`). It reflects that attribute
// and the element's `attributeChangedCallback` draws it, so a widget that does not draw it does
// not extend this class.
//
// Reference: GTK gtk/gtkwidget.c (gtk_widget_set_visible, gtk_widget_set_tooltip_text)
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { isWidgetNode, widgetTreeMembers } from '@gjsify/adwaita-core';
import type { ActionGroupLike } from '@gjsify/adwaita-core';

import {
    WIDGET_VISIBLE_GETTERS,
    installElementApi,
    isSensitive,
    markLazyElementApi,
    notifyElement,
    writeSensitive,
} from './gobject-elements.js';
import { dispatchedSignalsOf, type DispatchedSignals } from './signals.js';
import { isMapped } from './widget-mapping.js';

/** Element links, walked until one lands on a widget: `isWidgetNode` says which those are. */
type ElementLink =
    | 'firstElementChild'
    | 'lastElementChild'
    | 'nextElementSibling'
    | 'previousElementSibling'
    | 'parentElement';

function widgetChild(from: Element, first: ElementLink, next: ElementLink): Element | null {
    for (let at = from[first]; at !== null; at = at[next]) if (isWidgetNode(at)) return at;
    return null;
}

export class WidgetElement extends HTMLElement {
    /** `Gtk.Widget::map` / `::unmap`, which every subclass inherits (`dispatchedSignalsOf`). */
    static readonly signals: DispatchedSignals = {
        map: 'map',
        unmap: 'unmap',
        'notify::root': 'notify::root',
        'notify::sensitive': 'notify::sensitive',
    };

    /** `Gtk.Widget:visible`. */
    get visible(): boolean {
        return !this.hidden;
    }
    set visible(value: boolean) {
        const before = !this.hidden;
        this.toggleAttribute('hidden', !value);
        if (!this.hidden !== before && 'notify::visible' in dispatchedSignalsOf(this)) notifyElement(this, 'visible');
    }
    /** `gtk_widget_get_visible`. */
    get_visible(): boolean {
        return this.visible;
    }
    /** `gtk_widget_set_visible`. */
    set_visible(visible: boolean): void {
        this.visible = visible;
    }
    /** `gtk_widget_insert_action_group`: what a menu or a shortcut below resolves `name.action` in. */
    insert_action_group(name: string, group: ActionGroupLike | null): void {
        widgetTreeMembers().insert_action_group.call(this, name, group);
    }
    /** `Gtk.Widget:sensitive`. */
    get sensitive(): boolean {
        return isSensitive(this);
    }
    set sensitive(value: boolean) {
        writeSensitive(this, value);
    }
    /** `gtk_widget_get_sensitive`. */
    get_sensitive(): boolean {
        return this.sensitive;
    }
    /** `gtk_widget_set_sensitive`. */
    set_sensitive(sensitive: boolean): void {
        this.sensitive = sensitive;
    }
    /**
     * `gtk_widget_get_first_child`: the first child WIDGET, `null` for a leaf.
     *
     * The five walkers skip the elements a port builds for its own insides — `isWidgetNode`
     * in `@gjsify/adwaita-core` carries the rule and the incident behind it, and the
     * registered-class copy in `widgetTreeMembers()` answers from the same function.
     */
    get_first_child(): Element | null {
        return widgetChild(this, 'firstElementChild', 'nextElementSibling');
    }
    /** `gtk_widget_get_last_child`. */
    get_last_child(): Element | null {
        return widgetChild(this, 'lastElementChild', 'previousElementSibling');
    }
    /** `gtk_widget_get_next_sibling`. */
    get_next_sibling(): Element | null {
        return widgetChild(this, 'nextElementSibling', 'nextElementSibling');
    }
    /** `gtk_widget_get_prev_sibling`. */
    get_prev_sibling(): Element | null {
        return widgetChild(this, 'previousElementSibling', 'previousElementSibling');
    }
    /** `gtk_widget_get_parent`: the nearest ancestor that is a widget, not a port's own wrapper. */
    get_parent(): Element | null {
        return widgetChild(this, 'parentElement', 'parentElement');
    }
    /** `gtk_widget_get_width`: the layout box in CSS px; 0 until the widget is rendered. */
    get_width(): number {
        return this.offsetWidth;
    }
    /** `gtk_widget_get_height`: the layout box in CSS px; 0 until the widget is rendered. */
    get_height(): number {
        return this.offsetHeight;
    }
    /**
     * The GObject signal API (ADR 0096 § 3), over the events the element declares in `static signals`:
     * `connect` refuses a signal it does not declare, `disconnect` throws for an id that is not
     * connected. Each of the four installs the real ones on the instance and repeats itself there
     * (`installElementApi`), so a bare `document.createElement()` answers like a template's child
     * and an element nobody connects to pays nothing.
     */
    connect(signal: string, handler: (emitter: this, ...args: any[]) => unknown): number {
        installElementApi(this);
        return this.connect(signal, handler);
    }
    disconnect(id: number): void {
        installElementApi(this);
        this.disconnect(id);
    }
    emit(signal: string, ...args: unknown[]): void {
        installElementApi(this);
        this.emit(signal, ...args);
    }
    notify(name: string): void {
        installElementApi(this);
        this.notify(name);
    }
    /** `gtk_widget_get_mapped`: on screen, which is in the document and rendered. */
    get_mapped(): boolean {
        return isMapped(this);
    }
}

markLazyElementApi(WidgetElement.prototype);
WIDGET_VISIBLE_GETTERS.add(Object.getOwnPropertyDescriptor(WidgetElement.prototype, 'visible')!.get!);

export class TooltipElement extends WidgetElement {
    /** `Gtk.Widget:tooltip-text`, the `tooltip-text` attribute; `null` while unset. */
    get tooltip_text(): string | null {
        return this.getAttribute('tooltip-text');
    }
    set tooltip_text(value: string | null) {
        if (value === null || value === undefined) this.removeAttribute('tooltip-text');
        else this.setAttribute('tooltip-text', value);
    }
    get tooltipText(): string | null {
        return this.tooltip_text;
    }
    set tooltipText(value: string | null) {
        this.tooltip_text = value;
    }
    /** `gtk_widget_get_tooltip_text`. */
    get_tooltip_text(): string | null {
        return this.tooltip_text;
    }
    /** `gtk_widget_set_tooltip_text`. */
    set_tooltip_text(text: string | null): void {
        this.tooltip_text = text;
    }
}
