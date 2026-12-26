// Priel.ContextBin — the context menu of a list row, with the real libpriel.
// original implementation.

import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio?version=2.0';
import GObject from 'gi://GObject?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';
import Priel from 'gi://Priel?version=0&optional';
import { type StoryArgs, type StoryMeta, type StoryModule, StoryWidget } from '@gjsify/storybook';
import { contextBinMeta } from './context-bin.meta.js';
import { MESSAGES } from './messages.js';
import { prielUnavailable } from './unavailable.js';

const ACTIONS = ['Reply', 'Forward', 'Delete'];

/** Story: an inbox whose rows each carry their own context menu. */
export class ContextBinStory extends StoryWidget {
    static {
        GObject.registerClass({ GTypeName: 'AdwStorybookContextBin' }, ContextBinStory);
    }

    constructor() {
        super(StoryWidget.fromMeta(ContextBinStory.getMetadata(), 'Default'));
    }

    static getMetadata(): StoryMeta {
        return { ...contextBinMeta, component: Gtk.Widget.$gtype };
    }

    initialize(): void {
        if (Priel === undefined) {
            this.addContent(prielUnavailable());
            return;
        }

        const column = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, widthRequest: 360 });
        const status = new Gtk.Label({ label: 'Right-click or long-press a message', cssClasses: ['dim-label'] });
        const list = new Gtk.ListBox({
            selectionMode: Gtk.SelectionMode.NONE,
            cssClasses: ['boxed-list', 'rich-list'],
        });

        for (const { sender, text } of MESSAGES.slice(0, 4)) {
            const menu = new Gio.Menu();
            for (const action of ACTIONS) menu.append(action, `message.${action.toLowerCase()}`);

            const words = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 2 });
            words.append(new Gtk.Label({ label: sender, xalign: 0, cssClasses: ['heading'] }));
            words.append(new Gtk.Label({ label: text, xalign: 0, ellipsize: 3, cssClasses: ['caption', 'dim-label'] }));
            const content = new Gtk.Box({ spacing: 12 });
            content.append(new Adw.Avatar({ size: 36, text: sender, showInitials: true }));
            content.append(words);

            const bin = new Priel.ContextBin({ child: content, menuModel: menu });
            const row = new Gtk.ListBoxRow({ child: bin, activatable: false });
            const group = new Gio.SimpleActionGroup();
            for (const label of ACTIONS) {
                const action = new Gio.SimpleAction({ name: label.toLowerCase() });
                action.connect('activate', () => {
                    status.label = `${label}: ${sender}`;
                });
                group.add_action(action);
            }
            row.insert_action_group('message', group);
            list.append(row);
        }

        column.append(list);
        column.append(status);
        this.addContent(column);
    }

    updateArgs(_args: StoryArgs): void {}
}

GObject.type_ensure(ContextBinStory.$gtype);

export const ContextBinStories: StoryModule = { stories: [ContextBinStory] };
