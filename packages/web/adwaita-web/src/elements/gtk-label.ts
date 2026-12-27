// <gtk-label> — a run of text, and the node libadwaita's typography classes are written
// for (`.title-1` … `.caption`, `.dimmed`, `_labels.scss`).
//
// NAMED FOR THE LIBRARY THAT OWNS THE GTYPE (ADR 0034 clause 1): libadwaita ships no label
// type, so there is no `adw-` spelling. `_labels.scss` used to argue there should be no
// element at all — a `<span>` with a class does everything a hand-written page needs. What
// it cannot do is be the target of an authored tree: a Blueprint `Gtk.Label { label: …; }`
// mounted through `mountSharedTree` arrives as a TAG with a `label` attribute, and without
// an element that reads it the text never reached the screen.
//
// THE TEXT IS WRITTEN AS NODES, NEVER AS MARKUP. `use-markup` is DRAWN: the string is
// parsed headlessly (`labelMarkupRender` in `@gjsify/adwaita-core`, the derivation the
// NativeScript label shares), and its styled runs become elements built with
// `createElement` — `../label-markup.js`. Nothing is ever handed to `innerHTML`, which
// would run whatever the string carries; markup that does not PARSE falls back to the raw
// string as text, which is the C's own fallback. `use-underline` strips the mnemonic
// marker and binds no key.
//
// `<a href>` IS A LINK HERE, with `::activate-link` behind it. The anchors carry GTK's
// `link` CSS class and their markup's `title` as a tooltip, the widget gains the `link`
// class and `has-tooltip` the way `gtk_label_set_markup` and
// `gtk_label_ensure_has_tooltip` set them, and a click emits the cancelable
// `activate-link` before anything is opened — `<gtk-link-button>`'s pattern, because the
// two must not disagree about what following a link does. `visited` is carried across a
// re-render by URI, as the C does.
//
// `xalign` IS WHERE THE TEXT SITS IN THE LABEL'S BOX, `justify` how its LINES align with
// each other — two properties, as in GTK. `xalign` is a continuum and CSS alignment has
// three keywords, so the box splits its free space between two spacers in the ratio
// `xalign : 1 − xalign` (`_labels.scss`), which is the C's `xalign * (width − text width)`
// to the pixel, and mirrors in RTL as `gtk_label` does. `justify` maps through Pango's own
// switch: LEFT and RIGHT are START and END of the text direction, FILL is start-aligned
// lines with inter-word justification. That switch is `JUSTIFY_TEXT_ALIGN`, in
// `./justification.js`, because `Gtk.TextView:justification` is the same Pango enum through a
// second widget.
//
// `ELLIPSIZE`, `WRAP-MODE`, `LINES`, `WIDTH-CHARS`, `MAX-WIDTH-CHARS` AND `YALIGN` are
// Pango's text-layout knobs, and each reaches a REAL CSS mechanism rather than being
// declared unreachable: `wrap-mode` is `word-break`/`overflow-wrap`, `width-chars`/
// `max-width-chars` are `min-width`/`max-width` in `ch` (`@gjsify/adwaita-core`'s
// `labelWidthCharsExtent`). `ellipsize` and `lines` are the SAME `-webkit-line-clamp` box
// (`.adw-label-clamp` in `_labels.scss`) WHENEVER `ellipsize` is active, `wrap` or not —
// MEASURED (a real `Gtk.Label`, allocated, gjs 1.88.1/gtk 4.22.5, `@gjsify/adwaita-core`'s
// `label.ts` header carries the numbers): `wrap` gates NOTHING once `ellipsize` is set,
// and an unset `lines` still caps at Pango's own default of ONE line, never "unlimited" —
// `labelEffectiveLines` is that whole derivation, shared with the NativeScript port. A
// single-line, non-ellipsized, non-wrapping label is the one case with no box at all: a
// bare text node, see `_renderSpan`'s doc comment for why it still needs the measurement
// pass the wrap-only case always needed. `yalign` is a DECLARED divergence past its three
// exact values (0, 0.5, 1): CSS `align-items` has three keywords and no ratio the way
// `flex-grow` gives `xalign` one — `_labels.scss`'s header says why a second spacer pair
// is not the fix; `labelYalignAlignItems` (`@gjsify/adwaita-core`) is the nearest-of-three
// zone map. `ellipsize` carries its own declared divergence at `start`/`middle`:
// `labelEllipsizeOverflowValue` (`@gjsify/adwaita-core`) draws every non-`none` mode as an
// end-ellipsis, the one truncating value CSS `text-overflow` and NativeScript's
// `textOverflow` both have.
//
// NOT HERE, and declared in `check-adwaita-element-properties.mjs`: `natural-wrap-mode`
// (a NATURAL-SIZE-REQUEST hint over a size-negotiation protocol this renderer does not
// run — a browser lays out once, it does not ask a widget for a preferred width first),
// `single-line-mode` (height pinned to one line's ascent+descent regardless of content —
// no CSS box does that without measuring the font, which a `<gtk-label>` never needs to:
// its own height already IS one line's whenever `wrap` is off) and the mnemonic machinery.
// `selectable` is only the ability to select; there is no caret or context menu.
//
// Reference: refs/gtk/gtk/gtklabel.c (properties, the `label` CSS name, the justify
//   switch, get_default_widths, gtk_label_ensure_layout's width/height conditions)
// Reference: refs/libadwaita/src/stylesheet/widgets/_labels.scss (`label {}`)
// Copyright (c) The GTK Team, GNOME contributors. LGPLv2.1+.

