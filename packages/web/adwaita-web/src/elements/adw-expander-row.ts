// <adw-expander-row> — a boxed-list row that discloses nested rows when expanded,
// with an optional enable switch. Mirrors Adw.ExpanderRow.
//
// ATTRIBUTES: `title`, `subtitle`, `expanded`, `enable-expansion`, `show-enable-switch`,
// and `title-lines` / `subtitle-lines` — clamp either label to N lines, `0` = unlimited,
// the AdwActionRow pspec's sentinel (`@girs/adw-1`, min 0, default 0).
// `tooltip-text` (`Gtk.Widget:tooltip-text`) — on the HEADER row alone, which is the
// part that is the row libadwaita draws.
//
// Slots: `slot="prefix"` / `slot="suffix"` children sit in the HEADER row beside the
// title (before the enable switch and disclosure chevron), like Adw.ExpanderRow's
// add_prefix/add_suffix; every other child is moved into the disclosed content
// listbox. The `notify::expanded` / `notify::enable-expansion` events are named after
// Adw.ExpanderRow's GObject signals so one code path drives the web and GTK renderers.
//
// The DISCLOSURE state (the expanded flag, the `enable-expansion` gate over it and their
// idempotent, notify-on-change transitions) is HEADLESS and lives in `@gjsify/adwaita-core`
// (ADR 0004) as {@link ExpanderState}; this element keeps only the DOM half — header/content
// markup, the `expanded` / `enable-expansion` attribute reflection and the events.
//
// Reference: refs/adwaita-web/adwaita-web/scss/_expander_row.scss
// Reference: refs/libadwaita/src/stylesheet/widgets/_lists.scss (AdwExpanderRow)
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.
// Modifications: Implemented as a Web Component for @gjsify/adwaita-web; the
// disclosure state machine composed from @gjsify/adwaita-core, the enable
// switch from <gtk-switch> and the chevron from <gtk-image>.

import { rowDerivesFrom } from '../list-row.js';
import { AdwPreferencesRow } from './adw-preferences-row.js';
import { ExpanderState, deriveRowLabels } from '@gjsify/adwaita-core';

import { bindEmptySections } from '../empty-sections.js';
import { applyRowTooltip } from '../row-tooltip.js';
import type { DispatchedSignals } from '../signals.js';
import { bindSlottedChildren } from '../slotted-children.js';
import { applyRowLineClamp, parseRowLinesAttribute } from '../row-line-clamp.js';

// SIDE-EFFECT import, deliberately separate from the type import below: it guarantees
// `gtk-switch` is defined before this module's `customElements.define` can upgrade a
// server-rendered `<adw-expander-row>` and build one. A combined
// `import { GtkSwitch }` would NOT do it — the binding is only used in type position,
// and this package compiles without `verbatimModuleSyntax`, so TypeScript would elide
// the statement and take the registration with it.
import './gtk-switch.js';
import type { GtkSwitch } from './gtk-switch.js';
import { type GtkImage, createGtkImage } from './gtk-image.js';
import { attachRowActivation } from './row-activation.js';
import { TooltipElement } from '../widget-element.js';
import { construct, type ConstructProperties } from '../code/construct.js';
import { renderRowText, rowUsesMarkup } from '../row-markup.js';

export class AdwExpanderRow extends TooltipElement {
    static override readonly signals: DispatchedSignals = {
        'notify::expanded': 'notify::expanded',
        'notify::enable-expansion': 'notify::enable-expansion',
    };

    private _headerEl!: HTMLDivElement;
    private _titleEl!: HTMLSpanElement;
    private _subtitleEl!: HTMLSpanElement;
    private _enableSwitch!: GtkSwitch;
    private _chevronEl!: GtkImage;
    private _contentEl!: HTMLDivElement;
    private _prefixEl!: HTMLDivElement;
    private _suffixEl!: HTMLDivElement;
    /** The headless expanded/collapsed disclosure state machine (ADR 0004). */
    private readonly _state = new ExpanderState();
    private _initialized = false;
    /**
     * Guards the enable switch's `notify::active` while WE are the ones writing
     * it. Only a user toggle publishes `notify::enable-expansion`; a programmatic
     * `enableExpansion = …` re-syncs the control silently, as it always has.
     */
    private _reflectingEnable = false;

