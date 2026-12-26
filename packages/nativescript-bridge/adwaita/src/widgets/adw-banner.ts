// AdwBanner — a Libadwaita-style banner strip for NativeScript.
//
// Renders a REAL NativeScript `GridLayout`: a message `Label` and an optional action
// `Button` on a neutral tinted strip from edge to edge. The title stands in the middle of
// the strip, at its start or above the button, as the width allows (`bannerArrangement`). Mirrors `Adw.Banner`: `title`, `buttonLabel`, `revealed`, `useMarkup`,
// `buttonStyle`, and the `button-clicked` signal.
//
// The DEFAULTS and the derivations are headless in `@gjsify/adwaita-core` (ADR 0004),
// reached through `chrome.ts` — including the two that are easy to get backwards
// (`revealed` defaults FALSE, `use-markup` TRUE) and the mnemonic marker the template
// puts on the button, which must not paint as a literal underscore.
//
// FIDELITY: approximated for the reveal and for markup. `Adw.Banner` slides in through
// a `GtkRevealer`; the NS subset has none, so `revealed` toggles `visibility`. A markup
// title is reduced to its plain text rather than painted with its tags — see
// `bannerTitleText`.
//
// THE REDUCTION IS NOW A CHOICE, NOT A MISSING LAYER. `Gtk.Label` DRAWS markup on this
// platform (`widgets/label-markup.ts`), so the banner could too; it does not, because its
// title is a plain `Label` fed from `bannerTitleText`, which is core's `stripMarkup` —
// the pango-only parse, shared with search, preferences and `Adw.AlertDialog`. Moving the
// banner onto the drawn path is a separate change with its own vectors, not a side effect
// of the label gaining them.
//
// Reference: refs/libadwaita/src/adw-banner.c (AdwBanner)
// Reference: refs/libadwaita/src/adw-banner.ui (the template both labels come from)
// Reference: refs/libadwaita/src/stylesheet/widgets/_toolbars.scss
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { Button, GridLayout, ItemSpec, Label } from '@nativescript/core';
import {
    ADW_BANNER_BUTTON_MIN_WIDTH,
    ADW_BANNER_BUTTON_MIN_WIDTH_BELOW,
    ADW_BANNER_PADDING,
    ADW_BANNER_VERTICAL_SPACING,
    bannerArrangement,
    bannerButtonText,
    bannerButtonVisible,
    parseBannerButtonStyle,
} from '@gjsify/adwaita-core';
import type { AdwBannerArrangement, AdwBannerButtonStyle } from '@gjsify/adwaita-core';
import { naturalSizeOf } from '../window-source.js';
import { bannerButtonClassName, bannerTitleText, bannerVisibility, defaultBannerProps } from './chrome.js';
import { xmlBoolean } from './xml-values.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { withSignals } from './signals.js';

/** `Adw.Banner::button-clicked`: the action button was tapped. */
export const BUTTON_CLICKED = 'button-clicked';

/** The banner button's base class, before `button-style` adds its own. */
const BUTTON_BASE_CLASS = 'adw-banner-button';