import { LABEL_JUSTIFICATIONS, enumNick } from '@gjsify/adwaita-core';
import {
    labelActivateLink,
    labelDisplayText,
    labelEffectiveLines,
    labelEllipsizeOverflowValue,
    labelHasLinks,
    labelLinksHaveTooltip,
    labelLinkVisited,
    labelMarkupRender,
    labelWidthCharsExtent,
    labelYalignAlignItems,
    normalizeLabelEllipsize,
    normalizeLabelJustify,
    normalizeLabelLines,
    normalizeLabelMaxWidthChars,
    normalizeLabelWidthChars,
    normalizeLabelWrapMode,
    normalizeLabelXalign,
    normalizeLabelYalign,
    type LabelEllipsizeMode,
    type LabelJustification,
    type LabelLink,
    type LabelMarkupRender,
    type LabelWrapMode,
} from '@gjsify/adwaita-core';

import { JUSTIFY_TEXT_ALIGN } from './justification.js';
import {
    LABEL_LINK_ATTRIBUTE,
    labelMarkupAnchorIndex,
    labelMarkupAnchors,
    labelMarkupNodes,
    uriRunsScript,
} from '../label-markup.js';
import type { DispatchedSignals } from '../signals.js';
import { WidgetElement } from '../widget-element.js';
import { construct, type ConstructProperties } from '../code/construct.js';

/** The attributes that carry a property — also the `notify::` roster. */
const PROPERTY_ATTRIBUTES = [
    'label',
    'use-markup',
    'use-underline',
    'justify',
    'xalign',
    'yalign',
    'wrap',
    'wrap-mode',
    'ellipsize',
    'lines',
    'width-chars',
    'max-width-chars',
    'selectable',
] as const;

export class GtkLabel extends WidgetElement {
    constructor(properties?: ConstructProperties) {
        super();
        construct(this, properties);
    }
    /**
     * The rendered text's own box — present while {@link wrap} is set (so it can be pinned
     * to its measured wrap width, see `_remeasure`) OR while {@link ellipsize} is not
     * `none` (so `overflow`/`text-overflow` have a box of their own to clip, rather than
     * the label's flex container, which also holds the `xalign` spacer pseudo-elements).
     * `null` the rest of the time so a single-line, non-ellipsized label keeps the plain
     * text node `childElementCount` asserts on (`gtk-label.spec.ts`'s XSS note: "the DOM
     * gets one text node").
     */
    private _wrapSpan: HTMLSpanElement | null = null;

    /**
     * The box the markup's runs are drawn in while the label is a SINGLE LINE — the case
     * {@link _wrapSpan} does not cover, and the runs still may not go without a box.
     *
     * THE RUNS MAY NOT BE THE LABEL'S OWN CHILDREN. `gtk-label` is a flex container (the
     * `xalign` spacers, `_labels.scss`), so each node directly under it is a FLEX ITEM —
     * and a flex item is not text: `vertical-align` does not apply to one, so `<sup>` and
     * `<sub>` stop being raised and lowered, and `align-items` centres each run on its own
     * rather than the line sharing one baseline. A plain label never showed this because a
     * bare text node is ONE anonymous item; a run list is as many items as it has runs. So
     * the runs get a box and the box is the item. `null` while plain text is drawn, so a
     * label without markup keeps the single text node `childElementCount` asserts on.
     */
    private _runSpan: HTMLSpanElement | null = null;
    private _resizes: ResizeObserver | null = null;

