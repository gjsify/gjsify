// <adw-switch-row> — row with a title/subtitle and a trailing `<gtk-switch>`.
//
// The ACTIVE flag, its notify rule and the toggle-on-row-activation are HEADLESS and live
// in `@gjsify/adwaita-core` (ADR 0004) as {@link SwitchRowState}; this element keeps only
// the DOM half — the label column, the switch and the `notify::active` event. Two rules
// from adw-switch-row.c that a DOM-first implementation gets wrong:
//   - a PROGRAMMATIC `row.active = true` MUST notify. The DOM fires no `change` for
//     `.checked =`, so an event keyed off the checkbox leaves the row silent; libadwaita
//     has exactly one notify path (`slider_notify_active_cb`) and it cannot see the origin.
//   - clicking the ROW toggles: `adw_switch_row_init` points the activatable-widget at the
//     slider, so the title is part of the control, not just the handle.
//
// Slots: `slot="prefix"` holds a leading icon/widget, exactly as on
// `<adw-action-row>` — libadwaita's AdwSwitchRow IS an AdwActionRow
// (adw-switch-row.c:50), so `add_prefix` is inherited, not invented here.
//
// ATTRIBUTES: `title`, `subtitle`, `active`, `tooltip-text` (`Gtk.Widget:tooltip-text`),
// and `title-lines` / `subtitle-lines` —
// clamp either label to N lines, `0` = unlimited, the AdwActionRow pspec's sentinel
// (`@girs/adw-1`, min 0, default 0).
// Adapted from Adwaita Web UI Framework (https://github.com/mclellac/adwaita-web).
// Copyright (c) 2025 csm. MIT License.
// Modifications: Reimplemented as Web Component for @gjsify/adwaita-web;
//   title/subtitle text column added to match Adw.SwitchRow; the active state
//   composed from @gjsify/adwaita-core; the toggle markup from <gtk-switch>.

import { rowDerivesFrom } from '../list-row.js';
import { AdwActionRow } from './adw-action-row.js';
import { SwitchRowState, deriveRowLabels } from '@gjsify/adwaita-core';

import { bindEmptySections } from '../empty-sections.js';
import { applyRowTooltip } from '../row-tooltip.js';
import { bindSlottedChildren } from '../slotted-children.js';
import { installElementApi } from '../gobject-elements.js';
import type { DispatchedSignals } from '../signals.js';
import { applyRowLineClamp, parseRowLinesAttribute } from '../row-line-clamp.js';

// SIDE-EFFECT import, deliberately separate from the type import below: it guarantees
// `gtk-switch` is defined before this module's `customElements.define` can upgrade a
// server-rendered `<adw-switch-row>` and build one. A combined `import { GtkSwitch }`
// would NOT do it — the binding is only used in type position, and this package compiles
// without `verbatimModuleSyntax`, so TypeScript would elide the statement and take the
// registration with it.
import './gtk-switch.js';
import { attachRowActivation } from './row-activation.js';
import type { GtkSwitch } from './gtk-switch.js';
import { TooltipElement } from '../widget-element.js';
import { construct, type ConstructProperties } from '../code/construct.js';
import { renderRowText, rowUsesMarkup } from '../row-markup.js';

export class AdwSwitchRow extends TooltipElement {
    /** The GTK signals this element dispatches, each with the DOM event it arrives as (ADR 0093). */
    static readonly signals: DispatchedSignals = { 'notify::active': 'notify::active' };

    private _switchEl!: GtkSwitch;
    private _prefixEl!: HTMLDivElement;
    /** The label column — kept for `tooltip-text`, which the browser reads off a PART. */
    private _textEl!: HTMLDivElement;
    private _titleEl!: HTMLSpanElement;
    private _subtitleEl!: HTMLSpanElement;
    /** The headless active flag + its notify rule (ADR 0004). */
    private readonly _state = new SwitchRowState();
    private _initialized = false;

    static get observedAttributes() {
        return ['use-markup', 'title', 'subtitle', 'active', 'tooltip-text', 'title-lines', 'subtitle-lines'];
    }

    /** The start (prefix) section — append icons/widgets here imperatively. */
    get prefixSection(): HTMLDivElement {
        return this._prefixEl;
    }

    get active(): boolean {
        return this._initialized ? this._state.active : this.hasAttribute('active');
    }

    set active(value: boolean) {
        // Routed through the attribute so the declarative and imperative faces
        // stay one code path; `attributeChangedCallback` drives the state.
        this.toggleAttribute('active', !!value);
    }

    get_active(): boolean {
        return this.active;
    }

    set_active(active: boolean): void {
        this.active = active;
    }

    constructor(properties?: ConstructProperties) {
        super();
        installElementApi(this);
        construct(this, properties);
    }

