```ts
import { routeCache } from '@push-based/ngstream-platform-router';
```

```ts title="Signature"
function routeCache(options: RouteCacheOptions): Record<symbol, RouteCacheOptions>;

interface RouteCacheOptions {
  maxAge: number;
}
```

It says of a route that what the server renders for one of its URLs is the same
for everyone who asks, and for how long it holds. The server's fragment handler
then keeps its answer for a URL that long, and answers the next request for it
without a render. [Keep rendered pages](../platform-router/keep-pages.md) has the
whole of it.

## Parameters

| Parameter        | Type     | Default  | Description                                                                                                               |
| ---------------- | -------- | -------- | ------------------------------------------------------------------------------------------------------------------------- |
| `options.maxAge` | `number` | Required | For how many seconds what was rendered for a URL may be sent again, counted from the end of the render. `0` keeps nothing |

## Returns

An object for a route's `data`. It keeps the options under a symbol, so it does
not get in the way of keys of your own, and a page's inputs are not bound to it.

## Usage

### Say it for a route

<!-- code ../../../../demos/platform-router-full/src/app/routes.ts -->

Each trail is rendered once a minute at most, however many visitors open it or
have it [fetched ahead](../platform-router/fetch-ahead.md).

### Say it for a group of routes

On a route without a component it speaks for the routes under it, down to the
first that has a component:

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

A route under it that says `routeCache()` itself goes by its own time.

### Next to `data` of your own

Spread it, with [`routeSkeleton()`](route-skeleton.md) or
[`speculate()`](speculate.md) if the route has those too:

```ts
data: { ...routeSkeleton(), ...routeCache({ maxAge: 60 }), section: 'trails' }
```

## What you promise with it

- **The page shows nothing of who is asking.** What the server rendered for one
  visitor is sent to the next. This cannot be checked for you.
- **Data that is `maxAge` seconds old is good enough.** The kept answer holds
  the API responses the page was rendered from, and the browser does not ask
  for them again.

## Good to know

- **Every routed component in a fragment has to say it.** A fragment is what
  a platform router's outlet shows, child routes included. With a layout and
  a page in it, the fragment is kept when both routes say `routeCache()`, for
  the shorter of the two times.
- **A page inside a page is kept on its own** when the outlet it goes in is a
  `<platform-router-outlet />`: a fragment for that
  [route level](../platform-router/nested-routes.md#keep-a-level) holds no
  layout, and the layout's route is not asked.
- **It is read on the server**, when a fragment is rendered. The browser learns
  the time from the answer, and holds a page that was fetched ahead for as long.
- **It does nothing for a page load.** A page loaded in the browser's tab is
  rendered each time.

## See also

- [Keep rendered pages](../platform-router/keep-pages.md)
- [`createFragmentStore()`](create-fragment-store.md), where the answers are kept
- [`createPlatformRouterHandler()`](create-platform-router-handler.md#options),
  whose `store` option chooses the store