    /** Whether `_sync` last wrote `min-width` / `max-width` itself, and so may clear them. */
    private _wroteMinWidth = false;
    private _wroteMaxWidth = false;

    /**
     * The `<a href>` elements the label currently draws, in reading order.
     *
     * HELD ACROSS RENDERS because `visited` is: `gtk_label_set_markup` carries it over by
     * URI (`labelLinksInheritVisited`), so a followed link stays followed when the text
     * around it is rewritten. Empty whenever the markup has no links or does not parse.
     */
    private _links: readonly LabelLink[] = [];
    private _wired = false;

    /**
     * The inputs of the run list currently in the DOM, or `null` when plain text is.
     *
     * `_render` runs on EVERY observed attribute — `xalign` included — and rebuilding the
     * run elements each time would drop a selection and the focus inside a link for a
     * change that never touched the text. The plain-text path compares `textContent`; a
     * list of elements has no such single string to compare against, so the two inputs
     * that produced it stand in for it.
     */
    private _drawn: string | null = null;

    /** The GTK signals this element dispatches, each with the DOM event it arrives as (ADR 0093). */
    static readonly signals: DispatchedSignals = { 'activate-link': 'activate-link' };

    static get observedAttributes() {
        return [...PROPERTY_ATTRIBUTES];
    }

    /** `Gtk.Label:label` — the text as written, before markup and the mnemonic come out. */
    get label(): string {
        return this.getAttribute('label') ?? '';
    }

    set label(value: string) {
        this.setAttribute('label', value ?? '');
    }

    /** `Gtk.Label:use-markup` — whether {@link label} is Pango markup (shown as its text). */
    get useMarkup(): boolean {
        return this.hasAttribute('use-markup');
    }

    set useMarkup(value: boolean) {
        this.toggleAttribute('use-markup', !!value);
    }

    /** `gtk_label_set_markup`: the text and that it is markup. */
    set_markup(markup: string): void {
        this.label = markup;
        this.useMarkup = true;
    }

    /** `Gtk.Label:use-underline` — whether an `_` marks a mnemonic (stripped, not bound). */
    get useUnderline(): boolean {
        return this.hasAttribute('use-underline');
    }

    set useUnderline(value: boolean) {
        this.toggleAttribute('use-underline', !!value);
    }

    /** `Gtk.Label:justify` — how the lines align with each other. Defaults to `left`. */
    get justify(): LabelJustification {
        return normalizeLabelJustify(this.getAttribute('justify'));
    }

    set justify(value: LabelJustification | number) {
        this.setAttribute('justify', enumNick(value, LABEL_JUSTIFICATIONS));
    }

    /** `Gtk.Label:xalign` — where the text sits in the label's box, 0…1. Defaults to 0.5. */
    get xalign(): number {
        return normalizeLabelXalign(this.getAttribute('xalign'));
    }

    set xalign(value: number) {
        this.setAttribute('xalign', String(value));
    }

    /**
     * `Gtk.Label:yalign` — where the text sits vertically in the label's box, 0…1.
     * Defaults to 0.5. Exact at 0, 0.5 and 1; a DECLARED divergence between them — see
     * `_labels.scss`'s header for why `align-items` has no continuum the way `xalign`'s
     * flex-grow ratio does.
     */
    get yalign(): number {
        return normalizeLabelYalign(this.getAttribute('yalign'));
    }

    set yalign(value: number) {
        this.setAttribute('yalign', String(value));
    }

    /** `Gtk.Label:wrap` — whether the text breaks into lines rather than overflowing. */
    get wrap(): boolean {
        return this.hasAttribute('wrap');
    }

    set wrap(value: boolean) {
        this.toggleAttribute('wrap', !!value);
    }

    /**
     * `Gtk.Label:wrap-mode` — where a wrapping line may break. Defaults to `word`. Only
     * affects the formatting while the layout can actually span more than one line —
     * {@link wrap}, or {@link ellipsize} being active (`ellipsize`, not just `wrap`, is
     * what gives GTK's own Pango layout a width to break within: `label.ts`'s header in
     * `@gjsify/adwaita-core`).
     */
    get wrapMode(): LabelWrapMode {
        return normalizeLabelWrapMode(this.getAttribute('wrap-mode'));
    }

