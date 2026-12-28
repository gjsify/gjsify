// `Gio.Notification`: the setters, and `Gio.Application.send_notification`. The SAME vectors run on real
// GIO (the ORACLE), on the core and on each port. GIO has no getters and shows a notification through a
// desktop service, so the oracle runs what throws and what does not; `sent` rows need a subject with a
// platform of its own that records what it was asked to show.

import type { ConstructHarness } from './constructs.js';

export interface NotificationLike {
    set_title(title: string | null): void;
    set_body(body: string | null): void;
    set_priority(priority: number): void;
    set_urgent(urgent: boolean): void;
    set_category(category: string | null): void;
    set_default_action(detailed: string): void;
    set_default_action_and_target(action: string, target: unknown): void;
    add_button(label: string, detailed: string): void;
    add_button_with_target(label: string, action: string, target: unknown): void;
}

export interface NotifyingApplication {
    send_notification(id: string | null, notification: NotificationLike | null): void;
    withdraw_notification(id: string | null): void;
}

export interface NotificationSubject {
    readonly name: string;
    readonly isOracle: boolean;
    readonly Notification: (new () => NotificationLike) & { 'new'(title: string | null): NotificationLike };
    readonly NotificationPriority: Readonly<Record<string, number>>;
    /** An application that never ran. */
    application(): NotifyingApplication;
    variant(text: string): unknown;
}

export interface NotificationVector {
    readonly rule: string;
    readonly observe: (subject: NotificationSubject) => unknown;
    readonly shows: unknown;
}

const throws = (call: () => unknown): boolean => {
    try {
        call();
        return false;
    } catch {
        return true;
    }
};

export const NOTIFICATION_VECTORS: readonly NotificationVector[] = [
    {
        rule: 'the priorities are the GIO numbers',
        observe: ({ NotificationPriority: P }) => [P.NORMAL, P.LOW, P.HIGH, P.URGENT],
        shows: [0, 1, 2, 3],
    },
    {
        rule: 'a null title, an unknown priority and a null label throw; a null body and an empty category only warn',
        observe({ Notification }) {
            const notification = Notification.new('Title');
            return [
                throws(() => Notification.new(null)),
                throws(() => notification.set_title(null)),
                throws(() => notification.set_priority(9)),
                throws(() => notification.add_button(null as never, 'app.a')),
                throws(() => notification.set_body(null)),
                throws(() => notification.set_category('')),
                throws(() => notification.set_category(null)),
                throws(() => notification.set_urgent(true)),
            ];
        },
        shows: [true, true, true, true, false, false, false, false],
    },
    {
        rule: 'an action outside app. and a malformed detailed name warn and do not throw',
        observe(subject) {
            const notification = new subject.Notification();
            return [
                throws(() => notification.set_default_action('win.open')),
                throws(() => notification.set_default_action('app.open(')),
                throws(() => notification.set_default_action("app.open('file')")),
                throws(() => notification.set_default_action_and_target('app.open', subject.variant('file'))),
                throws(() => notification.set_default_action_and_target('app.open', null)),
                throws(() => notification.add_button('Reply', 'app.reply::7')),
                throws(() => notification.add_button_with_target('Reply', 'app.reply', null)),
            ];
        },
        shows: [false, false, false, false, false, false, false],
    },
    {
        rule: 'an application that does not run sends nothing and does not throw; a null notification throws',
        observe(subject) {
            const app = subject.application();
            const notification = subject.Notification.new('Title');
            return [
                throws(() => app.send_notification('a', notification)),
                throws(() => app.withdraw_notification('a')),
                throws(() => app.send_notification('a', null)),
                throws(() => app.withdraw_notification(null)),
            ];
        },
        shows: [false, false, true, true],
    },
];

export async function driveNotificationVectors(
    subject: NotificationSubject,
    harness: ConstructHarness,
    vectors: readonly NotificationVector[],
): Promise<void> {
    const { describe, it, expect } = harness;
    await describe(`${subject.name}: Gio.Notification`, async () => {
        for (const vector of vectors) {
            await it(vector.rule, async () => {
                expect(JSON.stringify(vector.observe(subject))).toBe(JSON.stringify(vector.shows));
            });
        }
    });
}
