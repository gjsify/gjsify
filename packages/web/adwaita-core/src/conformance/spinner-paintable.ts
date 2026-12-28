// `Adw.SpinnerPaintable`, and what shows one: `Adw.StatusPage:paintable` and `Gtk.Image:paintable`. The
// SAME vectors run on real libadwaita (the ORACLE: a vector that fails there is wrong, never a port
// bug), on the core (which has no widgets, so without the `status-page` and `image` rows) and on
// each port that has the widgets.

import type { ConstructHarness } from './constructs.js';

interface PaintableLike {
    widget: object | null;
    get_widget(): object | null;
    set_widget(widget: object | null): void;
    get_intrinsic_width(): number;
    get_intrinsic_height(): number;
    get_intrinsic_aspect_ratio(): number;
    get_flags(): number;
    connect(signal: string, handler: () => void): number;
}

/** What `Adw.StatusPage` and `Gtk.Image` have in common here. */
export interface PaintableHostLike {
    paintable: unknown;
    iconName: string | null;
    connect(signal: string, handler: () => void): number;
}

/** What a driver hands the vectors. */
export interface SpinnerPaintableSubject {
    readonly name: string;
    readonly isOracle: boolean;
    readonly SpinnerPaintable: {
        new (props?: { widget?: object | null }): PaintableLike;
        new (widget: object | null): PaintableLike;
    };
    widget(): object;
    /** Absent on a subject without widgets. */
    readonly hosts?: { statusPage(): PaintableHostLike; image(): PaintableHostLike };
}

export const SPINNER_PAINTABLE_ROWS = ['paintable', 'widget', 'status-page', 'image'] as const;
export type SpinnerPaintableRow = (typeof SPINNER_PAINTABLE_ROWS)[number];

export interface SpinnerPaintableVector {
    readonly row: SpinnerPaintableRow;
    readonly rule: string;
    readonly observe: (subject: SpinnerPaintableSubject) => unknown;
    readonly shows: unknown;
}

/** Which of the two is shown after each write, and the notifications of the two properties. */
function swap(subject: SpinnerPaintableSubject, host: PaintableHostLike): unknown {
    const log: string[] = [];
    for (const name of ['paintable', 'icon-name']) host.connect(`notify::${name}`, () => void log.push(name));
    const paintable = new subject.SpinnerPaintable({ widget: null });
    host.iconName = 'go-next-symbolic';
    const named = log.splice(0);
    host.paintable = paintable;
    const painted = [host.paintable === paintable, host.iconName || null, log.splice(0)];
    host.paintable = paintable;
    const again = log.splice(0);
    host.iconName = 'go-next-symbolic';
    const back = [host.paintable, host.iconName, log.splice(0)];
    host.paintable = null;
    return [named, painted, again, back, host.iconName];
}

export const SPINNER_PAINTABLE_VECTORS: readonly SpinnerPaintableVector[] = [
    {
        row: 'paintable',
        rule: 'it has no size of its own, is square and says its size never changes',
        observe: ({ SpinnerPaintable }) => {
            const paintable = new SpinnerPaintable();
            return [
                paintable.widget,
                paintable.get_intrinsic_width(),
                paintable.get_intrinsic_height(),
                paintable.get_intrinsic_aspect_ratio(),
                paintable.get_flags(),
            ];
        },
        shows: [null, 0, 0, 1, 1],
    },
    {
        row: 'widget',
        rule: 'a new widget invalidates the contents and notifies, the same one does neither',
        observe: (subject) => {
            const widget = subject.widget();
            const paintable = new subject.SpinnerPaintable();
            const log: string[] = [];
            paintable.connect('notify::widget', () => void log.push('widget'));
            paintable.connect('invalidate-contents', () => void log.push('contents'));
            paintable.widget = widget;
            paintable.widget = widget;
            const held = paintable.get_widget() === widget;
            paintable.set_widget(null);
            return [held, paintable.widget, log];
        },
        shows: [true, null, ['contents', 'widget', 'contents', 'widget']],
    },
    {
        row: 'status-page',
        rule: 'the paintable and the icon name replace each other, and both say so',
        observe: (subject) => swap(subject, subject.hosts!.statusPage()),
        shows: [
            ['icon-name'],
            [true, null, ['paintable', 'icon-name']],
            [],
            [null, 'go-next-symbolic', ['icon-name', 'paintable']],
            'go-next-symbolic',
        ],
    },
    {
        row: 'image',
        rule: 'the paintable and the icon name replace each other, and both say so',
        observe: (subject) => {
            const [named, [shown, name, first], , [paintable, back, second]] = swap(
                subject,
                subject.hosts!.image(),
            ) as [unknown, [boolean, unknown, string[]], unknown, [unknown, unknown, string[]]];
            // Unlike a status page, an image has one content: writing null to either clears it.
            const image = subject.hosts!.image();
            image.iconName = 'go-next-symbolic';
            image.paintable = null;
            const cleared = image.iconName || null;
            image.paintable = new subject.SpinnerPaintable();
            image.iconName = null;
            return [named, shown, name, first.sort(), paintable, back, second.sort(), cleared, image.paintable];
        },
        shows: [
            ['icon-name'],
            true,
            null,
            ['icon-name', 'paintable'],
            null,
            'go-next-symbolic',
            ['icon-name', 'paintable'],
            null,
            null,
        ],
    },
];

export async function driveSpinnerPaintableVectors(
    subject: SpinnerPaintableSubject,
    harness: ConstructHarness,
    vectors: readonly SpinnerPaintableVector[] = SPINNER_PAINTABLE_VECTORS,
): Promise<void> {
    const { describe, it, expect } = harness;
    await describe(`${subject.name}: Adw.SpinnerPaintable`, async () => {
        for (const vector of vectors) {
            if (subject.hosts === undefined && (vector.row === 'status-page' || vector.row === 'image')) continue;
            await it(`${vector.row}: ${vector.rule}`, async () => {
                expect(JSON.stringify(vector.observe(subject))).toBe(JSON.stringify(vector.shows));
            });
        }
    });
}
