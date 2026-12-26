// Browser port of the Refresh View story. Shares metadata with refresh-view.story.ts.

import { StoryElement, type StoryArgs, type StoryMeta, type WebStoryModule } from '@gjsify/adwaita-storybook';
import { Priel } from '@gjsify/adwaita-web';
import { MESSAGES, type Message, NEW_MESSAGES } from '../../priel/messages.js';
import { refreshViewMeta } from '../../priel/refresh-view.meta.js';

/** How long the pretended request takes. */
const REQUEST_MS = 1500;

function row({ sender, text }: Message): HTMLElement {
    const action = document.createElement('adw-action-row');
    action.setAttribute('title', sender);
    action.setAttribute('subtitle', text);
    action.setAttribute('subtitle-lines', '1');
    const avatar = document.createElement('adw-avatar');
    avatar.setAttribute('size', '32');
    avatar.setAttribute('text', sender);
    avatar.setAttribute('show-initials', '');
    avatar.setAttribute('slot', 'prefix');
    action.append(avatar);
    return action;
}

/** Story: an inbox that a pull, or the app's own button, refreshes. */
export class RefreshViewWebStory extends StoryElement {
    private _view: InstanceType<typeof Priel.RefreshView> | null = null;
    private _arrived = 0;

    constructor() {
        super(RefreshViewWebStory.getMetadata(), 'Default');
    }

    static getMetadata(): StoryMeta {
        return refreshViewMeta;
    }

    initialize(): void {
        const list = document.createElement('gtk-list-box');
        list.setAttribute('selection-mode', 'none');
        list.append(...MESSAGES.map(row));
        const scrolled = document.createElement('gtk-scrolled-window');
        scrolled.setAttribute('hscrollbar-policy', 'never');
        scrolled.append(list);

        const view = new Priel.RefreshView();
        view.child = scrolled;
        view.style.height = '320px';

        const load = () => {
            setTimeout(() => {
                list.prepend(row(NEW_MESSAGES[this._arrived++ % NEW_MESSAGES.length]!));
                view.refreshing = false;
            }, REQUEST_MS);
        };
        view.connect('refresh-requested', load);

        const button = document.createElement('gtk-button');
        button.setAttribute('label', 'Refresh');
        button.setAttribute('pill', '');
        button.style.alignSelf = 'center';
        button.addEventListener('click', () => {
            if (view.refreshing) return;
            view.refreshing = true;
            load();
        });

        const frame = document.createElement('gtk-frame');
        frame.append(view);
        const column = document.createElement('gtk-box');
        column.setAttribute('orientation', 'vertical');
        column.setAttribute('spacing', '12');
        column.style.width = '360px';
        column.append(frame, button);
        this._view = view;
        this.addContent(column);
        this.updateArgs(this.args);
    }

    updateArgs(_args: StoryArgs): void {
        if (this._view === null) return;
        this._view.allow_mouse_drag = this.args.allowMouseDrag as boolean;
        this._view.enabled = this.args.enabled as boolean;
    }
}

export const RefreshViewWebStories: WebStoryModule = { stories: [RefreshViewWebStory] };
