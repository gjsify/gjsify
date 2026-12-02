// @gjsify/adwaita-extended — the composer bar is built from `composer-bar.blp`.
//
// GJS + a GTK runtime, no display.

import { describe, expect, it } from '@gjsify/unit';

import Gtk from 'gi://Gtk?version=4.0';

import { ChatActionButton } from './chat-action-button.js';
import { ChatEntry } from './chat-entry.js';
import { ComposerBar } from './composer-bar.js';

Gtk.init_check();

export default async (): Promise<void> => {
    await describe('composer bar template', async () => {
        await it('lays out slots, entry and action button on one row', async () => {
            const bar = new ComposerBar();
            expect(bar.has_css_class('gjsify-composer-bar')).toBe(true);
            expect(bar.entry instanceof ChatEntry).toBe(true);
            expect(bar.actionButton instanceof ChatActionButton).toBe(true);
            const row = bar.entry.get_parent();
            expect(row === bar._start.get_parent()).toBe(true);
            expect(row?.get_last_child() === bar.actionButton).toBe(true);
            expect(bar._status_label.get_visible()).toBe(false);
        });

        await it('puts slot widgets before and after the entry', async () => {
            const bar = new ComposerBar();
            const attach = new Gtk.Button({ label: 'attach' });
            const emoji = new Gtk.Button({ label: 'emoji' });
            bar.addStart(attach);
            bar.addEnd(emoji);
            expect(attach.get_parent() === bar._start).toBe(true);
            expect(emoji.get_parent() === bar._end).toBe(true);
        });

        await it('shows the status line only while it has text', async () => {
            const bar = new ComposerBar();
            bar.setStatus('Sending…');
            expect(bar.status).toBe('Sending…');
            expect(bar._status_label.get_visible()).toBe(true);
            bar.setStatus('');
            expect(bar._status_label.get_visible()).toBe(false);
        });
    });
};
