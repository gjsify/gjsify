// `Gio.Notification` over the browser's Notification API.
//
// The browser asks the user before a page may show one. The first notification asks, and waits for the
// answer; a refusal is told on the console, as nobody is left to throw to, and so is a notification the
// browser could not show (a desktop without a notification service). Firefox and Safari only ask
// after a user gesture, so an application sends its first one from a click.
//
// REFUSED, in `send_notification()`: a page the browser gives no notifications (no API, or no HTTPS), and
// buttons, which a browser shows only for a service worker the page does not have. The category and the
// priorities below `URGENT` have no counterpart and change nothing. `URGENT` stays until the user answers
// it, where the browser has that (Chromium). A notification outlives the page that sent it, and a later
// page can replace it by its id but not withdraw it.
//
// Reference: https://notifications.spec.whatwg.org/

import {
    NotificationPriority,
    UnsupportedGObjectError,
    type NotificationAction,
    type NotificationContent,
    type NotificationHost,
} from '@gjsify/adwaita-core';

import { textureUrl } from './paintable-view.js';

interface Pending {
    readonly content: NotificationContent;
    readonly activate: (action: NotificationAction | null) => void;
}

/** What waits for the user's answer, by id: a later one replaces it, a withdrawal removes it. */
const pending = new Map<string, Pending>();
const shown = new Map<string, Notification>();

function refuse(detail: string): UnsupportedGObjectError {
    return new UnsupportedGObjectError(
        'Gio.Application.send_notification()',
        `Gio.Application.send_notification(): ${detail}.`,
    );
}

function show(id: string): void {
    const waiting = pending.get(id);
    if (waiting === undefined) return;
    pending.delete(id);
    if (Notification.permission !== 'granted') {
        console.warn(`Gio.Application.send_notification(): '${id}' is not shown, the user allowed no notifications.`);
        return;
    }
    const { content, activate } = waiting;
    const options: NotificationOptions & { renotify: boolean } = {
        // The browser replaces a notification of the same tag; `renotify` tells the user again, as GNOME does.
        tag: id,
        renotify: true,
        requireInteraction: content.priority === NotificationPriority.URGENT,
        ...(content.body === null ? {} : { body: content.body }),
        ...(content.icon === null ? {} : { icon: textureUrl(content.icon) }),
    };
    const notification = new Notification(content.title, options);
    notification.addEventListener('click', () => {
        window.focus();
        notification.close();
        activate(content.defaultAction);
    });
    notification.addEventListener('close', () => {
        if (shown.get(id) === notification) shown.delete(id);
    });
    notification.addEventListener('error', () => {
        if (shown.get(id) === notification) shown.delete(id);
        console.warn(`Gio.Application.send_notification(): the browser could not show '${id}'.`);
    });
    shown.set(id, notification);
}

export const webNotifications: NotificationHost = {
    send(id, content, activate) {
        if (!('Notification' in globalThis)) throw refuse('this browser has no Notification API');
        if (!isSecureContext) throw refuse('a browser shows notifications only for a page served over HTTPS');
        if (content.buttons.length > 0) {
            throw refuse('a page cannot show buttons on a notification; use set_default_action()');
        }
        pending.set(id, { content, activate });
        if (Notification.permission === 'default') void Notification.requestPermission().then(() => show(id));
        else show(id);
    },
    withdraw(id) {
        pending.delete(id);
        shown.get(id)?.close();
        shown.delete(id);
    },
};
