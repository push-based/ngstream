```ts
import { createPlatformRouterHandler } from '@push-based/ngstream-platform-router/server';
```

```ts title="Signature"
function createPlatformRouterHandler(options: PlatformRouterHandlerOptions): PlatformRouterHandler;

interface PlatformRouterHandler {
  (request: Request, context?: FragmentRequestContext): Promise<Response> | null;
  assemble: PageAssembler;
}

interface PlatformRouterHandlerOptions {
  config: ApplicationConfig;
  allowedHosts: readonly string[];
  timeoutMs?: number;
  maxRequestBytes?: number;
  stream?: boolean;
  skeletonMaxAge?: number;
  store?: FragmentStore | false;
  shell?: ShellOptions | false;
}

interface ShellOptions {
  maxAge?: number;
  vary?: (url: URL) => string;
  maxShells?: number;
}

interface FragmentRequestContext {
  waitUntil?(promise: Promise<unknown>): void;
}
```

## Options

| Option            | Type                     | Default           | Description                                                                                                                                                                                                                |
| ----------------- | ------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config`          | `ApplicationConfig`      | Required          | The app's server config, the one its pages are rendered with                                                                                                                                                               |
| `allowedHosts`    | `readonly string[]`      | Required          | Hostnames the app is served from. Requests for any other host are refused                                                                                                                                                  |
| `timeoutMs`       | `number`                 | `10_000`          | How long one render may take, in milliseconds, before it is given up                                                                                                                                                       |
| `maxRequestBytes` | `number`                 | `65_536`          | How much a browser may send with a request, in bytes: the values of route resources with [`toServer`](../platform-router/data.md#send-values-to-the-server)                                                                |
| `stream`          | `boolean`                | `true`            | Whether a fragment may be sent in parts. With `false` it is always whole                                                                                                                                                   |
| `skeletonMaxAge`  | `number`                 | `0`               | For how many seconds a [route's skeleton](route-skeleton.md) is kept: by the handler, in memory, and by the browser and a CDN, with `Cache-Control: public, max-age`. A kept skeleton is sent to every visitor of the host |
| `store`           | `FragmentStore \| false` | A store in memory | Where the answers for routes with [`routeCache()`](route-cache.md) are kept. Pass one from [`createFragmentStore()`](create-fragment-store.md) to read what it did, or one of your own. `false` keeps nothing              |
| `shell`           | `ShellOptions \| false`  | Kept for 300 s    | How [`assemble`](#assemble) keeps the app's shell. `false` has it render every page load whole                                                                                                                             |

## Returns

A function that takes a request and, optionally, a context, and returns:

- **`null`**, at once, when the request is not for a fragment. Pass it on to what
  renders your pages.
- **A promise of a `Response`** when it is, which is for every URL under `/_fragment`.

A request with the header `x-fragment-only: resources` is answered with the values
of the route resources that
[load on the server only](../platform-router/data.md#load-on-the-server-only), and
no HTML. The statuses are the same, except that it is never a `204`: values are
sent to a tab of any build.

| Status | When                                                                           |
| ------ | ------------------------------------------------------------------------------ |
| `200`  | There is a fragment. `Cache-Control: no-store`, unless it was a kept answer    |
| `204`  | The browser runs another build than this server                                |
| `403`  | The host is not in `allowedHosts`                                              |
| `404`  | The URL leads to no component, or a guard refused it                           |
| `400`  | A `POST` whose body is not JSON                                                |
| `405`  | The method is neither `GET` nor `POST`                                         |
| `413`  | A `POST` with more than `maxRequestBytes`. The browser asks again with a `GET` |
| `500`  | The render failed or took too long. The error is in the server's log           |

For anything but a `200`, the browser renders the page itself. When it asked for
values, the resources that asked are in error.

A `200` is one of two:

| `Content-Type`         | When                                                                                  | The body                                  |
| ---------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------- |
| `application/json`     | The fragment is whole                                                                 | One JSON value                            |
| `application/x-ndjson` | It comes in parts: the request accepts this type, and the render was waiting for data | A line of JSON for each part, as rendered |

A fragment comes in parts only in an app with `provideStreamHydration()` and
`streamHttpInterceptor`; see
[Pages that arrive in parts](../platform-router/streaming.md).

For a route with [`routeCache()`](route-cache.md), a `GET` is answered with what
an earlier render left, while that is still good. Such an answer has two more
headers:

| Header          | Value                                                                      |
| --------------- | -------------------------------------------------------------------------- |
| `Age`           | How many seconds ago the render ended                                      |
| `Cache-Control` | `public, max-age=` and the route's time, so a browser or a CDN may keep it |

A request with `Cache-Control: no-cache` is rendered, and its answer is kept in
place of the old one.

### `assemble`

The function also has an `assemble` property, for the `assemble` option of what
renders your pages. With it a page load is put together from the app's shell,
which the handler renders once and keeps, and the page's fragment:

```ts
const fragments = createPlatformRouterHandler({ config, allowedHosts });
const pages = createStreamingWorker({
  rootComponent: App,
  config,
  allowedHosts,
  assemble: fragments.assemble,
});
```

It answers a page request with a document and a `Server-Timing` header that
says where the shell and the page came from, or hands the request back to be
rendered whole. [Keep the shell](../platform-router/keep-the-shell.md) has what
it does and when.

`shell` says how the shell is kept:

| Option      | Type                   | Default   | Description                                                                                                            |
| ----------- | ---------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------- |
| `maxAge`    | `number`               | `300`     | For how many seconds a shell is kept before it is rendered again                                                       |
| `vary`      | `(url: URL) => string` | One shell | Names the shell a URL is shown in; see [A shell per section](../platform-router/keep-the-shell.md#a-shell-per-section) |
| `maxShells` | `number`               | `20`      | How many shells are kept                                                                                               |

Without `assemble` on the page handler, `shell` does nothing.

### The context

The second argument is what the runtime gives a handler next to a request. Only
its `waitUntil` is used, and only for a route with `routeCache()`: with it, a
render goes on to its end when the browser that asked has gone, so the page is
kept for the next request. A Cloudflare Worker's `ctx` is such a context.

## Usage

### With Express, as `ng new --ssr` sets it up

Create the handler once, next to Angular's engine:

<!-- code ../../../../examples/platform-router/src/server.ts region=create -->

Then answer fragments before pages. The two functions that convert the request and
the response come from `@angular/ssr/node`:

<!-- code ../../../../examples/platform-router/src/server.ts region=answer -->

### With a server that speaks `Request` and `Response`

Nothing to convert, so it is one line:

```ts title="src/worker.ts"
const fragments = createPlatformRouterHandler({ config, allowedHosts });

