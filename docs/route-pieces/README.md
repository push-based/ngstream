# Route pieces: a page stored and rendered a level at a time

> **Research and a spike, 2026-12-26.** Nothing here is in the packages. The spike
> is in [`spike/`](spike/) and runs against the workspace's Angular
> (22.3.0-rc.0), in JIT and development mode, so its timings say how the parts
> relate and nothing about throughput. What other frameworks and platforms do is
> in [prior-art.md](prior-art.md). The films in [`media/`](media/) are recordings
> of the spike's lab, made by [`spike/record.mjs`](spike/record.mjs).

## 1. The idea

A page of a routed application is a chain of components, one inside the other:
the shell, a layout, the page. Each has a hole where the router puts the next
one. Call each of them a **piece**: one component's markup, with a hole where
its outlet is.

Each piece depends on different things. The shell is the same for everyone who
reads one language. The account layout shows a name, so it is the same for one
visitor. An order page is the same for everyone who may see that order.

So each piece says what it depends on, and a request is answered piece by piece:

1. From the URL and the request, work out a key for every piece. No rendering.
2. Send every piece that is stored, at once.
3. Render the ones that are missing, each on its own, and send each when it is
   done, in whatever order they finish.
4. If none is missing, Angular does not start on the server.

A click is the same request for fewer levels: only the ones that change.

`*ssrCache` (`packages/ssr-cache`) cannot do this. It keeps a component with
everything inside it, so what is stored is always a whole subtree: a layout
cannot be kept without the page in it. Here the cut is at the router outlet, the
one place where Angular already treats what is inside as something else.

![The first request renders three pieces, the second sends them from the store](media/first-then-again.gif)

## 2. The short answer

It works, in a spike, against an unpatched Angular:

- A piece can be rendered alone. Its parents run (their providers and resolvers
  are there) and produce no markup, as measured before in
  [fragment-rendering.md](../partial-html-updates/fragment-rendering.md) section 5.
- Pieces rendered in **different processes** fit together in the browser and
  hydrate. Each carries its own hydration data, numbered from 0.
- Hydration holds in every arrival order tried: a piece before Angular starts,
  after it, a child before its parent, a piece that never comes, a click while
  pieces are still on the way. 13 orders, each run twice in headless Chrome, all
  26 runs kept and hydrated every element the server sent, with an empty console
  (section 7).
- The title and meta tags of a piece are recorded with it and replayed, so a
  stored piece sets the head without running.

Two things came out that the design has to answer (section 8): a stored child
cannot be shown before its missing parent, and a late piece must not touch the
head once the visitor has moved on. The second was a real bug in the spike,
found by a check and fixed.

No framework or platform read for [prior-art.md](prior-art.md) stores rendered
HTML per route level and joins the levels in one response. Next.js is the
closest, and it is always two parts: one stored shell and one render.

## 3. The model

### 3.1 A piece and what it depends on

In the spike the declaration is route data ([`spike/app.mjs`](spike/app.mjs)):

```js
export const ROOT_PIECE = { id: 'shell', vary: ['locale'] };

export const routes = [
  { path: '', pathMatch: 'full', component: Home, data: { piece: { vary: [] } } },
  { path: 'about', component: About, data: { piece: { vary: [] } } },
  {
    path: 'account',
    component: AccountLayout,
    data: { piece: { vary: ['user'] } },
    children: [
      {
        path: 'orders/:id',
        component: OrderPage,
        data: { piece: { vary: ['param:id'], isolated: true } },
      },
      { path: 'profile', component: ProfilePage, data: { piece: { vary: [] } } },
    ],
  },
];
```

`vary` names what the piece's markup depends on: a value of the request
(`user`, `locale`) or a route parameter (`param:id`). A route without `piece`
has no key and is rendered every time.

A piece inherits what the pieces around it depend on, because it can read their
providers. That is the safe default: the profile page says `vary: []` and its
key still has the user and the language in it. `isolated` says the piece reads
nothing from above, so its key is only its own list. The order page is
isolated: order 7 is stored once, whoever asked.

The keys for `/account/orders/7`, as the store listed them:

```text
b1|shell|locale=en
b1|account|locale=en&user=Ada
b1|account/orders/:id|param:id=7
```

`b1` is the build. The function is `keysOf()` in
[`spike/gateway.mjs`](spike/gateway.mjs).

The key says who may share a piece. The other half is for how long it holds, and
the spike does not have it. A listing or a widget is the usual case: the same
for everyone, and wrong after a while. The declaration would carry a lifetime
beside `vary`, here as a number of seconds (not built, and the name is open):

```js
{ path: 'c/:slug', component: Category, data: { piece: { vary: ['param:slug'], maxAge: 60 } } }
```

The store drops an entry when it is that old, by itself: no request and no
render is needed to invalidate it, and the next request for that key is a miss
for that piece alone. Each piece has its own lifetime, so a listing can be a
minute old inside a shell that is a week old. With whole pages there is only
one, the shortest any part of the page needs. The video in section 4 shows it.
Invalidation by an event (a product changed, drop its piece now) is a separate
thing and is not looked at here.

