```ts
import { providePlatformRouter } from '@push-based/ngstream-platform-router';
```

```ts title="Signature"
function providePlatformRouter(options?: PlatformRouterOptions): EnvironmentProviders;

interface PlatformRouterOptions {
  renderOn?: 'server' | 'browser' | RenderOnRule;
  speculate?: SpeculateChoice;
  speculateWithoutHover?: 'visible' | 'never';
  speculateAtOnce?: number;
  speculateKept?: number;
}
```

It configures the platform router for the whole app. The platform router works
without it: leave it out when the defaults are what you want and no route says
[`pagePerUrl()`](page-per-url.md).

## Parameters

| Parameter                       | Type                                                           | Default     | Description                                                                                                                                                                                  |
| ------------------------------- | -------------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `options.renderOn`              | `'server' \| 'browser' \|` [`RenderOnRule`](render-on-rule.md) | `'server'`  | Who renders the next page when the navigation, the route, the outlet and `platformRoutes()` do not say                                                                                       |
| `options.speculate`             | [`SpeculateChoice`](speculate.md)                              | `'visible'` | When the links with [`speculate`](speculate-link.md) have their page fetched ahead, when neither the link nor its route says                                                                 |
| `options.speculateWithoutHover` | `'visible' \| 'never'`                                         | `'visible'` | What `'hover'` comes to on a device where nothing can hover, such as a phone: fetched when the link is in view, or with the click                                                            |
| `options.speculateAtOnce`       | `number`                                                       | `4`         | How many pages the server renders ahead at once for one visitor. A link that asks for one more waits for a turn                                                                              |
| `options.speculateKept`         | `number`                                                       | `100`       | How many pages are kept in memory for the next click. With one more, the one that was wanted longest ago and that no link in view wants goes. Best a few times the marked links one page has |

## Returns

`EnvironmentProviders`, for the `providers` of the app config. Put it in the
config the browser and the server share.

## Usage

### Let pages opt in

By default the server renders every page. Turn that around, and only what asks
for a fragment gets one:

```ts title="src/app/app.config.ts"
import type { ApplicationConfig } from '@angular/core';
import { provideRouter } from '@angular/router';
import { platformRoutes, providePlatformRouter } from '@push-based/ngstream-platform-router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(platformRoutes(routes)),
    providePlatformRouter({ renderOn: 'browser' }),
    // …
  ],
};
```

```ts title="src/app/app.routes.ts"
{ path: 'trail/:id', component: TrailPage, data: renderOn('server') }
```

### Decide for each navigation

Give it a [rule](render-on-rule.md). With the one that comes with the package,
the server renders a page until the browser has its code:

```ts title="src/app/app.config.ts"
providePlatformRouter({ renderOn: serverUntilLoaded });
```

### Fetch pages on hover, a few at a time

For an app with long lists of links, where a render on the server is not free:

```ts title="src/app/app.config.ts"
providePlatformRouter({
  speculate: { content: 'hover' },
  speculateAtOnce: 2,
});
```

The skeleton of a route is still fetched when one of its links comes into view.
[Fetch pages ahead](../platform-router/fetch-ahead.md#choose-when-a-page-is-fetched)
has what each choice costs.

## Good to know

- **It is asked last.** A link, a navigation in code, a route, the outlet and
  `platformRoutes()` are asked first, in that order.
  [Choose who renders a page](../platform-router/navigation.md#choose-who-renders-a-page)
  has all five.
- **`speculate` marks no link.** It says when the links that have the
  [`speculate`](speculate-link.md) attribute fetch their page.
- **A touch is not a hover.** On a phone a link that says `'hover'` is fetched
  for when it is in view, unless `speculateWithoutHover` is `'never'`.
  [Where nothing can hover](../platform-router/fetch-ahead.md#where-nothing-can-hover)
  has the rule.
- **It is required for [`pagePerUrl()`](page-per-url.md).** It provides the
  `RouteReuseStrategy` that does not keep such a route's component from one
  URL to the next. Provide a strategy of your own after it.
- **It does not turn the platform router on.** That takes
  [`platformRoutes()`](platform-routes.md) around the routes and
  [`<platform-router-outlet />`](platform-router-outlet.md) in the root component.

## See also

- [`platformRoutes()`](platform-routes.md), which takes the same option for one list of routes
- [`serverUntilLoaded`](server-until-loaded.md)
- [`speculate()`](speculate.md), which says the same for one route
