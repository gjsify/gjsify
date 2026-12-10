// The contract vectors against the macOS Keychain, through the typelib under gjs.
import GLib from 'gi://GLib?version=2.0';
import Gio from 'gi://Gio?version=2.0';
import GjsifySecret from 'gi://GjsifySecret?version=1.0';
import system from 'system';
import { runContract } from './contract-vectors.js';

for (const op of ['get', 'set', 'delete', 'keys', 'clear']) {
    Gio._promisify(GjsifySecret.Store.prototype, `${op}_async`, `${op}_finish`);
}

const makeStore = (ns) => {
    const store = GjsifySecret.Store.new(ns);
    return {
        get: (k) => store.get_async(k, null),
        set: (k, v) => store.set_async(k, v, null),
        del: (k) => store.delete_async(k, null),
        keys: async () => (await store.keys_async(null)) ?? [],
        clear: () => store.clear_async(null),
    };
};

const loop = new GLib.MainLoop(null, false);
let failure = null;
runContract(makeStore, { windows: false })
    .catch((error) => {
        failure = error;
    })
    .finally(() => loop.quit());
loop.run();
if (failure) {
    console.error(`FAIL: ${failure.message}`);
    system.exit(1);
}
console.log('contract: ok');
