```ts
import { routeSkeleton } from '@push-based/ngstream-platform-router';
```

```ts title="Signature"
function routeSkeleton(options?: RouteSkeletonOptions): Record<symbol, RouteSkeletonOptions>;

interface RouteSkeletonOptions {
  vary?: readonly string[];
}
```

It says of a route that its page has a skeleton: what the page shows while its
data loads is the same for every URL that leads to the route. The server can
then render the page in two halves, and the browser keeps the first one for
every link to the route. [Fetch pages ahead](../platform-router/fetch-ahead.md)
has the whole of it.

## Parameters

| Parameter      | Type       | Default | Description                                                                                                               |
| -------------- | ---------- | ------- | ------------------------------------------------------------------------------------------------------------------------- |
| `options.vary` | `string[]` | `[]`    | The parameters the skeleton differs by: of the route's path, or of the query. One skeleton is kept for each set of values |

## Returns

An object for a route's `data`. It keeps the options under a symbol, so it does
not get in the way of keys of your own, and a page's inputs are not bound to it.

## Usage

### Say it for a route

<!-- code ../../../../demos/platform-router-full/src/app/routes.ts -->

The skeleton of `trail/:id` is the trail page with each `@defer` block showing
its `@placeholder`. The browser fetches it once, and shows it for a click on a
link to any trail.

### Vary it by a parameter

When what is outside the page's `@defer` blocks differs by a parameter, name it.
The browser then keeps a skeleton for each value, and asks for the one the link
leads to:

```ts
// `/list/category/popular` has a billboard above the list, `/list/search/alien` has none.
{
  path: 'list/:type/:identifier',
  component: MovieList,
  resources: listResources,
  data: routeSkeleton({ vary: ['type'] }),
}
```

A name that is not a parameter of the path is looked up in the query.

### Next to `data` of your own

Spread it, with [`speculate()`](speculate.md) or [`renderOn()`](render-on.md) if
the route has those too:

```ts
data: { ...routeSkeleton(), ...speculate({ content: 'hover' }), section: 'trails' }
```

## What you promise with it

- **The route's navigation does not wait for data.** A skeleton is rendered
  without making a request, so a `resolve`, a guard that asks the server or a
  resource that is not in `nonBlocking()` would wait for an answer that never
  comes. The server notices: it gives no skeleton, and the page is fetched as
  one fragment.
- **Nothing outside the page's `@defer` blocks shows the URL**, apart from what
  `vary` names. This one cannot be checked for you before the page is used. When
  it does not hold, the content does not fit the skeleton: the browser renders
  the blocks itself and logs a warning.

## Good to know

- **It needs a streamed app**: `provideStreamHydration()` and
  `streamHttpInterceptor`. Without them the server has no skeleton to give.
- **It speaks for the route's component and what is inside it.** A route's
  children go by it too. One of them can say it as well, to add parameters of
  its own to `vary`.
- **It does not speak for a page around it.** On a child route alone, there is
  a skeleton where the page's own `<platform-router-outlet />` changes, and none
  for the page as a whole: see
  [Render nested routes](../platform-router/nested-routes.md#skeletons-and-fetching-ahead).
- **On a route without a component it speaks for the routes under it.**
- **The skeleton is named by the route's path**, from the root down, and by the
  values of `vary`: `/trail/:id`, `/list/:type/:identifier?type=category`. One
  for a page inside a page has its level in front: `#1/region/:slug`. The
  browser and the server each work the name out from the same routes, and a
  skeleton is used only where they agree.
- **A route with a `matcher` instead of a `path`** has no path to name it by. Give
  such routes different `vary` values, or one skeleton serves them all.

## See also

- [Fetch pages ahead](../platform-router/fetch-ahead.md)
- [`SpeculateLink`](speculate-link.md), for the links that have a skeleton fetched
- [`createPlatformRouterHandler()`](create-platform-router-handler.md#options), whose
  `skeletonMaxAge` lets the server keep skeletons