    connectedCallback() {
        if (this._initialized) return;
        this._initialized = true;

        const text = document.createElement('div');
        text.className = 'adw-row-text';
        this._textEl = text;
        this._titleEl = document.createElement('span');
        this._titleEl.className = 'adw-row-title';
        this._subtitleEl = document.createElement('span');
        this._subtitleEl.className = 'adw-row-subtitle';
        text.append(this._titleEl, this._subtitleEl);

        this._prefixEl = document.createElement('div');
        this._prefixEl.className = 'adw-switch-row-prefix';

        this._switchEl = document.createElement('gtk-switch') as GtkSwitch;
        // adw-switch-row.c:159 — the slider is not a focus target; the ROW is.
        this._switchEl.unfocusable = true;

        // The prefix stays LIVE, as on every other slotted row: an icon appended with
        // `slot="prefix"` after connect has to land where the declared one does.
        // `src/slotted-children.ts` carries the incident.
        bindSlottedChildren(this, [{ name: 'prefix', into: this._prefixEl }]).install(
            this._prefixEl,
            text,
            this._switchEl,
        );
        // Same reason as the action row's: an icon appended into `prefixSection` is a
        // childList change no attribute callback hears, so the section would stay hidden
        // and the icon measure 0x0. AFTER the routing — it derives once synchronously.
        bindEmptySections(this._prefixEl);

        this._state.setActive(this.hasAttribute('active'));
        this._switchEl.active = this._state.active;
        // C's `GTK_ACCESSIBLE_ROLE_SWITCH` plus the initial CHECKED state.
        this.setAttribute('role', 'switch');
        this.setAttribute('aria-checked', String(this._state.active));

        this._switchEl.addEventListener('notify::active', (event) => {
            // The ROW is the public event surface, and libadwaita has exactly one notify
            // path for the property. Letting the composed switch's identically-named event
            // escape would make every listener on the row see each toggle twice.
            event.stopPropagation();
            this._apply(this._state.setActive(this._switchEl.active));
        });

        // Activating the row inverts the state. A click that landed on the switch itself is
        // already handled there; toggling again here would undo it.
        this.addEventListener('click', (event) => {
            if (event.target instanceof Node && this._switchEl.contains(event.target)) return;
            this._apply(this._state.activate());
        });

        // adw-switch-row.c:160 makes the row itself activatable. Enter and Space run the
        // same transition a click does, through the row's own click handler.
        attachRowActivation({ row: this, activatable: () => true });

        this._renderText();
    }

    attributeChangedCallback(name: string) {
        if (!this._initialized) return;
        if (name === 'active') this._apply(this._state.setActive(this.hasAttribute('active')));
        else this._renderText();
    }

    /**
     * Push a state transition out to the DOM and emit `notify::active`, but only when
     * something actually changed — the `g_object_notify` gate libadwaita puts on the same
     * transition.
     */
    private _apply(changed: boolean) {
        if (!changed) return;
        // Idempotent on the switch's side too, so this write does not bounce back through
        // the `notify::active` listener as a second transition.
        this._switchEl.active = this._state.active;
        this.toggleAttribute('active', this._state.active);
        // The a11y state libadwaita updates alongside the notify.
        this.setAttribute('aria-checked', String(this._state.active));
        this.dispatchEvent(
            new CustomEvent('notify::active', {
                bubbles: true,
                detail: { active: this._state.active },
            }),
        );
    }

    private _renderText() {
        const { title, titleVisible, subtitle, subtitleVisible } = deriveRowLabels({
            title: this.getAttribute('title'),
            subtitle: this.getAttribute('subtitle'),
        });
        renderRowText(this._titleEl, title, rowUsesMarkup(this));
        // `string_is_not_empty` applies to the TITLE too, inherited from AdwActionRow.
        this._titleEl.hidden = !titleVisible;
        renderRowText(this._subtitleEl, subtitle, rowUsesMarkup(this));
        this._subtitleEl.hidden = !subtitleVisible;
        // The switch is NOT a part here: `unfocusable` and consumer-facing, and a
        // tooltip the consumer put on it has to keep winning over the row's.
        applyRowTooltip(this, [this._prefixEl, this._textEl]);
        this._applyLineClamping();
    }

    /** Apply CSS line-clamping based on title-lines/subtitle-lines attributes. */
    private _applyLineClamping(): void {
        applyRowLineClamp({
            titleEl: this._titleEl,
            subtitleEl: this._subtitleEl,
            textContainerEl: this._titleEl.parentElement!,
            getTitleLines: () => parseRowLinesAttribute(this.getAttribute('title-lines')),
            getSubtitleLines: () => parseRowLinesAttribute(this.getAttribute('subtitle-lines')),
        });
    }
}

rowDerivesFrom(AdwSwitchRow, AdwActionRow);
customElements.define('adw-switch-row', AdwSwitchRow);
