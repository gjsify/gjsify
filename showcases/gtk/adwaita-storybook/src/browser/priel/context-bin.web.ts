// Browser port of the Context Bin story. Shares metadata with context-bin.story.ts.

import { StoryElement, type StoryArgs, type StoryMeta, type WebStoryModule } from '@gjsify/adwaita-storybook';
import { Gio, Priel } from '@gjsify/adwaita-web';
import { contextBinMeta } from '../../priel/context-bin.meta.js';
import { MESSAGES } from '../../priel/messages.js';

const ACTIONS = ['Reply', 'Forward', 'Delete'];

/** An element with attributes and children, the way these stories spell a widget. */
function widget<T extends HTMLElement>(tag: string, attributes: Record<string, string>, ...children: Node[]): T {
    const element = document.createElement(tag) as T;
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    element.append(...children);
    return element;
}

/** Story: an inbox whose rows each carry their own context menu. */
export class ContextBinWebStory extends StoryElement {
    constructor() {
        super(ContextBinWebStory.getMetadata(), 'Default');
    }

    static getMetadata(): StoryMeta {
        return contextBinMeta;
    }

    initialize(): void {
        const status = widget('gtk-label', { class: 'dim-label', label: 'Right-click or long-press a message' });
        const list = widget('gtk-list-box', { class: 'boxed-list rich-list', 'selection-mode': 'none' });

        for (const { sender, text } of MESSAGES.slice(0, 4)) {
            const menu = new Gio.Menu();
            for (const action of ACTIONS) menu.append(action, `message.${action.toLowerCase()}`);

            const words = widget(
                'gtk-box',
                { orientation: 'vertical', spacing: '2' },
                widget('gtk-label', { class: 'heading', xalign: '0', label: sender }),
                widget('gtk-label', { class: 'caption dim-label', xalign: '0', ellipsize: 'end', label: text }),
            );
            words.style.minWidth = '0';
            const content = widget(
                'gtk-box',
                { spacing: '12' },
                widget('adw-avatar', { size: '36', text: sender, 'show-initials': '' }),
                words,
            );

            const bin = new Priel.ContextBin();
            bin.child = content;
            bin.menu_model = menu;
            const row = widget<HTMLElement & { insert_action_group(name: string, group: unknown): void }>(
                'gtk-list-box-row',
                { activatable: 'false' },
                bin,
            );
            const group = new Gio.SimpleActionGroup();
            for (const label of ACTIONS) {
                const action = new Gio.SimpleAction({ name: label.toLowerCase() });
                action.connect('activate', () => status.setAttribute('label', `${label}: ${sender}`));
                group.add_action(action);
            }
            row.insert_action_group('message', group);
            list.append(row);
        }

        const column = widget('gtk-box', { orientation: 'vertical', spacing: '12' }, list, status);
        column.style.width = '360px';
        this.addContent(column);
    }

    updateArgs(_args: StoryArgs): void {}
}

export const ContextBinWebStories: WebStoryModule = { stories: [ContextBinWebStory] };
