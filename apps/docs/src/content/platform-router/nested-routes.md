A page can have pages inside it: a route with `children`, and an outlet of its
own in the page's component. When a click changes only the inner page, the page
around it stays. Make that inner outlet a `<platform-router-outlet />` too, and
the server is asked for the inner page alone:

- **A level is one outlet on the way down.** Level 0 is the root outlet. Level 1
  is the outlet in the page the root outlet shows, and so on.
- **The browser asks for the first level that changes.** The server renders that
  level's component with everything inside it, and nothing above it.
- **Each level is kept on its own.** An inner page with
  [`routeCache()`](../api/route-cache.md) is answered from what was kept,
  whatever the page around it says.

<!-- figure route-levels -->

[The example app](../../../../demos/platform-router-full/src/app/pages/region.ts)
has such a page: a region, with its trails and its huts as pages inside it.
Measured against a local build, for the click to the huts and the click back to
the trails:

| Click                                     | Asked for | Rendered on the server  | The answer | On screen after                        |
| ----------------------------------------- | --------- | ----------------------- | ---------- | -------------------------------------- |
| From `/today` to the region's huts        | Level 0   | The region and the huts | 4851 bytes | about 380 ms                           |
| From the region's trails to its huts      | Level 1   | The huts                | 1858 bytes | about 380 ms                           |
| Back to the trails, kept for five minutes | Level 1   | Nothing                 | 1506 bytes | 7 ms                                   |
| Back to the trails, with nothing kept     | Level 1   | The trails              | 1506 bytes | 5 ms as a skeleton, 320 ms with trails |

The example app's API takes 350 ms for the huts and 300 ms for the trails, so a render
is as slow at one level as at the other. What a level saves is the rest: the
answer is a third of the size, the server's render takes about a third less CPU
time (9.7 ms where the two components took 14.3 ms), and the region's page is
not created again.

## What it needs

- **The platform router, set up**: see [Set it up](setup.md).
- **A `<platform-router-outlet />` in the page**, where its `<router-outlet />`
  was. That is the whole change in the browser.