    set wrapMode(value: LabelWrapMode | number) {
        this.setAttribute('wrap-mode', normalizeLabelWrapMode(value));
    }

    /**
     * `Gtk.Label:ellipsize` — where the string is trimmed when it does not fit. Defaults
     * to `none`. `start` and `middle` are HELD faithfully — read `ellipsize` back and it
     * is exactly what was set — but DRAWN as an end-ellipsis: `labelEllipsizeOverflowValue`
     * (`@gjsify/adwaita-core`) says why.
     */
    get ellipsize(): LabelEllipsizeMode {
        return normalizeLabelEllipsize(this.getAttribute('ellipsize'));
    }

    set ellipsize(value: LabelEllipsizeMode | number) {
        this.setAttribute('ellipsize', normalizeLabelEllipsize(value));
    }

    /**
     * `Gtk.Label:lines` — the line count an ellipsized label is held to. Defaults to -1
     * ("unset"), which still caps at ONE line the moment {@link ellipsize} is active —
     * Pango's own default, not "unlimited". Has no effect at all while ellipsize is
     * `none`, `wrap` or not — `labelEffectiveLines` (`@gjsify/adwaita-core`) is that
     * MEASURED guard, and its own doc comment carries the numbers.
     */
    get lines(): number {
        return normalizeLabelLines(this.getAttribute('lines'));
    }

    set lines(value: number) {
        this.setAttribute('lines', String(value));
    }

    /**
     * `Gtk.Label:width-chars` — the label's minimum width, in characters. Defaults to -1
     * (calculated automatically, i.e. unset here).
     */
    get widthChars(): number {
        return normalizeLabelWidthChars(this.getAttribute('width-chars'));
    }

    set widthChars(value: number) {
        this.setAttribute('width-chars', String(value));
    }

    /**
     * `Gtk.Label:max-width-chars` — the label's natural (maximum) width, in characters.
     * Defaults to -1 (calculated automatically, i.e. unset here).
     */
    get maxWidthChars(): number {
        return normalizeLabelMaxWidthChars(this.getAttribute('max-width-chars'));
    }

    set maxWidthChars(value: number) {
        this.setAttribute('max-width-chars', String(value));
    }

    /** `Gtk.Label:selectable` — whether the text can be selected. GTK's default is not. */
    get selectable(): boolean {
        return this.hasAttribute('selectable');
    }

    set selectable(value: boolean) {
        this.toggleAttribute('selectable', !!value);
    }

    /** `gtk_label_get_label`. */
    get_label(): string {
        return this.label;
    }

    /** `gtk_label_set_label`. */
    set_label(str: string): void {
        this.label = str;
    }

    /** `gtk_label_get_text` — the text as SHOWN, markup reduced and the marker removed. */
    getText(): string {
        return labelDisplayText(this.label, this.useMarkup, this.useUnderline);
    }

    connectedCallback() {
        this._wire();
        this._render();
        this._resizes = new ResizeObserver(() => this._remeasure());
        this._resizes.observe(this);
        void document.fonts?.ready.then(() => this._remeasure());
    }

    disconnectedCallback() {
        this._resizes?.disconnect();
        this._resizes = null;
    }

    private _remeasure(): void {
        if (!this._wrapSpan || !this.isConnected) return;
        this._wrapSpan.style.maxWidth = '';
        const width = measuredWrapWidth(this._wrapSpan);
        this._wrapSpan.style.maxWidth = width !== null ? `min(100%, ${width}px)` : '';
    }

    attributeChangedCallback(name: string, old: string | null, value: string | null) {
        this._render();
        const next = this._normalized(name, value);
        if (next === this._normalized(name, old)) return;
        this.dispatchEvent(new CustomEvent(`notify::${name}`, { bubbles: true, detail: { [name]: next } }));
    }

    private _normalized(name: string, raw: string | null): string | number | boolean {
        if (name === 'label') return raw ?? '';
        if (name === 'justify') return normalizeLabelJustify(raw);
        if (name === 'xalign') return normalizeLabelXalign(raw);
        if (name === 'yalign') return normalizeLabelYalign(raw);
        if (name === 'wrap-mode') return normalizeLabelWrapMode(raw);
        if (name === 'ellipsize') return normalizeLabelEllipsize(raw);
        if (name === 'lines') return normalizeLabelLines(raw);
        if (name === 'width-chars') return normalizeLabelWidthChars(raw);
        if (name === 'max-width-chars') return normalizeLabelMaxWidthChars(raw);
        return raw !== null;
    }

