// GtkSizeGroup for NativeScript: the sizes come from `layoutChanged`, the minimum is
// `minWidth` / `minHeight`. The behaviour is `@gjsify/adwaita-core`'s `size-group.ts`.
//
// Reference: refs/gtk/gtk/gtksizegroup.c
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import type { View } from '@nativescript/core';
import { SizeGroup, type SizeGroupHost, type SizeGroupModeNick } from '@gjsify/adwaita-core';

const host: SizeGroupHost<View> = {
    size: (widget) => widget.getActualSize?.() ?? null,
    listen(widget, changed) {
        widget.addEventListener('layoutChanged', changed);
        return () => widget.removeEventListener('layoutChanged', changed);
    },
    setMinimum(widget, axis, length) {
        if (axis === 'width') widget.minWidth = length;
        else widget.minHeight = length;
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
