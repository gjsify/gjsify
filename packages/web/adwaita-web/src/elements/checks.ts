// <gtk-check-button> and <adw-radio> — the two form-control primitives, in ONE module,
// for the same reason `scss/_checks.scss` is one partial: upstream merges them
// (`refs/libadwaita/src/stylesheet/widgets/_checks.scss` has no `_radio.scss` beside
// it), and everything but the corner radius, the glyph and the group is shared.
// Splitting them, as `refs/adwaita-web` does, is what lets the two drift apart.
//
// The checkbox has no core class: it is one boolean plus a third state, which ADR 0004
// calls out as too trivial to model. What IS core is the pair a second renderer would
// otherwise re-invent:
//
//   - {@link RadioGroupState} — group exclusivity. The browser gives the inner
//     `<input type="radio" name="…">` exclusivity for free, and STOPS THERE: it
//     unchecks the sibling INPUT and leaves the sibling `<adw-radio>` host's `checked`
//     attribute — the published state, and the selector `_checks.scss` paints from —
//     stale, so a group left to the browser draws two selected radios. The shared
//     state is what repaints the loser.
//   - {@link resolveCheckState} — indeterminate outranks checked, read off the cascade
//     in libadwaita's `_checks.scss`, and what `aria-checked` needs.
//
// WHAT C SAYS, NOW THAT IT IS READABLE. `GtkCheckButton` is a GTK widget and libadwaita
// has no `adw-checkbox.c`, so everything here is read off
// `refs/gtk/gtk/gtkcheckbutton.c`:
//
//   · The state attribute is `checked`, not GIR's `active` (gtkcheckbutton.c:647-658),
//     and the third state is `indeterminate`, not GIR's `inconsistent` (:680-691) — the
//     CSS node GTK raises is `GTK_STATE_FLAG_INCONSISTENT` (:871-880) and libadwaita
//     styles `.adw-check-indicator:indeterminate`, so the browser names both states the
//     way the cascade reads them.
//   · `inconsistent` OUTRANKS `active`, and that is not an inference:
//     `update_accessible_state` tests inconsistent first and only then active
//     (:409-426). {@link resolveCheckState} is that order.
//   · A grouped check button is a check button with `group` set: GTK then names the
//     indicator node `radio` instead of `check` and raises
//     `GTK_ACCESSIBLE_ROLE_RADIO` on BOTH members (gtkcheckbutton.c:99-108, :1115,
//     :1140-1141) — which is why `<adw-radio>` is this same class with a different
//     `inputType`.
//   · The active member of a group cannot be clicked off: both the gesture handler and
//     `real_activate` return early when the button is active AND has a group neighbour
//     (:395-396, :617-622). `<adw-radio>` gets this from `RadioGroupState`, and
//     `<gtk-check-button>` from `group` / `set_group` over the core's `check-group.ts`. A
//     grouped `<gtk-check-button>` draws the round radio (the `radio` attribute) and its
//     input announces `role="radio"`.
//
// ONE PLACE THIS PORT DIVERGES, DELIBERATELY AND CITED. GTK does NOT clear
// `inconsistent` when the user activates the button — `real_activate` only flips
// `active` (gtkcheckbutton.c:617-628) and the property's own documentation says turning
// the inconsistent state off again "has to be done manually" (:855-856). HTML's
// pre-click activation steps clear `indeterminate` before the toggle, and this element
// wraps a real `<input>`, so the clear happens for us. That is the HTML spec's rule, not
// a reading of GTK, and it is the one behaviour an application cannot observe a
// difference over: the result is a definite state either way.
//
// NAMING. The state attribute is `checked`, not GtkCheckButton's `active`:
// these elements wrap a real `<input>`, `checked` is the spelling every author
// already writes, and it is what the stylesheet selects on. The published event
// follows the attribute (`notify::checked`), not the GObject property.
//
// Attributes (both):
//   checked       — boolean; reflects (and drives) the checked state.
//   indeterminate — boolean; the third state, drawn as a dash. Outranks checked.
//   disabled      — boolean; the control does not respond and is dimmed.
//   label         — the text beside the indicator. When absent, the element's
//                   existing child nodes become the label (so a server-rendered
//                   `<gtk-check-button>Enable</gtk-check-button>` upgrades intact).
// Attributes (<adw-radio> only):
//   name          — the group. Exclusivity is scoped to it, exactly as `name`
//                   scopes `<input type="radio">` — including the empty case:
//                   HTML forms a radio button group only from a NON-EMPTY name,
//                   so a nameless radio checks itself and unchecks nothing.
//   value         — this member's value. Defaults to the label text, so a group
//                   written without values still has distinguishable members.
// Properties: checked / indeterminate / disabled / label (+ name / value).
// Events:
//   `notify::checked` (CustomEvent, bubbles, detail = { checked }) — fires on
//     every change, programmatic included, on EVERY member a radio pick moves.
//
// A11Y: the inner input carries the role (native `checkbox` / `radio`) and an
// explicit `aria-checked` derived from {@link resolveCheckState}, so the
// indeterminate state announces as `mixed` for BOTH — HTML has a native mixed
// checkbox (`input.indeterminate`) but no mixed radio. The host's `aria-label` /
// `aria-description` (a `.blp`'s `accessibility { }`) are copied onto it too.
//
// Reference: refs/gtk/gtk/gtkcheckbutton.c:99-112,395-426,617-628,647-714,773-774,849-886,925-974
// Reference: refs/libadwaita/src/stylesheet/widgets/_checks.scss
// Reference: refs/adwaita-web/adwaita-web/scss/{_checkbox,_radio}.scss
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.
// Copyright (c) The GTK Team. LGPLv2.1+.
// Copyright (c) 2025 csm (adwaita-web). MIT License.
// Modifications: Implemented as Web Components for @gjsify/adwaita-web.