    constructor(properties?: ConstructProperties) {
        super();
        // Subscribed in the constructor, NOT connectedCallback, so a disclosure set
        // before the element is connected still reflects to the attribute. The
        // custom-element constructor rules allow it: nothing touches the DOM until the
        // state actually changes.
        this._state.subscribe((expanded) => {
            this._reflectExpanded(expanded);
            if (this._initialized) this._render();
        });
        construct(this, properties);
    }

    static get observedAttributes() {
        return [
            'use-markup',
            'title',
            'subtitle',
            'expanded',
            'enable-expansion',
            'show-enable-switch',
            'tooltip-text',
            'title-lines',
            'subtitle-lines',
        ];
    }

    get expanded(): boolean {
        return this._state.expanded;
    }

    set expanded(value: boolean) {
        this._state.setExpanded(value);
    }

    get enableExpansion(): boolean {
        return this._state.enableExpansion;
    }

    set enableExpansion(value: boolean) {
        this.setAttribute('enable-expansion', value ? 'true' : 'false');
    }

    /** The disclosed content section — append nested rows here imperatively. */
    get contentSection(): HTMLDivElement {
        return this._contentEl;
    }

    /** The header suffix section — append controls here imperatively. */
    get suffixSection(): HTMLDivElement {
        return this._suffixEl;
    }

    /** The header prefix section — append icons/widgets here imperatively. */
    get prefixSection(): HTMLDivElement {
        return this._prefixEl;
    }

    connectedCallback() {
        if (this._initialized) return;
        this._initialized = true;

        this._headerEl = document.createElement('div');
        this._headerEl.className = 'adw-expander-row-header';

        const textEl = document.createElement('div');
        textEl.className = 'adw-row-text';
        this._titleEl = document.createElement('span');
        this._titleEl.className = 'adw-row-title';
        this._subtitleEl = document.createElement('span');
        this._subtitleEl.className = 'adw-row-subtitle';
        textEl.append(this._titleEl, this._subtitleEl);

        // Clicking the enable switch does NOT toggle the disclosure.
        this._enableSwitch = document.createElement('gtk-switch') as GtkSwitch;
        this._enableSwitch.classList.add('adw-expander-row-enable-switch');
        this._enableSwitch.active = this._state.enableExpansion;

        this._chevronEl = createGtkImage('go-down', 'adw-expander-row-chevron');

        this._prefixEl = document.createElement('div');
        this._prefixEl.className = 'adw-expander-row-prefix';

        this._suffixEl = document.createElement('div');
        this._suffixEl.className = 'adw-expander-row-suffix';

        this._headerEl.append(this._prefixEl, textEl, this._suffixEl, this._enableSwitch, this._chevronEl);

        this._contentEl = document.createElement('div');
        this._contentEl.className = 'adw-expander-row-content';

        // Three LIVE slots: the two header sections by name, and the disclosure rows as the
        // unnamed default — `adw_expander_row_add_row` works at any point in the widget's
        // life, so a row appended after connect must reach the content box rather than sit
        // beside it. `src/slotted-children.ts` has the incident.
        bindSlottedChildren(this, [
            { name: 'prefix', into: this._prefixEl },
            { name: 'suffix', into: this._suffixEl },
            { into: this._contentEl },
        ]).install(this._headerEl, this._contentEl);

        // Same reason as the action row's: `_render` is attribute-driven, and a widget
        // appended into `prefixSection` after connect is a childList change nothing else
        // hears. `contentSection` is NOT in here — an empty disclosure is still the
        // disclosure, and `.expanded` alone decides whether it shows.
        //
        // AFTER the routing: this derives once synchronously, so on a box the routing has
        // not filled yet it hides a section that a declared child had already earned.
        bindEmptySections(this._prefixEl, this._suffixEl);

        this._headerEl.addEventListener('click', (event) => {
            // Clicks on the enable switch toggle expansion-enable, not disclosure.
            if (this._enableSwitch.contains(event.target as Node)) return;
            // The core state machine flips, reflects and re-renders; the event is emitted
            // here so only a USER disclosure notifies — a programmatic `expanded = …`
            // stays silent.
            if (this._state.toggle()) {
                this.dispatchEvent(
                    new CustomEvent('notify::expanded', { bubbles: true, detail: { expanded: this.expanded } }),
                );
            }
        });

        // adw-expander-row.c:123 — `grab_focus` forwards to the header row, so the header
        // is both the focus target and the disclosure control. Enter and Space go through
        // its click handler, which is what a pointer already uses.
        attachRowActivation({ row: this._headerEl, activatable: () => true });

        this._enableSwitch.addEventListener('notify::active', (event) => {
            // The switch's own notify stops at the row: the row publishes
            // `notify::enable-expansion`, and letting `notify::active` past would give
            // every ancestor listener a second, differently-named event for one action.
            event.stopPropagation();
            if (this._reflectingEnable) return;
            const enabled = this._enableSwitch.active;
            // The state drives `expanded` BEFORE it notifies `enable-expansion`, and reports
            // both in that order, so the events leave in the order libadwaita emits them.
            const notified = this._state.setEnableExpansion(enabled);
            this.setAttribute('enable-expansion', enabled ? 'true' : 'false');
            for (const property of notified) {
                this.dispatchEvent(
                    new CustomEvent(`notify::${property}`, {
                        bubbles: true,
                        detail: property === 'expanded' ? { expanded: this.expanded } : { enableExpansion: enabled },
                    }),
                );
            }
        });

        // Seed the disclosure from the parsed markup: attributeChangedCallback is guarded
        // until the element is initialized, so a declarative `expanded` lands here.
        // `enable-expansion` is already in the state (see attributeChangedCallback), so a
        // markup `expanded` on a disabled row is refused as libadwaita refuses it.
        this._state.setExpanded(this.hasAttribute('expanded'));
        this._reflectExpanded(this._state.expanded);
        this._render();
    }

