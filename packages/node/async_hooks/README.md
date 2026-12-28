# @gjsify/async_hooks

GJS implementation of the Node.js `async_hooks` module. Provides AsyncLocalStorage, AsyncResource, and createHook.

Part of the [gjsify](https://github.com/gjsify/gjsify) project — Node.js and Web APIs for GJS (GNOME JavaScript).

## Installation

```bash
gjsify install @gjsify/async_hooks

# npm or yarn also work (e.g. adding it to an existing project):
npm install @gjsify/async_hooks
yarn add @gjsify/async_hooks
```

## Usage

```typescript
import { AsyncLocalStorage, AsyncResource } from '@gjsify/async_hooks';

const storage = new AsyncLocalStorage();
storage.run({ requestId: '123' }, () => {
  console.log(storage.getStore()); // { requestId: '123' }
});
```

Overlapping `run()`s keep their own store across `await`, promises, timers, `setImmediate`,
`queueMicrotask` and `process.nextTick`.

Two limits differ from Node.js:

- A callback that GLib or a GObject signal calls has no store. Bind it where you register it:
  `button.connect('clicked', AsyncLocalStorage.bind(() => storage.getStore()))`.
- Behind an `await` of something that is not a promise, the store needs a bundle made by
  `gjsify build`.

## License

MIT
