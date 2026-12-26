// Priel.RefreshView — pull to refresh an inbox, with the real libpriel.
// original implementation.

import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib?version=2.0';
import GObject from 'gi://GObject?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import Priel from 'gi://Priel?version=0&optional';
import { type StoryArgs, type StoryMeta, type StoryModule, StoryWidget } from '@gjsify/storybook';
import { MESSAGES, type Message, NEW_MESSAGES } from './messages.js';
import { refreshViewMeta } from './refresh-view.meta.js';
import { prielUnavailable } from './unavailable.js';

/** How long the pretended request takes. */
const REQUEST_MS = 1500;

function row({ sender, text }: Message): Adw.ActionRow {
    const action = new Adw.ActionRow({ title: sender, subtitle: text, subtitleLines: 1 });
    action.add_prefix(new Adw.Avatar({ size: 32, text: sender, showInitials: true }));
    return action;
}

/** Story: an inbox that a pull, or the app's own button, refreshes. */
export class RefreshViewStory extends StoryWidget {
    private _view: InstanceType<NonNullable<typeof Priel>['RefreshView']> | null = null;
    private _arrived = 0;

    static {
        GObject.registerClass({ GTypeName: 'AdwStorybookRefreshView' }, RefreshViewStory);
    }

    constructor() {
        super(StoryWidget.fromMeta(RefreshViewStory.getMetadata(), 'Default'));
    }

    static getMetadata(): StoryMeta {
        return { ...refreshViewMeta, component: Gtk.Widget.$gtype };
    }

    initialize(): void {
        if (Priel === undefined) {
            this.addContent(prielUnavailable());
            return;
        }

        const list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, valign: Gtk.Align.START });
        for (const message of MESSAGES) list.append(row(message));

        const view = new Priel.RefreshView({
            child: new Gtk.ScrolledWindow({ child: list, hscrollbarPolicy: Gtk.PolicyType.NEVER }),
        });
        view.set_size_request(360, 320);

        const load = () => {
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, REQUEST_MS, () => {
                list.prepend(row(NEW_MESSAGES[this._arrived++ % NEW_MESSAGES.length]!));
                view.refreshing = false;
                return GLib.SOURCE_REMOVE;
            });
        };
        // Priel's own signal, which no `@girs` package types.
        (view as GObject.Object).connect('refresh-requested' as 'notify', load);

        const button = new Gtk.Button({ label: 'Refresh', halign: Gtk.Align.CENTER, cssClasses: ['pill'] });
        button.connect('clicked', () => {
            if (view.refreshing) return;
            view.refreshing = true;
            load();
        });

        const column = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 });
        column.append(new Gtk.Frame({ child: view }));
        column.append(button);
        this._view = view;
        this.addContent(column);
        this.updateArgs(this.args);
    }

    updateArgs(_args: StoryArgs): void {
        if (this._view === null) return;
        this._view.allowMouseDrag = this.args.allowMouseDrag as boolean;
        this._view.enabled = this.args.enabled as boolean;
    }
}

GObject.type_ensure(RefreshViewStory.$gtype);

export const RefreshViewStories: StoryModule = { stories: [RefreshViewStory] };