    private _render(): void {
        // THE MARKUP IS DRAWN WHEN IT PARSES, and `null` here is both cases where it is
        // not: `use-markup` unset, and a string pango itself rejects — for which GTK
        // shows the raw text (`labelDisplayText`, the C fallback). Either way no string
        // becomes markup the browser parses: the run path builds every node with
        // `createElement` (`../label-markup.js`) and the text path is `textContent`.
        const render = this.useMarkup ? labelMarkupRender(this.label, this._links) : null;
        this._links = render?.links ?? [];
        const drawn = render === null ? null : `${this.useUnderline ? '1' : '0'}\u0000${this.label}`;

        const text = this.getText();
        const wrap = this.wrap;
        const ellipsize = this.ellipsize;
        const clamped = ellipsize !== 'none';
        if (wrap || clamped) this._renderSpan(text, render, drawn, clamped);
        else this._renderSingleLine(text, render, drawn);

        // `gtk_label_set_markup`'s two side effects on the WIDGET (gtklabel.c:3896,
        // gtk_label_ensure_has_tooltip): the class libadwaita's stylesheet selects on, and
        // the flag that says a tooltip may be asked for. The tooltip TEXT is per link and
        // sits on the anchor itself, which is where a browser reads one from.
        this.classList.toggle('link', labelHasLinks(this._links));
        this.toggleAttribute('has-tooltip', labelLinksHaveTooltip(this._links));

        this.style.setProperty('--gtk-label-xalign', String(this.xalign));
        this.style.textAlign = JUSTIFY_TEXT_ALIGN[this.justify];
        // `yalign`'s three-zone snap — `_labels.scss`'s header explains why there is no
        // continuum here the way `xalign`'s ratio spacers give the main axis one.
        this.style.setProperty('--gtk-label-align-items', labelYalignAlignItems(this.yalign));

        // The ONE truncating value CSS/NativeScript can both draw — see
        // `labelEllipsizeOverflowValue`'s comment. Left unset (falling through to the
        // `clip` `_labels.scss`'s non-clamping rules default to) while `ellipsize` is
        // `none`, so a label that never asked to be truncated never gets a stray custom
        // property a later `getComputedStyle` read would have to explain.
        const overflow = labelEllipsizeOverflowValue(ellipsize);
        if (overflow === 'ellipsis') this.style.setProperty('--gtk-label-ellipsize-overflow', overflow);
        else this.style.removeProperty('--gtk-label-ellipsize-overflow');

        // MEASURED (`label.ts`'s header, `@gjsify/adwaita-core`): `wrap` plays no part in
        // whether `lines` has an effect — only `ellipsize` does, and once it is active an
        // UNSET `lines` still caps at Pango's own default of ONE line, never "unlimited".
        // So this custom property is set whenever `ellipsize` is active, `wrap` or not;
        // `_labels.scss`'s `.adw-label-clamp` rule (toggled by `_renderSpan`, not an
        // attribute selector, since the RAW `ellipsize` attribute can hold a value this
        // method's own `normalizeLabelEllipsize` already rejected) is the one place that
        // reads it.
        const effectiveLines = labelEffectiveLines(this.lines, ellipsize);
        if (effectiveLines !== null) this.style.setProperty('--gtk-label-lines', String(effectiveLines));
        else this.style.removeProperty('--gtk-label-lines');

        // `width-chars` / `max-width-chars`, in `ch` — GTK's MINIMUM and NATURAL widths
        // (`get_default_widths`, gtklabel.c) — on the flex item itself, so wrap/ellipsize
        // resolve against that box rather than the ambient container.
        //
        // A REMOVAL is guarded by what this method last WROTE, because these two are the
        // label's alone only while it holds an extent: `<gtk-aspect-frame>` writes
        // `max-width: 100%` on the child it shapes, and an unconditional
        // `removeProperty('max-width')` on the label's own next sync deleted the frame's
        // constraint. The label clears what IT put there and nothing else.
        const extent = labelWidthCharsExtent(this.widthChars, this.maxWidthChars);
        if (extent.minCh !== null) this.style.minWidth = `${extent.minCh}ch`;
        else if (this._wroteMinWidth) this.style.removeProperty('min-width');
        if (extent.maxCh !== null) this.style.maxWidth = `${extent.maxCh}ch`;
        else if (this._wroteMaxWidth) this.style.removeProperty('max-width');
        this._wroteMinWidth = extent.minCh !== null;
        this._wroteMaxWidth = extent.maxCh !== null;
    }