    attributeChangedCallback(name: string) {
        if (name === 'enable-expansion') {
            // Taken before the init guard so `enableExpansion` answers a parsed attribute
            // before the element connects. A programmatic write: the state drives `expanded`
            // with it and the subscriber reflects that, silently. Only the switch publishes
            // `notify::enable-expansion`.
            this._state.setEnableExpansion(this._enableAttribute());
        }
        if (!this._initialized) return;
        if (name === 'expanded') {
            this._state.setExpanded(this.hasAttribute('expanded'));
            // A refusal (disabled row) changes nothing, so no subscriber would take the
            // attribute back down: the state is the truth, the attribute its reflection.
            this._reflectExpanded(this._state.expanded);
        }
        this._render();
    }

    /** The `enable-expansion` attribute as a flag: on unless it says `false`. */
    private _enableAttribute(): boolean {
        return this.getAttribute('enable-expansion') !== 'false';
    }

    private _reflectExpanded(expanded: boolean): void {
        if (this.hasAttribute('expanded') === expanded) return;
        if (expanded) this.setAttribute('expanded', '');
        else this.removeAttribute('expanded');
    }

    private _render() {
        // The `string_is_not_empty` label rule, from core — it hides the TITLE too, not
        // just the subtitle.
        const labels = deriveRowLabels({
            title: this.getAttribute('title'),
            subtitle: this.getAttribute('subtitle'),
        });
        renderRowText(this._titleEl, labels.title, rowUsesMarkup(this));
        this._titleEl.hidden = !labels.titleVisible;
        renderRowText(this._subtitleEl, labels.subtitle, rowUsesMarkup(this));
        this._subtitleEl.hidden = !labels.subtitleVisible;

        const showSwitch = this.hasAttribute('show-enable-switch');
        this._enableSwitch.hidden = !showSwitch;
        // OUR write, not the user's — see `_reflectingEnable`.
        this._reflectingEnable = true;
        this._enableSwitch.active = this._state.enableExpansion;
        this._reflectingEnable = false;

        this.classList.toggle('expanded', this.expanded);
        // adw-expander-row.c:657 keeps GTK_ACCESSIBLE_STATE_EXPANDED on the header row in
        // step with the flag; `aria-expanded` is the same statement to the same reader.
        this._headerEl.setAttribute('aria-expanded', String(this.expanded));
        this._contentEl.classList.toggle('expanded', this.expanded);
        // The HEADER only, not the disclosure: libadwaita's tooltip belongs to the row, and
        // the content box is where the disclosed rows live — a child row's own tooltip is
        // what the browser should offer there.
        applyRowTooltip(this, [this._headerEl]);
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

rowDerivesFrom(AdwExpanderRow, AdwPreferencesRow);
customElements.define('adw-expander-row', AdwExpanderRow);
