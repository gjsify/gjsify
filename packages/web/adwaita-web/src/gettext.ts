// GJS's `gettext` module in a browser: `import Gettext from 'gettext'` reads the `.mo` files a GNOME
// app ships anyway. `--app browser` answers the bare specifier with this file.
//
// WHAT DIFFERS. A page cannot open `/usr/share/locale/<lang>/LC_MESSAGES/<domain>.mo`, so nothing can
// be found by directory and language: the page fetches the catalogue of the language it wants and
// hands its bytes to `addCatalogue`. `bindtextdomain` and `setlocale` have nothing to act on.
//
// Strings marked in a `.blp` are looked up in the default domain, as GtkBuilder does without a
// `translation-domain`, so `textdomain()` is what makes templates speak the language too. A widget
// that is built already keeps its text: add the catalogue before the first one.
//
// Reference: refs/gjs/modules/core/_gettext.js, function for function.

import { readMoCatalogue, registerDefaultTranslate, type MoCatalogue } from '@gjsify/adwaita-core';

const catalogues = new Map<string, MoCatalogue>();
let defaultDomain = 'messages';

const catalogueOf = (domain: string | null): MoCatalogue | undefined => catalogues.get(domain ?? defaultDomain);

/** A new function each time, because built templates are kept for the translator they were built with. */
function announce(): void {
    registerDefaultTranslate((text, context) => catalogueOf(null)?.text(text, context) ?? text);
}

/** The compiled catalogue of `domain`, in the language of the page. Another one for the domain replaces it. */
export function addCatalogue(domain: string, mo: Uint8Array): void {
    catalogues.set(domain, readMoCatalogue(mo));
    announce();
}

/** Make `domain` the default one; `null` asks which it is. */
export function textdomain(domain: string | null): string {
    if (domain !== null && domain !== defaultDomain) {
        defaultDomain = domain;
        announce();
    }
    return defaultDomain;
}

/** There is no directory to look in. */
export function bindtextdomain(_domain: string, _location: string | null): string | null {
    return null;
}

/** A page has no process locale to change; `null` is what C answers for a locale it cannot set. */
export function setlocale(_category: number, _locale: string | null): string | null {
    return null;
}

export function dgettext(domain: string | null, msgid: string): string {
    return catalogueOf(domain)?.text(msgid) ?? msgid;
}

export function dcgettext(domain: string | null, msgid: string, _category: number): string {
    return dgettext(domain, msgid);
}

export function dngettext(domain: string | null, msgid1: string, msgid2: string, n: number): string {
    return catalogueOf(domain)?.plural(msgid1, n) ?? (n === 1 ? msgid1 : msgid2);
}

export function dpgettext(domain: string | null, context: string, msgid: string): string {
    return catalogueOf(domain)?.text(msgid, context) ?? msgid;
}

export const gettext = (msgid: string): string => dgettext(null, msgid);
export const ngettext = (msgid1: string, msgid2: string, n: number): string => dngettext(null, msgid1, msgid2, n);
export const pgettext = (context: string, msgid: string): string => dpgettext(null, context, msgid);

/** The functions bound to one domain. */
export function domain(name: string) {
    return {
        gettext: (msgid: string): string => dgettext(name, msgid),
        ngettext: (msgid1: string, msgid2: string, n: number): string => dngettext(name, msgid1, msgid2, n),
        pgettext: (context: string, msgid: string): string => dpgettext(name, context, msgid),
    };
}

/** The numbers of glibc's `locale.h`, which GjsPrivate hands out on Linux. */
export const LocaleCategory = {
    CTYPE: 0,
    NUMERIC: 1,
    TIME: 2,
    COLLATE: 3,
    MONETARY: 4,
    MESSAGES: 5,
    ALL: 6,
} as const;

export default {
    addCatalogue,
    LocaleCategory,
    setlocale,
    textdomain,
    bindtextdomain,
    gettext,
    dgettext,
    dcgettext,
    ngettext,
    dngettext,
    pgettext,
    dpgettext,
    domain,
};
