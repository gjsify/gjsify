// What every widget emits without a class declaring it, and what has to run while somebody listens.
//
// Two doors lead here: a port widget's own `connect` (`signals.ts`) and the one a registered class
// gets from the registry (`namespace/gobject.ts`). Both ask {@link watchWidgetSignal}, so a signal
// added for one is heard through the other.
//
// Copyright (c) GNOME contributors (GTK). LGPLv2.1+.

import { MAP_SIGNALS, watchMapping } from './widget-mapping.js';
import { NOTIFY_SENSITIVE, NOTIFY_VISIBLE } from './widget-layout.js';
import { NOTIFY_ROOT, watchRoot } from './widget-root.js';

/** `map`, `unmap` and the properties of `Gtk.Widget` that announce themselves, on every widget. */
export const WIDGET_SIGNALS: readonly string[] = [...MAP_SIGNALS, NOTIFY_ROOT, NOTIFY_SENSITIVE, NOTIFY_VISIBLE];

/** Start telling `target`'s `event` if it is one of {@link WIDGET_SIGNALS}; the answer stops it. */
export function watchWidgetSignal(target: object, event: string): (() => void) | undefined {
    if (event === NOTIFY_ROOT) return watchRoot(target);
    return MAP_SIGNALS.includes(event) ? watchMapping(target) : undefined;
}