export class AdwBanner extends withSignals(GridLayout, {
    GTypeName: 'AdwBanner',
    Signals: { [BUTTON_CLICKED]: {} },
}) {
    static readonly GTypeName: string = 'AdwBanner';

    /** The message label (column 0). */
    protected readonly _titleLabel: Label;
    /** The action button (column 1, only in the tree when a label is set). */
    protected readonly _button: Button;
    private _hasButton = false;
    private readonly _props = defaultBannerProps();
    private _arrangement: AdwBannerArrangement | null = null;

    constructor(props?: ConstructProps<AdwBanner>) {
        super();

        this.className = 'adw-banner';

        this.addColumn(new ItemSpec(1, 'star'));
        this.addColumn(new ItemSpec(1, 'auto'));
        this.addRow(new ItemSpec(1, 'auto'));
        this.addRow(new ItemSpec(1, 'auto'));

        const titleLabel = new Label();
        titleLabel.className = 'adw-banner-title';
        titleLabel.textWrap = true;
        titleLabel.verticalAlignment = 'middle';
        GridLayout.setColumn(titleLabel, 0);
        this.addChild(titleLabel);
        this._titleLabel = titleLabel;

        const button = new Button();
        button.className = BUTTON_BASE_CLASS;
        // Adwaita buttons are FLAT — kill the Android Material elevation/shadow.
        button.set('androidElevation', 0);
        GridLayout.setColumn(button, 1);
        button.verticalAlignment = 'middle';
        this._button = button;
        this._arrange('centered');
        // Inside the layout pass a track change is dropped, so the answer lands in the next turn.
        this.addEventListener('layoutChanged', () => setTimeout(() => this._rearrange(), 0));

        button.addEventListener('tap', () => this.emit(BUTTON_CLICKED));

        // A banner is HIDDEN until revealed (adw-banner.c:456-459). Applying the
        // default here rather than leaving `visibility` untouched is the fix for
        // the divergence: a constructed-but-unrevealed banner used to be on
        // screen on a device and off it in the browser.
        this.visibility = bannerVisibility(this._props.revealed);

        applyConstructProps(this, props);
    }

    /** The banner message. Pango markup when {@link useMarkup}. */
    get title(): string {
        return this._props.title;
    }

    set title(value: string) {
        this._props.title = value ?? '';
        this._renderTitle();
    }

    /**
     * Whether {@link title} is Pango markup. Defaults to TRUE, as in libadwaita
     * (:422-425).
     *
     * Markup is reduced to its plain text here — closer to what GTK paints than the raw
     * tags would be, and deliberately not the drawn path `Gtk.Label` takes: see the header.
     */
    get useMarkup(): boolean {
        return this._props.useMarkup;
    }

    set useMarkup(value: boolean | string) {
        this._props.useMarkup = xmlBoolean(value, false);
        this._renderTitle();
    }

    /**
     * The action button label. A non-empty value adds the button to the tree;
     * empty or `null` removes it, matching `label && label[0]` (:663).
     *
     * The template pins the button to `use-underline=True` (adw-banner.ui:33), so
     * the value keeps its mnemonic markers and the PAINTED text drops them.
     */
    get buttonLabel(): string {
        return this._props.buttonLabel;
    }

    set buttonLabel(value: string) {
        const label = value ?? '';
        this._props.buttonLabel = label;
        this._button.text = bannerButtonText(label);

        const wantButton = bannerButtonVisible(label);
        if (wantButton && !this._hasButton) {
            this.addChild(this._button);
            this._hasButton = true;
        } else if (!wantButton && this._hasButton) {
            this.removeChild(this._button);
            this._hasButton = false;
        }
    }

    /**
     * The button's style class — grey (`'default'`) or `.suggested-action`
     * (:764-774). Since 1.7.
     */
    get buttonStyle(): AdwBannerButtonStyle {
        return this._props.buttonStyle;
    }

    set buttonStyle(value: AdwBannerButtonStyle) {
        this._props.buttonStyle = parseBannerButtonStyle(value);
        this._button.className = bannerButtonClassName(this._button.className, this._props.buttonStyle);
    }

    /** Whether the banner is shown. Defaults to FALSE (:456-459). */
    get revealed(): boolean {
        return this._props.revealed;
    }

    set revealed(value: boolean | string) {
        this._props.revealed = xmlBoolean(value, false);
        this.visibility = bannerVisibility(this._props.revealed);
    }

    private _renderTitle(): void {
        this._titleLabel.text = bannerTitleText(this._props.title, this._props.useMarkup);
        this._rearrange();
    }

    /** Ask again where title and button go; the widths are only known on a laid-out banner. */
    private _rearrange(): void {
        const width = this.getActualSize().width - 2 * ADW_BANNER_PADDING;
        if (width <= 0) return;
        const free = { width: -1, height: -1 };
        const button = this._hasButton ? naturalSizeOf(this._button, free).width : null;
        this._arrange(bannerArrangement(width, naturalSizeOf(this._titleLabel, free).width, button));
    }

    private _arrange(arrangement: AdwBannerArrangement): void {
        if (arrangement === this._arrangement) return;
        this._arrangement = arrangement;
        const below = arrangement === 'below';
        const beside = arrangement === 'beside';
        GridLayout.setColumnSpan(this._titleLabel, beside ? 1 : 2);
        this._titleLabel.horizontalAlignment = beside ? 'left' : 'center';
        this._titleLabel.textAlignment = beside ? 'left' : 'center';
        GridLayout.setRow(this._button, below ? 1 : 0);
        GridLayout.setColumn(this._button, below ? 0 : 1);
        GridLayout.setColumnSpan(this._button, below ? 2 : 1);
        this._button.horizontalAlignment = below ? 'center' : 'right';
        this._button.minWidth = below ? ADW_BANNER_BUTTON_MIN_WIDTH_BELOW : ADW_BANNER_BUTTON_MIN_WIDTH;
        this._button.marginTop = below ? ADW_BANNER_VERTICAL_SPACING : 0;
    }
}