import {
    RadioGroupState,
    checkActivationFlips,
    checkGroupNeighbours,
    isRadioCheck,
    resolveCheckState,
    setCheckGroup,
} from '@gjsify/adwaita-core';

import { FORWARDED_ARIA, forwardAccessibleName } from '../accessible.js';
import type { DispatchedSignals } from '../signals.js';
import { WidgetElement } from '../widget-element.js';
import { construct, type ConstructProperties } from '../code/construct.js';

/**
 * The document's radio groups. ONE registry, as global as a bare
 * `<input type="radio" name="x">` outside a form is — two independent groups therefore
 * need two names.
 */
const radioGroups = new RadioGroupState();

/**
 * The markup + state shared by `<gtk-check-button>` and `<adw-radio>`.
 *
 * It keeps the `Adw` prefix while the element above it does not, and the split is the
 * same one the stylesheet makes: this class builds `.adw-check-input`,
 * `.adw-check-indicator` and `.adw-check-label`, which are the Adwaita SKIN, and the
 * skin is not what the tag names. It is also not a widget — nothing registers it.
 */
abstract class AdwCheckBase extends WidgetElement {
    protected _input!: HTMLInputElement;
    protected _indicator!: HTMLSpanElement;
    protected _label!: HTMLSpanElement;
    private _initialized = false;

    /** `checkbox` or `radio` — the native control this element is built around. */
    protected abstract get inputType(): 'checkbox' | 'radio';

    /** What a click / Space / arrow key on the control means for this kind. */
    protected abstract activate(): void;

    get checked(): boolean {
        return this.hasAttribute('checked');
    }

    set checked(value: boolean) {
        // `toggleAttribute` with a force flag is a no-op when the attribute already
        // holds that state, so re-setting the current value never notifies.
        this.toggleAttribute('checked', !!value);
    }

    /** `Gtk.CheckButton:active`, the GObject name for {@link checked}. */
    get active(): boolean {
        return this.checked;
    }

    set active(value: boolean) {
        this.checked = value;
    }

    /** Whether the control is in the third, inconsistent state. */
    get indeterminate(): boolean {
        return this.hasAttribute('indeterminate');
    }

    set indeterminate(value: boolean) {
        this.toggleAttribute('indeterminate', !!value);
    }

    get disabled(): boolean {
        return this.hasAttribute('disabled');
    }

    set disabled(value: boolean) {
        this.toggleAttribute('disabled', !!value);
    }

