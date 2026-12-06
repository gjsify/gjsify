import { describe, expect, it } from '@gjsify/unit';
import {
    appDirName,
    appDirs,
    isDevelopment,
    markDevelopmentWindows,
    profile,
    profileAppId,
    profileAppName,
} from './profile.js';

interface FakeWindow {
    add_css_class(name: string): void;
}

function fakeApp() {
    const classes: string[] = [];
    const window: FakeWindow = { add_css_class: (name: string) => void classes.push(name) };
    let added: ((app: unknown, window: FakeWindow) => void) | undefined;
    const app = {
        get_windows: () => [window],
        connect: (_signal: 'window-added', handler: (app: unknown, window: FakeWindow) => void) => {
            added = handler;
            return 1;
        },
    };
    return { app, classes, window, fire: () => added?.(app, window) };
}

export default async () => {
    await describe('adwaita-app profile', async () => {
        await it('is the default profile without a define', async () => {
            expect(profile).toBe('default');
            expect(isDevelopment).toBe(false);
        });

        await it('suffixes the id only for development, idempotently', async () => {
            expect(profileAppId('eu.x.App', 'default')).toBe('eu.x.App');
            expect(profileAppId('eu.x.App', 'development')).toBe('eu.x.App.Devel');
            expect(profileAppId('eu.x.App.Devel', 'development')).toBe('eu.x.App.Devel');
        });

        await it('suffixes the name only for development, idempotently', async () => {
            expect(profileAppName('Lotsman', 'default')).toBe('Lotsman');
            expect(profileAppName('Lotsman', 'development')).toBe('Lotsman (Dev)');
            expect(profileAppName('Lotsman (Dev)', 'development')).toBe('Lotsman (Dev)');
        });

        await it('derives XDG directory names from the id', async () => {
            expect(appDirName('eu.jumplink.Lotsman')).toBe('lotsman');
            expect(appDirName('eu.jumplink.Lotsman.Devel')).toBe('lotsman-devel');
            expect(appDirs('eu.jumplink.Lotsman.Devel', { config: '/c', data: '/d', cache: '/k' })).toStrictEqual({
                config: '/c/lotsman-devel',
                data: '/d/lotsman-devel',
                cache: '/k/lotsman-devel',
            });
        });

        await it('marks present and future windows only under development', async () => {
            const dev = fakeApp();
            markDevelopmentWindows(dev.app, 'development');
            dev.fire();
            expect(dev.classes).toStrictEqual(['devel', 'devel']);
            const normal = fakeApp();
            markDevelopmentWindows(normal.app, 'default');
            expect(normal.classes.length).toBe(0);
        });
    });
};
