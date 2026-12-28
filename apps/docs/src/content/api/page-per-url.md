```ts
import { pagePerUrl } from '@push-based/ngstream-platform-router';
```

```ts title="Signature"
function pagePerUrl(): Record<symbol, true>;

function keepsPage(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot): boolean;

class PlatformRouteReuseStrategy extends BaseRouteReuseStrategy {}
```

It says of a route that each of its URLs is a page of its own. Angular's router
keeps a route's component when a navigation leads to the same route with other
parameters, as from `/list/genre/18` to `/list/genre/35`: the component takes
the new parameters and the browser loads the new data. There is no new
component for the server to render, so nothing is fetched ahead for such a link.

With `pagePerUrl()` the router puts a new component in the outlet, as it does
between two routes. The server renders the page, a link to it can have it
[fetched ahead](../platform-router/fetch-ahead.md), and the route's skeleton is
shown the moment the link is clicked.

## Returns

An object for a route's `data`. It keeps its mark under a symbol, so it does not
get in the way of keys of your own, and a page's inputs are not bound to it.

## Usage

### Say it for a route

The movies app has one route for every list: a category, a genre, a search. Its
menu leads from one list to the next:

<!-- code ../../../../demos/movies/src/app/routes.ts region=list -->

### Tell the router

The router is told by `providePlatformRouter()`. It is required for this, with
or without options:

```ts title="src/app/app.config.ts"
providers: [
  provideRouter(platformRoutes(routes)),
  providePlatformRouter(),
  // …
];
```

Without it the router keeps the component as before, and the platform router
logs a warning that names the route.

### With a `RouteReuseStrategy` of your own

`providePlatformRouter()` provides `PlatformRouteReuseStrategy`, which is the
router's own strategy with this one exception. Provide yours after it, and ask
`keepsPage()`:

```ts
@Injectable()
export class MyReuseStrategy extends BaseRouteReuseStrategy {
  override shouldReuseRoute(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot) {
    return super.shouldReuseRoute(future, curr) && keepsPage(future, curr);
  }
}
```

## What counts as another URL

| The navigation changes                                                    | The component |
| ------------------------------------------------------------------------- | ------------- |
| A parameter of the route's own path: `/list/genre/18` to `/list/genre/35` | Is a new one  |
| A matrix parameter on the route's own path                                | Is a new one  |
| Only the query: `/list/genre/18?page=2`                                   | Is kept       |
| Only a page inside this one, in its own outlet                            | Is kept       |
| Nothing: a link to the page that is up                                    | Is kept       |

## What it costs

- **The component's state is gone.** A new component starts from its inputs.
  What should outlive it belongs in a service, as the movies app does with the
  pages of a list that were already loaded.
- **A render on the server for each such click**, where the browser asked the
  API itself before. Let the server [keep the page](../platform-router/keep-pages.md)
  when it is the same for everyone.
- **The window scrolls as for any new page**, to the top with
  `scrollPositionRestoration: 'enabled'`.

## Good to know

- **Use it where each URL is a page to the visitor**: a list, an article, a
  product. Leave a route as it is where a parameter changes a part of the
  page, such as a tab or a sort order.
- **A route with pages inside it** gets a new component for the page around
  them, and the inner page with it. Without `pagePerUrl()` the page around
  them is kept and the server renders the inner
  [route level](../platform-router/nested-routes.md) alone.
- **It is read in the browser.** The server renders what it is asked for.

## See also

- [Fetch pages ahead](../platform-router/fetch-ahead.md#a-link-to-the-route-that-is-up)
- [`routeSkeleton()`](route-skeleton.md), which the route needs for its
  loading state to show at the click
- [`providePlatformRouter()`](provide-platform-router.md)