### 3.2 The plan

To make the keys, the gateway has to know which levels a path leads to and what
each depends on. It does not parse URLs itself. The first time a path is asked
for, a renderer runs Angular's router for it and builds nothing: the answer is
the chain of levels, with ids, parameters and `vary`. The gateway keeps it per
path. After that, a request for the same path needs no Angular to be planned.

This is the "predict before rendering" part: once the plan is known, the gateway
knows which pieces are stored and which have to be rendered before anything
runs.

### 3.3 Rendering only what is missing

A render job is `{ url, wanted: [ids] }`. The renderer starts one application
for the URL. Every level's component is constructed, so providers, guards and
resolvers behave as in a whole render. Levels that are not wanted get a renderer
that builds no DOM. Wanted levels are built as roots of their own
([`spike/renderer.mjs`](spike/renderer.mjs), `ServerPieces`):

- the outlet creates the child component apart, with its injectors chained to
  the outlet, and attaches its view to the application;
- the outlet's own view container stays empty, so the parent's hydration data
  says "nothing in this slot";
- one `ɵannotateForHydration` pass covers the built views, and each piece then
  gets its own numbering, starting at 0.

What comes back for a piece:

```js
{
  (level,
    id,
    selector, // where it goes and which component it is
    markup, // its HTML, with an empty <piece-outlet> for the hole
    views, // its hydration data, numbered from 0
    state, // what it was rendered from, given back at hydration
    head);
} // title and meta its render set
```

That record is what is stored, and it is all of it: markup, hydration data,
state and head belong together and are written as one entry.

### 3.4 One response

A response with only the shell stored (trimmed; the whole of it is what
`curl` printed):

```html
<body>
  <!--nghm-->
  <app-root ngh="0"
    >…
    <main><piece-outlet data-level="1"></piece-outlet></main>
    …</app-root
  >
  <script>
    /* the runtime, inline */
  </script>
  <script type="module" async src="/client.js"></script>

  <template data-piece-frame="1"
    ><app-account ngh="0">… <piece-outlet data-level="2"></piece-outlet>…</app-account></template
  >
  <script>__pieces.push({"level":1,"id":"account","views":[…],
  "state":{"user":"Ada"},"head":{"title":"Account of Ada","meta":[]},…})</script>

  <template data-piece-frame="2"><app-order ngh="0">…</app-order></template>
  <script>__pieces.push({"level":2,"id":"account/orders/:id","views":[…],"state":{},
  "head":{"title":"Order 7","meta":[{"name":"description","content":"Order 7: 186 EUR"}]},…})</script>
  <script>
    __pieces.end();
  </script>
</body>
```

Stored pieces that form an unbroken chain from the root are written in place,
one inside the other's outlet element, so a browser shows them without running
anything. Everything else follows as a frame: a `<template>` and a one-line
script. Frames are written in the order the pieces arrive.

A click asks `/_pieces?url=…&from=N` and gets the same records as lines of JSON,
for levels `N` and deeper only.

### 3.5 In the browser

The rule that makes every arrival order safe: **until Angular takes a piece, it
sits inside its parent's `<piece-outlet>` element.** An element's children are
not part of the parent's hydration, so the parent hydrates the same whether the
child is there or not.

When the outlet activates ([`spike/client.mjs`](spike/client.mjs),
`BrowserPieces`):

- **The piece is there**: its host is moved to after the outlet element, its
  hydration data is added to the page's with its numbers shifted, and the
  component is created on that host, which hydrates it.
- **The piece is promised and not there yet**: the outlet creates nothing and
  waits. The navigation is not held, so the router finishes and the rest of the
  page hydrates and works. When the piece arrives it goes the same way as above.
- **The response ended without the piece**: the outlet renders the component in
  the browser, as a client-rendered route would.

It is one path whether the piece came before Angular started or a second
after. A piece belongs to the navigation that asked for it: if that level has
moved on, the piece is dropped.

![Pieces painted at 206, 605 and 1007 ms, Angular starting at 2243 ms](media/slow-script.gif)

In the film above the browser's script is held back for two seconds. The pieces
are placed and painted by the inline runtime as they arrive; Angular hydrates
all three when it starts.

### 3.6 The head, replayed

In a piece's injector, `Title` and `Meta` are recorders. What the component set
is part of the piece (`head` above). It is replayed at three moments:

1. **On the server, before the first byte**, for every piece that is known by
   then: stored pieces always are. With everything stored the response's
   `<head>` has `<title>Order 7</title>` and the description.
2. **In the browser, by the inline runtime**, when a frame arrives and Angular
   has not started. The deepest level's title wins.
3. **Not after Angular runs.** From then on the application owns the head; a
   late piece's record is ignored.

