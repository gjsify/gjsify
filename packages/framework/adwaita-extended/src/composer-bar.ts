import GObject from 'gi://GObject?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

import { ChatActionButton } from './chat-action-button.js';
import { ChatEntry } from './chat-entry.js';
import { ensureStyles } from './styles.js';

import Template, { type Children, GTypeName, InternalChildren } from './composer-bar.blp';

/**
 * The rounded bar a message is written in:
 *
 *     ( [start slots] [ ChatEntry ........ ] [end slots] (●) )
 *       status line
 *
 * It only arranges. Slots take whatever the host puts there (attach, emoji, an account switcher),
 * the entry and the action button are the package's own, and nothing here knows what a message is
 * or when Send turns into Stop. Slots and the button sit on the bottom line, so they stay put while
 * the entry grows upwards. The status line is hidden while it is empty.
 */
// `extends Children` on a merged interface, never fields: GJS installs the internal children in
// `registerClass`, and a field would shadow them with `undefined`.
// oxlint-disable-next-line no-unsafe-declaration-merging -- intentional: GJS installs the internal children
export interface ComposerBar extends Children {}

export class ComposerBar extends Gtk.Box {
    static {
        // GtkBuilder only sees types already registered.
        for (const type of [ChatEntry, ChatActionButton]) GObject.type_ensure(type.$gtype);
        GObject.registerClass({ GTypeName, Template, InternalChildren }, ComposerBar);
    }

    constructor() {
        super();
        ensureStyles();
    }

    // The sidecar types `$`-classes as GObject.Object: it reads the template, not this package.
    get entry(): ChatEntry {
        return this._entry as ChatEntry;
    }

    get actionButton(): ChatActionButton {
        return this._action_button as ChatActionButton;
    }

    /** Before the entry, in the order added. */
    addStart(widget: Gtk.Widget): void {
        this._start.append(widget);
    }

    /** Between the entry and the action button, in the order added. */
    addEnd(widget: Gtk.Widget): void {
        this._end.append(widget);
    }

    /** One line under the bar; an empty string hides it. */
    setStatus(text: string): void {
        this._status_label.set_label(text);
        this._status_label.set_visible(text !== '');
    }

    get status(): string {
        return this._status_label.get_label();
    }
}
