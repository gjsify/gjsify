// `Gtk.SizeGroup` in a browser: a `ResizeObserver` reports the layouts, `min-width` / `min-height`
// hold the members. The behaviour is `@gjsify/adwaita-core`'s `size-group.ts`.

import { SizeGroup as CoreSizeGroup, type SizeGroupHost, type SizeGroupModeNick } from '@gjsify/adwaita-core';

/**
 * The margins of `widget`, which GTK counts into its size: `gtk_widget_measure` adds them, and the
 * group compares what it returns. Left out, a member with a margin beside a stretched one made the
 * two grow by that margin on every layout, for ever.
 */
function margins(widget: HTMLElement): { width: number; height: number } {
    // The widget's own, not the computed ones: an alignment is an `auto` margin here, which computes
    // to the space left over beside the widget.
    const own = (side: string): number => Number(widget.getAttribute(`margin-${side}`) ?? 0) || 0;
    return { width: own('start') + own('end'), height: own('top') + own('bottom') };
}

const host: SizeGroupHost<HTMLElement> = {
    size(widget) {
        if (widget.offsetWidth === 0 && widget.offsetHeight === 0) return null;
        const margin = margins(widget);
        return { width: widget.offsetWidth + margin.width, height: widget.offsetHeight + margin.height };
    },
    listen(widget, changed) {
        const observer = new ResizeObserver(changed);
        observer.observe(widget, { box: 'border-box' });
        return () => observer.disconnect();
    },
    setMinimum(widget, axis, length) {
        // `offsetWidth` is the border box; a content-box minimum would add the padding on every pass.
        widget.style.boxSizing = 'border-box';
        widget.style[axis === 'width' ? 'minWidth' : 'minHeight'] = `${length - margins(widget)[axis]}px`;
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
