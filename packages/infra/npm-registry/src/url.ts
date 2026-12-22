// Credentials written into a registry URL (`https://user:pass@host/`).

/** `text` with the userinfo cut out of every URL in it. For anything a person or a log will see. */
export function redactUrls(text: string): string {
    return text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^/?#\s]*@/gi, '$1');
}

/**
 * Take the userinfo out of a request URL and turn it into the header it stands for. Node's
 * `fetch` refuses such a URL, with the password in its message.
 */
export function splitUserinfo(url: string): { url: string; authorization?: string } {
    const parsed = new URL(url);
    if (!parsed.username && !parsed.password) return { url };
    const pair = `${decode(parsed.username)}:${decode(parsed.password)}`;
    parsed.username = '';
    parsed.password = '';
    return { url: parsed.href, authorization: `Basic ${btoa(pair)}` };
}

/** `URL` leaves a bare `%` alone, which `decodeURIComponent` throws on. */
function decode(part: string): string {
    try {
        return decodeURIComponent(part);
    } catch {
        return part;
    }
}
