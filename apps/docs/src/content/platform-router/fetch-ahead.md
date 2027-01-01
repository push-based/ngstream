A click does not have to wait for the server. The platform router can fetch what
the next page needs while its link is on the screen, in two halves:

- **The skeleton** is the page as it is before any of its data has arrived, with
  a placeholder where the data goes. It is the same for every URL of a route:
  one skeleton serves every trail. The browser fetches it once and keeps it.
- **The content** is what goes into the skeleton for one URL: each `@defer`
  block, rendered by the server with its data.

A link that is in view has both fetched. The click then shows the whole page,
with no request. Where only the skeleton is there, the click shows the skeleton
at once, and the server streams the content into it. Either way Angular hydrates
the server's markup, and the browser makes no request to your API.

<video controls muted playsinline preload="metadata" poster="media/fetch-ahead.png" width="1920" height="1080" aria-label="Six links come into view. The browser fetches one skeleton for their route and the content for each link. A click on a link that was fetched shows the page at once. A click on a link without content shows the skeleton at once, and the content is streamed into it.">
  <source src="media/fetch-ahead.mp4" type="video/mp4" />
</video>

In [the example app](../../../../demos/platform-router-full/src/app/routes.ts), a
trail's page makes two requests, which take 250 and 600 ms. One trail, opened in
four ways, measured in Chrome against a local server with every request to the
server held back for 150 ms:

| What was fetched before the click           | The page is shown after | With the trail after | With its reports after |
| ------------------------------------------- | ----------------------- | -------------------- | ---------------------- |
| Nothing                                     | about 210 ms            | about 450 ms         | about 795 ms           |
| The skeleton                                | about 50 ms             | about 430 ms         | about 780 ms           |
| The skeleton, and the content from a hover¹ | about 30 ms             | about 120 ms         | about 460 ms           |
| The skeleton and the content                | about 50 ms             | about 50 ms          | about 50 ms            |

¹ The pointer reached the link 300 ms before the click.

The 30 to 50 ms are the browser's own: the router runs and Angular hydrates the
page. No request is in them.

<!-- figure fetch-ahead -->

## What it needs

- **A page that is [streamed in parts](streaming.md)**: `provideStreamHydration()`
  and `streamHttpInterceptor` in the app config. The skeleton is the first of
  those parts, and the content is the rest.
- **A route that does not wait for data.** A skeleton is rendered without making
  a single request, so nothing on the way to the page may wait for one: no
  `resolve`, no guard that asks the server, no resource that blocks.

The server needs no change. `createPlatformRouterHandler()` answers the two new
requests as it is.

## 1. Load the route's data without waiting for it

Angular's [route resources](data.md#route-resources) do that with `nonBlocking()`.
Turn them on with `withRouterResources()`:

```ts title="src/app/app.config.ts"
provideRouter(platformRoutes(routes), withRouterResources()),
```

The example app's resources are `httpResource()`s, which go through `HttpClient`, so the
server sees each request and the browser gets each response:

<!-- code ../../../../demos/platform-router-full/src/app/trail-resources.ts -->

The router binds a resource it waits for to an input of the page. One in
`nonBlocking()` is not bound, so the page reads it off its route, which is what
`routeResources()` above is for.

> [!TIP]
> Read each parameter through a `computed()`, as `id` is above. A resource that
> reads `params()` itself loads again on every navigation that keeps the route,
> a change of the query included.

## 2. Give each `@defer` block a `@placeholder`

Put what depends on a resource in a `@defer` block that hydrates when the
resource has its value, and draw the block's loading state in its `@placeholder`.
The example app's [trail page](../../../../demos/platform-router-full/src/app/pages/trail.ts),
shortened:

```ts title="src/app/pages/trail.ts"
@Component({
  selector: 'demo-trail',
  imports: [TrailSkeleton],
  template: `
    @defer (on immediate; hydrate when trail.hasValue()) {
      @if (trail.hasValue() ? trail.value() : undefined; as loaded) {
        <h1>{{ loaded.trail.name }}</h1>
        <p>{{ loaded.trail.description }}</p>
      } @else {
        <demo-trail-skeleton />
      }
    } @placeholder {
      <demo-trail-skeleton />
    }
  `,
})
export class TrailPage {
  protected readonly trail = routeResources<typeof trailResources>().trail;
}
```

The `@placeholder` is what the server sends first, and so it is the skeleton. The
`@else` inside the block shows the same thing when the browser loads the data
itself: when a visitor goes from one trail to the next, the router keeps the
component and the resource loads again.

