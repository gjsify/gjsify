// The part of `gi://Priel` these stories use: there is no `@girs/priel` package. `undefined`
// where libpriel is not installed, which is what `&optional` answers (ADR 0087).

declare module 'gi://Priel?version=0&optional' {
    import type Gio from '@girs/gio-2.0';
    import type Gtk from '@girs/gtk-4.0';

    class ContextBin extends Gtk.Widget {
        constructor(params?: { child?: Gtk.Widget; menuModel?: Gio.MenuModel });
    }

    class RefreshView extends Gtk.Widget {
        constructor(params?: { child?: Gtk.Widget });
        refreshing: boolean;
        enabled: boolean;
        allowMouseDrag: boolean;
    }

    const Priel: { ContextBin: typeof ContextBin; RefreshView: typeof RefreshView } | undefined;
    export default Priel;
}
