A page that is the same for everyone does not have to be rendered for everyone.
Say of a route how long its page holds, and the server renders it once for a URL
in that time:

- **The first request for a URL is a render**, as before. The server keeps the
  answer.
- **Every request after it is answered with what was kept**, until the time is
  over. No application is started, and the page's API requests are not made.
- **A request that arrives during the render is answered by that render**, part
  for part, so two visitors who ask at once cost one render.

<!-- figure kept-pages -->

In [the example app](../../../../demos/platform-router-full/src/app/routes.ts), a
trail's page makes two requests, which take 250 and 600 ms. One click on a
trail, with nothing fetched ahead, measured in Chrome against a local server
with every request to the server held back for 150 ms:

| The server's answer        | The page is shown after | With the trail after | With its reports after | The server took |
| -------------------------- | ----------------------- | -------------------- | ---------------------- | --------------- |
| Rendered for the click     | about 210 ms            | about 455 ms         | about 790 ms           | about 620 ms    |
| Kept from an earlier click | about 195 ms            | about 195 ms         | about 195 ms           | under 10 ms     |

A kept page arrives whole, so the visitor sees it complete at once. Angular
hydrates it like any other fragment, and the browser makes no request to your API.

## What it needs

Nothing in the browser. The route says it, and
[`createPlatformRouterHandler()`](../api/create-platform-router-handler.md)
does the rest. It works for a fragment that is sent whole, for one that is
[sent in parts](streaming.md), and for the content of a page with a
[skeleton](fetch-ahead.md).

## 1. Say how long a route's page holds

Put [`routeCache()`](../api/route-cache.md) in the route's `data`, with a time in
seconds:

<!-- code ../../../../demos/platform-router-full/src/app/routes.ts -->

With it you say one thing about the route, and it cannot be checked for you:

- **The page shows nothing of who is asking.** No name, no basket, nothing that
  is read from a cookie. What the server rendered for the first visitor is sent
  to the next one.

`maxAge` is how old the data on the page may be. A page that was kept for 59
seconds shows what your API said 59 seconds ago.

## 2. On Cloudflare Workers, pass the context

A page that is to be kept should be rendered to its end, also when the browser
that asked has gone on: a link that leaves the view gives its request up. A
Worker's runtime stops a request's work at that moment, unless it was told to
wait. Pass the handler the Worker's `ctx`, and it tells it:

<!-- code ../../../../demos/platform-router-full/src/worker.ts -->

Any object with a `waitUntil` function will do. Node stops nothing by itself,
so there a function that does nothing is enough:

```ts
const response = await fragments(request, { waitUntil: () => undefined });
```

Without a context, a render ends when its request is given up, as it did
before, and the next request for the URL renders the page.

> [!NOTE]
> Without the context, a request that had joined a render ends without its last
> part when the first request is given up. The browser then loads what is
> missing itself, as it does for any fragment that breaks off.

## What is kept, and under which name

An answer is kept for one URL as it was asked for: the path and the query,
`/trail/2?tab=map` apart from `/trail/2`. It is also kept apart by:

- **The host**, since an app served from two may differ on them.
- **The build**, so a deployment starts with nothing kept.
- **What was asked for**: a fragment in parts, a fragment whole and the content
  for a skeleton are three answers.
- **The route level**: the page with its layout, and the page alone for the
  [outlet inside the layout](nested-routes.md).

