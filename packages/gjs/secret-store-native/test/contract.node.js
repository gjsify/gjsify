// The contract vectors against the OS store, through the typelib on the
// @gjsify/node-gi bridge: the host of a packaged Node app on macOS and Windows.
// Nothing but the store is required first, on purpose: a Gio loaded here would
// hide a dylib that cannot bind it itself. The specifier is
// relative for the reason monitor-lifecycle.node.js in gamepad-native gives.
import { runContract } from './contract-vectors.js';

const { requireGi } = await import(new URL('../../../node-gi/node-gi/gi.js', import.meta.url).href);
const GjsifySecret = requireGi('GjsifySecret', '1.0');

const call = (store, op, ...args) =>
    new Promise((resolve, reject) => {
        store[`${op}_async`](...args, null, (_source, result) => {
            try {
                resolve(store[`${op}_finish`](result));
            } catch (error) {
                reject(error);
            }
        });
    });

const makeStore = (ns) => {
    const store = GjsifySecret.Store.new(ns);
    return {
        get: (k) => call(store, 'get', k),
        set: (k, v) => call(store, 'set', k, v),
        del: (k) => call(store, 'delete', k),
        keys: async () => (await call(store, 'keys')) ?? [],
        clear: () => call(store, 'clear'),
    };
};

try {
    await runContract(makeStore, { windows: process.platform === 'win32' });
    console.log('contract: ok');
} catch (error) {
    console.error(`FAIL: ${error.message}`);
    process.exit(1);
}
