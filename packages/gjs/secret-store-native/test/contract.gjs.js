// The contract vectors against the macOS Keychain, through the typelib under gjs.
import GLib from 'gi://GLib?version=2.0';
// Side effect only: gjs needs Gio's overrides to wrap the GTask a callback receives.
import 'gi://Gio?version=2.0';
import GjsifySecret from 'gi://GjsifySecret?version=1.0';
import system from 'system';
import { runContract } from './contract-vectors.js';

const call = (start, finish) =>
    new Promise((resolve, reject) => {
        start((source, result) => {
            try {
                resolve(finish(result));
            } catch (error) {
                reject(error);
            }
        });
    });

const makeStore = (ns) => {
    const store = GjsifySecret.Store.new(ns);
    return {
        get: (k) =>
            call(
                (cb) => store.get_async(k, null, cb),
                (r) => store.get_finish(r),
            ),
        set: (k, v) =>
            call(
                (cb) => store.set_async(k, v, null, cb),
                (r) => store.set_finish(r),
            ),
        del: (k) =>
            call(
                (cb) => store.delete_async(k, null, cb),
                (r) => store.delete_finish(r),
            ),
        keys: async () =>
            (await call(
                (cb) => store.keys_async(null, cb),
                (r) => store.keys_finish(r),
            )) ?? [],
        clear: () =>
            call(
                (cb) => store.clear_async(null, cb),
                (r) => store.clear_finish(r),
            ),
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