Only a `GET` is answered from what was kept. A request that brings values with it
([`toServer`](data.md#send-values-to-the-server)) is a `POST`, and is rendered
from those values.

## For how long

The time runs from the moment the render ended. When it is over the answer is
gone, whether anyone asked for it or not, and the next request is a render.

A fragment can hold more than one routed component: a layout with an outlet of
its own, and the page in it. It is kept only when each of those routes says
`routeCache()`, and for the shortest of their times. A layout that shows the
visitor's name says nothing, and so no fragment that holds it is kept:

```ts
{
  path: 'account',
  component: AccountLayout, // Shows who is signed in: no routeCache().
  children: [{ path: 'help', component: Help, data: routeCache({ maxAge: 3600 }) }],
}
```

A click from one page of the layout to another brings no layout, when the
layout's outlet is a `<platform-router-outlet />`: the fragment is for the
[route level](nested-routes.md#keep-a-level) inside it, and `Help` is kept for
its hour.

On a route without a component, `routeCache()` speaks for the routes under it,
down to the first that has one:

```ts
{
  path: 'guides',
  data: routeCache({ maxAge: 600 }),
  children: [
    { path: '', component: GuideList },
    { path: ':slug', component: Guide },
  ],
}
```

## In the browser

- **A page the browser has is held for as long as the server keeps it**,
  whether it was [fetched ahead](fetch-ahead.md) or with a click. The next
  request would be answered with the same, so the browser does not make it:
  going back to the page asks for nothing. A longer `maxAge` on
  [`speculate`](../api/speculate.md) still wins for a page that was fetched ahead.
- **The browser's own cache may answer.** A kept answer is sent with
  `Cache-Control: public, max-age` and `Age`, so the browser, and a CDN in
  front of your server, may keep it for what is left of its time. A render's
  answer is `no-store`: it may break off, and nothing should keep half a page.

## Ask for a new render

A request with `Cache-Control: no-cache` is rendered, and its answer takes the
place of the one that was kept. It is what `fetch()` sends with
`cache: 'reload'`:

```bash
curl -H 'cache-control: no-cache' http://localhost:4200/_fragment/trail/2
```

After something changed on the server, drop everything at once with a store of
your own:

```ts title="src/server.ts"
import {
  createFragmentStore,
  createPlatformRouterHandler,
} from '@push-based/ngstream-platform-router/server';

const store = createFragmentStore();
const fragments = createPlatformRouterHandler({ config, allowedHosts, store });

// When a trail was edited:
store.clear();
```

## Choose the store

[`createFragmentStore()`](../api/create-fragment-store.md) keeps the answers in
the memory of the process. The handler makes one for itself when you pass none.
Pass your own to read what it did, or to say how many answers it may hold:

```ts
const store = createFragmentStore({ maxEntries: 2000 });
store.stats(); // { sent: 412, missed: 37, entries: 31 }
```

Anything with a `get` and a `set` can be the store, and both may be
asynchronous, so the answers can live where several processes find them:

```ts
import type { FragmentStore } from '@push-based/ngstream-platform-router/server';

const shared: FragmentStore = {
  get: (key) => redis.get(key).then((json) => (json === null ? undefined : JSON.parse(json))),
  set: (key, kept) => redis.set(key, JSON.stringify(kept), 'PXAT', kept.until),
};
```

`store: false` keeps nothing: every request is a render, whatever the routes say.

## See what happened

The report on a navigation says how old the answer was, when it was a kept one:

```ts
readonly navigation = inject(PLATFORM_ROUTER).last;
// { url: '/trail/2', source: 'fragment', streamed: true, kept: 12, loadMs: 9, … }
```

In the Network panel, a kept answer has an `Age` header and a render has none.
The same request, twice, twelve seconds apart:

```bash
curl -sD - -o /dev/null -H 'accept: application/x-ndjson' -H 'x-fragment-only: content' \
  http://localhost:4200/_fragment/trail/2
```

```text
HTTP/1.1 200 OK
vary: accept, x-fragment-only, x-fragment-build, x-fragment-skeleton, x-fragment-level
cache-control: no-store
content-type: application/x-ndjson;charset=utf-8
```

```text
HTTP/1.1 200 OK
vary: accept, x-fragment-only, x-fragment-build, x-fragment-skeleton, x-fragment-level
age: 12
cache-control: public, max-age=60
content-type: application/x-ndjson;charset=utf-8
```

The first took 624 ms and the second 10 ms. The first line of the body says what
the routes said, in both: `"maxAge":60`.

## When nothing is kept

- **A route in the fragment has no `routeCache()`**, or one with `maxAge: 0`.
- **The request is a `POST`**, or says `Cache-Control: no-cache`.
- **The render did not get to its end**: it failed, ran out of time, or its
  request was given up without [the context](#2-on-cloudflare-workers-pass-the-context).
- **The URL leads to no page**, or a guard refused it. Those are a `404`, and a
  `404` is never kept.
- **The handler has `store: false`.**

## Good to know

- **The default store is one process's memory.** With several processes each
  has its own, and each renders a page once. A Cloudflare Worker is such a
  process for a short while: what it keeps is gone when the runtime ends it.
- **It keeps 500 answers** unless you say otherwise. When there is one more, the
  one that was not sent for the longest time goes.
- **A skeleton has a time of its own.** It has no data in it, so `routeCache()`
  says nothing about it:
  [`skeletonMaxAge`](fetch-ahead.md#keep-skeletons-on-the-server) does.
- **A page load is answered from it too, with
  [the shell kept](keep-the-shell.md).** Without that, a page that is loaded in
  the browser's tab is rendered and streamed whole, and only navigations inside
  the app are answered from what was kept.
- **`createPlatformRouterHandler()` does not pass the request to the render**,
  so a page cannot differ by cookie there. In a
  [handler of your own](routes.md#pass-the-request-to-the-app) that does, keep
  only what is the same for every visitor.
- **A redirect on the server is kept too.** The answer says where the server's
  router ended up, and the browser does with it what it does with a rendered
  one.

## Where to go next

- [Keep the shell](keep-the-shell.md), so a page load of a kept page costs no
  render either.
- [Fetch pages ahead](fetch-ahead.md), which asks for many pages: most of them
  are then answered from what was kept.
- [`routeCache()`](../api/route-cache.md) and
  [`createFragmentStore()`](../api/create-fragment-store.md) in the API.
- [`createPlatformRouterHandler()`](../api/create-platform-router-handler.md#options),
  for the `store` option and the context.
