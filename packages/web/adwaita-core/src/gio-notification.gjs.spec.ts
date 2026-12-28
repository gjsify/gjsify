// THE ORACLE: the NOTIFICATION_VECTORS run against real `gi://Gio`. Its application never runs, so nothing
// reaches the desktop. `.gjs.spec.ts` is skipped by `audit-runtimes.mjs`.

import { describe, expect, it, on } from '@gjsify/unit';

import {
    driveNotificationVectors,
    NOTIFICATION_VECTORS,
    type NotificationSubject,
} from './conformance/gio-notification.js';

interface RealGio {
    Application: new (props: { application_id: string }) => ReturnType<NotificationSubject['application']>;
    Notification: NotificationSubject['Notification'];
    NotificationPriority: NotificationSubject['NotificationPriority'];
}

export default async () => {
    await on('Gjs', async () => {
        const Gio = (await import('gi://Gio?version=2.0' as string)).default as RealGio;
        const GLib = (await import('gi://GLib?version=2.0' as string)).default as {
            Variant: { new_string(text: string): unknown };
        };
        await driveNotificationVectors(
            {
                name: 'GJS (real GIO)',
                isOracle: true,
                Notification: Gio.Notification,
                NotificationPriority: Gio.NotificationPriority,
                application: () => new Gio.Application({ application_id: 'org.gjsify.vec.Notify' }),
                variant: (text) => GLib.Variant.new_string(text),
            },
            { describe, it, expect },
            NOTIFICATION_VECTORS,
        );
    });
};
