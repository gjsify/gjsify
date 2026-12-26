// `Gtk.SizeGroup` in a browser: a `ResizeObserver` reports the layouts, `min-width` / `min-height`
// hold the members. The behaviour is `@gjsify/adwaita-core`'s `size-group.ts`.

import { SizeGroup as CoreSizeGroup, type SizeGroupHost, type SizeGroupModeNick } from '@gjsify/adwaita-core';

const host: SizeGroupHost<HTMLElement> = {
    size: (widget) =>
        widget.offsetWidth > 0 || widget.offsetHeight > 0
            ? { width: widget.offsetWidth, height: widget.offsetHeight }
            : null,
    listen(widget, changed) {
        const observer = new ResizeObserver(changed);
        observer.observe(widget, { box: 'border-box' });
        return () => observer.disconnect();
    },
    setMinimum(widget, axis, length) {
        // `offsetWidth` is the border box; a content-box minimum would add the padding on every pass.
        widget.style.boxSizing = 'border-box';
        widget.style[axis === 'width' ? 'minWidth' : 'minHeight'] = `${length}px`;
    },
};

export class GtkSizeGroup extends CoreSizeGroup<HTMLElement> {
    constructor(props: { mode?: SizeGroupModeNick | number } = {}) {
        super(host, props);
    }

    static new(mode: SizeGroupModeNick | number): GtkSizeGroup {
        return new GtkSizeGroup({ mode });
    }
}
