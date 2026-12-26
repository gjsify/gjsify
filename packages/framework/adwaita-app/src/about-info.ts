// The `app.about` dialog from literal {@link AboutInfo} fields. Adw only, so the browser entry
// shares it; the AppStream route (`about-dialog.ts`) reads through Gio and is GNOME-only.

import Adw from 'gi://Adw?version=1';

import type { AboutInfo } from './types.js';

/** Add each of `links` to `dialog` via `Adw.AboutDialog.add_link`, skipping entries with no title or url. */
export function applyAboutLinks(
    dialog: Adw.AboutDialog,
    links: readonly { title: string; url: string }[] | undefined,
): void {
    for (const link of links ?? []) {
        if (link.title && link.url) dialog.add_link(link.title, link.url);
    }
}

export function buildAboutDialog(info: AboutInfo, fallbackIcon: string): Adw.AboutDialog {
    const dialog = new Adw.AboutDialog({
        application_name: info.applicationName,
        application_icon: info.applicationIcon ?? fallbackIcon,
    });
    if (info.version) dialog.version = info.version;
    if (info.developerName) dialog.developer_name = info.developerName;
    if (info.website) dialog.website = info.website;
    if (info.issueUrl) dialog.issue_url = info.issueUrl;
    if (info.license) dialog.license = info.license;
    if (info.comments) dialog.comments = info.comments;
    if (info.copyright) dialog.copyright = info.copyright;
    if (info.developers?.length) dialog.set_developers(info.developers);
    applyAboutLinks(dialog, info.links);
    return dialog;
}