> [!TIP]
> Draw a skeleton in the shape and the measures of what is coming: a bar as wide
> as the heading, a box for each card. The page then does not move when the
> content takes its place. The example app's are in
> [`skeletons.ts`](../../../../demos/platform-router-full/src/app/pages/skeletons.ts).
> [Keep the page still](#keep-the-page-still) has what that takes when the
> content's height depends on its data.

## 3. Say that the route has a skeleton

Put [`routeSkeleton()`](../api/route-skeleton.md) in the route's `data`:

<!-- code ../../../../demos/platform-router-full/src/app/routes.ts -->

With it you say two things about the route, and only the first can be checked
for you:

- **Its navigation does not wait for data**, as above. If it does, the server
  gives no skeleton, and the page is fetched as one fragment, as before.
- **Nothing outside its `@defer` blocks shows the URL**: no id in a heading, no
  class that depends on a parameter. The skeleton of `/trail/1` is shown for
  `/trail/2`.

Where the page does differ by a parameter outside its blocks, name the parameter
in `vary`. One skeleton is then kept for each of its values:

```ts
// `/list/category/popular` has a billboard above the list, `/list/search/alien` has none.
{ path: 'list/:type/:identifier', component: MovieList, data: routeSkeleton({ vary: ['type'] }) }
```

Next to `data` of your own, spread it: `data: { ...routeSkeleton(), section: 'trails' }`.

## 4. Mark the links

Import [`SpeculateLink`](../api/speculate-link.md) next to `RouterLink`, and add
`speculate` to a link. From the example app's
[first page](../../../../demos/platform-router-full/src/app/pages/catalog.ts):

```ts title="src/app/pages/catalog.ts"
@Component({
  selector: 'demo-catalog',
  imports: [RouterLink, SpeculateLink],
  template: `
    @for (trail of list.trails; track trail.id) {
      <a [routerLink]="['/trail', trail.id]" speculate>{{ trail.name }}</a>
    }
  `,
})
export class Catalog {}
```

That is all of it. When such a link has been in view for a moment, the browser
asks for:

1. **the skeleton of its route**, unless it has it. Six links to six trails make
   one request;
2. **the content for its URL**. Six links make six requests, four at a time;
3. **the route's code**, if it is lazy and not loaded yet.

A link that leaves the view before its content has arrived gives it up: the
request is aborted, and the server stops rendering. So does a link the pointer
leaves, for what the pointer asked for.

> [!IMPORTANT]
> Only links with `speculate` take part, and only with `SpeculateLink` imported.
> Without the import the attribute does nothing, and the template still compiles.

## Choose when a page is fetched

`speculate` can be said in three places. For each link the first one that has an
answer wins:

| Where   | It decides for                     | How                                        |
| ------- | ---------------------------------- | ------------------------------------------ |
| A link  | That link                          | `speculate="hover"`, `[speculate]="{ … }"` |
| A route | Every marked link that leads to it | `data: speculate(…)`                       |
| The app | Every other marked link            | `providePlatformRouter({ speculate: … })`  |

Each takes one of three moments:

| Value       | The page is fetched                                             |
| ----------- | --------------------------------------------------------------- |
| `'visible'` | When the link has been in view for a moment. The default        |
| `'hover'`   | When the pointer reaches the link, or the keyboard's focus does |
| `'never'`   | Not before the click                                            |

On a phone or a tablet nothing can hover, and `'hover'` is taken as
`'visible'` there: see [Where nothing can hover](#where-nothing-can-hover).

Or an object, to say it for each half, and for how long a page may be used:

```ts
speculate({ skeleton: 'visible', content: 'hover', maxAge: 10 });
```

| Property   | What it is for                                                              | Default     |
| ---------- | --------------------------------------------------------------------------- | ----------- |
| `skeleton` | When the route's skeleton is fetched                                        | `'visible'` |
| `content`  | When the page for the link's URL is rendered                                | `'visible'` |
| `images`   | When the images that page preloads are fetched                              | `'hover'`   |
| `maxAge`   | For how many seconds a page that was fetched ahead may be shown for a click | `30`        |

A half that one place leaves out is decided by the next. The example app has one trail
behind three links, each fetched at another moment:

```html
<a routerLink="/trail/6" speculate>In view</a>
<a routerLink="/trail/6" [speculate]="{ content: 'hover' }">On hover</a>
<a routerLink="/trail/6" [speculate]="{ content: 'never' }">On the click</a>
```

All three have the skeleton when they are clicked. The first also has the trail.

### Which to choose

A skeleton costs one small request for a route, and no API request at all.
Leave it at `'visible'`.

The content costs what the page costs: a render on your server, and every API
request the page makes, whether the link is clicked or not.

- **`'visible'`** for the few links most visitors follow, and where the API is
  cheap or cached.
- **`'hover'`** for long lists. A hover comes about 100 to 300 ms before its
  click, and most links that are pointed at are clicked.
- **`'never'`** where a render is expensive or the data must be fresh at the
  click. The visitor still sees the skeleton at once.

Where a page is the same for every visitor, let the server
[keep it](keep-pages.md). Most pages that are fetched ahead are then answered
from what an earlier visitor left, and cost no render and no API request.

For a whole route, say it once on the route:

```ts
{
  path: 'trail/:id',
  component: TrailPage,
  resources: trailResources,
  data: { ...routeSkeleton(), ...speculate({ content: 'hover' }) },
}
```

And for the app, with the limits on how much is fetched:

```ts title="src/app/app.config.ts"
providePlatformRouter({
  speculate: { content: 'hover' },
  // How many pages the server renders ahead at once. Default: 4.
  speculateAtOnce: 2,
  // How many pages are kept in the browser's memory. Default: 100.
  speculateKept: 300,
}),
```

A link that asks while that many pages are on their way waits for its turn. A
click does not wait: its page is asked for at once.

A page stays after its link has left the view, and after the visitor has left
the page the link was on. It goes when [its time is up](#keep-data-fresh), or
when one more than `speculateKept` is wanted: then the one that was wanted
longest ago goes first.

> [!IMPORTANT]
> Keep a few times as many pages as one page of yours has marked links. A list
> of twenty posters that leads to a page with twenty more links is forty pages
> for one click. With fewer kept than that, each page pushes out what the one
> before it fetched, and going back asks the server for all of it again.

### Where nothing can hover

A finger does not hover. It touches a link about 100 ms before the click, and
it touches one just as well to scroll the page. So on a device whose main
pointer cannot hover, a link that says `'hover'` has its page fetched when the
link is in view, as if it said `'visible'`. Nothing changes for a mouse.

A menu that is out of view until it is opened then needs nothing more. In the
movies app the menu is always in view on a wide window, so its links say
`'hover'`. On a phone the menu slides in, and the lists behind its links are
fetched when it opens. `images` is about [their images](#fetch-the-main-image-too):

```html title="src/app/app-shell/app-shell.component.html"
<a
  class="navigation--link"
  [routerLink]="['/list', 'category', 'popular']"
  routerLinkActive="active"
  [speculate]="{ skeleton: 'hover', content: 'hover', images: 'visible' }"
  ariaCurrentWhenActive="page"
>
  …
</a>
```

A closed menu counts as out of view when it is moved off the screen or has
`display: none`. One that is only transparent, or behind something, is in
view: an `IntersectionObserver` does not look at what covers a link.

More links are fetched for on a phone that way than on a desktop. Leave such
links at the click instead with:

```ts title="src/app/app.config.ts"
providePlatformRouter({ speculateWithoutHover: 'never' }),
```

| `speculateWithoutHover`  | A link that says `'hover'`, where nothing can hover |
| ------------------------ | --------------------------------------------------- |
| `'visible'`, the default | Has its page fetched when it is in view             |
| `'never'`                | Has it fetched with the click                       |

The browser says which kind of device it is with the media query
`(hover: none), (pointer: coarse)`. A laptop with a touch screen has a mouse as
its main pointer and is not one of them.

### Fetch the main image too

A page that is here before the click still has its images to load after it. The
large one at the top is then what the visitor waits for. An image with
[`priority`](https://angular.dev/guide/image-optimization) on its
`NgOptimizedImage` is one the page preloads, and it can be fetched ahead with
the page:

- **`'hover'`, the default:** when the pointer has been over the link for 80 ms.
  On a phone, when a finger comes down on the link: about 100 ms before the
  click.
- **`'visible'`:** when the link is in view, at a low priority.
- **`'never'`:** with the page, after the click.

```html
<a [routerLink]="['/list/genre', genre.id]" [speculate]="{ images: 'visible' }">
  {{ genre.name }}
</a>
```

An image is often more bytes than the page it is on, so say `'visible'` for a
few links and not for a list of twenty. An image is only fetched for a page that
is: with `content: 'hover'` it waits for the pointer too, where there is one.

In the movies app a list opens with a wide picture. How long after the tap the
largest thing on the screen was there, on Lighthouse's phone with its slow 4G:

| The tap                              | The image after the click | The image ahead |
| ------------------------------------ | ------------------------- | --------------- |
| A list in the menu, which was opened | 3.3 s                     | 0.1 s           |
| A genre on a movie's page            | 2.9 s                     | 0.1 s           |

## A link to the route that is up

Angular's router keeps a route's component when a link leads to the same route
with other parameters. The component takes the new parameters, and the browser
loads the new data itself. Nothing is fetched ahead for such a link: there is
no new component for the server to render.

That is right for a tab or a sort order. It is wrong where each URL is a page
to the visitor. The movies app has one route for every list, and its menu
leads from one list to the next: from the home page, every link in the menu
was such a link.

Say on the route that each URL is a page of its own:

<!-- code ../../../../demos/movies/src/app/routes.ts region=list -->

The router then puts a new component in the outlet for the next list, so the
server renders it, and its link has it fetched ahead like a link to any other
page. It needs `providePlatformRouter()` in the app's providers, which is where
the router is told.

| From one list to the next    | Without `pagePerUrl()`               | With it              |
| ---------------------------- | ------------------------------------ | -------------------- |
| The link, before the click   | Asks for nothing                     | Has the list fetched |
| The click                    | The browser asks the API, twice here | Asks for nothing     |
| The list is on screen after¹ | 160 to 580 ms, behind a skeleton     | One frame            |
| The component                | Is kept, with its state              | Is a new one         |

¹ The movies app's production build on one machine, in headless Chrome at
390x780 with touch events, the menu opened 2.5 s before the tap.

[`pagePerUrl()`](../api/page-per-url.md) has what counts as another URL, and
what the new component costs.

## Keep data fresh

A page that was fetched ahead holds data as it was then. Three things keep that
short:

- **`maxAge`**: after 30 seconds, or what you set, the page is dropped, and a
  click fetches it anew, into the skeleton. A link that is still in view does
  not ask again by itself. Pointing at it does.
- **The time runs from when the page arrived**, not from when it was shown. Going
  back to a page within its `maxAge` shows it again without a request. The same
  holds for a page that was fetched with the click, into a skeleton.
- **A page that only a click asked for is kept by `routeCache()` alone.** With
  nothing there before the click, the whole fragment is fetched. It is kept for
  as long as the server keeps its own answer, so going back to a route with
  [`routeCache()`](../api/route-cache.md) asks for nothing. A route without it
  has that page asked for on every click, as before.
- **`forget()`**: after the visitor changed something, drop what was fetched
  before the change:

  ```ts
  import { SPECULATION } from '@push-based/ngstream-platform-router';

  private readonly speculation = inject(SPECULATION);

  save(): void {
    this.http.post('/api/saved', { trail: 6 }).subscribe(() => {
      this.speculation.forget('/saved'); // Or `forget()`, for every page.
    });
  }
  ```

A skeleton has no data in it, so it does not age. It is kept until the tab is
closed or the app is deployed anew.

A page of a route with [`routeCache()`](../api/route-cache.md) is held for as
long as the server keeps it, when that is longer than `maxAge`: asking again
would bring the same answer.

## Back to the page the visit started on

The first page of a visit comes as a document, so there is no fragment of it to
go Back to. It is fetched when the visitor has left it, one second after the
first navigation, and Back then shows it without a request. That is done when
the page's route says [`speculate()`](../api/speculate.md) or the app says
`providePlatformRouter({ speculate })`, and not with `content: 'never'`.

## A click that is faster than the fetch

A click takes what there is:

| What is here at the click               | What the click does                                          |
| --------------------------------------- | ------------------------------------------------------------ |
| The skeleton and the page               | Shows the page                                               |
| The skeleton                            | Shows it, and streams the page into it                       |
| Neither, and the skeleton is on its way | Waits for the skeleton, and uses the page that was asked for |
| Neither, and nothing was asked for      | Asks for the whole page, and waits for it                    |

## Fetch a page from code

[`SPECULATION`](../api/speculation.md) is what the links call. Call it yourself
for a page that no link leads to, such as the next step of a form:

```ts
const ahead = inject(SPECULATION).prerender('/checkout/payment');
// When it is not wanted after all:
ahead.cancel();
```

## Keep the page still

A skeleton that is shorter than the page that replaces it pushes everything
under it down when the content arrives. A reader who had started on what was
there loses the place, and the browser counts it as a layout shift. The same
happens between two URLs of one route, when the router keeps the component and
one movie takes the place of another.

The page stays still when each part of it is as tall for every URL as it is in
the skeleton. Where a part's height depends on its data, give it one height:

| What varies                                 | What gives it one height                                                                        |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| A title of one line or of three             | `-webkit-line-clamp`, and the whole title in the tab's title                                    |
| A text of a line or of a page               | So many lines of it, and the rest behind a "Read more" button                                   |
| A row of tags or buttons that wraps         | One row that scrolls sideways, with a fixed `block-size`                                        |
| A row that is not there for some URLs       | Render the row for every URL, empty where there is nothing to put in it                         |
| An image whose file has measures of its own | `aspect-ratio` on the `<img>`, with `object-fit: cover`                                         |
| A list of pages inside the page             | `min-block-size` on their place: see [nested routes](nested-routes.md#keep-the-scroll-position) |

Say each height once and use it in the page and in its skeleton. The movie
browser's detail pages take theirs from one file:

<!-- code ../../../../demos/movies/src/app/ui/pattern/detail-hero/_detail-measures.scss -->

> [!WARNING]
> Give a skeleton its heights as `block-size` and `padding`, not as margins. The
> bottom margin of a skeleton's last line runs into the margin of the section
> around it, and the section is then shorter than the real one by the smaller of
> the two. In the movie browser that was 11 px.

> [!WARNING]
> Clip a skeleton with `overflow: clip`, not `overflow: hidden`. `hidden` makes
> the skeleton a formatting context of its own, and the margins inside it stop
> running into the margins around it, as they do in the page. In the movie
> browser a skeleton with `hidden` put the list 18 px lower than the list is.

To see whether a page moves, record the shifts while you click through it. A
shift within half a second of a click is not counted against the page by
Chrome, so look at every entry, not at the sum of those that count:

```js title="DevTools console"
new PerformanceObserver((list) => {
  for (const shift of list.getEntries()) {
    console.log(
      shift.value.toFixed(4),
      shift.hadRecentInput ? '(after a click)' : '',
      shift.sources.map((s) => [s.node, s.previousRect.y, s.currentRect.y]),
    );
  }
}).observe({ type: 'layout-shift', buffered: true });
```

It reports nodes that were there before and after. A part that is replaced by
another of a different height is not one, so also compare where the part under
it is in the skeleton and in the page, at a phone's width and at a desktop's.
Hold the content back in DevTools (Network, "Slow 4G") to see the skeleton at
all.

In the movie browser, a walk of fourteen clicks through lists, movies, the pages
inside a movie, a person and back recorded shifts of up to 0.026 before, and
none after, at 390, 1440 and 1728 px, with and without pages fetched ahead.

## Keep skeletons on the server

By default the server renders a skeleton each time one is asked for, which is
once for each visitor and route. Where a skeleton is the same for every visitor,
let the handler keep it:

```ts title="src/server.ts"
createPlatformRouterHandler({ config, allowedHosts, skeletonMaxAge: 3600 });
```

The handler then renders each skeleton once an hour, and sends it with
`Cache-Control: public, max-age=3600`, so a CDN and the browser may keep it too.

A kept skeleton is sent to every visitor of that host. It has no API data in
it, and `createPlatformRouterHandler()` does not pass the request to the render,
so it cannot differ by cookie.

> [!WARNING]
> In a [handler of your own](routes.md#pass-the-request-to-the-app) that does
> pass the request, a skeleton can show what the page reads from it: a name from
> a cookie, a menu that differs by role. `fragmentResponse(fragment, { maxAge })`
> is what lets a skeleton be kept there. Leave it out unless every visitor gets
> the same one.

## See what happened

The report on a navigation says what was there before the click:

```ts
readonly navigation = inject(PLATFORM_ROUTER).last;
// { url: '/trail/2', source: 'fragment', streamed: true, speculated: 'content', loadMs: 0, … }
```

| `speculated` | What it means                                                                                            |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| `'content'`  | The skeleton was there, and the content was fetched ahead or was on its way. No request was made         |
| `'skeleton'` | The skeleton was there. The content was asked for with the click                                         |
| `'page'`     | The whole fragment was there: from a link to a route without a skeleton, or from a click before this one |
| not there    | Nothing was. The fragment was fetched with the click                                                     |

`SPECULATION.held()` is a signal with what is there for the next click: the
skeletons by name, and the pages by URL with how far each is. The example app lists it
under "Here for the next click".

In the Network panel, the requests go to the same URL as a fragment's,
`/_fragment/trail/2`, with a header that says which half is asked for:

```bash
curl -H 'x-fragment-only: skeleton' http://localhost:4200/_fragment/trail/2
```

```text
{"url":"/trail/2","skeleton":"/trail/:id","mark":"1evgnuy","markup":"<demo-trail …><demo-trail-skeleton …>…",…}
```

```bash
curl -N -H 'accept: application/x-ndjson' -H 'x-fragment-only: content' http://localhost:4200/_fragment/trail/2
```

```text
{"url":"/trail/2","mark":"1evgnuy","pending":["GET /api/trails/2","GET /api/trails/2/reports"]}
{"chunk":{"b":[{"id":"d0",…}],…},"markup":{"d0":"…<h1>Three Tarns</h1>…"}}
{"chunk":{"b":[{"id":"d1",…}],"done":true,…},"markup":{"d1":"…<ul class=\"reports\">…"}}
```

`skeleton` names the skeleton: the route's path, and the values it varies by.
`mark` is a fingerprint of it. The content says which skeleton it was rendered
after, and the browser puts the two together only when the marks are equal.

## When nothing is fetched ahead

- **The visitor asked for less data**, with the browser's Save-Data setting, or
  is on a 2G connection.
- **The route has no skeleton.** A marked link then has the whole fragment
  fetched ahead, at the moment `content` says, and a click uses that.
- **The page is one the browser renders**, by [`renderOn`](navigation.md#choose-who-renders-a-page)
  on its route, the route list or the app.
- **The link leads to the route that is on the screen**, as a link from one
  trail to the next does. The router keeps the component then, and the browser
  loads the new data. Such a link is asked again after the next navigation.
  [`pagePerUrl()`](#a-link-to-the-route-that-is-up) on the route changes that.
- **As many pages as are kept are still wanted.** With more marked links in
  view than `speculateKept`, the first ones get a page. A page whose link has
  left the view makes room for the next.
- **The app does not hydrate**, or the page is rendered on the server.

## When a skeleton is not used

The click then fetches a whole fragment, or the browser renders the page.
Nothing breaks, and [the report](#see-what-happened) says which it was.

- **The server gave none**: the route's navigation waits for data, or the app is
  not set up for [streaming](streaming.md). The browser asks again a minute later.
- **The content does not fit the skeleton**, because the app was deployed in
  between, or the page differs by something `vary` does not name. The browser
  drops the skeleton, renders the blocks itself, and logs a warning that names
  the route.
- **The server redirected.** The content says where the router ended up, and
  the browser goes there.

## Good to know

- **Guards run at the click, not before.** Nothing runs them in the browser
  when a page is fetched ahead. On the server they run as they do for any
  fragment: a URL a guard refuses there has no content.
- **A page is fetched with a `GET`**, so a link must be safe to follow. Do not
  mark a link whose page changes something when it is rendered, such as one
  that signs the visitor out.
- **Every request is held back until the content says which ones the server
  makes.** Between a click that shows a skeleton and the first line of its
  content, a request from anywhere in the app waits. That is one round trip to
  your server.
- **The first load is not changed.** A page that is loaded in the browser's tab
  is streamed as before.
- **Back and forward use what is there** for the URL, like a click.
- **`renderOn` on a link is asked at the click.** A link that says
  `renderOn="browser"` and `speculate` has a page fetched that it does not use.
- **One skeleton for a route is enough in most apps.** If a page's layout
  depends on its data, put that part in a block, where it is content.
- **A page inside a page is fetched ahead by itself**, when its outlet is a
  `<platform-router-outlet />`: its skeleton and its content are for that
  [route level](nested-routes.md#skeletons-and-fetching-ahead). A
  `routeSkeleton()` speaks for its route's component and what is inside it, not
  for a page around it.

## Where to go next

- [How a navigation works](how-it-works.md), from the click to the hydrated page.
- [`routeSkeleton()`](../api/route-skeleton.md), [`speculate()`](../api/speculate.md),
  [`SpeculateLink`](../api/speculate-link.md), [`SPECULATION`](../api/speculation.md)
  and [`FRAGMENT_PARTS_LOADER`](../api/fragment-parts-loader.md) in the API.