    private _renderSingleLine(text: string, render: LabelMarkupRender | null, drawn: string | null): void {
        if (this._wrapSpan) {
            this._wrapSpan.remove();
            this._wrapSpan = null;
            // The box the runs were in is gone, so what `_drawn` describes is gone with it.
            this._drawn = null;
        }

        // PLAIN TEXT GOES STRAIGHT IN, runs may not — see {@link _runSpan}. The text node
        // is one anonymous flex item whichever way the label is aligned; a run list under
        // the same parent would be one flex item PER RUN.
        if (render === null) {
            if (this._runSpan) {
                this._runSpan.remove();
                this._runSpan = null;
                this._drawn = null;
            }
            this._draw(this, text, render, drawn);
            return;
        }

        if (!this._runSpan) {
            this.textContent = '';
            this._runSpan = document.createElement('span');
            this._runSpan.className = 'adw-label-runs';
            this.appendChild(this._runSpan);
            // A NEW, EMPTY box: whatever `_drawn` described was in the old one.
            this._drawn = null;
        }
        this._draw(this._runSpan, text, render, drawn);
    }

    /**
     * `render`'s runs — or `text` when there are none — into `target`.
     *
     * A PLAIN LABEL KEEPS ITS SINGLE TEXT NODE: `textContent` is still the whole of the
     * write whenever there is no markup to draw, so the shape `gtk-label.spec.ts` asserts
     * for the XSS answer (no elements at all) is unchanged for every label that does not
     * ask for markup.
     */
    private _draw(target: HTMLElement, text: string, render: LabelMarkupRender | null, drawn: string | null): void {
        if (render === null) {
            this._drawn = null;
            if (target.textContent !== text) target.textContent = text;
            return;
        }
        if (this._drawn === drawn) return;
        this._drawn = drawn;
        target.replaceChildren(...labelMarkupNodes(render, target.ownerDocument, this.useUnderline));
    }

    /**
     * ONE delegated `click` listener, added once and never removed: the anchors are rebuilt
     * on every render, so a listener per anchor would have to be re-added with them, and
     * the element is the node they are always under.
     */
    private _wire(): void {
        if (this._wired) return;
        this._wired = true;
        this.addEventListener('click', (event) => this._click(event));
    }

    private _click(event: MouseEvent): void {
        const target = event.target;
        const anchor = target instanceof Element ? target.closest(`a[${LABEL_LINK_ATTRIBUTE}]`) : null;
        if (anchor === null) return;
        const index = labelMarkupAnchorIndex(anchor);
        const link = index === null ? undefined : this._links[index];
        if (index === null || link === undefined) return;

        // THE DEFAULT IS CANCELLED, every time. The anchor carries a real `href` — it has
        // to, or it is not a link to the keyboard, to the accessibility tree or to "copy
        // link address" — and a browser would therefore NAVIGATE this window. GTK does
        // not: `gtk_label_activate_link` hands the URI to the desktop and leaves the
        // window standing. So the signal runs in the navigation's place.
        event.preventDefault();
        const visited = labelActivateLink(link.href, {
            // `GTK_IS_WINDOW (gtk_widget_get_root (widget))` — a label with no window
            // above it launches nothing. A document with no `defaultView` (one built by
            // `DOMParser`, a template's content) is this port's version of that: there is
            // no window to open anything from.
            rooted: this.isConnected && this.ownerDocument.defaultView !== null,
            emit: () =>
                !this.dispatchEvent(
                    new CustomEvent('activate-link', { bubbles: true, cancelable: true, detail: { uri: link.href } }),
                ),
            launch: (uri) => {
                if (!uriRunsScript(uri)) this.launch(uri);
            },
        });
        if (!visited) return;
        this._links = labelLinkVisited(this._links, index);
        this._paintVisited();
    }

    /**
     * The launcher call, on its own method so a caller (or a spec) can stand in for the
     * window the desktop would have opened — `<gtk-link-button>`'s `launch`, and the same
     * door, because the two must not disagree about what following a link does.
     */
    protected launch(uri: string): void {
        window.open(uri, '_blank', 'noopener');
    }