    get label(): string {
        return this.getAttribute('label') ?? this._label?.textContent ?? '';
    }

    set label(value: string) {
        this.setAttribute('label', value);
    }

    connectedCallback() {
        if (this._initialized) {
            this.onConnected();
            return;
        }
        this._initialized = true;

        // Captured BEFORE the element takes over its own children, so a server-rendered
        // `<gtk-check-button>Enable</gtk-check-button>` keeps its text.
        const authored = [...this.childNodes];

        this._input = document.createElement('input');
        this._input.type = this.inputType;
        this._input.className = 'adw-check-input';

        this._indicator = document.createElement('span');
        this._indicator.className = 'adw-check-indicator';

        this._label = document.createElement('span');
        this._label.className = 'adw-check-label';
        const authoredLabel = this.getAttribute('label');
        if (authoredLabel === null) this._label.append(...authored);
        else this._label.textContent = authoredLabel;

        this.replaceChildren(this._input, this._indicator, this._label);

        // Keyboard (Space, and the arrow keys that move within a radio group)
        // and a direct programmatic `input.click()` both surface as `change`.
        this._input.addEventListener('change', () => this.activate());

        // The indicator and the label cover the control; the input is 0x0, so every
        // pointer click lands on one of them. A click that DID reach the input is already
        // handled above — activating again would undo it.
        this.addEventListener('click', (event) => {
            if (this.disabled) return;
            if (event.target === this._input) return;
            this.activate();
        });

        this.onConnected();
        this.render();
    }

    disconnectedCallback() {
        this.onDisconnected();
    }

    attributeChangedCallback(name: string) {
        if (!this._initialized) return;
        if (name === 'label') {
            this._label.textContent = this.getAttribute('label') ?? '';
        }
        this.render();
        if (name === 'active') {
            // The GObject spelling a projected `.blp` writes; `checked` stays the state.
            this.checked = this.hasAttribute('active');
        }
        if (name === 'checked') {
            this.dispatchEvent(
                new CustomEvent('notify::checked', { bubbles: true, detail: { checked: this.checked } }),
            );
            // `toggled` fires on every change of `active`, programmatic included.
            this.dispatchEvent(new CustomEvent('toggled', { bubbles: true }));
            this.dispatchEvent(new CustomEvent('notify::active', { bubbles: true, detail: { active: this.checked } }));
        }
    }

    protected onConnected(): void {}

    protected onDisconnected(): void {}

    protected render(): void {
        const state = resolveCheckState(this.checked, this.indeterminate);
        this._input.checked = state === 'checked';
        this._input.indeterminate = state === 'indeterminate';
        // Explicit, because HTML has a native mixed CHECKBOX (the property above) but no
        // mixed radio — this is the one spelling that announces the third state for both.
        this._input.setAttribute('aria-checked', state === 'indeterminate' ? 'mixed' : String(state === 'checked'));
        this._input.disabled = this.disabled;
        this._label.hidden = this._label.childNodes.length === 0;
        forwardAccessibleName(this, this._input);
    }
}

/** The Adwaita checkbox — `checkbutton > check` as a custom element. */
export class GtkCheckButton extends AdwCheckBase {
    constructor(properties?: ConstructProperties) {
        super();
        construct(this, properties);
    }
    /** The GTK signals this element dispatches, each with the DOM event it arrives as (ADR 0093). */
    static readonly signals: DispatchedSignals = {
        toggled: 'toggled',
        'notify::active': 'notify::active',
    };

    static get observedAttributes() {
        return ['checked', 'active', 'indeterminate', 'disabled', 'label', 'group', ...FORWARDED_ARIA];
    }

    protected get inputType(): 'checkbox' {
        return 'checkbox';
    }

    /**
     * `Gtk.CheckButton:group`, WRITE-ONLY as in GTK (`G_PARAM_WRITABLE`, gtkcheckbutton.c:665-668):
     * another check button, or its id as a projected `.blp` writes it, or `null` to leave.
     */
    set group(value: GtkCheckButton | string | null) {
        if (typeof value === 'string') {
            this.setAttribute('group', value);
            return;
        }
        this.set_group(value);
    }

