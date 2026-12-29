// `Gio.Notification`, renderer-free: what an application says, and what a click on it does. A platform
// that can show one supplies a `NotificationHost` on its `ApplicationHost`;
// `Gio.Application.send_notification` is in `application.ts`.
//
// A mistake GIO only logs (an action outside `app.`, a malformed detailed name, a null body) is logged
// here in GIO's words, and leaves what it leaves there. An argument GJS refuses throws.
//
// Not here: icons other than a `Gdk.Texture`, since the port has no `Gio.ThemedIcon` a notification
// server could look up.
//
// Reference: GLib gio/gnotification.c
// Copyright (c) GNOME contributors (GLib). LGPLv2.1+.

import { GdkTexture } from './gdk-texture.js';
import { actionNameIsValid, parseDetailedName } from './gio-menu.js';
import { Variant } from './glib-variant.js';
import { GIR_TYPE, GObjectObject, registerBaseClass } from './gobject.js';

/** `Gio.NotificationPriority`. */
export const NotificationPriority = { NORMAL: 0, LOW: 1, HIGH: 2, URGENT: 3 } as const;
export type NotificationPriority = (typeof NotificationPriority)[keyof typeof NotificationPriority];

/** An action of the application with its target: `{ name: 'app.open', target }`. */
export interface NotificationAction {
    readonly name: string;
    readonly target: Variant | null;
}

/** A notification as it was when it was sent. */
export interface NotificationContent {
    readonly title: string;
    readonly body: string | null;
    readonly icon: GdkTexture | null;
    readonly category: string | null;
    readonly priority: NotificationPriority;
    /** What a click on the notification itself activates; `null` activates the application. */
    readonly defaultAction: NotificationAction | null;
    readonly buttons: readonly (NotificationAction & { readonly label: string })[];
}

/** How a platform shows notifications. */
export interface NotificationHost {
    /**
     * Shows `content`, in the place of an earlier one with the same `id`. `activate` is what a click on
     * it or on one of its buttons runs. What the platform cannot show throws.
     */
    send(id: string, content: NotificationContent, activate: (action: NotificationAction | null) => void): void;
    /** Takes the notification off the screen, if it is there. */
    withdraw(id: string): void;
}

type Mutable = { -readonly [K in keyof NotificationContent]: NotificationContent[K] };

const CONTENT = new WeakMap<object, Mutable>();

function contentOf(notification: object): Mutable {
    let content = CONTENT.get(notification);
    if (content === undefined) {
        content = {
            title: '',
            body: null,
            icon: null,
            category: null,
            priority: NotificationPriority.NORMAL,
            defaultAction: null,
            buttons: [],
        };
        CONTENT.set(notification, content);
    }
    return content;
}

/** What `notification` says now; a later change does not reach one that was sent. */
export function notificationContent(notification: GioNotification): NotificationContent {
    const content = contentOf(notification);
    return { ...content, buttons: [...content.buttons] };
}

function text(value: unknown, argument: string): string {
    if (value === null || value === undefined) throw new TypeError(`Argument ${argument} may not be null`);
    return String(value);
}

/** The action a click runs, or `null` where GIO logs a critical and changes nothing. */
function actionOf(where: string, name: string, target: Variant | null | undefined): NotificationAction | null {
    if (!actionNameIsValid(name)) {
        console.error(`${where}: assertion 'g_action_name_is_valid (action)' failed`);
        return null;
    }
    if (target !== null && target !== undefined && !(target instanceof Variant)) {
        throw new TypeError(`${where}: the target has to be a GLib.Variant or null`);
    }
    if (!name.startsWith('app.')) {
        console.warn(`${where}: action '${name}' does not start with 'app.'. This is unlikely to work properly.`);
    }
    return { name, target: target ?? null };
}

/** `g_action_parse_detailed_name`; GIO warns about one it cannot read and changes nothing. */
function detailedActionOf(where: string, detailed: string): NotificationAction | null {
    try {
        const { name, target } = parseDetailedName(detailed);
        return actionOf(where, name, target);
    } catch (error) {
        console.warn(`${where}: ${(error as Error).message}`);
        return null;
    }
}

export class GioNotification extends GObjectObject {
    static [GIR_TYPE] = 'Gio.Notification';

    /** `g_notification_new`. */
    static new(title: string): GioNotification {
        const notification = new GioNotification();
        notification.set_title(title);
        return notification;
    }

    set_title(title: string): void {
        contentOf(this).title = text(title, 'title');
    }

    set_body(body: string | null): void {
        if (body === null || body === undefined) {
            console.error("g_notification_set_body: assertion 'body != NULL' failed");
            return;
        }
        contentOf(this).body = String(body);
    }

    set_icon(icon: object): void {
        if (!(icon instanceof GdkTexture)) {
            throw new TypeError('Gio.Notification.set_icon(): only a Gdk.Texture can be shown on this platform.');
        }
        contentOf(this).icon = icon;
    }

    /** `g_notification_set_priority`: how hard the platform presses it on the user. */
    set_priority(priority: NotificationPriority): void {
        if (!(Object.values(NotificationPriority) as number[]).includes(priority)) {
            throw new Error(`${String(priority)} is not a valid value for enum argument priority`);
        }
        contentOf(this).priority = priority;
    }

    /** Deprecated in GIO for `set_priority`, still there. */
    set_urgent(urgent: boolean): void {
        this.set_priority(urgent ? NotificationPriority.URGENT : NotificationPriority.NORMAL);
    }

    /** `g_notification_set_category`: a hint for the platform, which may have no use for it. */
    set_category(category: string | null): void {
        if (category === '') {
            console.error("g_notification_set_category: assertion 'category == NULL || *category != '\\0'' failed");
            return;
        }
        contentOf(this).category = category ?? null;
    }

    set_default_action(detailed_action: string): void {
        const action = detailedActionOf('g_notification_set_default_action', text(detailed_action, 'detailed_action'));
        if (action !== null) contentOf(this).defaultAction = action;
    }

    set_default_action_and_target(action: string, target: Variant | null): void {
        const where = 'g_notification_set_default_action_and_target_value';
        const parsed = actionOf(where, text(action, 'action'), target);
        if (parsed !== null) contentOf(this).defaultAction = parsed;
    }

    add_button(label: string, detailed_action: string): void {
        const where = 'g_notification_add_button';
        this.#button(label, detailedActionOf(where, text(detailed_action, 'detailed_action')));
    }

    add_button_with_target(label: string, action: string, target: Variant | null): void {
        const where = 'g_notification_add_button_with_target_value';
        this.#button(label, actionOf(where, text(action, 'action'), target));
    }

    #button(label: string, action: NotificationAction | null): void {
        const named = text(label, 'label');
        if (action === null) return;
        const content = contentOf(this);
        content.buttons = [...content.buttons, { ...action, label: named }];
    }
}

registerBaseClass(GioNotification as never, 'GNotification', {}, []);
