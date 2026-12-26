// Shared, renderer-agnostic metadata for the Priel refresh view story.

import { ControlType, type StoryMeta } from '@gjsify/stories';

export const refreshViewMeta: StoryMeta = {
    title: 'Priel/Refresh View',
    description:
        'Priel.RefreshView — pull the inbox down and let go to refresh: with a finger, or with the mouse while "Allow mouse drag" is on. The button starts the same refresh from the app.',
    controls: [
        { name: 'allowMouseDrag', label: 'Allow mouse drag', type: ControlType.BOOLEAN, defaultValue: true },
        { name: 'enabled', label: 'Pull enabled', type: ControlType.BOOLEAN, defaultValue: true },
    ],
};
