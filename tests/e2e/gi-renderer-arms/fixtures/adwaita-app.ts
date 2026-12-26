// ADR 0009 (amended): the app shell's browser entry loads, runs an application with its CSS,
// dialog and About action, and resolves when it quits.
import Adw from 'gi://Adw?version=1';

import { AdwaitaApp, errorDialog, runApplication } from '@gjsify/adwaita-app';

export const kind = typeof AdwaitaApp;

export const exercise = async () => {
    const seen: string[] = [];
    const app = new AdwaitaApp({
        applicationId: 'org.gjsify.AdwaitaAppProbe',
        css: '.probe { color: red; }',
        about: { applicationName: 'Probe' },
        onStartup: () => seen.push('startup'),
        createWindow: (application) => {
            const window = new Adw.ApplicationWindow({ application });
            queueMicrotask(() => {
                seen.push(...application.list_actions().sort());
                application.activate_action('about', null);
                void errorDialog(window, 'Probe');
                seen.push('dialog');
                application.quit();
            });
            return window;
        },
    });
    const code = await runApplication(app, []);
    return { seen, code };
};