export default {
  fetch: (request, env, ctx) => fragments(request, ctx) ?? pages.fetch(request, env),
} satisfies ExportedHandler<Env>;
```

`pages` is whatever renders your pages. `ctx` is the
[context](#the-context): leave it out if no route has `routeCache()`.

### Keep rendered pages

Nothing to do here: the routes say which pages are kept, with
[`routeCache()`](route-cache.md). To read what the store did, or to empty it,
pass one of your own:

```ts
import {
  createFragmentStore,
  createPlatformRouterHandler,
} from '@push-based/ngstream-platform-router/server';

const store = createFragmentStore({ maxEntries: 2000 });
const fragments = createPlatformRouterHandler({ config, allowedHosts, store });
```

### Keep the shell

Give the handler's `assemble` to what renders your pages, and pass `ctx` to
both on Cloudflare Workers:

```ts title="src/worker.ts"
const fragments = createPlatformRouterHandler({ config, allowedHosts });
const pages = createStreamingWorker({
  rootComponent: App,
  config,
  eventDispatchContract,
  allowedHosts,
  assemble: fragments.assemble,
});

export default {
  fetch: (request, env, ctx) => fragments(request, ctx) ?? pages.fetch(request, env, ctx),
} satisfies ExportedHandler<Env>;
```

### Always send whole fragments

```ts
const fragments = createPlatformRouterHandler({ config, allowedHosts, stream: false });
```

The server then waits for every request before it answers, also in an app that
streams its pages.

## Good to know

- **It comes first.** If the page handler gets the request, it answers with a whole
  page, and the browser renders the next one itself.
- **It does not provide `REQUEST`.** If your app reads cookies or headers while it
  renders, use [`renderFragment()`](render-fragment.md#pass-the-request-to-the-app).
- **One URL has several answers.** A fragment, its two halves, the values of
  route resources and each [route level](../platform-router/nested-routes.md)
  are asked for at the same URL, and differ by a request header.
  Every answer is sent with
  `Vary: accept, x-fragment-only, x-fragment-build, x-fragment-skeleton, x-fragment-level`, and
  with `Cache-Control: no-store` unless it is a kept answer or a kept skeleton.
  That goes for the error statuses too, so a cache in front of the server
  stores only what the routes allow.
- **Every navigation is a render, unless its route is kept.** Count it when you
  size your server, and see [Keep rendered pages](../platform-router/keep-pages.md).
  A request for values runs the router and the loaders, and renders nothing.
- **Requests for one URL at once share a render**, for a route with
  `routeCache()`. The ones that came later get every part the first one got.
- **`timeoutMs` is for the whole render.** If it runs out after the first part
  was sent, the response ends there and the browser fetches what is missing.
- **Parts need a response that is not held back.** A proxy or compression that
  buffers makes them arrive together; see
  [Streaming through proxies](../guides/streaming-through-proxies.md).

## See also

- [Setting it up](../platform-router/setup.md#3-answer-fragment-requests), for Express,
  Cloudflare Workers and Node
- [Pages that arrive in parts](../platform-router/streaming.md)
- [`platformRouterBuild()`](platform-router-build.md), which is behind the `204`
- [`loadRouteResources()`](load-route-resources.md), which answers a request for
  values
- [Keep rendered pages](../platform-router/keep-pages.md), for `store` and the
  context
- [Keep the shell](../platform-router/keep-the-shell.md), for `assemble` and
  `shell`
