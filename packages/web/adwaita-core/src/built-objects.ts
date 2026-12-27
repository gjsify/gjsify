// The objects a `.blp` writes inside a widget that are not widgets: an event controller, which
// GtkBuilder hands to `gtk_widget_add_controller`, and a `buffer:` object. Each port's builder asks
// here before it treats a node as a child.

import { WidgetEventController, type ControllerHost } from './gtk-event-controllers.js';
import { EventControllerKey } from './gtk-platform.js';
import { GtkTextBuffer } from './text-buffer.js';

/** Gives `parent` the object `child` the way GtkBuilder does; `false` for anything that is a child. */
export function takeBuiltObject(
    parent: object,
    child: unknown,
    slot: string | undefined,
    host: ControllerHost,
): boolean {
    if (child instanceof EventControllerKey && 'add_controller' in parent) {
        (parent as { add_controller(controller: EventControllerKey): void }).add_controller(child);
        return true;
    }
    if (child instanceof WidgetEventController) {
        WidgetEventController.attach(child, host, parent);
        return true;
    }
    if (child instanceof GtkTextBuffer && slot === 'buffer' && 'buffer' in parent) {
        parent.buffer = child;
        return true;
    }
    return false;
}
