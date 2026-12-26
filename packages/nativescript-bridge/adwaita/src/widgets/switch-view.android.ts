// Adwaita's switch on Android: a pill of 46 by 26 with a knob of 20 in it.
//
// Material's switch is a thin track with a knob that hangs over both ends, and in the suffix of a row
// the overhang was cut off. `android.widget.Switch` takes both shapes as drawables. Their colours stay
// the theme's: NativeScript tints the track with `background-color` and the knob with `color`.
//
// Reference: refs/libadwaita/src/stylesheet/widgets/_switch.scss
// Copyright (c) GNOME contributors (libadwaita). LGPLv2.1+.

import { type Switch, Utils } from '@nativescript/core';

/** The metrics of `_switch.scss`, in DIPs. */
const KNOB = 20;
const PADDING = 3;
const WIDTH = 46;

/** The Android classes used here, as far as they are used. */
interface AndroidDrawing {
    graphics: {
        Color: { WHITE: number };
        drawable: {
            GradientDrawable: {
                new (): { setShape(shape: number): void; setCornerRadius(radius: number): void } & Shape;
                OVAL: number;
            };
            LayerDrawable: new (layers: object[]) => Layers;
        };
    };
    widget: { Switch: new (context: unknown) => NativeSwitch };
}

interface Layers {
    setPadding(left: number, top: number, right: number, bottom: number): void;
    setLayerInset(index: number, left: number, top: number, right: number, bottom: number): void;
}

interface Shape {
    setColor(color: number): void;
    setSize(width: number, height: number): void;
}

interface NativeSwitch {
    setTrackDrawable(drawable: object): void;
    setThumbDrawable(drawable: object): void;
    setSwitchMinWidth(width: number): void;
    setThumbTextPadding(padding: number): void;
    setSwitchPadding(padding: number): void;
    setShowText(show: boolean): void;
    setBackground(drawable: object | null): void;
}

declare const android: AndroidDrawing;

/** The runtime's own way to a Java array; a JavaScript one is not taken for it. */
interface JavaArrays {
    create(className: string, length: number): object[];
}

/** One shape as a layer, which is the kind of drawable that can be given a padding. */
function padded(shape: Shape, padding: number): Layers {
    const layers = (Array as unknown as JavaArrays).create('android.graphics.drawable.Drawable', 1);
    layers[0] = shape;
    const layered = new android.graphics.drawable.LayerDrawable(layers);
    layered.setPadding(padding, padding, padding, padding);
    return layered;
}

export function createSwitchView(sw: Switch): object | null {
    const { Color, drawable } = android.graphics;
    const px = (dips: number) => Math.round(Utils.layout.toDevicePixels(dips));
    const padding = px(PADDING);

    const pill = new drawable.GradientDrawable();
    pill.setColor(Color.WHITE);
    pill.setCornerRadius(px(KNOB / 2 + PADDING));
    pill.setSize(px(WIDTH), px(KNOB + 2 * PADDING));
    // The padding of the track is where the knob starts and ends its way.
    const track = padded(pill, padding);

    const knob = new drawable.GradientDrawable();
    knob.setShape(drawable.GradientDrawable.OVAL);
    knob.setColor(Color.WHITE);
    knob.setSize(px(KNOB), px(KNOB));

    const view = new android.widget.Switch(sw._context);
    view.setShowText(false);
    view.setThumbTextPadding(0);
    view.setSwitchPadding(0);
    view.setSwitchMinWidth(px(WIDTH));
    view.setTrackDrawable(track);
    // As high as the track and drawn smaller. Not an `InsetDrawable`: the switch takes its insets off
    // the knob's way a second time, and the knob stops short of the end.
    const thumb = padded(knob, padding);
    thumb.setLayerInset(0, padding, padding, padding, padding);
    view.setThumbDrawable(thumb);
    // Material's ripple is a circle larger than the switch.
    view.setBackground(null);
    return view;
}