    /** `gtk_check_button_set_group`. */
    set_group(group: GtkCheckButton | null): void {
        setCheckGroup(this, group);
        this.render();
        group?.render();
    }

    get_active(): boolean {
        return this.checked;
    }

    set_active(active: boolean): void {
        this.checked = active;
    }

    attributeChangedCallback(name: string) {
        // `set_active (TRUE)` deactivates every member of the group (gtkcheckbutton.c:955-968).
        if (name === 'checked' && this.checked) {
            for (const other of checkGroupNeighbours(this)) other.checked = false;
        }
        if (name === 'group' && this.isConnected) this._resolveGroup();
        super.attributeChangedCallback(name);
    }

    protected onConnected(): void {
        this._resolveGroup();
    }

    /** The `group` attribute names a check button by id, looked up once the tree is in a document. */
    private _resolveGroup(): void {
        const id = this.getAttribute('group');
        if (id === null) return;
        const root = this.getRootNode() as Document | ShadowRoot;
        const found = root.getElementById?.(id) ?? document.getElementById(id);
        if (!(found instanceof GtkCheckButton)) {
            throw new Error(`gtk-check-button group="${id}" names no gtk-check-button in this document`);
        }
        this.set_group(found);
    }

    protected render(): void {
        if (this._input === undefined) return;
        super.render();
        const radio = isRadioCheck(this);
        this.toggleAttribute('radio', radio);
        if (radio) this._input.setAttribute('role', 'radio');
        else this._input.removeAttribute('role');
    }

    protected activate(): void {
        // The active member of a group cannot be activated off (gtkcheckbutton.c:395-396, :617-622).
        if (!checkActivationFlips(this, this.checked)) {
            this.render();
            return;
        }
        // HTML's pre-click activation steps clear `indeterminate` before the toggle, so a
        // user can always reach a definite state. GTK does NOT: `gtk_check_button_real_activate`
        // only flips `active` (gtkcheckbutton.c:617-628) and says turning the inconsistent
        // state off again "has to be done manually" (:855-856). This is the HTML rule.
        this.indeterminate = false;
        this.checked = !this.checked;
    }
}

/** The Adwaita radio — `checkbutton > radio`, exclusive within its `name`. */
export class AdwRadio extends AdwCheckBase {
    private _unsubscribe: (() => void) | null = null;

    static get observedAttributes() {
        return ['checked', 'indeterminate', 'disabled', 'label', 'name', 'value', ...FORWARDED_ARIA];
    }

    protected get inputType(): 'radio' {
        return 'radio';
    }

    get name(): string {
        return this.getAttribute('name') ?? '';
    }

    set name(value: string) {
        this.setAttribute('name', value);
    }

    /**
     * This member's value. Falls back to the label text so a group authored without
     * values still has members the group state can tell apart.
     */
    get value(): string {
        return this.getAttribute('value') ?? this.label.trim();
    }

    set value(value: string) {
        this.setAttribute('value', value);
    }

    protected activate(): void {
        this.indeterminate = false;
        // An UNNAMED radio is not in a group — HTML forms a radio button group only from
        // a non-empty `name`, so a nameless one checks itself and never unchecks anything.
        // Without this guard every nameless radio in the document would join one `''`
        // group and fight over it.
        if (this.name === '') {
            this.checked = true;
            return;
        }
        // The pick goes through the shared state, never straight onto this element: the
        // member that LOSES the selection is a different element and only the state knows
        // which one it is.
        radioGroups.select(this.name, this.value);
    }

    protected onConnected(): void {
        this._input.name = this.name;
        if (this.name === '') return; // ungrouped — nothing to subscribe to
        this._unsubscribe ??= radioGroups.subscribe((change) => {
            if (change.name !== this.name) return;
            this.checked = change.selected === this.value;
        });
        // A member declared checked seeds the group, so the first user pick
        // knows what it is deselecting.
        if (this.checked) radioGroups.select(this.name, this.value);
    }

    protected onDisconnected(): void {
        this._unsubscribe?.();
        this._unsubscribe = null;
    }

    protected render(): void {
        super.render();
        this._input.name = this.name;
    }
}

customElements.define('gtk-check-button', GtkCheckButton);
customElements.define('adw-radio', AdwRadio);
