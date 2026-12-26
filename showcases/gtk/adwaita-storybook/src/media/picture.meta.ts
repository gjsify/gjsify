// Shared, renderer-agnostic metadata for the Picture story. Imported by the GTK
// renderer (picture.story.ts) and the browser renderer (browser/media/picture.web.ts),
// so both expose identical controls.

import { ControlType, type StoryMeta } from '@gjsify/stories';

/** The picture both renderings fit: a wide 16:9 drawing, so the four fit modes differ. */
export const PICTURE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">' +
    '<rect width="320" height="180" fill="#1c3f6e"/><rect y="132" width="320" height="48" fill="#c9b79c"/>' +
    '<ellipse cx="160" cy="140" rx="62" ry="9" fill="#000" opacity="0.2"/>' +
    '<circle cx="160" cy="88" r="56" fill="#ff7800"/><circle cx="140" cy="68" r="18" fill="#ffbe6f" opacity="0.7"/>' +
    '<path d="M160 36q-2-14 6-22" stroke="#63452c" stroke-width="6" fill="none" stroke-linecap="round"/>' +
    '<path d="M164 30q22-24 48-8q-22 24-48 8z" fill="#33d17a"/></svg>';

export const pictureMeta: StoryMeta = {
    title: 'Media/Picture',
    description:
        'Gtk.Picture — an image fitted to the box it is given, not sized by itself. `content-fit` picks one ' +
        'of the four fit modes (contain, cover, fill, scale-down), `can-shrink` decides whether it may be ' +
        'smaller than its content, and `alternative-text` is what a screen reader hears.',
    controls: [
        {
            name: 'contentFit',
            label: 'Content fit',
            type: ControlType.SELECT,
            options: [
                { label: 'Contain', value: 'contain' },
                { label: 'Cover', value: 'cover' },
                { label: 'Fill', value: 'fill' },
                { label: 'Scale down', value: 'scale-down' },
            ],
            defaultValue: 'contain',
        },
        { name: 'canShrink', label: 'Can shrink', type: ControlType.BOOLEAN, defaultValue: true },
        {
            name: 'alternativeText',
            label: 'Alternative text',
            type: ControlType.TEXT,
            defaultValue: 'A tangerine',
        },
        { name: 'isolateContents', label: 'Isolate contents', type: ControlType.BOOLEAN, defaultValue: true },
        {
            name: 'keepAspectRatio',
            label: 'Keep aspect ratio (deprecated)',
            type: ControlType.BOOLEAN,
            defaultValue: true,
        },
        { name: 'width', label: 'Width (px)', type: ControlType.RANGE, min: 64, max: 320, step: 16, defaultValue: 240 },
    ],
};
