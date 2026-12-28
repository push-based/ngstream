```ts
import { createFragmentStore } from '@push-based/ngstream-platform-router/server';
```

```ts title="Signature"
function createFragmentStore(options?: FragmentStoreOptions): MemoryFragmentStore;

interface FragmentStoreOptions {
  maxEntries?: number;
}

interface MemoryFragmentStore extends FragmentStore {
  stats(): FragmentStoreStats;
  clear(): void;
}

interface FragmentStore {
  get(key: string): KeptFragment | undefined | Promise<KeptFragment | undefined>;
  set(key: string, kept: KeptFragment): void | Promise<void>;
}

interface KeptFragment {
  type: string;
  body: string;
  at: number;
  until: number;
}

interface FragmentStoreStats {
  sent: number;
  missed: number;
  entries: number;
}
```

It makes a store in the memory of the process, for the answers of the routes
with [`routeCache()`](route-cache.md).
[`createPlatformRouterHandler()`](create-platform-router-handler.md) makes one
for itself when it is given none. Make one yourself to read what it did, to
empty it, or to say how much it may hold.

## Parameters

| Parameter            | Type     | Default | Description                                                                                         |
| -------------------- | -------- | ------- | --------------------------------------------------------------------------------------------------- |
| `options.maxEntries` | `number` | `500`   | How many answers are kept. With one more, the one that was not sent for the longest time is dropped |

## Returns

A `MemoryFragmentStore`:

| Member    | What it does                                                            |
| --------- | ----------------------------------------------------------------------- |
| `get()`   | The answer kept under a key, if it is still good. Called by the handler |
| `set()`   | Keeps an answer under a key. Called by the handler                      |
| `stats()` | What the store did since it was made                                    |
| `clear()` | Drops every answer, so that each page is rendered again the next time   |

`stats()` returns:

| Property  | What it counts                                                                   |
| --------- | -------------------------------------------------------------------------------- |
| `sent`    | Requests answered with what was kept                                             |
| `missed`  | Requests the store had nothing for, or nothing that was still good               |
| `entries` | Answers in the store now. One that is past its time counts until it is asked for |

## Usage

### Read what it did

```ts title="src/server.ts"
const store = createFragmentStore();
const fragments = createPlatformRouterHandler({ config, allowedHosts, store });

setInterval(() => console.log(store.stats()), 60_000);
// { sent: 412, missed: 37, entries: 31 }
```

### Drop what is kept

```ts
// After the data behind the pages changed:
store.clear();
```

### A store of your own

The handler asks for two functions, and either may return a promise. A
`KeptFragment` is plain data, so it can be written as JSON:

```ts
import type { FragmentStore } from '@push-based/ngstream-platform-router/server';

const shared: FragmentStore = {
  get: (key) => redis.get(key).then((json) => (json === null ? undefined : JSON.parse(json))),
  set: (key, kept) => redis.set(key, JSON.stringify(kept), 'PXAT', kept.until),
};

const fragments = createPlatformRouterHandler({ config, allowedHosts, store: shared });
```

| Property | Type     | What it is                                                    |
| -------- | -------- | ------------------------------------------------------------- |
| `type`   | `string` | The response's `Content-Type`                                 |
| `body`   | `string` | The response's body: one JSON value, or one on each line      |
| `at`     | `number` | When the render ended, in milliseconds since the epoch        |
| `until`  | `number` | When the answer is no longer sent, in milliseconds since then |

The handler checks `until` itself, so a store may return an answer that is past
its time.

## Good to know

- **A key is text with line breaks in it.** It names the build, the host, what
  was asked for and the URL. Use it as it is, or hash it.
- **The store belongs to one process.** Two processes with a store each render a
  page once each.
- **A store that fails does not fail the request.** When `get` rejects, the page
  is rendered. When `set` rejects, the answer is sent and not kept. Both are
  logged.
- **Requests that arrive during a render do not go through the store.** The
  handler answers them from that render, in the process it runs in.

## See also

- [Keep rendered pages](../platform-router/keep-pages.md)
- [`routeCache()`](route-cache.md), which says which routes are kept
