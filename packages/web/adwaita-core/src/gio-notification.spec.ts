// The `Gio.Notification` core: the shared vectors, and what reaches a platform that shows notifications.

import { describe, expect, it } from '@gjsify/unit';

import { GioApplicationBase, type ApplicationHost } from './application.js';
import { driveNotificationVectors, NOTIFICATION_VECTORS } from './conformance/gio-notification.js';
import { SimpleAction } from './gio-actions.js';
import {
    GioNotification,
    NotificationPriority,
    type NotificationAction,
    type NotificationContent,
} from './gio-notification.js';
import { Variant } from './glib-variant.js';

interface Sent {
    readonly id: string;
    readonly content: NotificationContent;
    readonly activate: (action: NotificationAction | null) => void;
}

const HOST: ApplicationHost = {
    name: 'test',
    requiresWindow: false,
    start: (body) => void body(),
    detach() {},
    exit() {},
};

function notifying(): { sent: Sent[]; withdrawn: string[]; Application: typeof GioApplicationBase } {
    const sent: Sent[] = [];
    const withdrawn: string[] = [];
    class Application extends GioApplicationBase {
        static override host: ApplicationHost = {
            ...HOST,
            notifications: {
                send: (id, content, activate) => void sent.push({ id, content, activate }),
                withdraw: (id) => void withdrawn.push(id),
            },
        };
    }
    return { sent, withdrawn, Application };
}

/** Runs `body` while the application runs, and ends it. */
async function running(app: GioApplicationBase, body: () => void): Promise<void> {
    app.connect('startup', body);
    await app.runAsync();
}

export default async () => {
    const { Application } = notifying();
    await driveNotificationVectors(
        {
            name: 'adwaita-core',
            isOracle: false,
            Notification: GioNotification as never,
            NotificationPriority,
            application: () => new Application({ application_id: 'org.gjsify.vec.Notify' }) as never,
            variant: (text) => Variant.new_string(text),
        },
        { describe, it, expect },
        NOTIFICATION_VECTORS,
    );

    await describe('adwaita-core: Gio.Application.send_notification', async () => {
        await it('hands the platform what the notification said when it was sent', async () => {
            const { sent, withdrawn, Application: App } = notifying();
            const app = new App({ application_id: 'org.gjsify.vec.Sent' });
            await running(app, () => {
                const notification = GioNotification.new('Title');
                notification.set_body('Body');
                notification.set_urgent(true);
                notification.set_category('im.received');
                notification.set_default_action('app.open(3)');
                notification.add_button('Reply', 'app.reply::7');
                app.send_notification('chat', notification);
                notification.set_title('Later');
                app.send_notification(null, notification);
                app.withdraw_notification('chat');
            });
            const { title, body, priority, category, defaultAction, buttons } = sent[0]!.content;
            expect([title, body, priority, category]).toStrictEqual(['Title', 'Body', 3, 'im.received']);
            expect([defaultAction?.name, defaultAction?.target?.print(true)]).toStrictEqual(['app.open', '3']);
            expect(buttons.map(({ label, name, target }) => [label, name, target?.unpack()])).toStrictEqual([
                ['Reply', 'app.reply', '7'],
            ]);
            expect(sent[1]!.content.title).toBe('Later');
            expect(sent[1]!.id === '' || sent[1]!.id === 'chat').toBe(false);
            expect(withdrawn).toStrictEqual(['chat']);
        });

        await it('a click runs the app. action, or activates the application without one', async () => {
            const { sent, Application: App } = notifying();
            const app = new App({ application_id: 'org.gjsify.vec.Clicked' });
            const log: unknown[] = [];
            const open = new SimpleAction({ name: 'open', parameter_type: 's' });
            open.connect('activate', (_action, parameter) => log.push((parameter as Variant).unpack()));
            (app as unknown as { add_action(action: SimpleAction): void }).add_action(open);
            app.connect('activate', () => log.push('activate'));
            await running(app, () => {
                app.send_notification('a', GioNotification.new('Title'));
                const { activate } = sent[0]!;
                activate({ name: 'app.open', target: Variant.new_string('file') });
                activate({ name: 'win.open', target: null });
                activate(null);
            });
            // The last one is the activation of the application itself.
            expect(log).toStrictEqual(['file', 'activate', 'activate']);
            sent[0]!.activate(null);
            expect(log.length).toBe(3);
        });

        await it('a platform without notifications refuses by name', () => {
            class Plain extends GioApplicationBase {
                static override host = HOST;
            }
            const app = new Plain({ application_id: 'org.gjsify.vec.Plain' });
            expect(() => app.send_notification('a', GioNotification.new('Title'))).toThrow();
            expect(() => app.withdraw_notification('a')).toThrow();
        });
    });
};
