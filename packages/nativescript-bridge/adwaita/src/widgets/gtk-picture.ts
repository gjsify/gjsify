// GtkPicture — a picture at its natural proportions, for NativeScript.
//
// A `Gdk.Texture` is decoded by the platform (`ImageSource`), and `content-fit` is
// NativeScript's `stretch`: FILL `fill`, CONTAIN `aspectFit`, COVER `aspectFill`. SCALE_DOWN
// is CONTAIN that never enlarges, which is `none` for a picture smaller than its room; the port
// draws it as CONTAIN and says so here.
//
// `can-shrink` is held: this platform always lets a view be smaller than its picture.
//
// Reference: refs/gtk/gtk/gtkpicture.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { GdkTexture, type PaintableLike } from '@gjsify/adwaita-core';
import { Image } from '@nativescript/core';

import { decodeTexture } from '../texture-source.js';
import { applyConstructProps, type ConstructProps } from './construct-props.js';
import { GTK_CONTENT_FITS } from './gtk-enums.js';
import { withSignals } from './signals.js';
import { transitionNick } from './transition-type.js';
import { xmlBoolean } from './xml-values.js';

export type GtkContentFitNick = (typeof GTK_CONTENT_FITS)[number];

const STRETCH: Readonly<Record<GtkContentFitNick, 'fill' | 'aspectFit' | 'aspectFill'>> = {
    fill: 'fill',
    contain: 'aspectFit',
    cover: 'aspectFill',
    'scale-down': 'aspectFit',
};

export class GtkPicture extends withSignals(Image) {
    static readonly GTypeName: string = 'GtkPicture';

    private _paintable: PaintableLike | null = null;
    private _contentFit: GtkContentFitNick = 'contain';
    private _canShrink = true;

    constructor(props?: ConstructProps<GtkPicture>) {
        super();
        this.accessibilityRole = 'image';
        this.stretch = STRETCH[this._contentFit];
        applyConstructProps(this, props);
    }

    static new_for_paintable(paintable: PaintableLike | null): GtkPicture {
        return new GtkPicture({ paintable });
    }

    /** `Gtk.Picture:paintable` — a `Gdk.Texture`, or `null` for an empty picture. */
    get paintable(): PaintableLike | null {
        return this._paintable;
    }

    set paintable(value: PaintableLike | null) {
        const drawable: unknown = value ?? null;
        if (drawable === null) {
            this._paintable = null;
            this.imageSource = undefined;
        } else if (drawable instanceof GdkTexture) {
            this._paintable = drawable;
            this.imageSource = decodeTexture(drawable);
        } else {
            throw new TypeError('Gtk.Picture.paintable: only a Gdk.Texture can be drawn on this platform.');
        }
    }

    /** `Gtk.Picture:content-fit` — a `Gtk.ContentFit`; defaults to `contain`. */
    get contentFit(): GtkContentFitNick {
        return this._contentFit;
    }

    set contentFit(value: GtkContentFitNick | number) {
        this._contentFit = transitionNick(value, GTK_CONTENT_FITS, 'Gtk.ContentFit');
        this.stretch = STRETCH[this._contentFit];
    }

    /** `Gtk.Picture:can-shrink` — held; see the header. */
    get canShrink(): boolean {
        return this._canShrink;
    }

    set canShrink(value: boolean | string) {
        this._canShrink = xmlBoolean(value, this._canShrink);
    }

    /** `Gtk.Picture:alternative-text` — what a screen reader says. */
    get alternativeText(): string | null {
        return this.accessibilityLabel ?? null;
    }

    set alternativeText(value: string | null) {
        this.accessibilityLabel = value ?? undefined;
    }
}
