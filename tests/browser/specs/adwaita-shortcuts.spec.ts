import { chromium, firefox, test, expect } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { discoverBundles } from '../scripts/discover-bundles.mjs';

// `Gtk.ShortcutController` under REAL key presses, and `Gio.Notification` on the real Notification API.
//
// `packages/web/adwaita-web/src/gtk-shortcuts.spec.ts` holds the rules with dispatched events, which have
// no default action. What only a routed key shows is here: that a key the text field edits with still
// edits, that a key a shortcut took does not type or press as well, and that a key with nothing focused
// reaches the window. A notification needs a permission only the browser context can grant.
//
// Like `adwaita-keyboard.spec.ts` it runs on the package's test bundle; `import()` of the same URL answers
// the module the harness loaded, whose exports are the namespaces.

const HARNESS_PATH = '/tests/browser/harness/index.html';
const DONE_SELECTOR = '[data-tests-done="true"]';
const BUNDLE_TIMEOUT = 110_000;

const adwaita = discoverBundles().find((bundle) => bundle.packageName === 'adwaita-web');

// Bound to the staged set, as `adwaita-keyboard.spec.ts` explains.
if (adwaita === undefined) {
    test('adwaita-web shortcuts — bundle not staged', () => {
        console.warn('No packages/web/adwaita-web/dist/test.browser.mjs — the real-key shortcut spec did not run.');
    });
} else {
    const { url } = adwaita;
    test('adwaita-web shortcuts (real key presses)', ({ page }) => driveShortcuts(page, url));
    test('adwaita-web notifications (real Notification API)', async ({ browserName }) => {
        const browser =
            browserName === 'chromium'
                ? // The default is the headless shell, which denies every notification.
                  await chromium.launch({ channel: 'chromium' })
                : // Firefox hands a notification to the desktop, and a CI runner has none to take it.
                  await firefox.launch({ firefoxUserPrefs: { 'alerts.useSystemBackend': false } });
        await driveNotifications(browser, url);
        await browser.close();
    });
}

async function load(page: Page, bundleUrl: string): Promise<void> {
    await page.goto(`${HARNESS_PATH}?bundle=${encodeURIComponent(bundleUrl)}`);
    await page.waitForSelector(DONE_SELECTOR, { timeout: BUNDLE_TIMEOUT });
}

async function driveShortcuts(page: Page, bundleUrl: string): Promise<void> {
    await load(page, bundleUrl);
    await page.evaluate(async (url) => {
        const { Gtk } = await import(url);
        const log: string[] = [];
        Object.assign(globalThis, { shortcutLog: log });
        const window = document.createElement('gtk-application-window') as HTMLElement & {
            add_controller(controller: unknown): void;
        };
        const entry = document.createElement('gtk-entry');
        const button = document.createElement('gtk-button');
        button.id = 'button';
        button.textContent = 'Press';
        button.addEventListener('click', () => log.push('click'));
        const box = document.createElement('gtk-box');
        box.append(entry, button);
        window.append(box);
        const controller = new Gtk.ShortcutController();
        for (const trigger of ['a', 'BackSpace', '<Control>k', 'Return', 'F6', 'Escape']) {
            controller.add_shortcut(
                new Gtk.Shortcut({
                    trigger: Gtk.ShortcutTrigger.parse_string(trigger),
                    action: Gtk.CallbackAction.new(() => {
                        log.push(trigger);
                        return true;
                    }),
                }),
            );
        }
        window.add_controller(controller);
        document.body.replaceChildren(window);
        const app = new Gtk.Application({ application_id: 'org.gjsify.vec.Keys' });
        app.connect('startup', () => app.add_window(window));
        void app.runAsync();
    }, bundleUrl);
    const took = () => page.evaluate(() => (globalThis as unknown as { shortcutLog: string[] }).shortcutLog.splice(0));
    const input = page.locator('gtk-entry input');

    // The field types and deletes; only what it has no use for reaches the window.
    await input.focus();
    await page.keyboard.press('a');
    await page.keyboard.press('b');
    await page.keyboard.press('Backspace');
    expect(await input.inputValue()).toBe('a');
    expect(await took()).toEqual([]);
    await page.keyboard.press('Control+k');
    await page.keyboard.press('F6');
    expect(await took()).toEqual(['<Control>k', 'F6']);
    expect(await input.inputValue()).toBe('a');

    // A focused button keeps Return, once; a letter is the window's.
    await page.locator('#button button').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('a');
    expect(await took()).toEqual(['click', 'a']);

    // Nothing focused: the window of the application still hears the key.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('a');
    await page.keyboard.press('Escape');
    expect(await took()).toEqual(['a', 'Escape']);
}

async function driveNotifications(browser: Browser, bundleUrl: string): Promise<void> {
    const { baseURL } = test.info().project.use;
    const context = await browser.newContext({ baseURL });
    await context.grantPermissions(['notifications'], { origin: new URL(baseURL!).origin });
    const page = await context.newPage();
    await load(page, bundleUrl);
    const seen = await page.evaluate(async (url) => {
        const { Gio, Gtk } = await import(url);
        const log: string[] = [];
        const Real = globalThis.Notification;
        // The real class, watched: what it was given and that the browser took it.
        const made: Notification[] = [];
        globalThis.Notification = new Proxy(Real, {
            construct(target, args) {
                const notification = Reflect.construct(target, args) as Notification;
                made.push(notification);
                return notification;
            },
        });
        const app = new Gtk.Application({ application_id: 'org.gjsify.vec.Notes' });
        const window = document.createElement('gtk-window');
        app.connect('startup', () => app.add_window(window));
        app.connect('activate', () => log.push('activate'));
        void app.runAsync();
        await new Promise((resolve) => setTimeout(resolve, 0));
        log.length = 0;
        const note = Gio.Notification.new('Title');
        note.set_body('Body');
        app.send_notification('one', note);
        const [shown] = made as [Notification];
        log.push(
            await new Promise<string>((resolve) => {
                shown.addEventListener('show', () => resolve('show'));
                shown.addEventListener('error', () => resolve('error'));
            }),
        );
        log.push(Real.permission, shown.title, shown.body, shown.tag);
        shown.dispatchEvent(new Event('click'));
        app.withdraw_notification('one');
        app.quit();
        return log;
    }, bundleUrl);
    await context.close();
    expect(seen).toEqual(['show', 'granted', 'Title', 'Body', 'one', 'activate']);
}
