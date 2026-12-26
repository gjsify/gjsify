// The driver-contract vectors, host-neutral: the same checks the libsecret
// driver passes (libsecret.gjs.spec.ts), run against the OS store through an
// adapter { get, set, del, keys, clear } of promises. Plain JS: meson runs it
// before any TypeScript is built.
//
// Secrets are test strings. A test-only namespace, removed before and after.

function assert(condition, message) {
    if (!condition) throw new Error(`assertion failed: ${message}`);
}

export async function runContract(makeStore, { windows }) {
    const run = `gjsify-secret-test-${Date.now()}`;
    const a = makeStore(`${run}-a`);
    const b = makeStore(`${run}-b`);
    const nested = makeStore(`${run}-a/sub`);
    const upper = makeStore(`${run}-A`);
    try {
        await a.clear();
        await b.clear();
        await nested.clear();
        await upper.clear();

        // round trip, missing -> null
        assert((await a.get('absent')) === null, 'a missing key reads null');
        await a.set('imap', 'hunter2');
        assert((await a.get('imap')) === 'hunter2', 'round trip');

        // replace
        await a.set('imap', 'second');
        assert((await a.get('imap')) === 'second', 'set replaces');
        assert((await a.keys()).length === 1, 'replace leaves one item');

        // keys, without values
        await a.set('smtp', 'x');
        const keys = (await a.keys()).sort();
        assert(JSON.stringify(keys) === JSON.stringify(['imap', 'smtp']), `keys: ${JSON.stringify(keys)}`);

        // namespace isolation
        assert((await b.get('imap')) === null, 'another namespace does not see the key');
        assert((await b.keys()).length === 0, 'another namespace lists nothing');
        await b.set('imap', 'other');
        assert((await a.get('imap')) === 'second', 'a write in b does not touch a');

        // a '/' in a namespace or a key does not make two items one
        await nested.set('key', 'nested');
        assert((await a.get('sub/key')) === null, 'a slash in a key does not reach another namespace');
        assert(!(await a.keys()).includes('sub/key'), 'a nested namespace is not listed by its parent');

        // non-ASCII secret and key
        await a.set('schlüssel-ü-日本', 'pässwörd-🔑-日本語');
        assert((await a.get('schlüssel-ü-日本')) === 'pässwörd-🔑-日本語', 'non-ASCII round trip');
        assert((await a.keys()).includes('schlüssel-ü-日本'), 'non-ASCII key is listed');

        // case tells keys and namespaces apart, and '%' is an ordinary character
        await a.set('Token', 'capital');
        await a.set('token', 'small');
        await a.set('%54oken', 'percent');
        assert((await a.get('Token')) === 'capital', 'a key differing only in case is another item');
        assert((await a.get('token')) === 'small', 'the lower-case key keeps its own value');
        assert((await a.get('%54oken')) === 'percent', 'a percent sequence is not decoded');
        const listed = await a.keys();
        for (const key of ['Token', 'token', '%54oken']) assert(listed.includes(key), `${key} is listed as written`);
        await a.del('token');
        assert((await a.get('Token')) === 'capital', 'delete leaves the other case alone');
        assert((await upper.get('imap')) === null, 'a namespace differing only in case is another one');
        assert((await upper.keys()).length === 0, 'and it lists nothing');
        await upper.set('imap', 'upper');
        assert((await a.get('imap')) === 'second', 'a write there does not touch this one');
        await upper.clear();
        assert((await a.get('imap')) === 'second', 'nor does clearing it');

        // delete is idempotent
        await a.del('smtp');
        await a.del('smtp');
        assert((await a.get('smtp')) === null, 'deleted key reads null');

        // oversize (Windows blob limit)
        if (windows) {
            let message = null;
            try {
                await a.set('big', 'x'.repeat(2561));
            } catch (error) {
                message = String(error.message ?? error);
            }
            assert(message !== null, 'an oversize secret is refused');
            assert(!message.includes('xxxxxxxx'), 'the error never carries the secret');
            assert((await a.get('big')) === null, 'a refused write stores nothing');
        }

        // clear removes everything of one namespace, and only that
        await a.clear();
        assert((await a.keys()).length === 0, 'clear empties the namespace');
        assert((await b.get('imap')) === 'other', 'clear leaves other namespaces alone');
        assert((await nested.get('key')) === 'nested', 'clear leaves a nested namespace alone');
    } finally {
        await a.clear().catch(() => {});
        await b.clear().catch(() => {});
        await nested.clear().catch(() => {});
        await upper.clear().catch(() => {});
    }
}
