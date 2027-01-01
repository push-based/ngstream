Links and the router work as before. Once the app is
[set up](setup.md), this asks the server for the next page:

```html
<a routerLink="/trail/1">Larch Saddle</a>
```

So does `router.navigate()`, and so do the browser's back and forward buttons.

## Choose who renders a page

By default the server renders every page. `renderOn` changes that, and you can say
it in five places. For each navigation the first one that has an answer wins:

| Where                                          | It decides for                    | How                                                 |
| ---------------------------------------------- | --------------------------------- | --------------------------------------------------- |
| [A link, or code](#for-one-link)               | That one navigation               | `renderOn` on the link, `info: renderOn(…)` in code |
| [A route](#for-one-route)                      | Every navigation that leads to it | `data: renderOn(…)`                                 |
| [The outlet](#for-everything-the-outlet-shows) | Every page it shows               | `<platform-router-outlet [renderOn]="…" />`         |
| [The route list](#for-the-whole-app)           | Every route in it                 | `platformRoutes(routes, { renderOn })`              |
| [The app](#for-the-whole-app)                  | Everything else                   | `providePlatformRouter({ renderOn })`               |

Each takes the same three things:

| Value                          | Who renders the page                                  |
| ------------------------------ | ----------------------------------------------------- |
| `'server'`                     | The server, or the browser where there is no fragment |
| `'browser'`                    | The browser. No fragment is asked for                 |
| [A rule](#decide-at-the-click) | Whoever the rule says, when the navigation starts     |

`null` and `undefined` are no answer: the next place is asked.

Leave a page to the browser when:

- **it has no data**, so there is nothing for the server to save;
- **it waits long for one slow part.** The old page stays up until the fragment
  is complete, where the browser would show the new page's loading state;
- **it cannot render alone**, since it uses something
  [from around the outlet](outlet.md#what-a-page-cannot-use).

### For one route

Put `renderOn()` in the route's `data`. Here the packing list is left to the
browser, since it has no data to load:

<!-- code ../../../../examples/platform-router/src/app/app.routes.ts -->

It holds for every way of getting there: a link, `router.navigate()`, back and
forward. A route's children go by it too, unless one says something else. Next to
`data` of your own, spread it:

```ts
{ path: 'packing-list', component: PackingList, data: { ...renderOn('browser'), section: 'gear' } }
```

### For one link

`renderOn` on a `routerLink` decides for that link, whatever the route says:

```ts title="src/app/pages/trail-list.ts"
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RenderOnLink } from '@push-based/ngstream-platform-router';

@Component({
  selector: 'app-trail-list',
  imports: [RenderOnLink, RouterLink],
  template: `<a routerLink="/trail/1" renderOn="browser">Larch Saddle</a>`,
})
export class TrailList {}
```

> [!IMPORTANT]
> Import `RenderOnLink` next to `RouterLink`. Without it, `renderOn="browser"` is
> an attribute that does nothing, and the template still compiles.

`renderOn()` says the same for a navigation started in code. It goes in `info`:

```ts
import { renderOn } from '@push-based/ngstream-platform-router';

router.navigate(['/trail', 1], { info: renderOn('browser') });
router.navigateByUrl('/trail/1', { info: renderOn('browser') });
```

Spread it to send `info` of your own along:

```ts
router.navigate(['/trail', 1], { info: { ...renderOn('browser'), from: 'menu' } });
```

On a link, `[info]` and `renderOn` work next to each other, as long as `[info]`
is an object.

Back and forward follow no link. They go by the route, the outlet and the app,
whoever rendered the page the first time.

### For everything the outlet shows

The outlet has the same input. Bind it to switch for every page at once, from a
setting for instance:

```ts title="src/app/app.ts"
import { Component, signal } from '@angular/core';
import { PlatformRouterOutlet } from '@push-based/ngstream-platform-router';

@Component({
  selector: 'app-root',
  imports: [PlatformRouterOutlet],
  template: `
    <label>
      <input type="checkbox" [checked]="saveData()" (change)="saveData.set(!saveData())" />
      Use less data
    </label>
    <main><platform-router-outlet [renderOn]="saveData() ? 'browser' : null" /></main>
  `,
})
export class App {
  protected readonly saveData = signal(false);
}
```

A link or a route that says `'server'` still gets a fragment: they are asked first.

A page can have a `<platform-router-outlet />` of its own, for the
[pages inside it](nested-routes.md). The outlet that is asked is the one the
new page goes in: the inner one, for a click that changes only the inner page.

### For the whole app

`providePlatformRouter()` sets what holds when nothing else answers. Turn the
default around to have only what asks for a fragment use one:

```ts title="src/app/app.config.ts"
import { platformRoutes, providePlatformRouter } from '@push-based/ngstream-platform-router';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(platformRoutes(routes)),
    providePlatformRouter({ renderOn: 'browser' }),
    // …
  ],
};
```

`platformRoutes()` takes the same option, for the routes it is given:
`platformRoutes(routes, { renderOn: 'browser' })`. It is asked before the provider.

### Decide at the click

A rule is a function. It is called when a navigation starts, with the URL, the
route it leads to and whether the browser has that route's code, and it answers
`'server'` or `'browser'`. One comes with the package:

```ts title="src/app/app.config.ts"
import {
  platformRoutes,
  providePlatformRouter,
  serverUntilLoaded,
} from '@push-based/ngstream-platform-router';

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(platformRoutes(routes)),
    providePlatformRouter({ renderOn: serverUntilLoaded }),
    // …
  ],
};
```

With [`serverUntilLoaded`](../api/server-until-loaded.md), the server renders a
page for as long as the browser has not loaded its route's code. The first visit
to a lazy route has the server render the page while the code loads, and waits
for the slower of the two. From then on the browser renders that route, with no
request for a fragment and no render on your server.

A rule of your own runs in an injection context, so it can `inject()`. This one
leaves every page to the browser while a setting is on, and passes the question
on otherwise:

```ts title="src/app/render-rules.ts"
import { Service, inject, signal } from '@angular/core';
import type { RenderOnRule } from '@push-based/ngstream-platform-router';

@Service()
export class Settings {
  readonly useLessData = signal(false);
}

export const browserToSaveData: RenderOnRule = () =>
  inject(Settings).useLessData() ? 'browser' : null;
```

A rule goes wherever a value does. On a link or on the outlet it has to be
bound, from a property of the component:

```html
<a routerLink="/trail/1" [renderOn]="browserToSaveData">Larch Saddle</a>
```

[`RenderOnRule`](../api/render-on-rule.md) has what a rule is told.

## Where a page starts

The platform router does not scroll. Angular's router does, when it is told to,
and without that a page opens wherever the last one was scrolled to:

<!-- code ../../../../demos/movies/src/app/app.config.ts region=scrolling -->

With `scrollPositionRestoration: 'enabled'`:

- **A click starts the page at its top.**
- **Back and forward return to where the page was left.**
- **A link that keeps the page it is on says `scroll="manual"`**, such as a tab
  of a page inside it. [Nested routes](nested-routes.md#keep-the-scroll-position)
  has that, and what else it takes.

Back returns to the right place only if the page is as long as it was. A list
that loads more as it is scrolled is its first page again when it is shown
again, and the browser stops at the end of that. Two things in the movie browser
bring it back:

- The list remembers the pages it had loaded, by the request of its first page,
  and starts with them when it is opened again
  ([`paged-list.ts`](../../../../demos/movies/src/app/shared/cdk/paged-list.ts)).
- The router scrolls as soon as it shows the page, which is before those rows
  are rendered. So the app scrolls once more when the page is long enough:

<!-- code ../../../../demos/movies/src/app/shared/router/scroll-back.ts -->

None of it is the platform router's: a page from a fragment scrolls as a page
the browser rendered does.

## Show that a page is loading

The old page stays on the screen until the new one is there. Say that something is
happening, with the router's `currentNavigation()` signal. The example's root
component does it with `aria-busy` on `<main>`, which CSS can use:

<!-- code ../../../../examples/platform-router/src/app/app.ts -->

```css title="src/styles.css"
main[aria-busy='true'] {
  opacity: 0.6;
  transition: opacity 200ms 150ms; /* Starts late, so a fast page does not flash. */
}
```

If another link is clicked meanwhile, the first fetch is aborted.

## Fetch a page ahead of the click

Add `speculate` to a link, and its page is fetched while the link is in view:

```html
<a routerLink="/trail/1" speculate>Larch Saddle</a>
```

A click then shows the page without waiting for the server. For a route that
says what its loading state looks like, the browser keeps that skeleton for
every link to the route, so a click shows it at once where the page itself was
not fetched. [Fetch pages ahead](fetch-ahead.md) has the setup, when each part
is fetched, and what it costs.

## See what a navigation did

When there is no fragment, the browser renders the page and nothing looks wrong.
`PLATFORM_ROUTER` says what happened, and why:

<!-- code ../../../../examples/platform-router/src/app/navigation-log.ts -->

[When the browser renders instead](limits.md#when-the-browser-renders-instead)
has every reason and what to do about it.

## Where to go next

- [Stream a page that waits for data](streaming.md), so that a slow page is
  there at once.
- [Fetch pages ahead](fetch-ahead.md), so that a click does not wait for the
  server.
- [How a navigation works](how-it-works.md), from the click to the hydrated page.
- [`renderOn()`](../api/render-on.md), [`RenderOnLink`](../api/render-on-link.md),
  [`RenderOnRule`](../api/render-on-rule.md),
  [`providePlatformRouter()`](../api/provide-platform-router.md) and
  [`FRAGMENT_LOADER`](../api/fragment-loader.md) in the API.
