// GtkSizeGroup for NativeScript: the sizes come from `layoutChanged`, the minimum is
// `minWidth` / `minHeight`. The behaviour is `@gjsify/adwaita-core`'s `size-group.ts`.
//
// Reference: refs/gtk/gtk/gtksizegroup.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { Utils, type View } from '@nativescript/core';
import { SizeGroup, type SizeGroupHost, type SizeGroupModeNick } from '@gjsify/adwaita-core';

import { lengthValue, type NsLength } from '../widgets/ns-length.js';

/** `margins` as the platform draws them: each one on a whole pixel. */
function drawn(...margins: NsLength[]): number {
    const { toDevicePixels, toDeviceIndependentPixels } = Utils.layout;
    const pixels = margins.reduce<number>(
        (sum, margin) => sum + Math.round(toDevicePixels(lengthValue(margin) ?? 0)),
        0,
    );
    return toDeviceIndependentPixels(pixels);
}

/**
 * The margins of `widget`, which GTK counts into its size: `gtk_widget_measure` adds them, and the
 * group compares what it returns. Left out, a member with a margin beside a stretched one made the
 * two grow by that margin on every layout, for ever.
 */
const margins = (widget: View): { width: number; height: number } => ({
    width: drawn(widget.marginLeft, widget.marginRight),
    height: drawn(widget.marginTop, widget.marginBottom),
});

const host: SizeGroupHost<View> = {
    size(widget) {
        const size = widget.getActualSize?.();
        if (!size || (size.width === 0 && size.height === 0)) return null;
        const margin = margins(widget);
        return { width: size.width + margin.width, height: size.height + margin.height };
    },
    listen(widget, changed) {
        widget.addEventListener('layoutChanged', changed);
        return () => widget.removeEventListener('layoutChanged', changed);
    },
    setMinimum(widget, axis, length) {
        const own = Math.max(0, length - margins(widget)[axis]);
        if (axis === 'width') widget.minWidth = own;
        else widget.minHeight = own;
    },
};

export class GtkSizeGroup extends SizeGroup<View> {
    constructor(props: { mode?: SizeGroupModeNick | number } = {}) {
        super(host, props);
    }

    static new(mode: SizeGroupModeNick | number): GtkSizeGroup {
        return new GtkSizeGroup({ mode });
    }
}