`state` is the same idea for what a piece was rendered from: the layout stores
`{ user: 'Ada' }` and gets it back at hydration instead of asking again.

### 3.7 A piece in its loading form

> Built since, in `packages/platform-router`, where the loading form is called
> a route's **skeleton** (`routeSkeleton()`), and section 3.8 is `speculate`
> on a link. What was built, measured and found is in
> [`fragment-navigation.md`, section 16](../partial-html-updates/fragment-navigation.md#16-a-skeleton-before-the-click-and-the-content-into-it);
> the docs are `apps/docs/src/content/platform-router/fetch-ahead.md`, and the
> stage that shows it is [`media/fetch-ahead.html`](./media/fetch-ahead.html),
> recorded as [`fetch-ahead.mp4`](../../apps/docs/public/media/fetch-ahead.mp4). What follows is the thinking as it stood before.

A page for one thing out of thousands (a movie, a product, an order) has the id
in its key. Every id is a miss the first time, and the visitor waits for a
render before the first byte. But the layout of such a page is the same for
all of them. What differs sits in its `@defer` blocks.

So a piece of that kind has two parts with two keys:

- **Its loading form**: the markup with every block showing what it shows while
  it loads. Nothing in it depends on the id, so its key leaves the parameter
  out. There is one entry for all movies.
- **The content of its blocks**, which depends on the id.

A request for any movie gets the loading form at once, from the store. The
render runs as before, and of its answer only the blocks are sent. They travel
the way `packages/core` already sends a block: a `<template>` with the markup,
the hydration data for that block alone, and the HTTP responses it was rendered
from. Nothing new is needed on the wire or in the browser.

This was tried on the movie browser (`apps/demos/movies`), not on the spike's
application, with a gateway in front of its dev server
([`spike/loading-form.mjs`](spike/loading-form.mjs)). First, what two movies
send before any data is there, `/detail/movie/550` and `/detail/movie/27205`:
39,847 and 39,853 bytes, and equal once one line is left out. That line is the
list of requests still in flight (`"p":[…/movie/550…]` in the inline runtime),
which names the id three times. The gateway takes the id out when it stores the
form and puts the asked one back when it sends it.

The gateway keeps a form only when a second movie has given the same bytes as
the first. That is also the check that the form does not depend on the id.

| `/detail/movie/:id`, dev server, local, warm | first byte    | the last block |
| -------------------------------------------- | ------------- | -------------- |
| straight from the renderer                   | 15 to 26 ms   | 47 to 160 ms   |
| loading form from the gateway's store        | 0.8 to 1.1 ms | 47 to 160 ms   |

(First bytes by `curl`, five movies each. On a local dev server the gap is
small in milliseconds. A renderer that has to start first, or is far away,
makes it larger; that was not measured.)

![The loading form of a movie page for two seconds, then the movie](media/loading-form.mp4)

In the film the rendered part is held back by 2.2 seconds, so the loading form
can be seen. It is the movie browser's new skeleton: the back button, the hero
with its poster, title, genres and actions, the synopsis and the cast, as grey
shapes in the places the real ones take, with one band of light passing over
all of them. The movie takes their place and nothing below moves.

What it buys and what it does not:

- **It buys the first byte and the first paint, not the render.** Angular
  cannot start in the middle of a page, so the renderer does the same work as
  before and its first part is thrown away. To save the render as well, the
  blocks' content would be stored under the key with the id, like any piece.
  Then a movie page is two stored entries and Angular does not run.
- **The content can come in two ways.** Streamed in the same response, as
  here: it is painted before Angular starts, and hydrated. Or not sent at all:
  the browser gets the loading form alone, Angular starts and asks for the
  data itself. That needs no renderer, and costs a request from the browser
  after its script has run. It is the fallback for when there is no renderer
  to ask. It was not tried.
- **On a click the form could already be in the browser.** It is the same for
  every movie, so one fetch serves every movie link, and the page can change
  at the moment of the click with no request. Next.js prefetches "one reusable
  App Shell per route" for the same reason ([prior-art-react.md](prior-art-react.md),
  section 3). Not built.

What was found on the way:

- **The first part of a render is not always the loading form.** A block whose
  data is already there when the first part is taken is in it, with its
  content. That was seen twice: after a restart the genres were in the first
  part, and after a recompile the whole movie was. A render like that numbers
  its blocks differently, so its chunks do not fit the stored form. The render
  that follows a stored form has to be told that its first part is gone and
  every block is a chunk. `packages/core` has no such switch. The gateway only
  compares: in every one of the 45 requests that got the stored form, the
  render began with the same bytes.
- **The title waits for the browser.** The first part has the site's title for
  every movie, and the movie's title is set by Angular once it has started. A
  streamed page is like that today, without any store: its first part goes out
  before the movie is known. The head record of section 3.6 is what would
  change it.
- **The status is 200 before the movie is known**, as with any stored shell
  (section 9).

