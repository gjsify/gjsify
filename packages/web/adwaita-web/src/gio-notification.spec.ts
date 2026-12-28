// `Gio.Notification` on the page: the shared vectors, and what the Notification API is asked for. The API
// itself is a stand-in here, since a test run has no permission; the real one is driven by
// `tests/browser/specs/adwaita-shortcuts.spec.ts`.

import { afterEach, beforeEach, describe, expect, it } from '@gjsify/unit';
import { driveNotificationVectors, NOTIFICATION_VECTORS } from '@gjsify/adwaita-core/conformance';

import { Gdk, Gio, GLib, Gtk } from './index.js';

type Permission = 'default' | 'denied' | 'granted';

class FakeNotification extends EventTarget {
    static permission: Permission = 'granted';
    static answer: Permission = 'granted';
    static shown: FakeNotification[] = [];
    static async requestPermission(): Promise<Permission> {
        // The answer comes later than the question.
        await Promise.resolve();
        FakeNotification.permission = FakeNotification.answer;
        return FakeNotification.permission;
    }
    closed = false;

    constructor(
        readonly title: string,
        readonly options: NotificationOptions & { renotify?: boolean },
    ) {
        super();
        FakeNotification.shown.push(this);
    }

    close(): void {
        this.closed = true;
        this.dispatchEvent(new Event('close'));
    }
}

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export const GioNotificationTest = async () => {
    await driveNotificationVectors(
        {
            name: 'adwaita-web',
            isOracle: false,
            Notification: Gio.Notification as never,
            NotificationPriority: Gio.NotificationPriority,
            application: () => new Gtk.Application({ application_id: 'org.gjsify.vec.Notify' }) as never,
            variant: (text) => GLib.Variant.new_string(text),
        },
        { describe, it, expect },
        NOTIFICATION_VECTORS,
    );

    await describe('adwaita-web: Gio.Application.send_notification', async () => {
        const original = Object.getOwnPropertyDescriptor(globalThis, 'Notification');
        const use = (value: unknown) =>
            Object.defineProperty(globalThis, 'Notification', { value, configurable: true, writable: true });
        const shown = FakeNotification.shown;
        let app: Gtk.Application;
        let ended: Promise<number>;

        beforeEach(async () => {
            use(FakeNotification);
            shown.length = 0;
            FakeNotification.permission = 'granted';
            FakeNotification.answer = 'granted';
            app = new Gtk.Application({ application_id: 'org.gjsify.vec.WebNotify' });
            const window = document.createElement('gtk-window');
            app.connect('startup', () => app.add_window(window));
            ended = app.runAsync();
            await settled();
        });
        afterEach(async () => {
            app.quit();
            await ended;
            if (original === undefined) delete (globalThis as { Notification?: unknown }).Notification;
            else Object.defineProperty(globalThis, 'Notification', original);
        });

        await it('shows the title, the body, the icon and an urgent one until it is answered', () => {
            const notification = Gio.Notification.new('Title');
            notification.set_body('Body');
            notification.set_icon(Gdk.Texture.new_from_bytes(new GLib.Bytes(GLib.base64_decode(PNG))));
            notification.set_priority(Gio.NotificationPriority.URGENT);
            app.send_notification('one', notification);
            const [{ title, options }] = shown as [FakeNotification];
            expect(title).toBe('Title');
            expect(options.body).toBe('Body');
            expect(options.icon?.startsWith('data:image/png;base64,')).toBe(true);
            expect(options.requireInteraction).toBe(true);
            expect([options.tag, options.renotify]).toStrictEqual(['one', true]);
        });

        await it('a click runs the default action with its target, or activates the application', () => {
            const log: unknown[] = [];
            const open = new Gio.SimpleAction({ name: 'open', parameter_type: new GLib.VariantType('s') });
            open.connect('activate', (_action, parameter) => log.push((parameter as GLib.Variant).unpack()));
            (app as unknown as { add_action(action: unknown): void }).add_action(open);
            app.connect('activate', () => log.push('activate'));
            const notification = Gio.Notification.new('Title');
            app.send_notification('plain', notification);
            notification.set_default_action('app.open::file');
            app.send_notification('action', notification);
            shown[1]!.dispatchEvent(new Event('click'));
            shown[0]!.dispatchEvent(new Event('click'));
            expect(log).toStrictEqual(['file', 'activate']);
            expect(shown.every(({ closed }) => closed)).toBe(true);
        });

        await it('withdraws by id, and does nothing for one it does not have', () => {
            app.send_notification('one', Gio.Notification.new('One'));
            app.send_notification('two', Gio.Notification.new('Two'));
            app.withdraw_notification('one');
            app.withdraw_notification('none');
            expect(shown.map(({ closed }) => closed)).toStrictEqual([true, false]);
        });

        await it('asks first, then shows the newest of an id and not a withdrawn one', async () => {
            FakeNotification.permission = 'default';
            app.send_notification('one', Gio.Notification.new('Old'));
            app.send_notification('one', Gio.Notification.new('New'));
            app.send_notification('two', Gio.Notification.new('Withdrawn'));
            app.withdraw_notification('two');
            expect(shown.length).toBe(0);
            await settled();
            expect(shown.map(({ title }) => title)).toStrictEqual(['New']);
        });

        const warnings = async (run: () => void): Promise<string> => {
            const { warn } = console;
            const warned: unknown[] = [];
            console.warn = (message: unknown) => void warned.push(message);
            try {
                run();
                await settled();
            } finally {
                console.warn = warn;
            }
            return warned.join('\n');
        };

        await it('tells on the console that the user said no', async () => {
            FakeNotification.permission = 'default';
            FakeNotification.answer = 'denied';
            const warned = await warnings(() => app.send_notification('one', Gio.Notification.new('One')));
            expect(shown.length).toBe(0);
            expect(warned.includes("'one' is not shown")).toBe(true);
        });

        await it('tells on the console that the browser could not show one', async () => {
            const warned = await warnings(() => {
                app.send_notification('one', Gio.Notification.new('One'));
                shown[0]!.dispatchEvent(new Event('error'));
            });
            expect(warned.includes("could not show 'one'")).toBe(true);
        });

        await it('refuses buttons, an icon it cannot draw and a browser without the API', () => {
            const notification = Gio.Notification.new('Title');
            expect(() => notification.set_icon({} as never)).toThrow();
            notification.add_button('Reply', 'app.reply');
            expect(() => app.send_notification('one', notification)).toThrow();
            delete (globalThis as { Notification?: unknown }).Notification;
            expect(() => app.send_notification('one', Gio.Notification.new('Title'))).toThrow();
            expect(shown.length).toBe(0);
        });
    });
};