    /**
     * `visited` onto the anchors already in the DOM, rather than through a re-render: the
     * link that was just clicked holds the focus, and rebuilding the runs under it would
     * take that away for a change of one class.
     */
    private _paintVisited(): void {
        for (const anchor of labelMarkupAnchors(this)) {
            const index = labelMarkupAnchorIndex(anchor);
            if (index !== null) anchor.classList.toggle('visited', this._links[index]?.visited === true);
        }
    }

    /**
     * A WRAPPED OR ELLIPSIZED label centres its BLOCK by `xalign` (`gtklabel.c`,
     * `gtk_label_get_layout_location`), not just each line — `_labels.scss`'s two spacer
     * pseudo-elements split the label's FREE space by `xalign`, and a flex item only has
     * free space to give them once it FITS. `flex-basis: auto` sizes the plain text node to
     * its max-content (single-line) width; once that overflows, `flex-shrink` collapses the
     * zero-basis spacers to nothing and stretches the text item to the full container width
     * instead — which is where the offset was lost (the defect this method fixes).
     *
     * NO PURE-CSS FIX EXISTS: `width: fit-content` clamps to that SAME full-container width
     * the moment its content no longer fits one line — CSS shrink-to-fit is
     * `min(max(min-content, available), max-content)`, and `available` IS the container
     * here, not the narrower width GTK's Pango layout actually wrapped to. So this measures
     * instead, in two passes: first let {@link _wrapSpan} wrap at the FULL container width
     * (`width: ''`, the same collapse above, which is exactly the width GTK's own
     * allocation wraps against), then cap the span at its widest resulting line via
     * `Range.getClientRects()`, which gives the pseudo spacers real free space to split.
     * A CAP, `max-width`, and never `width`: a pinned `width` is also the span's
     * min-content, so the label could no longer shrink below the width it first wrapped
     * at, and a card holding it in a narrower pane grew past the pane and was clipped.
     * GtkLabel's wrapping minimum is its widest word (`gtk_label_measure`), which a capped
     * flex item keeps as its min-content; the cap itself only resolves against a definite
     * container, so the label's max-content stays its text on one line, GTK's natural.
     * Approximate on purpose, and cheap: one synchronous reflow per render. The measured
     * width goes stale whenever the available width or the font changes, and a page does
     * both (a rotated phone, an opened sidebar, a web font arriving late), so
     * {@link connectedCallback} re-measures on each resize and once the fonts have loaded.
     *
     * AN ELLIPSIZED SPAN NEEDS THIS TOO, MEASURED THE HARD WAY: an earlier version of this
     * method skipped it for `ellipsize` without `wrap`, reasoning that `white-space: nowrap`
     * text has one width whichever way it is measured. That reasoning stopped applying the
     * moment `ellipsize` alone started wrapping onto MULTIPLE lines to match GTK
     * (`label.ts`'s header) — `white-space: normal` multi-word text has a real
     * min-content/max-content gap, the exact shrink-to-fit collapse the wrapped case above
     * was already written for. One code path now, for both.
     */
    private _renderSpan(text: string, render: LabelMarkupRender | null, drawn: string | null, clamped: boolean): void {
        // THIS BOX SUPERSEDES THE RUN BOX. `.adw-label-text` is `display: block`, so the
        // runs inside it are inline boxes and the flex-item problem {@link _runSpan}
        // answers cannot arise — one box, not two nested ones.
        if (this._runSpan) {
            this._runSpan.remove();
            this._runSpan = null;
            this._drawn = null;
        }
        if (!this._wrapSpan) {
            this.textContent = '';
            this._wrapSpan = document.createElement('span');
            this._wrapSpan.className = 'adw-label-text';
            this.appendChild(this._wrapSpan);
            // A NEW, EMPTY box: whatever `_drawn` described was in the old one.
            this._drawn = null;
        }
        this._wrapSpan.classList.toggle('adw-label-clamp', clamped);
        this._draw(this._wrapSpan, text, render, drawn);
        this._remeasure();
    }
}

/** The widest line {@link span}'s text wrapped to, at its CURRENT width — see `_renderSpan`. */
function measuredWrapWidth(span: HTMLSpanElement): number | null {
    const range = document.createRange();
    range.selectNodeContents(span);
    let max = 0;
    for (const rect of range.getClientRects()) max = Math.max(max, rect.width);
    return max > 0 ? Math.ceil(max) : null;
}

customElements.define('gtk-label', GtkLabel);