How it would be declared is open. One way: `vary` is what the piece's own
markup depends on, and a second list says what its blocks add.

```js
{
  path: 'detail/movie/:identifier',
  loadComponent: () => import('./pages/movie-detail-page/movie-detail-page.component'),
  data: { piece: { vary: [], blocks: ['param:identifier'] } },
}
```

### 3.8 Ahead of the click

The same split serves a click. With the platform router a click already asks
the server for the next page's component as a fragment, and a fragment in parts
is already sent as two things: one line with the component and its loading
states, then a line for each block when its data is there. For three movies of
the movie browser:

| `/_fragment/detail/movie/:id` | first line | the lines after it |
| ----------------------------- | ---------- | ------------------ |
| 550                           | 10.3 kB    | 151 kB             |
| 27205                         | 10.3 kB    | 291 kB             |
| 13                            | 10.3 kB    | 172 kB             |

The first lines are equal but for two fields that name the movie: `url`, and
`pending`, the list of requests the server is still making. So the first line
can be fetched once for the route and the rest once for each movie.

Whether a first line from one render fits the blocks of another was tried in
the browser ([`spike/frame-swap-check.mjs`](spike/frame-swap-check.mjs)): on
the list, a click on a movie, with the fragment's first line replaced by the
one of movie 550, fetched before, and only `url` and `pending` taken from the
movie's own. Three movies, each once as it is and twice replaced, and the whole
check twice: in all 12 replaced clicks the page hydrated as in the plain click
(412 or 414 elements hydrated, none mismatched, the movie's title, an empty
console but for NgOptimizedImage's development hints). The browser asked TMDB
for no movie, cast or first page of recommendations in either case.

What the pattern would be, with a link to a page as the unit:

1. **A link comes into view.** The code of its route is loaded. The route's
   loading form is fetched, once for the route however many links lead to it.
   The content for this link's URL is fetched, if the route says so.
2. **A click.** The loading form is shown at once and Angular hydrates it. The
   content is there already, or still arriving, or asked for now: in each case
   it comes as the same parts and replaces the skeletons.
3. **Both are kept for a time the route gives**, in the browser and in front of
   the renderer, so twenty links in view are not twenty renders for every
   visitor.

What there is already: `FRAGMENT_LOADER`, which lets an app answer a navigation
from a fragment it fetched earlier; route resources with `transferResources()`
and `loadOn: 'server'`, and a request for a route's values without markup;
`renderOn` with its order of who decides (navigation, route, outlet, routes,
app). `@rx-angular/speculative-link` watches links with an
`IntersectionObserver`, loads a route's code through the router's preloader and
runs the route's `preResolve`. It knows nothing of fragments.

What is missing, in the order it would be built:

1. **A render that gives the loading form alone, and one that gives the
   content alone** (section 10, step 8). Today the first line holds whatever was
   ready when it was taken. For the form to be the same every time, a block's
   loading state has to be its `@placeholder`, which needs no data, and not an
   `@else` inside the block. The movie browser's blocks are of the second kind.
2. **In the platform router's browser side**, a store of loading forms by route
   and of content by URL, each with an end, a function that fills it for a URL,
   and a navigation that takes from it and attaches content that is still
   arriving.
3. **The link.** A copy of speculative link reduced to when: the observer, the
   registry of links in view, the match of a link to a route, the check for
   Save-Data. What to fetch is the platform router's, and how much is said on
   the route, with the link able to say otherwise, in `renderOn`'s order. New
   in it: a limit on fetches at a time, and leaving the view aborts the fetch
   and with it the render.
4. **Responses a cache can keep.** A fragment is `cache-control: no-store`
   today and varies by request headers. The two parts need URLs of their own
   and a lifetime from the route, so a CDN, a Worker's cache and the browser's
   own cache can hold them.
5. **Data as route resources**, for the pattern more than for the mechanics.
   Requests through `HttpClient` already travel with a fragment, so nothing
   breaks without it. With it, the route says what the page loads and from
   which parameters, which is the key; a lifetime can sit next to each
   resource; the content of a page is its resources that do not block; and a
   route the browser renders can be prepared by fetching its values alone.
   Route resources are in developer preview in Angular 22.2.

## 4. What it looks like

### One stage: the request, the gateway, the renderer, the API and the cache

`media/request-flow.mp4` is a video of six requests for a category page of a
marketplace, 94 seconds, with a clip for each request beside it
(`request-flow-1.mp4` to `-6.mp4`). The videos are not in the repository: they
are 40 MB, and `node spike/record-video.mjs` renders them from
[`media/request-flow.html`](media/request-flow.html), which plays the same thing
in a browser with a scrub bar.

The page has four parts. Each says two things: who may share it, which is its
key, and for how long it holds.

| part     | what it is                            | its key                             | good for               |
| -------- | ------------------------------------- | ----------------------------------- | ---------------------- |
| shell    | header, search, footer                | the language, `lang=en`             | as long as it is there |
| delivery | "Ships to Germany", and what it costs | where the order goes, `ships-to=DE` | 10 minutes             |
| products | the category's products               | the path, `/c/chairs`               | 60 seconds             |
| account  | the visitor's name and cart           | none: it is one person's own        | this request only      |

A request goes from the browser to the gateway, which makes the keys and asks
the cache. What is missing goes to the renderer, which calls the API. A part
that is done lights up in its colour, and moves into the cache, where its key is
written under it, and through the gateway to the browser.

The cache has a clock, and it is the video's own: a second of the video is a
second after 12:00:00, and it does not stop between requests. Under every entry
with a lifetime is a thick bar that is eaten away while everything else goes on,
with the time left beside it. In its last ten seconds it is red. At zero the
entry is marked, struck through and removed.

| request                                          | found in the cache        | rendered                  |
| ------------------------------------------------ | ------------------------- | ------------------------- |
| 1. 12:00:00, Germany, `/c/chairs`                | nothing                   | shell, delivery, products |
| 2. 12:00:13, Germany, `/c/lamps`                 | shell, delivery           | products                  |
| 3. 12:00:26, France, `/c/chairs`                 | shell, products           | delivery                  |
| 4. 12:00:38, France, `/c/lamps`                  | shell, delivery, products | nothing                   |
| 5. 12:00:46, Ada, signed in, Germany, `/c/lamps` | shell, delivery, products | account, and not kept     |
| 6. 12:01:12, Germany, `/c/chairs`                | shell, delivery           | products, once more       |

After the fifth request nobody asks for thirteen seconds. The chairs went into
the cache at 12:00:10, so at 12:01:10 their minute is over and the cache deletes
them: no request and no render is involved. The delivery strips, good for ten
minutes, have barely moved. The sixth request, two seconds later, finds the
shell and the strip and misses the chairs, which are rendered once and kept for
the next minute. While that happens the lamps, from 12:00:23, run out too.

The example was chosen for what it says about a key. A good one is known from
the request before anything is rendered, has few values compared to the number
of visitors, and names a group in which the part can be shared. The country an
order ships to is one: a cookie or the edge knows it, there are a few dozen, and
everybody in one sees the same strip. The path is one. A visitor is not: a key
for each person keeps a copy that nobody else can use, so the account has no
key, is rendered for every request and is kept nowhere. The last frame gives the
count: 30 countries and 1,000 categories are 30,000 whole pages, or 1,031 parts.
If prices differed by country, the products would depend on the country as well,
and their key would say so.

The lifetime is the other half, and it is what listings and widgets mostly need:
their content is the same for everyone, and wrong after a while. A lifetime
bounds how old a part can be without anybody saying when it changed. With whole
pages there is one lifetime, the shortest any part needs; with parts, the
products can be a minute old inside a shell that is a week old.

It is a drawing: the times, the shop and its API are made up. It shows more than
the spike does in two respects. The spike's store has no lifetimes: it is a
`Map` that only grows (section 9). And the delivery strip, the products and the
account are three holes in one shell, side by side. The spike has one hole per
piece, the router outlet, so its pieces are only ever one inside the other. A
second hole that is not a route (a named outlet, or a component marked as a
piece) is the next thing to try; nothing above rules it out, and nothing has
shown it yet.

### The lab, filmed

All films show the lab at `/_lab`: the real application in a frame, each piece
outlined by where it came from (green from the store, amber rendered for this
request, violet rendered in the browser), and a timeline of when each piece
arrived and was hydrated.

**Another visitor.** The shell and order 7 are stored. Only the layout, the one
piece that depends on the visitor, is rendered.

![Another visitor: only the layout is rendered](media/another-visitor.gif)

**One renderer, or one per piece.** Each piece takes 400 ms of work. One process
does them one after the other; three do them at once.

![One renderer takes 1.2 s, three take 0.4 s](media/one-renderer-or-three.gif)

**A click.** Only the levels that change are asked for. The layout stays where
it is, with its state.

![Clicks ask for the levels that change](media/click.gif)

**A render dies.** The page piece never arrives. The response ends, the outlet
is released and the browser renders that one piece; the rest was hydrated.

![A piece that never arrives is rendered in the browser](media/render-dies.gif)

**Without scripts.** What a client that runs nothing sees: pieces in place are
shown, pieces in templates are not.

![Without scripts, only pieces written in place are shown](media/without-scripts.gif)

### The same, as figures of the docs site

The docs site has a page for this, `apps/docs/src/content/caching/route-pieces.md`
(under "Server render cache", in a group called Research, with a warning that
none of it is in a package). Its four figures are components in
`apps/docs/src/app/figures/`, in the style of the site's other figures, with
made-up content. They show the idea; the lab above shows the spike doing it.

**`piece-store`**: five requests, and what is rendered and kept for each. The
last one is a page nobody rendered. The five requests were sent to the spike,
and it rendered 3, 0, 1, 1 and 0 pieces.

![Five requests and the store](media/figure-store.gif)

**`piece-renderers`**: one request answered by one renderer, by three, and from
the store.

![One renderer, three renderers, the store](media/figure-renderers.gif)

**`piece-arrival`**: a response a step at a time, in which the stored page
arrives before the layout around it.

![A piece that arrives before its parent](media/figure-arrival.gif)

**`piece-click`**: two clicks, and the levels each asks for.

![Two clicks](media/figure-click.png)

[`media/one-request.html`](media/one-request.html) is one more drawing, a page
that stands alone: gateway, renderers, browser and the bytes on the wire for six
cases, on one clock.

## 5. Renderers apart, and what that would be on Cloudflare

The gateway in the spike has no Angular in it. It keeps plans and pieces, makes
keys, and forwards. Rendering is done by three forked processes, which stand in
for Durable Objects or separate Workers: they share nothing, and a job may go to
any of them. With `spread` on, each missing piece goes to another process and
the gateway forwards pieces in the order they come back.

What had to hold for pieces from different processes to fit:

- **Template ids are the same in every process.** Angular's hydration ids for
  embedded views come from a counter, so they depend on what a process rendered
  before. The spike names them from the template instead
  (`nameTemplates`, from the earlier spike). In a build this is a compiler
  matter and has to be settled.
- **Each piece's hydration data is self-contained**, numbered from 0, and the
  browser shifts the numbers when it takes the piece in.
- **The build is in every key.** A piece from another build is another piece.

Times on the wire for `/account/orders/7`, from one run on this machine
(milliseconds from the request; data waits of 100, 500 and 300 ms for shell,
layout and page unless it says work):

| case                                                      | first byte | pieces arrive                        | ends |
| --------------------------------------------------------- | ---------- | ------------------------------------ | ---- |
| nothing stored                                            | 2          | shell 112, page 318, layout 515      | 515  |
| nothing stored, 400 ms of work each, one renderer         | 1          | 415, 829, 1237                       | 1237 |
| nothing stored, 400 ms of work each, a renderer per piece | 1          | 405, 408, 433                        | 433  |
| everything stored                                         | 1          | all in place                         | 1    |
| another visitor (layout missing)                          | 1          | shell in place, page 1, layout 513   | 513  |
| only the shell stored                                     | 2          | shell in place, page 309, layout 510 | 510  |
| nothing stored, head waited for                           | 512        | all in place                         | 512  |

The numbers are the knobs plus a few milliseconds. What they show is the shape:
the first byte does not wait for any render, waiting for data overlaps inside
one process, work does not, and a renderer per piece makes work overlap too.

For Cloudflare, [prior-art-platform.md](prior-art-platform.md) has the limits.
The ones that change the design:

- A Durable Object does not make two requests for the same missing piece wait
  for one render. That needs a promise kept in memory.
- A Durable Object lives where it was first created. As the place pieces are
  read from, it is one location for the world. As the place a miss is
  coordinated, it fits.
- Workers Cache in front of a Worker entrypoint keys by what the caller passes,
  is replicated and joins concurrent misses. It may be the store, with no
  storage code of ours. Not tried.
- The Free plan's 10 ms of CPU and 50 subrequests rule out fan-out there.

## 6. The spike

| file                                                       | what it is                                                                                                 |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [`app.mjs`](spike/app.mjs)                                 | the application: shell, account layout, home, about, order and profile pages, the routes and `PieceOutlet` |
| [`renderer.mjs`](spike/renderer.mjs)                       | the only code that runs Angular's server: renders the wanted levels of a URL, each as a piece              |
| [`gateway.mjs`](spike/gateway.mjs)                         | the HTTP server: plans, keys, the store, one response from stored and rendered pieces                      |
| [`runtime.js`](spike/runtime.js)                           | inline in every page: takes frames in, places pieces, replays the head                                     |
| [`client.mjs`](spike/client.mjs)                           | the browser entry: adopts pieces, holds outlets, asks for pieces on a click                                |
| [`lab.html`](spike/lab.html), [`page.css`](spike/page.css) | the lab at `/_lab`                                                                                         |
| [`check.mjs`](spike/check.mjs)                             | the checks of section 7, in headless Chrome                                                                |
| [`record.mjs`](spike/record.mjs)                           | records the films in `media/`                                                                              |
| [`record-figures.mjs`](spike/record-figures.mjs)           | records the docs figures, from the built docs site                                                         |
| [`record-video.mjs`](spike/record-video.mjs)               | renders `media/request-flow.html`, or a page named on the command line, to video, a frame at a time        |
| [`loading-form.mjs`](spike/loading-form.mjs)               | section 3.7: a gateway in front of the movie browser that stores a movie page's loading form               |
| [`loading-form-check.mjs`](spike/loading-form-check.mjs)   | loads movie pages straight and through that gateway in headless Chrome, and compares                       |
| [`frame-swap-check.mjs`](spike/frame-swap-check.mjs)       | section 3.8: clicks a movie with the fragment's first line taken from another movie's, and compares        |

To run it:

```sh
cd docs/route-pieces/spike
node link-deps.mjs     # once: links the workspace's Angular into ./node_modules
node gateway.mjs       # http://localhost:4610/ and the lab at /_lab
node check.mjs         # the checks, against the running gateway
node record.mjs        # the films (needs ffmpeg)
```

The lab's presets are the films. Its controls set the visitor, the language, the
page, how long each level waits for data and how much work it takes, whether
each piece gets its own renderer, whether the store is used, whether the head is
waited for, which pieces fail and how late the browser's script comes. They are
kept in a cookie, so they apply to that browser only.

## 7. What was checked

`node check.mjs` loads the application in headless Chrome and, for every piece
the server sent, compares three numbers: the elements the server sent, the ones
still in the document after Angular ran (**kept**), and the ones Angular claimed
instead of creating (**hydrated**). It also clicks a counter in every piece,
reads the title, and fails on any console message, any outlet still waiting, any
piece left inside an outlet element and any view removed. Each case runs twice.

| case                         | what arrives how                                            | result                                                                                 |
| ---------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `cold`                       | nothing stored, three pieces rendered                       | all hydrated                                                                           |
| `warm`                       | everything stored; no render for the second load            | all hydrated                                                                           |
| `late-page`                  | the page at 1.2 s, after Angular hydrated the two around it | at 500 ms Angular runs and one outlet waits; then hydrated                             |
| `late-parent`                | the page is stored and there, the layout comes later        | both hydrated                                                                          |
| `late-parent-before-angular` | the same, with the script held back 1.5 s                   | at 1 s, before Angular, the page shows order 7 for the new visitor; then both hydrated |
| `late-root`                  | the shell comes last                                        | all hydrated                                                                           |
| `spread`                     | three renderers, the page before the layout                 | all hydrated                                                                           |
| `missing-piece`              | the page never comes                                        | page rendered in the browser, the rest hydrated                                        |
| `click-sibling`              | order 7 to profile                                          | layout element kept, new page hydrated                                                 |
| `click-other-param`          | order 7 to order 8                                          | layout kept, title "Order 8", page 19 of 19 hydrated                                   |
| `click-during-arrival`       | a click to About while order 7's pieces are still coming    | title "About", nothing from the old page                                               |
| `click-under-late-parent`    | a click to profile before the layout came                   | title "Profile of Dee", both hydrated                                                  |
| `other-renderer`             | order 8's levels from other processes than the page's       | all hydrated                                                                           |

All 26 runs passed in the last run. Before that, the check failed for four
reasons, each fixed:

- `NG0507`: Angular's `<!--nghm-->` comment was not in the gateway's `<body>`.
- "Unable to retrieve hydration info": a child sitting in its parent's outlet
  element had its numbers shifted twice. The host is moved out first now, and
  shifting skips what is inside an outlet element.
- `NG0501`: my template had `<tr>` under `<table>`; the browser's parser adds a
  `<tbody>`. A fault of the test application.
- Angular did not start until the response ended: a module script waits for the
  parser. The entry script is `async`, as `packages/core` already does it.

Without scripts, for `/account/orders/7` (read from the response with no
JavaScript run):

| what is stored                  | title   | description      | pieces shown | pieces in templates |
| ------------------------------- | ------- | ---------------- | ------------ | ------------------- |
| nothing                         | Pieces  | none             | 0            | 3                   |
| nothing, head waited for        | Order 7 | Order 7: 186 EUR | 3            | 0                   |
| everything                      | Order 7 | Order 7: 186 EUR | 3            | 0                   |
| shell and page, another visitor | Order 7 | Order 7: 186 EUR | 1            | 2                   |

### The loading form of the movie browser

`node loading-form-check.mjs` needs the movie browser's dev server
(`pnpm exec vp dev --port 4731 --strictPort` in `apps/demos/movies`) and
`node loading-form.mjs`. It loads six movies three times each: straight from
the dev server, through the gateway, and through the gateway again. For each
load it reads the title, the heading, the elements Angular hydrated, the ones
it found mismatched, the views it removed, the cast and the recommended movies
on the page, the requests the browser made to TMDB and the console.

Every load through the gateway gave the same numbers as the straight one: 580
to 586 elements hydrated, none mismatched, no view removed, no request to TMDB
from the browser, an empty console (NgOptimizedImage's two development hints
left out). 9 of the 12 requests got the stored form; the first three made it.
With the rendered part held back 1.5 seconds, Angular had started by 0.9
seconds and hydrated what is outside the blocks (80 elements). The three
skeletons were still the server's HTML, as a block is until its content comes.
The movie was hydrated when it came (586). The check ran five times, the last
two with the skeletons in place.

## 8. What the spike found

**A stored child waits for its missing parent.** For another visitor the order
page is stored and reaches the browser after 1 ms, and its layout takes 500 ms.
The page cannot be shown: there is no outlet to put it in. The stored piece
buys the render, not the paint. To paint it early the parent's place would have
to be known without the parent, which is a skeleton per level, or the levels
would have to be designed so that what varies is the leaf.

**A late piece must not touch the head.** In `click-during-arrival` a piece of
the page the visitor had left set the title to "Order 7" while the screen
showed About. The runtime now replays a head record only while Angular has not
started. Every case asserts the title.

**The same route with another parameter is another piece.** The router reuses a
component when only a parameter changes. With pieces, order 8 is other markup
than order 7, so the spike's `RouteReuseStrategy` treats it as another route.
An application that relies on reuse there would see a new instance.

**A cold path costs one more application start**, for the plan. It is once per
path and build, and it could be made at build time from the route config for
paths without parameters.

**Variance is trusted.** A piece that reads something it did not declare is
stored under the wrong key, and the next visitor gets it. The spike does not
check. The strongest answer found elsewhere is to take away what was not
declared: a piece's render only sees the request values it named
([prior-art.md](prior-art.md), lesson 1).

## 9. What it does not do

- **Component styles.** The test application has none of its own. `*ssrCache`
  gets a kept part's stylesheet onto the page because the components inside it
  are still constructed and their renderer is asked for. A stored piece does not
  run at all, so its styles have to be stored with it.
- **HTTP responses in transfer state.** `state` is filled by hand. What
  `httpResource()` fetched for a piece is not carried.
- **`@defer` blocks, `hydrate when` and event replay** inside a piece. The
  clicks in the checks come after hydration. Section 3.7 puts a stored first
  part in front of the movie browser's blocks; that is a gateway cutting a
  response, not a piece with blocks in it.
- **Status codes and redirects.** Every response is 200. A stored shell fixes
  the status before the page is known; see prior-art.md for what others do.
- **Guards.** A stored piece does not run, so a guard in it does not run. Access
  has to be decided before the plan, or be part of the key.
- **Lifetimes and invalidation.** The store is a `Map` that only grows. Section
  3.1 says what a lifetime per piece would be; nothing of it is built.
- **Two requests for one missing piece** render it twice.
- **Named outlets and content projection.** One primary outlet per level.
- **A production build.** JIT, development mode, no minifier, no Workers.

## 10. Order of work, if this goes on

1. Decide the declaration: route data as here, or a function next to the route.
   Decide whether inheriting variance stays the default.
2. Make a piece's render see only what it declared, and fail in development
   when it reads more.
3. Carry styles and transfer state in the piece. Without these no real page
   fits.
4. Status, redirects and guards: what is decided at plan time.
5. Put the server side on `renderFragment()` of `packages/platform-router` and
   the browser side in `PlatformRouterOutlet`, which already asks for levels
   and adopts them.
6. Template ids that agree across processes, in a real build.
7. A store with lifetimes, and one render per missing piece.
8. A render that can be told its first part was already sent: every block a
   chunk, none in the first part (section 3.7). With that, a loading form per
   route.
9. Then a Worker: one gateway, pieces from Workers Cache or a Durable Object,
   measured.

Until step 5 this stays in `docs/`. The demos in `apps/demos` run the published
packages, and none of this is in them.

### What has been built since

On 2026-12-28, in `packages/platform-router`, for the one level it has:

- Step 8, as a route's skeleton and links that fetch ahead:
  [`fragment-navigation.md`](../partial-html-updates/fragment-navigation.md),
  section 16.
- Step 7, as `routeCache()` and the handler's store: section 17 of the same
  record. One render per missing page, and requests for it joined.

What is left of this document, in the order it is planned:

1. ~~A content render that does not make the skeleton again.~~ Measured on
   2026-12-28 and not built: the skeleton's own work is about 1% of a content
   render, and the rest of what comes before the content is needed for it. A
   third of a content render is cutting the parts out, and one copy per block
   was taken out of that. Section 18 of
   [`fragment-navigation.md`](../partial-html-updates/fragment-navigation.md).
2. ~~A kept shell on a page load.~~ Built on 2026-12-28 as the handler's
   `assemble`: the document is the kept shell with the page's fragment
   switched in, no Angular runs when both are kept, and the shell goes out
   ahead of a page that waits. Section 19 of
   [`fragment-navigation.md`](../partial-html-updates/fragment-navigation.md).
3. ~~Pieces at deeper levels.~~ Built on 2026-12-28: a page can have a
   `<platform-router-outlet />` of its own, the browser asks for the first
   route level that changes, and the server renders that level's component
   alone. A level has its own key, lifetime and skeleton. Section 20 of
   [`fragment-navigation.md`](../partial-html-updates/fragment-navigation.md).

Still open after these three: a page load put together level by level (it
takes the root outlet's fragment whole), a level render with the pages above
it constructed, for an inner page that injects the one around it, and a store
that instances of a Worker share.
