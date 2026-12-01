import Adw from 'gi://Adw?version=1';
import GObject from 'gi://GObject?version=2.0';
import Gtk from 'gi://Gtk?version=4.0';

import { DueChip } from './due-chip.js';
import { _ } from './i18n.js';
import { emitSignal } from './signals.js';
import { SourceBadge } from './source-badge.js';
import { ELLIPSIZE_END, ensureStyles } from './styles.js';
import { Tint } from './tint.js';

import Template, { type Children, GTypeName, InternalChildren } from './board-card.blp';

export interface BoardCardData {
    id: string;
    title: string;
    sourceLabel: string;
    /** Source colour as `#rgb` / `#rrggbb`. */
    sourceColour: string;
    /** Initials of the assignees, own avatar first; at most {@link MAX_AVATARS} are drawn. */
    assignees: readonly string[];
    labels: readonly string[];
    due: Date | null;
    /** A card whose source cannot be written: never gets a drag grip (Phase 4). */
    readOnly: boolean;
}

export const MAX_AVATARS = 3;

/**
 * One kanban card:
 *
 *     ▍ Title, at most three lines
 *       ● Source   label  label
 *       <due chip>                 (AB) (CD)
 *
 * The whole card is a button: Tab reaches it, Enter and Space activate it, the accessible name
 * carries title, source, due state and assignees. Signal `card-activated(id)`.
 */
// `extends Children` on a merged interface, never fields: GJS installs the internal children in
// `registerClass`, and a field would shadow them with `undefined`.
// oxlint-disable-next-line no-unsafe-declaration-merging -- intentional: GJS installs the internal children
export interface BoardCard extends Children {}

export class BoardCard extends Gtk.Button {
    static {
        // GtkBuilder only sees types already registered; the badge and chip are ours.
        for (const type of [SourceBadge, DueChip]) GObject.type_ensure(type.$gtype);
        GObject.registerClass(
            {
                GTypeName,
                Template,
                InternalChildren,
                Signals: { 'card-activated': { param_types: [GObject.TYPE_STRING] } },
            },
            BoardCard,
        );
    }

    private cardId = '';
    private isReadOnly = false;
    private readonly tint: Tint;

    constructor() {
        super();
        ensureStyles();
        this.tint = new Tint(this._bar, 'board-bar', (cls, c) => `.${cls} { background-color: ${c}; }`);
        this._lock.set_tooltip_text(_('Read-only'));
        this.connect('clicked', () => emitSignal(this, 'card-activated', this.cardId));
    }

    private get badge(): SourceBadge {
        return this._badge as SourceBadge;
    }

    private get chip(): DueChip {
        return this._chip as DueChip;
    }

    get id(): string {
        return this.cardId;
    }

    get readOnly(): boolean {
        return this.isReadOnly;
    }

    setCard(card: BoardCardData, now: Date = new Date()): void {
        this.cardId = card.id;
        this.isReadOnly = card.readOnly;
        this._title.set_label(card.title);
        this.badge.setSource(card.sourceLabel, card.sourceColour);
        this.tint.set(card.sourceColour);
        this.chip.setDue(card.due, now);
        this._lock.set_visible(card.readOnly);

        clear(this._labels);
        for (const text of card.labels) {
            const label = new Gtk.Label({ label: text, ellipsize: ELLIPSIZE_END, singleLineMode: true });
            label.add_css_class('caption');
            label.add_css_class('dim-label');
            label.add_css_class('gjsify-board-label');
            this._labels.append(label);
        }
        this._labels.set_visible(card.labels.length > 0);

        clear(this._avatars);
        for (const initials of card.assignees.slice(0, MAX_AVATARS)) {
            // Adw.Avatar takes initials from the first letter of each word.
            const avatar = new Adw.Avatar({ size: 24, text: [...initials].join(' '), showInitials: true });
            avatar.add_css_class('gjsify-board-avatar');
            this._avatars.append(avatar);
        }
        this._avatars.set_visible(card.assignees.length > 0);

        const parts = [card.title];
        if (card.sourceLabel) parts.push(card.sourceLabel);
        if (this.chip.get_visible()) parts.push(this.chip.get_label());
        if (card.assignees.length > 0) parts.push(_('Assigned to %s').replace('%s', card.assignees.join(', ')));
        if (card.readOnly) parts.push(_('Read-only'));
        this.update_property([Gtk.AccessibleProperty.LABEL], [parts.join(', ')]);
    }
}

function clear(box: Gtk.Box): void {
    let child = box.get_first_child();
    while (child) {
        const next = child.get_next_sibling();
        box.remove(child);
        child = next;
    }
}