- **An inner page that can be rendered alone.** On the server the page around it
  does not exist; see [what an inner page may use](#what-an-inner-page-may-use).

Nothing changes on the server:
[`createPlatformRouterHandler()`](../api/create-platform-router-handler.md)
answers every level. A page that keeps its `<router-outlet />` works as it did,
and the browser renders what goes in there.

## Put the outlet in the page

The region's route has two children:

<!-- code ../../../../demos/platform-router-full/src/app/routes.ts region=region -->

Its component shows them in a `<platform-router-outlet />`:

<!-- code ../../../../demos/platform-router-full/src/app/pages/region.ts -->

The outlet works as the root one does: the inner page is placed after its
element, and it takes [`[renderOn]`](outlet.md#choose-who-renders-its-pages) and
the same outputs. An outlet with a `name` stays a `<router-outlet />`.

### Keep the scroll position

With `withInMemoryScrolling({ scrollPositionRestoration: 'enabled' })`, Angular's
router scrolls to the top after every navigation, also one that keeps the page.
That is Angular's own behaviour, with either outlet. The two links above say
`scroll="manual"`, so a visitor who has scrolled down to them stays there:

```html
<a routerLink="huts" scroll="manual">Huts</a>
```

`RouterLink` has that input in Angular 22. In 21.2 it is an option of the
navigation: `router.navigate(['huts'], { relativeTo: route, scroll: 'manual' })`.
A link that changes the page in the root outlet is best left as it is, so its
page starts at the top.

The window still moves when the inner page that comes in is shorter than the
one that leaves. The document gets shorter, and a browser does not stay
scrolled past its end: it moves the window up, to the top when the shorter page
fits the window. No router does that, and none can prevent it. Give the place
of the inner page the height of the tallest one:

```html
<div class="inner"><platform-router-outlet /></div>
```

```css
.inner {
  display: grid;
  align-content: start;
  min-block-size: 26rem;
}
```

The example app's huts are up to 410 px tall and its trails 158 px, so it reserves
26rem, and more on a phone, where the cards are in one column.

When the heights are not known, make the place a window tall. With the links at
the window's top, the document then still reaches its bottom, whatever comes in:

```css
.inner {
  min-block-size: 100svh;
}
```

## What the browser asks for

The router compares where it is with where the click leads, from the root
outlet down. The first level that gets another component is the one the browser
asks the server for:

| From                       | To                         | What happens                                                                                             |
| -------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------- |
| `/today`                   | `/region/north-range/huts` | Level 0: one fragment, with `RegionPage` and `RegionHuts` inside it                                      |
| `/region/north-range`      | `/region/north-range/huts` | Level 1: a fragment with `RegionHuts` alone. `RegionPage` stays                                          |
| `/region/north-range/huts` | `/region/foothills`        | Level 1: a fragment with `RegionTrails` alone. The router keeps `RegionPage` and gives it the new `slug` |
| `/region/north-range`      | `/region/foothills`        | No fragment. The router keeps both components, and they load their new data in the browser               |
| `/region/north-range/huts` | `/today`                   | Level 0: one fragment, with `Today`                                                                      |

A page load is not put together by level. The document holds the whole page, and
[a kept shell](keep-the-shell.md) is filled with the level 0 fragment.

What stays is not touched. The region's page has a button that counts clicks,
and the count is still there after a click to the huts:

```ts
readonly navigation = inject(PLATFORM_ROUTER).last;
// { url: '/region/north-range/huts', source: 'fragment', level: 1, loadMs: 380, markupLength: 824, … }
```

## What an inner page may use

The server runs its router for the whole URL, so every route on the way is
matched, and its guards, resolvers and resources run. Then it creates the
component of the level that was asked for, and none above it.

| The inner page uses                                                        | In a fragment for its level                   |
| -------------------------------------------------------------------------- | --------------------------------------------- |
| `ActivatedRoute`, its own and its parents'                                 | Works                                         |
| Its route's `resources` and `resolve`, and inputs bound from the route     | Works                                         |
| A service from the app config, or with `providedIn: 'root'`                | Works                                         |
| A service from `providers` on its route, or on a route above it            | Works                                         |
| The component around it: `inject(RegionPage)`                              | Fails: that component is not created          |
| A service from the `providers` or `viewProviders` of a component around it | Fails                                         |
| `[routerOutletData]` set by the page around it                             | Not supported by `<platform-router-outlet />` |

When the component cannot be created, the request is answered with a `500`, the
server logs why, and the browser renders the page:

```text
[platform-router] level 1 of /region/north-range/huts could not be created without the page
around it. A level below the root outlet is rendered alone: what it injects has to come from a
route's providers or from the application. Or say renderOn: 'browser' on its route.
```

Move what the two pages share to the route, where both can reach it:

```ts
{
  path: 'region/:slug',
  component: RegionPage,
  providers: [RegionState], // One for the region's page and the pages inside it.
  children: […],
}
```

Or leave that page to the browser, with
[`renderOn('browser')`](../api/render-on.md) on its route, or keep the page's
outlet a `<router-outlet />`.

To read a parameter of a route above in a route's `resources`, turn on
`paramsInheritanceStrategy`, as the example app does for the region's `slug`:

```ts title="src/app/app.config.ts"
provideRouter(platformRoutes(routes), withRouterConfig({ paramsInheritanceStrategy: 'always' }));
```

## Keep a level

A fragment for a level is kept when each route from that level down says
[`routeCache()`](../api/route-cache.md), for the shortest of their times. The
routes above it are not asked: they are not in the answer.

| Route              | It says                       | Level 0, from outside       | Level 1, from the page next to it |
| ------------------ | ----------------------------- | --------------------------- | --------------------------------- |
| `region/:slug`     | `routeCache({ maxAge: 60 })`  |                             |                                   |
| its child `''`     | `routeCache({ maxAge: 300 })` | Kept for 60 s, the shortest | Kept for 300 s                    |
| its child `'huts'` | Nothing                       | Not kept                    | Not kept                          |

So a layout that shows who is signed in no longer keeps the pages inside it from
being kept. Those pages still have to be the same for everyone themselves; see
[Keep rendered pages](keep-pages.md).

The same request twice:

```bash
curl -sD - -o /dev/null -H 'x-fragment-level: 1' http://localhost:4200/_fragment/region/north-range
```

```text
HTTP/1.1 200 OK
vary: accept, x-fragment-only, x-fragment-build, x-fragment-skeleton, x-fragment-level
cache-control: no-store
```

```text
HTTP/1.1 200 OK
vary: accept, x-fragment-only, x-fragment-build, x-fragment-skeleton, x-fragment-level
age: 4
cache-control: public, max-age=300
```

The first took 323 ms and the second 6 ms.

## Skeletons and fetching ahead

[`routeSkeleton()`](../api/route-skeleton.md) and
[`speculate`](../api/speculate-link.md) work at every level:

- **A route's `routeSkeleton()` speaks for its own component and what is inside
  it**, and not for the page around it. The trails' route says it, and the
  region's does not. So a click inside the region has a skeleton, the trails'
  own placeholder, which the browser shows in the inner outlet at once. A click
  from outside has none: it also brings the region's page, with the region's
  name in its heading, and comes as one fragment [in parts](streaming.md).
- **Say it on the outer route too** when the whole page has a skeleton. The
  parameters each route names in `vary` are added up.
- **A link is fetched ahead for the level its click would change.** The Trails
  link in the region's page is in view while the huts are shown: its skeleton
  and its content are fetched for level 1.
- **A fetch follows the page.** After each navigation, a link that is still in
  view is looked at again. If its click would now change another level, what
  was fetched for the old one is dropped and the new one is fetched.

In [`SPECULATION.held()`](../api/speculation.md) a skeleton below the root outlet
is named with its level, `#1/region/:slug`, and a page that was fetched for one
has a `level`.

## In a real app

The [movie browser](https://ngstream-movies.chris-holder.workers.dev/detail/movie/389)
has such a page for every movie. The movie's page holds the hero and the
synopsis, and its cast, its reviews and "More like this" are pages inside it:

<!-- code ../../../../demos/movies/src/app/routes.ts region=movie -->

Before, the movie's page was one component with all of it. For one movie,
against a local build, uncompressed:

| Asked for                               | Rendered on the server            | The answer   |
| --------------------------------------- | --------------------------------- | ------------ |
| The movie's page as it was              | The movie, its cast, twenty films | 89,221 bytes |
| The movie's page now, from a list       | The movie and its cast            | 44,382 bytes |
| Its reviews, from the movie's page      | The reviews                       | 25,338 bytes |
| "More like this", from the movie's page | Twenty films                      | 50,406 bytes |

What it took:

- **Each inner page has its own data.** The cast was a resource of the movie's
  route. It is the cast route's now, and the movie's route loads the movie
  alone. An inner page reads the movie's id off the route above it, with
  `withRouterConfig({ paramsInheritanceStrategy: 'always' })`.
- **The links to the inner pages are in the movie's `@defer` block.** Their
  addresses have the movie's id in them, and what is outside a route's blocks is
  its [skeleton](fetch-ahead.md), the same for every movie. The block's
  placeholder shows the three names without addresses.
- **The title is said again after each navigation.** The movie's page sets the
  title from its data. The router sets it anew with every navigation, also one
  that keeps the page, so the page listens for `NavigationEnd`.
- **A film in "More like this" leads to another movie's cast.** That keeps the
  movie's page, so the server renders the cast alone. Its answer also carries
  what the movie's route asked TMDB on the server, so the browser fills the
  hero without a request of its own.
- **The place of the inner page is a window tall**, since a review list and a
  cast row differ by more than a screen: see
  [Keep the scroll position](#keep-the-scroll-position).

## See what happened

The request for a level goes to the same URL as any fragment's, with a header
that says which level:

```bash
curl -H 'x-fragment-level: 1' http://localhost:4200/_fragment/region/north-range/huts
```

```text
{"url":"/region/north-range/huts","level":1,"markup":"<demo-region-huts class=\"part\" ngh=\"0\">…","state":{…},"events":["click"],"styles":[]}
```

| Status | Meaning                                                                                 |
| ------ | --------------------------------------------------------------------------------------- |
| `200`  | The level's component, with `level` in the answer                                       |
| `400`  | The header is not a whole number from 0 to 16                                           |
| `404`  | The URL does not lead that deep, leads to no component, or a guard refused it           |
| `500`  | The render failed: most often the component asked for something from the page around it |

In the browser, [`PLATFORM_ROUTER.last`](../api/platform-router.md) has a
`level` when the fragment was for one below the root outlet. A
[`renderOn` rule](../api/render-on-rule.md) is given the level too:

```ts
// The server renders pages of the root outlet, the browser what is inside them.
provideRouter(
  platformRoutes(routes, { renderOn: ({ level }) => (level === 0 ? 'server' : 'browser') }),
);
```

## When the browser renders the inner page

The page is right either way. [`PLATFORM_ROUTER.last`](limits.md#when-the-browser-renders-instead)
says which it was:

| `reason`            | What happened                                                                                       |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| `route reused`      | The level that changes has a `<router-outlet />`, or the router kept every component on the way     |
| `browser asked for` | A `renderOn` says `'browser'`: the link, the route, the inner outlet, or one of the places above it |
| `no fragment`       | The server gave none for the level, or the app's own loader does not send the level                 |

- **A level that fails is not asked again at once.** After an answer that was no
  fragment for the level, the browser renders that route itself for a minute,
  without a request, and then asks again.
- **A [loader of your own](../api/fragment-loader.md) gets the level** as its
  fourth argument. One that leaves it out gets the root outlet's page back,
  which the browser does not take for a level: it renders the inner page.

## Good to know

- **The routes above still run on the server.** A guard, a resolver or a
  resource of the page around the level runs for each render of the level,
  and one that waits holds the level's render up.
- **What they fetched comes with the answer.** The HTTP answers of the routes
  above are in the level's `state`, as the level's own are. When the page
  around it is kept with another parameter, it reads its new data from there.
  When nothing above changed, those bytes are sent for nothing: 3.4 kB for a
  movie in the movie browser.
- **The page around it is not looked at.** Its guards have run in the browser
  before the request, as for every fragment. What it shows is as old as the
  click that created it.
- **A route above that sends values with `toServer` makes the request a `POST`**,
  which is rendered each time and not kept.
- **A route above that is kept with other parameters loads in the browser.** From
  the huts of one region to another region, the region's page gets its new
  `slug` there, and only the inner page comes from the server.
- **The answer has no title.** The router sets the title in the browser, as it
  does after any navigation.
- **The inner page's stylesheets come with it**, when the document does not have
  them yet. The styles of the page around it are already there.
- **Levels go 16 deep.** Componentless routes, with `children` and no
  component, are no level.
- **Each level is one more answer to keep.** A URL can be in the
  [store](keep-pages.md#choose-the-store) once for each level it has.

## Where to go next

- [Use the outlet](outlet.md), for what `<platform-router-outlet />` supports.
- [Keep rendered pages](keep-pages.md), for `routeCache()` and the store.
- [Fetch a page ahead](fetch-ahead.md), for skeletons and `speculate`.
- [Fallbacks and limits](limits.md#route-levels).
