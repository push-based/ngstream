# Fragment navigation, built: a library, the movies app and a demo

_Written 2026-12-13. Follows [fragment-rendering.md](./fragment-rendering.md),
which asked whether Angular can render and hydrate one component without its
page, and answered from a spike. This record is the first real implementation:
what was built, what a browser showed, what broke on the way, and how it is
meant to join out-of-order streaming._

Everything here was run on this repository at Angular 22.3.0-rc.0, Node 26.15,
on one laptop. Where a statement is my reading and not something I ran, it says
so.

> **Since then.** The library was written as a private lib and became a package,
> `@push-based/ngstream-fragments` (`packages/fragments`), on
> 2026-12-16. Its code did not change; the paths below are the new ones. Packed
> and installed in an Angular CLI app it works on 21.2.13, 21.2.27, 22.0.8 and
> 22.3.3. It does not on 19.2.22 (no `Router.currentNavigation`) and 20.3.21
> (`createApplication()` takes no platform, `NG0401`).

> **Renamed on 2026-12-17**: fragment navigation is now the platform router, in
> `@push-based/ngstream-platform-router` (`packages/platform-router`), with its
> demo in `apps/demos/platform-router`. `<fragment-outlet />` is
> `<platform-router-outlet />`, `fragmentRoutes()` is `platformRoutes()`,
> `createFragmentHandler()` is `createPlatformRouterHandler()`,
> `FRAGMENT_CLIENT` is `PLATFORM_ROUTER` and `fragmentsBuild()` is
> `platformRouterBuild()`. A fragment is still what is sent. This record keeps
> the names it was written with.

> **Streamed on 2026-12-17**: a fragment now comes in parts, in an app with
> `provideStreamHydration()` and `streamHttpInterceptor`. What was built, what a
> browser showed and what broke on the way is in
> [section 14](#14-a-fragment-in-parts). Summary item 5, section 5 and the first
> limit in section 7 describe the state before that.

## Summary

1. **It works, in a real app, with ordinary Angular code.** In `apps/demos/movies`,
   a click from the list to a movie fetches one fragment
   (`/_fragment/detail/movie/<id>`), the browser keeps all 341 elements the
   server rendered, Angular hydrates 30 components and 656 nodes on them, and
   the browser makes no request to TMDB. Console empty, two rounds per server
   process, dev mode and production build.
2. **It is router-level.** The app wraps its routes once,
   `provideRouter(fragmentRoutes(ROUTES))`, and uses `<fragment-outlet />` as
   its root outlet. Every route gets it; no route opts in.
3. **Nothing in Angular is patched or subclassed.** The outlet implements the
   router's public `RouterOutletContract`. Hydration is triggered through
   `createComponent({ hostElement })`, which is public. The library uses six
   private exports; they are listed in [section 6](#6-what-it-leans-on-in-angular).
4. **The server renders the routed component and nothing above it**: no root
   component, no shell, no `index.html`. For the movie page that is a 69 kB
   response where the document is 136 kB.
5. **This version is buffered.** The fragment is sent when the render is
   stable, so its first byte comes later than a streamed document's (29 ms
   against 10 ms locally for the movie page). Streaming a fragment is the next
   step, and the data model was chosen for it: [section 5](#5-how-fragments-and-out-of-order-streaming-join).
   **Since built: [section 14](#14-a-fragment-in-parts).**
6. **Three things broke on the way**, none in Angular: a reducer in the movies
   app's store that loses a response when it arrives synchronously, the order
   in which the transfer cache has to be switched on, and one more case of the
   template-id problem the earlier record found. See [section 4](#4-what-broke-on-the-way).
7. **It was then made fit to merge**, the same day: a navigation that is
   replaced gives its fetch up, the route's code loads while the fragment
   does, a fragment that could not match is not used (a page or a fragment
   with counted template ids, a server of another build), and the cases the
   first pass left unrun were run: a fragment while the page's stream is open,
   a page from the buffered fallback, a tab open across a deployment. An
   independent review of the code then found nine things; six were fixed and
   three are written down as limits. See
   [section 8](#8-what-was-added-to-make-it-mergeable).

## 1. What was built

| Piece                     | Where                                                            | What it does                                                                                           |
| ------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `renderFragment()`        | `packages/fragments/src/server/render-fragment.ts`               | Renders the root outlet's component for one URL, in an empty document.                                 |
| `createFragmentHandler()` | `packages/fragments/src/server/fragment-handler.ts`              | Answers `/_fragment/*` with the payload as JSON; null for any other request.                           |
| `fragmentRoutes()`        | `packages/fragments/src/client/fragment-routes.ts`               | Puts the routes under one route whose resolver fetches the fragment.                                   |
| `FragmentClient`          | `packages/fragments/src/client/fragment-client.ts`               | Decides whether a navigation needs a fragment, fetches it, and folds it into Angular's hydration data. |
| `FragmentOutlet`          | `packages/fragments/src/client/fragment-outlet.ts`               | The root outlet. Creates the component on the fragment's markup, or the usual way.                     |
| `nameTemplates()`         | `packages/core/src/angular/template-ids.ts`                      | Template ids that are the same in every server process. Now also used by the streaming renderer.       |
| `fragmentsBuild()`        | `packages/fragments/src/vite.ts`                                 | A Vite plugin: one build id in the browser bundle and the server bundle (section 8.3).                 |
| Movies integration        | `apps/demos/movies/src/app/app.config.ts`, `app.ts`, `worker.ts` | Three edits: the routes, the outlet, the Worker entry. And the plugin in `vite.config.ts`.             |
| Demo                      | `apps/demos/fragments` (`pnpm dev:fragments`)                    | Three pages on a fake API, with a log of what each navigation did and a switch to turn fragments off.  |

The wire format is one JSON object, `FragmentPayload` in
`packages/fragments/src/shared/protocol.ts`:

```ts
interface FragmentPayload {
  url: string; // where the server's router ended up
  build?: string; // the server's build, when the app builds with fragmentsBuild()
  styles?: string[]; // the stylesheets of the markup's components (section 8.7)
  markup: string; // the routed component's host element, outerHTML
  state: Record<string, unknown>; // the render's TransferState
  events: string[]; // event types to replay
}
```

## 2. How it works, and why each choice

### 2.1 The server: a router with no outlet

`renderFragment()` does this, in order:

1. `platformServer()` with the document `<html><head></head><body></body></html>`.
2. `createApplication(config, { platformRef })`: no root component. The config
   is the page's own server config, plus the provider that stops `@defer`
   blocks rendering by themselves (`MANUAL_DEFER_BLOCKS` from core).
3. `router.navigateByUrl(path)`. Guards, resolvers, redirects and lazy routes
   run as for a page. The router has no outlet to activate and accepts that: it
   still records the route in `ChildrenOutletContexts`.
4. Read the primary context: its `route`, its `injector` (the route's
   environment injector) and its `children`.
5. `createComponent(route.component, …)` with those, and an element injector
   that provides `ActivatedRoute` and `ChildrenOutletContexts`, which is what
   `RouterOutlet` gives the component it creates.
6. Append the host to `<body>`, `attachView`, tick, wait for stability, render
   `hydrate when` blocks (`ServerDeferBlocks` from core), name the templates,
   `ɵannotateForHydration`, and serialize `host.outerHTML` and the transfer
   state.

Why no root component: it is the point. The earlier record measured what the
layers above a page cost and showed the router runs without them
([fragment-rendering.md §5](./fragment-rendering.md#5-a-routed-page-without-its-layouts)).
The cost is that a page which injects a component above the outlet cannot be
rendered this way. It fails on the server, the handler answers 500, and the
browser renders the route itself.

### 2.2 The hook: a resolver on a route around the routes

```ts
export function fragmentRoutes(routes: Routes): Routes {
  return [
    {
      path: '',
      runGuardsAndResolvers: 'always',
      resolve: { [FRAGMENT]: loadFragment },
      children: routes,
    },
  ];
}
```

The router waits for resolvers before it activates anything, which is exactly
when a fragment has to arrive. A route with no path and no component adds no
URL segment and no outlet level: its children are activated in the outlets
that were there. `runGuardsAndResolvers: 'always'` makes the resolver run on
every navigation, and the key is a symbol so it is in nobody's way in `data`.

The resolver, `FragmentClient.prepare()`, fetches nothing when:

| Case                                         | How it knows                                                                             |
| -------------------------------------------- | ---------------------------------------------------------------------------------------- |
| On the server                                | `PLATFORM_ID`                                                                            |
| The page load                                | `router.navigated` is false                                                              |
| Angular is not hydrating                     | No `__nghData__` in `TransferState`, which is what Angular's own check goes by           |
| The page's templates have counted ids        | A `t<number>` id anywhere in `__nghData__` (section 8.2)                                 |
| The router keeps the root outlet's component | `RouteReuseStrategy.shouldReuseRoute()` down the primary children, as the router does it |

When it does fetch, it first asks for the lazy components the navigation leads
to (`routeConfig.loadComponent`, called in the application's injector). The
router loads those after resolvers, which would be after the fragment; asked
for here, the code and the fragment travel together. And the fetch carries an
`AbortSignal`: the next navigation's `prepare()` aborts it, and a `prepare()`
that finds another navigation in progress when its fetch returns leaves what is
staged and reported alone.

The alternative I had proposed first, a `resolve` on each route that wants
fragments, was dropped on the user's direction: it makes fragments a property
of single routes, and the router-level form needs less from the app.

### 2.3 The outlet: the public contract, implemented whole

`RouterOutlet` cannot be extended for this without reaching into fields
TypeScript marks private (`activated`, `location`, `parentContexts`), and the
injector class it uses is not exported. The router publishes
`RouterOutletContract` for outlets that are not `RouterOutlet`, so
`FragmentOutlet` implements it: `activateWith`, `deactivate`, `detach`,
`attach`, and registration with `ChildrenOutletContexts`.

Its ordinary path is the stock outlet's, line for line in effect:
`viewContainer.createComponent(component, { index, injector, environmentInjector })`.
That is what hydrates the page load, and what runs when there is no fragment.

Its fragment path:

```ts
outletElement.after(host); // Angular only hydrates a connected element
const ref = createComponent(component, { hostElement: host, environmentInjector, elementInjector });
viewContainer.insert(ref.hostView);
```

Left out of this version: named outlets and `routerOutletData`.

The outputs of `RouterOutlet` and `withComponentInputBinding()` were left out at
first and added on 2026-12-17. The router's input binder is not exported, but its
token can be read off the providers the feature returns, as for the transfer
cache's options. It is written against an outlet's `activatedComponentRef`,
`activatedRoute` and `isActivated`, so the server's fragment render, which has no
outlet, passes it an object with those. Angular 21 and 22 differ in the binder's
second parameter and in how the feature lists its providers; the compatibility
matrix covers both.

### 2.4 The client data: one list, shared with the stream

A fragment's markup refers to hydration data by position (`ngh="3"`), numbered
from zero in its own render. Of the ways to give that data to Angular that the
earlier record tried
([§4.1](./fragment-rendering.md#41-the-ways)), this uses **merged**: the
fragment's entries go on the end of the application's own `__nghData__`, and
the `ngh` attributes in the markup are moved up by the list's previous length.

`FragmentClient.adopt()` does, before the component exists:

1. Parse the markup into a `<template>`. Scripts in it do not run.
2. Check the host matches the component's selector
   (`reflectComponentType()`). If the server's router went somewhere else, the
   fragment is dropped.
3. Append the hydration data; rebase `ngh` attributes.
4. Rename the fragment's `@defer` blocks. The server numbers them `d0`, `d1`,
   …, and so did the page. The client gives each a new id from 1 000 000 up, in
   the anchor comments (`<!--ngh=d0-->`), the `ngb` attributes, the `di` field
   of every serialized view and the keys and `p` (parent) fields of
   `__nghDeferData__`, which is merged into the application's.
5. Resolve Angular's text markers: `<!--ngetn-->` becomes an empty text node,
   `<!--ngtns-->` is removed. Angular does this once for the whole document at
   bootstrap, so markup that arrives later has to arrive resolved. The stream's
   inline runtime does the same for chunks.
6. Put the rest of the transfer state (the HTTP responses) in the
   application's `TransferState`, and turn Angular's HTTP transfer cache back
   on until the application is next stable. Angular switched it off when the
   page was first stable. Afterwards the fragment's responses are removed, so a
   later window cannot answer from them.
7. Tell the event contract, if event replay is still going, which event types
   the markup listens for.

Why merged and not a `TransferState` of the fragment's own: a streamed chunk
for a block inside the fragment would have to find the block in the same list
and registry the page's chunks use. See section 5.

### 2.5 Template ids

The earlier record found that Angular names templates `t0`, `t1`, … from a
per-process counter, and that a fragment from another process then fails to
match ([§4.3](./fragment-rendering.md#43-template-ids-the-one-thing-that-breaks)).
The fix from the spike is now `nameTemplates()` in core. It runs before every
annotation: in `renderStreamingAngular`, in each `ChunkRenderer.flush`, and
in `renderFragment`. It derives the offset of a view's own slots
(`bindingStartIndex - decls`) instead of hard-coding Angular's `HEADER_OFFSET`.

This changes the page stream's output: template ids in a streamed page are now
names like `c2060624494.2` (the component's id and the slot) and no longer
`t7`. Full page loads in the movies app
hydrate as before (341 of 341 elements on the movie page, 248 of 248 on the
list).

## 3. What a browser showed

Headless Chrome over the DevTools protocol, each sequence twice per server
process. "Kept" counts elements that were created from the fragment's markup
and are still in the page afterwards; a re-created element is a new object.
Hydrated counts are Angular's own dev-mode status on each element.

### 3.1 Movies, dev mode

| Step                                     | Requests the browser made          | Elements kept | Hydrated  | Console |
| ---------------------------------------- | ---------------------------------- | ------------- | --------- | ------- |
| Page load, `/list/category/popular`      | (document)                         |               | 248 / 248 | empty   |
| Click a movie                            | `/_fragment/detail/movie/1584720`  | 341 / 341     | 341 / 341 | empty   |
| Click a genre link inside the movie page | `/_fragment/list/genre/35`         | 248 / 248     | 248 / 248 | empty   |
| `history.back()`                         | `/_fragment/detail/movie/1584720`  | 341 / 341     | 341 / 341 | empty   |
| Click the page's Back button             | `/_fragment/list/category/popular` | 248 / 248     | 248 / 248 | empty   |

No request to `api.themoviedb.org` in any step. The movie fragment hydrated 30
components and 656 nodes by Angular's counters. Its three `@defer` blocks, one
nested in another, all hydrated through their `hydrate when` triggers.

Other routes, navigated through the router: `/detail/person/<id>` (223 / 223),
`/list/search/alien` (248 / 248), `/page-not-found` (7 / 7), and
`/nothing/here`, which the app redirects to the popular list: the browser's
router redirects first and the fragment is fetched for the final URL.
`/list/search/alien` to `/list/category/top_rated` is one route with other
parameters, so the router keeps the component, no fragment is fetched, and the
browser asks TMDB itself. The same holds from one movie to another.

Apart from Angular's NG02956 preconnect warning, which the app logged before
this work.

**Run again on 2026-12-13, after the branch was rebased onto the redesigned
movie browser** (`88565aa`), which added `withViewTransitions()` and a
`TitleStrategy` to the router and more `hydrate when` blocks to the pages. Same
sequence, twice: the list is 246 / 246, the movie page (`/detail/movie/1003596`)
415 / 415 with 29 components and 818 nodes hydrated by the fragment, the genre
list 246 / 246; one `/_fragment/…` request per step, none to TMDB, console
empty. The tab title follows each fragment navigation ("Science Fiction ·
NgStream movie browser"), set by the page's own code as it hydrates.
The view transition was on for all of it; what it looks like while it runs was
not looked at, only the page after it. (The movie browser's view transitions
were removed on 2026-12-15, so that a navigation shows as it happens.) The Worker's
crawler block from main now comes before the fragment handler too, so a crawler
gets its `403` for a fragment as for a page; read from the code, not requested.

### 3.2 Production builds

`vp build` and `vp preview` for both apps, same sequences: every fragment
navigation keeps all its elements (341 and 248 in movies; 39, 42 and 35 in the
demo), listeners work, console empty. Production has no hydration status to
read; kept elements with an unchanged element count is the evidence, since
without hydration Angular would render a second set of children into the host.

### 3.3 The demo

`apps/demos/fragments`, dev mode and production build:

| Navigation                        | Log says | Fragment              | API requests from the browser |
| --------------------------------- | -------- | --------------------- | ----------------------------- |
| Page load `/`                     | document |                       | 0                             |
| Trail (data takes 250 and 600 ms) | fragment | 3.0 kB, after ~615 ms | 0                             |
| Next trail (same route, other id) | browser  | none: route reused    | 2                             |
| How it works (no data)            | fragment | 3.3 kB, after ~10 ms  | 0                             |
| Trails                            | fragment | 1.7 kB, after ~165 ms | 0                             |
| Trail, with the switch off        | browser  | none: switched off    | 2                             |
| Back, forward                     | fragment |                       | 0                             |

The Save button on a trail, which has a click listener, works on a page that
came as a fragment.

### 3.4 Size and time, movies, production build

Local `workerd`, warm, median of 7 requests with curl. TMDB answers in about
20 ms from here, which is most of every number.

| Response                           | Bytes   | First byte | Complete |
| ---------------------------------- | ------- | ---------- | -------- |
| `/detail/movie/1584720`, document  | 136 157 | 9.6 ms     | 36.3 ms  |
| `/_fragment/detail/movie/1584720`  | 69 148  | 29.3 ms    | 31.1 ms  |
| `/list/category/popular`, document | 107 507 | 7.6 ms     | 25.7 ms  |
| `/_fragment/list/category/popular` | 46 597  | 22.1 ms    | 22.3 ms  |

The movie fragment is about 40 kB of markup, 25 kB of HTTP responses and
1.4 kB of hydration data, as JSON. Uncompressed in every row: the local server does
not compress.

What the table says: a fragment is about half the bytes, and it finishes a
little sooner. What it does not say is that fragments are faster to the first
paint. The document is streamed and shows its shell at 10 ms; the fragment
shows nothing until 29 ms. That is the price of buffering, not of fragments.

## 4. What broke on the way

### 4.1 A response that arrives in the same turn as its request

After the first working navigation, the movie page's main block stayed
unhydrated: its trigger is `hydrate when movie()`, and `movie()` stayed null in
the browser, though the cast and the recommendations loaded.

The cause is in the movies app's store, not in the fragment path. The store is
an `RxState`, and it applies what it is given on RxJS's `queueScheduler`.
`MovieState` merged each emission into the state in a `connect()` projection,
`(oldState, update) => …`. A fragment's responses come from Angular's transfer
cache, which answers synchronously, inside the router-state emission that
asked. The three emissions of `withLoadingEmission()` (`{ loading: true }`,
`{ value }`, `{ loading: false }`) were then all projected from the state as it
was before the first, and the last replaced the value. Observed directly:
`movies: { loading: false, value: {} }`.

On a page load this does not show, because the stream holds each request until
its response has arrived, which puts it in a later turn.

(The movies app has no such store any more: since section 16 its pages load
their data as route resources.)

Fixed in the app: the merging moved from the projection into the stream
(`accumulateKeyedContext()` in
`apps/demos/movies/src/app/shared/cdk/loading/merge-keyed-context.ts`, a `scan`), in
all five places that had the pattern (`movie.state.ts`, `discover.state.ts`,
`person.state.ts`). Each slice is written only by its own `connect`, so the
result is the same when responses are asynchronous.

The general point for the library's docs: **with fragments, HTTP responses can
arrive synchronously on a client-side navigation.** Until now that only
happened during the first hydration.

### 4.2 The cache has to be on before the component exists

The first version switched the transfer cache on after `createComponent`. A
component that asks for its data in its constructor, which the movie page does
on a second visit because its adapter replays the id, then went to the network
for what the fragment had just brought (two TMDB requests on `history.back()`).
The cache is now switched on in `adopt()`, before the component is created.

### 4.3 The buffered fallback names templates the old way

`createBufferedRender` in core, the fallback when a streamed render fails
before its first byte, calls Angular's `renderApplication`, which offers no
place to run `nameTemplates()`. A page from the fallback therefore has `tN`
template ids, and a fragment that lands in it has stable ones. By the earlier
record's result that means an assertion in dev mode and re-rendered `@if` and
`@for` views in production. **Since reproduced and fixed: section 8.2.** At
the time I could not make the fallback happen for a page and then navigate (the first request after a dev-server
restart sometimes falls back with the known "malformed tail" error, sometimes
not, and did so identically with all of this work taken out).

That fallback has a cause and a fix on main since: `8fed82b`, a shell holding
an `İ` (a Turkish film title in the popular list) made the renderer cut the
document one character before `</body>`. The branch has it after the rebase. The mismatch described here
is still there for any other reason a render falls back.

## 5. How fragments and out-of-order streaming join

Not built when this was written, and built since: [section 14](#14-a-fragment-in-parts)
says what was done and where it differs from the design below. This is the
design the data model was chosen for; my analysis at the time.

Today the two share the server-side pieces already: `MANUAL_DEFER_BLOCKS`,
`ServerDeferBlocks` and `nameTemplates()`, all from core. On the client they
share the two things that matter:

- **One `__nghData__` list.** A streamed chunk appends its blocks' data to the
  end and rebases its markup (`StreamBlock.n`, the inline runtime's `S.n`). A
  fragment does the same thing to the same list. `FragmentClient` already
  moves the runtime's counter (`window.__ngs.n`) when it appends, so a fragment
  that lands while the page's stream is still open does not shift the chunks
  that follow.
- **One block registry and one `__nghDeferData__`.** A fragment's blocks are
  registered with Angular under ids no page uses.

A streamed fragment would then be:

1. **A shell**: the payload as it is now, taken when the route's structure
   exists and not when everything is stable. `hydrate when` blocks whose data
   is not there yet hold their placeholders. The request tracker and the
   stability overrides `renderStreamingAngular` uses apply unchanged.
2. **Chunks**: the existing `StreamChunk` format, one per flush, produced by
   the existing `ChunkRenderer`. The response becomes a stream of JSON lines
   (or the fetch is kept open and chunks are read off it); `ChunkRenderer`
   needs to start from a component's view and not a document's, which is the
   one real change on the server.
3. **On the client**, `FragmentClient` hands each chunk to
   `StreamHydrationClient` (`STREAM_HYDRATION_CLIENT` in core), which already
   knows how to replace a block's markup in front of its anchor, rewrite the
   block's data in place, hold the HTTP requests the server is still making,
   and keep the transfer cache on while a stream is open. Two things it needs
   that it does not have: block ids translated through the fragment's rename
   map, and its index of views (`indexViews`) told about the fragment's views.

What would not carry over as it is: the inline runtime swaps markup before
Angular starts, which a fragment never needs (Angular is running), so chunks
would go straight to the sink. And the router shows the new page only when the
resolver returns, so the resolver would return at the shell, not at the end.

One thing a streamed fragment inherits from the page stream, seen in the demo
(section 8.5): a block is sent again whole when anything in its own content
changes, and the browser declines a block it has already hydrated. Content
that depends on a slower response has to be inside the nested block that waits
for it, all of it.

## 6. What it leans on in Angular

Public API: `createApplication`, `createComponent` with `hostElement`,
`platformServer`, `INITIAL_CONFIG`, `TransferState`, `Injector.create`,
`reflectComponentType`, `ViewContainerRef`, `Router`, `ChildrenOutletContexts`,
`RouterOutletContract`, `RouteReuseStrategy`, `ResolveFn`.

Private exports (`ɵ`), all present in 22.3.0-rc.0:

| Export                     | Used for                                                      | Also used by core |
| -------------------------- | ------------------------------------------------------------- | ----------------- |
| `ɵannotateForHydration`    | Writing `ngh` attributes and hydration data for one component | yes               |
| `ɵSERVER_CONTEXT`          | Labelling the render                                          | yes               |
| `ɵisHostAllowed`           | The host guard on the endpoint                                | yes               |
| `ɵJSACTION_EVENT_CONTRACT` | Adding the fragment's event types to event replay             | yes               |
| `ɵwithHttpTransferCache`   | Finding the token of the transfer cache's options             | yes               |
| `ɵCONTAINER_HEADER_OFFSET` | Walking view containers in `nameTemplates()`                  | yes               |

And knowledge of Angular's formats, none of it an API: the `ngh` and `ngb`
attributes, the `ngetn` / `ngtns` / `ngh=dN` comments, the `c`, `di` and `p`
fields of serialized views and defer data, the `__nghData__` and
`__nghDeferData__` keys, and in `nameTemplates()` the positions of `TVIEW`,
`HOST` and `CONTEXT` in a view and the `ssrId` field of a template. The
streaming renderer depends on the same formats already; this adds the template
names and the block renaming to that list.

## 7. Limits

- **Buffered**, unless the app is set up for streaming: section 14. What is
  outside a `@defer` block is sent once, before its data, also then.
- **One level**: the fragment is the root outlet's content. A layout route
  with its own outlet is part of the fragment (its `<router-outlet />` hydrates
  normally), but the fragment is then the whole layout, not the inner page.
  Read from the code; neither app has such a route.
- **Nothing above the outlet exists on the server.** A page that injects a
  parent component, or relies on something the root component or the shell
  sets up when created, renders differently or fails there. The earlier
  record's "parents, no DOM" mode is the known way to close this
  ([§5](./fragment-rendering.md#5-a-routed-page-without-its-layouts)).
- **`@defer` triggers other than `hydrate when`** are set up by Angular once,
  at bootstrap (`bootstrapIncrementalHydration`). A block with only `hydrate
  on viewport`, `on timer`, `on idle`, `on interaction` or `on hover` in a
  fragment would stay server markup. Read from Angular's source; not run.
- **Event replay** inside a fragment only works while Angular's event contract
  is still alive, which is until the page's last dehydrated block has
  hydrated. After that, a click on a fragment block that has not hydrated yet
  is not queued. With a buffered fragment and the transfer cache the window is
  a few milliseconds.
- **The transfer cache is on for everyone while a fragment hydrates**,
  including for responses the page load left in `TransferState`. A request
  made in that window for a URL the page load also fetched gets the page
  load's answer. The fragment's own responses are removed afterwards; the page
  load's are Angular's and are left alone.
- **Hydration data is never freed.** Each fragment appends to `__nghData__`,
  and positions are what markup refers to, so entries cannot be removed. About
  1.4 kB per visit to the movie page.
- **Styles are sent with every fragment**, whether the browser has them or
  not: 1.8 to 2.9 kB gzipped on the movies pages measured (section 8.7). The
  server does not know what the tab has.
- **Server-only views are not cleaned up.** When the server rendered a view
  the browser does not create (an `@if` branch that is false in the browser),
  Angular removes its nodes in `cleanupDehydratedViews()`, which it runs once
  when the application first becomes stable and again whenever a `@defer`
  block finishes hydrating. Neither is exported. A fragment with no `@defer`
  block that differs that way keeps the server's nodes. Read from Angular's
  source, not run; with the fragment's HTTP responses answered from its
  transfer state the two renders see the same data.
- **The application's own resolvers run before the fragment's state is in.**
  The fragment is fetched in a resolver on the outer route, and the router
  runs the routes' own resolvers after it, before the outlet activates
  anything. A request made in a route's resolver therefore goes to the
  network although the server made it too. Read from the code; neither app has
  a resolver. _No longer so since 2026-12-17: the state goes in when the
  fragment arrives, section 11._
- **No fragments with `withEnabledBlockingInitialNavigation()`.** That
  feature holds every navigation until a root component is bootstrapped, and a
  fragment render has none. Angular already calls the feature a contradiction
  with hydration (NG05001), which fragments need. The render is given up after
  ten seconds (section 8.7).
- **One build id per build process.** `fragmentsBuild()` keeps the id in
  `process.env`, so a build that runs the browser and server bundles in two
  processes needs `FRAGMENTS_BUILD` set for both.
- **Caching** is off (`cache-control: no-store`). A fragment is as personal as
  the page it belongs to.
- **The request does not reach the render.** `createFragmentHandler()` passes
  the URL and nothing else, as core's `createStreamingHandler()` does for a
  page. `renderFragment()` takes `platformProviders`, for a caller that wants
  to provide `REQUEST` or a locale itself.
- **A tab open across a deployment** gets no fragments until it is reloaded,
  when the app builds with `fragmentsBuild()` (section 8.3). Without the
  plugin nothing is compared, and such a tab hydrates markup from newer
  components than its own.
- **The same route with other parameters** is not a fragment navigation: the
  router keeps the component. In the movies app that is a click from one movie
  to a recommended one.

## 8. What was added to make it mergeable

_2026-12-13, after the branch was rebased onto the redesigned movie browser.
Each subsection says what was run; where something was only read, it says so._

### 8.1 A fragment while the page's own stream is open

The first pass kept the inline runtime's counter in step for this and never ran
it. Two runs, each twice per server process, console empty in all of them.

**The demo, production build** (`stream-open-check.mjs`). `/trail/2` keeps its
stream open for 600 ms, and Angular has hydrated the shell after about 110 ms.
A click at that moment:

| Navigation, stream still open | Elements from the fragment kept | Stream when the fragment was in | Then                                                                |
| ----------------------------- | ------------------------------- | ------------------------------- | ------------------------------------------------------------------- |
| To `/how` (no data)           | 42 / 42                         | open (`__ngs.done` false)       | The stream ends; back to the trail by fragment, 39 / 39; Save works |
| To `/` (one request, 150 ms)  | 35 / 35                         | open when asked for             | The same                                                            |

**Movies, dev mode** (`movies-stream-open-check.mjs`), with the shell's genre
list held back six seconds by a temporary wrapper around the Worker's `fetch`,
so a chunk of the page's stream arrives after the fragment has been hydrated:

| Moment                                    | What is on the page                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| List hydrated, stream open                | List 246 / 246 hydrated; no genre links yet; runtime counter 9                                           |
| Click a movie                             | One request, the fragment; movie page 415 / 415 from the fragment, 415 hydrated; counter 15; stream open |
| Six seconds: the genre chunk, stream ends | 19 genre links in the side drawer; counter 16; drawer 159 elements, 140 hydrated and 19 without a status |
| Control: the same page, no navigation     | Drawer 159 elements, 140 hydrated and 19 without a status                                                |
| Click a genre                             | Fragment, list 246 / 246 hydrated                                                                        |

The drawer counts the same with and without a fragment in between, which is
the point: the chunk that came after the fragment found its place in the list
the fragment had added to. (The 19 are the icons' inner elements, one for each
genre link, in both runs.)

### 8.2 Counted template ids: the fallback, and what refuses them

Section 4.3 could not reproduce a page from the buffered fallback. With a
temporary switch in core's handler that throws before the streamed render
(taken out again), in the demo, dev mode, a fresh server process:

| Step                                | Before the fix                                                 | After                                  |
| ----------------------------------- | -------------------------------------------------------------- | -------------------------------------- |
| Page from the fallback              | 5 counted ids (`t0` …) in its hydration data                   | 0                                      |
| Navigate from it                    | (would mismatch; refused by the guard below once that existed) | Fragment, 39 / 39 and 42 / 42 hydrated |
| A streamed page later, same process | 5 counted ids on `/`, 1 on `/trail/3`: the names stuck         | 0                                      |
| Navigate from that streamed page    | The same                                                       | Fragment, 39 / 39 and 42 / 42 hydrated |

The second row of that is the finding. Angular keeps a template's id on the
template, for the life of the process, and `nameTemplates()` only names what
has no id. So one fallback render, typically the first request a process ever
serves, gave its templates counted ids that every later streamed page from that
process then carried.

What changed:

1. **The fallback names its templates too.** `createBufferedRender()` hands
   `renderApplication` a bootstrap function that waits for the application to
   be stable and calls `nameTemplates()` before it returns the application.
   Angular serializes after that.
2. **`nameTemplates()` cannot fail a render.** It reads private view arrays. If
   an Angular release lays them out differently, it warns once and leaves the
   ids to Angular: pages hydrate as before, and fragments are refused by the
   next two points.
3. **`nameTemplates()` takes another pass** when it met a view whose own
   template had no name yet, which is a template instantiated outside the view
   that declares it and visited first. Read from the code; neither app has one.
4. **The browser refuses a page with counted ids.** `FragmentClient.prepare()`
   looks through `__nghData__` (each entry once; the list only grows) and
   fetches nothing when a template goes by `t<number>`. The report's reason is
   `templates not named`. Observed with the switch above, before point 1: the
   log said the browser rendered the page, console empty.
   Until 2026-12-17 this also refused every page that Angular itself rendered, on
   request or when prerendering. Now `PlatformRouter`, which the outlet creates on
   the server, names the templates each time the application is stable. Angular
   serializes after that. Checked on 21.2.13 and 22.3.3, with no adapter and
   nothing of the core in the app's config.
5. **The browser refuses a fragment with counted ids**, in `adopt()`, before
   anything of it is taken in. Read from the code; with point 1 in place I had
   no server that produces one.

### 8.3 A tab that is open across a deployment

A fragment only fits a page of the same build. After a deployment an open tab
still runs the old components; a fragment from the new server has the new
ones' markup and hydration data. Production does not validate what it
hydrates, so that would not fail loudly.

`fragmentsBuild()` (`@push-based/ngstream-fragments/vite`) defines one id for
the build, `FRAGMENT_BUILD`, in the browser bundle and the server bundle. The
browser sends it with each fragment request (`x-fragment-build`), and a server
of another build answers `204` without rendering. The payload carries the
server's id as well, for a loader that does not send the header. Without the
plugin the id is null on both sides and nothing is compared.

The first version of the plugin made the id when the plugin was created. The
two bundles then had different ids: Vite creates the plugins once for each
environment it builds. Read off the built files (`dist/ssr/index.js` and
`dist/client/assets/index-*.js`). The id now lives in the build process's
environment (`FRAGMENTS_BUILD`, which can also be set from outside, to a commit
hash for instance), and both bundles of both apps were checked to hold the
same one.

Run (`deploy-skew-check.mjs`, the demo's production build):

| Request to `/_fragment/how` | Answer         |
| --------------------------- | -------------- |
| No build header             | `200`, payload |
| The server's own build      | `200`, payload |
| Another build               | `204`, empty   |

| Step, one tab                                | Fragment response | Page                                                       |
| -------------------------------------------- | ----------------- | ---------------------------------------------------------- |
| Build one: a trail, back to the trails       | `200`, `200`      | Fragment both times                                        |
| Build two deployed; the tab clicks the trail | `204`             | Rendered by the browser, "data from the browser"; no error |
| The tab clicks back to the trails            | `204`             | The same                                                   |
| The tab reloads, clicks the trail            | `200`             | Fragment                                                   |

What it does not cover: the tab's lazy chunks. A route the old tab has not
visited needs a file of the old build, which a deployment may have removed.
That is true of any Angular app with lazy routes, with or without fragments.

### 8.4 Smaller changes

- **A replaced navigation gives its fetch up.** `FragmentLoader` takes an
  `AbortSignal`. Run in the demo's build: a click on a trail and, 100 ms later,
  on "How it works" ends on `/how` by fragment, 42 / 42, console empty.
- **The route's code loads with the fragment.** In the demo's build the two
  requests of a navigation go out together (`/assets/how-….js`,
  `/_fragment/how`); before, the chunk was asked for when the fragment had
  arrived. Not timed: both take a few milliseconds here.
- **The demo was not deployed by the merge.** CI runs `nx affected -t deploy`
  on main, and the demo's `package.json` had a `deploy` script copied from the
  streaming demo. It was taken out for the merge, so that a new public Worker
  was a decision and not a side effect, and put back the day after
  (2026-12-14): the demo is at
  <https://ngstream-fragments-demo.chris-holder.workers.dev/>.
- **The movies Worker refuses a crawler's fragment request** like its page
  request, since the rebase. Read from the code.

### 8.5 The demo's own pages

On a direct load of a trail page, in dev mode, 11 of its 39 elements had no
hydration status: the reports list had been rendered by the browser. The tag
beside the "Trail reports" heading depended on the reports and sat outside the
nested block that waits for them. When the reports arrived, the outer block's
own content had changed, so the server sent the outer block again, whole; the
browser had hydrated that block 350 ms earlier and declined it, as it is meant
to. With the heading and the tag inside the nested block, the second chunk is
the nested block alone (`d1`), and the page load hydrates 39 / 39. The same on
the trails page, 35 / 35. This is the page stream's rule, not a fragment's: a
fragment of the same page always hydrated 39 / 39, because it arrives whole.

### 8.6 Checks run on the final state

| Check                                                                              | Result                                                    |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `demo-check.mjs`, dev, twice                                                       | Section 3.3's table, and the page loads now 35 / 35       |
| `demo-check.mjs`, production build with the build id, twice                        | The same navigations, all elements kept                   |
| `movies-check.mjs`, dev, twice                                                     | 415 / 415, 246 / 246, one request per step, console empty |
| axe (WCAG A and AA, best practice), the demo's pages, 1280 and 390 px, both themes | 0 violations in 16 runs, no horizontal overflow           |
| `stream-open-check.mjs` and `deploy-skew-check.mjs`, after the review's fixes      | As in sections 8.1 and 8.3                                |
| `styles-check.mjs`, movies production build, twice each way                        | Section 8.7                                               |
| `vp check`                                                                         | 0 errors                                                  |
| `nx run-many -t typecheck build`                                                   | All 31 projects                                           |
| Angular compatibility (`compat/run.mjs`) with the changed core                     | 12 rows passed, twice; `next` did not install             |

The twelve rows: 19.2.22, 19.2, 20.3.21, 20.3, 21.2.13, 21.2, 22.0, 22.1, 22.2
and 22.3 zoneless, and 19.2 and 22.3 with Zone.js. The `next` row stopped at
`npm install`: Angular 22.4.0-next.1 is outside the packages' peer range. That
is the row CI lets fail, and it has nothing to do with this change.

The compatibility run matters because `nameTemplates()` now runs in every
streamed render of the published core, on every Angular version it supports.
The fixture has no fragments; what the run shows is that naming templates does
not disturb a streamed page on those versions.

### 8.7 An independent review, and what it changed

A second reader was given the code and no conclusions. It found nine things.
The races between `prepare`, `take` and `adopt`, the markup rewrite, the
template naming and the handler's path handling it found sound.

| #   | Finding                                                                                                              | What was done                                                                                               |
| --- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1   | With `withEnabledBlockingInitialNavigation()` the server's navigation never ends, and the request hangs              | The render has a deadline (`timeoutMs`, 10 s) and so has the fetch. Run, below                              |
| 2   | The server's router can end on another URL than the browser's, on a component with the same selector                 | A payload whose `url` is not the URL asked for is not used. Read, not run: no route here redirects that way |
| 3   | Server-only views are not cleaned up                                                                                 | A limit, section 7. Angular's function is not exported, and copying it means more private API               |
| 4   | A fragment's state overwrote keys the page already had, and deleted them afterwards                                  | Only keys that were not there are dropped again                                                             |
| 5   | The application's own resolvers run before the fragment's state is in                                                | A limit, section 7                                                                                          |
| 6   | The outlet removed the old page's host itself, which cuts a leave animation short                                    | Removed. Angular takes the host out, because the view is in the outlet's container. Run, below              |
| 7   | A component first met inside a `@defer` block that has not hydrated is unstyled until the block's code has loaded    | The fragment brings the stylesheets. Run, below                                                             |
| 8   | The build id is per build process                                                                                    | A limit, section 7                                                                                          |
| 9   | An error while the markup is taken in (a Trusted Types policy refusing `innerHTML`) left the navigation with no page | The outlet catches it and renders the route. Read, not run                                                  |

**The stylesheets (7), run.** `styles-check.mjs` loads the movies list from
the production build, opens a movie by fragment, and counts the fragment's
elements whose component scope (`_ngcontent-…`) no `<style>` in the document
mentions, in the task the fragment lands in.

| Payload                | Scopes without a stylesheet as the fragment lands | Elements | Three seconds later |
| ---------------------- | ------------------------------------------------- | -------- | ------------------- |
| Stylesheets taken out  | 6 of 13                                           | 230      | 1 scope, 1 element  |
| Stylesheets in, as now | 1 of 13                                           | 1        | 1 scope, 1 element  |

Twice each, the same numbers. The one scope left is there in every case: a
component whose styles do not mention its own scope. Locally the 230 elements
are unstyled for milliseconds; on a network it is as long as the blocks' code
takes to load. Angular adds its own copy of a stylesheet when it creates the
component (17 `<style>` elements in the head against 13), and removes that
copy with the component; the fragment's copy stays, and the next fragment
that brings the same text adds nothing.

What it costs, same build, gzip:

| Fragment                 | With stylesheets | Without | Stylesheets        |
| ------------------------ | ---------------- | ------- | ------------------ |
| `/list/category/popular` | 10.0 kB          | 8.2 kB  | 6, 6.8 kB of text  |
| `/detail/movie/<id>`     | 14.7 kB          | 11.8 kB | 8, 12.2 kB of text |
| `/list/genre/28`         | 10.3 kB          | 8.5 kB  | 6, 6.8 kB of text  |

In dev the stylesheets are `<link>` elements, 98 bytes for the demo's one
styled page.

**The deadline (1), run.** With `withEnabledBlockingInitialNavigation()` and
`timeoutMs: 1500` put into the demo for the test, `/_fragment/how` answered
500 after 1.52 s, twice, the server logged
`[fragments] the render did not finish in time`, and the page requests after
it were served as before. Angular itself logs NG05001 for the combination with
hydration. The browser side was not finished under that setup, because the
demo does not work with a contradiction in its config; the browser's own
ten-second limit on the fetch is read, not run.

**The host (6), run.** Without the outlet's `host.remove()`, `demo-check.mjs`
shows one page in `<main>` after every step, twice, and `movies-check.mjs`
shows the old page gone. A leave animation itself was not run.

**One more case, seen by chance.** On the first request to a freshly started
server, the check's click came before the router's first navigation had
ended. The library treats that navigation as the page load, fetches nothing,
and the browser rendered `/how` itself: 42 elements, one page, console empty.
From the second load on the same click was a fragment navigation.

## 9. Who renders a page, link by link

_2026-12-16, on the package (`packages/fragments`)._

Section 2.2 made fragments a property of the router, for every navigation.
`renderOn` keeps that as the default and lets one navigation differ:

| Where              | How                                                             |
| ------------------ | --------------------------------------------------------------- |
| The app's default  | `fragmentRoutes(routes, { renderOn: 'server' \| 'browser' })`   |
| One link           | `<a routerLink="/trail/3" renderOn="browser">` (`RenderOnLink`) |
| Navigation in code | `router.navigate(commands, { info: renderOn('browser') })`      |

**The choice travels in the navigation's `info`**, under a symbol, which
`FragmentClient.prepare()` reads from `router.currentNavigation()`. `RouterLink`
hands its `info` input to the navigation, so the directive only sets that and
the link stays Angular's. It does so in `ngDoCheck`, when both directives have
their inputs, and keeps an `info` object the app bound itself.

**Why not a link directive of its own** (`fragmentRouterLink`): switching would
mean swapping directives, every input of `RouterLink` would have to be mirrored,
and in Angular's router "fragment" is already the `#hash`, an input of
`RouterLink` too.

**Why `info` and not the history `state`:** the router carries `info` through a
guard's redirect and `state` not; `state` is restored on back and forward and
`info` not (both read in 22.3.0-rc.0's `_router-chunk.mjs`). So back and
forward go by the app's default. Saving the choice in `state` as well would
change that.

Run in the demo, headless Chrome, with `render-on-check.mjs`, two rounds each,
console empty. The numbers are requests to `/_fragment`:

| Navigation                     | Default `server`, dev and production | Default `browser`, dev |
| ------------------------------ | ------------------------------------ | ---------------------- |
| Link with `renderOn="browser"` | 0, the browser rendered it           | 0, the browser         |
| Link with `renderOn="server"`  | 1, a fragment                        | 1, a fragment          |
| Link that says nothing         | 1, a fragment                        | 0, the browser         |
| `history.back()`               | 1, a fragment                        | 0, the browser         |

And once each in dev, with temporary links in the demo and the default
`browser`: a link with `[info]` of its own (both arrive, also after either has
changed), `[renderOn]` from `null` to `server` and back, a guard that redirects
(the fragment is the redirect's target), and `router.navigate()` with
`renderOn('server')`. A link whose `info` is a string keeps it, and its
`renderOn` is ignored.

On Angular 21.2.27, the packed packages in the `compat/` app: with the default
`browser` and a link with `renderOn="server"` put in for the run, its
navigation check passed, which it only does when the page came as a fragment.

What it does not do: a link to the route that is already there still keeps the
component, so `renderOn="server"` gets no fragment from one trail to the next.

## 10. Who renders a page: more places, and rules

_2026-12-17, issue 184._

Section 9 had two places to say who renders a page, a link and the app's
default, and two answers, fixed when written. Three things were missing: a
route could not say it, nothing could be bound where the outlet is, and nothing
could decide at the time of the click.

| Where              | How                                         | `decidedBy`  |
| ------------------ | ------------------------------------------- | ------------ |
| One navigation     | `renderOn` on a link, `info: renderOn(…)`   | `navigation` |
| A route            | `data: renderOn(…)`                         | `route`      |
| The root outlet    | `<platform-router-outlet [renderOn]="…" />` | `outlet`     |
| The list of routes | `platformRoutes(routes, { renderOn })`      | `routes`     |
| The app            | `providePlatformRouter({ renderOn })`       | `app`        |
| Nobody             | The server                                  | `default`    |

They are asked in that order, and the first answer wins. Each takes `'server'`,
`'browser'` or a rule: `(navigation) => 'server' | 'browser' | null | undefined`,
called in the app's injection context when the navigation reaches the resolver
of section 2.2. `null`, `undefined`, anything else and a rule that throws are
no answer, and the next place is asked. The report (`PLATFORM_ROUTER.last()`)
says which place answered.

**The route's choice is in its `data`, under the symbol `info` uses**, so one
function, `renderOn()`, makes both. It is read from `routeConfig.data` of each
route from the last one in the primary outlet up to the root, not from the
snapshot's merged `data`: Angular hands a parent's data to a child only when
the parent has no component or no path (or with
`paramsInheritanceStrategy: 'always'`), and who renders a layout's children
should not depend on that. Input binding does not see it: the binder goes
through `Object.keys(data)`, which leaves symbols out
(`RoutedComponentInputBinder` in 22.3.0-rc.0's `_router-chunk.mjs`).

**The outlet hands the platform router a reader for its input** when it is
created, and takes it back when destroyed. The decision is made in the
resolver, before the outlet is asked to show anything, so the outlet cannot
make it itself.

**`loaded`, for `serverUntilLoaded`.** The router emits `RouteConfigLoadEnd`
with the route, for `loadChildren` and for `loadComponent`, and for what a
preloading strategy loads (`RouterConfigLoader` in the same file calls one
listener for all of them). The platform router keeps, per route, the id of the
navigation that was going on then. A route counts as loaded when it has an
entry from another navigation than the current one: the children of a
`loadChildren` route are loaded during recognition, before resolvers, so in the
navigation that first needs them they are there and must still count as not
loaded. Angular keeps the same fact in `route._loadedComponent` and
`_loadedRoutes`, which are private.

What it cannot know: a route loaded before the platform router existed. It is
created with the root outlet, which is before the first navigation in an app
that bootstraps normally.

### Checks

`apps/examples/platform-router` on `ng serve`, headless Chrome, with
`render-on-rules-check.mjs` and the hooks its header shows put into the app for
the run (a rule in each of the five places that asks a global). Two rounds,
console empty apart from the one error the check provokes:

| Case                                                                                                      | Result                                  |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Nobody says                                                                                               | a fragment, `default`                   |
| App says `browser`                                                                                        | the browser, `app`, no request          |
| App `browser`, link `renderOn="server"`                                                                   | a fragment, `navigation`                |
| App `browser`, `platformRoutes()` `server`                                                                | a fragment, `routes`                    |
| `platformRoutes()` `server`, outlet `browser`                                                             | the browser, `outlet`                   |
| Outlet `browser`, route `server`                                                                          | a fragment, `route`                     |
| Route `server`, link rule `browser`                                                                       | the browser, `navigation`               |
| Back from there, then forward                                                                             | `default` for `/`, `route` for the page |
| Link `null`, route `undefined`, outlet a string that is neither, `platformRoutes()` throws, app `browser` | the browser, `app`, one error logged    |
| `loaded`: first click to a lazy route                                                                     | `false`, a fragment                     |
| `loaded`: to a route with `component`                                                                     | `true`, the browser                     |
| `loaded`: the lazy route again, by link and by `router.navigate()`                                        | `true`, the browser                     |
| `loaded`: a `loadChildren` route, first and second time                                                   | `false`, then `true`                    |

Not run: an Angular version other than 22.3.0-rc.0, a production build, and a
preloading strategy. The compat matrix still checks one navigation, with
nothing said.

## 11. The fragment's answers, before resolvers and resources

_2026-12-17, issue 185._

Section 2.4 put the fragment's HTTP answers into the application's transfer
state in `adopt()`, when the outlet takes the fragment. That is after the
router has run the routes' own resolvers, and after route resources (Angular
22.2, `withRouterResources()`), so a request made in either went out twice.
Measured before the change, in `apps/examples/platform-router` with the trail
loaded by a resource on its route (`httpResource`), a click from the list:

```
requests: [ '/_fragment/trail/1', '/api/trails/1' ]
```

and the navigation waited for both in turn.

**They go in when the fragment arrives**, at the end of `prepare()`. That is
early enough for both, by the router's own order (22.3.0-rc.0,
`_router-chunk.mjs`):

- `resolveData` goes through the routes with `concatMap`, each route after its
  parent. `prepare()` is the resolver of the route `platformRoutes()` puts
  around all others, so it has finished before any of theirs starts.
- Resources are set up and run in the step after resolvers
  (`setupAndRunResources`, next to `loadComponents`).

**Every hold has one release.** What a fragment brought is dropped, and the
transfer cache turned off again, when the application is next stable: after the
component was created on the fragment, after a fragment that did not fit was
refused, or when the navigation ended without the outlet taking the fragment
(`NavigationEnd`, `NavigationCancel` or `NavigationError` with its id, or the
next `prepare()`). Angular's router keeps the application unstable for as long
as a navigation is going on, so "stable" is after it.

### Checks

The example app on `ng serve`, headless Chrome, two rounds, console empty. For
the run, the list's route had a resolver asking `/api/trails/3` and one that
waits as long as a global says, and the trail's route the resource above. The
numbers are what the browser asked for:

| Navigation                                                                                    | Requests                                              |
| --------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| To the list (resolver)                                                                        | `/_fragment/`                                         |
| To a trail (resource)                                                                         | `/_fragment/trail/1`                                  |
| To the next trail: the router keeps the component                                             | `/api/trails/2`                                       |
| The first trail again, `renderOn('browser')`, after its fragment had been used                | `/api/trails/1`: nothing was left over                |
| To the list, replaced by another navigation while a resolver waited, the fragment being there | `/_fragment/`, `/_fragment/trail/2`                   |
| The list after that, `renderOn('browser')`                                                    | `/api/trails/3`, `/api/trails`: nothing was left over |

Not run: a fragment that arrives and does not fit (`not adopted`), which takes
the same release.

## 12. Route resources over the wire

_2026-12-17, issue 186._

Angular 22.2 lets a route load its data as resources (`resources` on a route,
`withRouterResources()`, developer preview). Section 11 covers the ones that
load through `HttpClient`. One that loads another way was loaded twice, on a
navigation the server renders and on the page load alike: by the server to
render, and by the browser when the router ran the same `resources` function.

### What Angular has already: `id`

`resource({ id })` writes its value to the transfer state on the server, and a
resource with that `id` starts with it in the browser. Angular does that while
a token says so (`ɵCACHE_ACTIVE`, from 22.0; `provideClientHydration()`
provides `{ isActive: true }` and sets it to false when the app is first
stable), which is the same arrangement as the HTTP transfer cache's
`isCacheActive`.

A fragment's transfer state already went into the application's (section 2.4),
so all that was missing was the flag. `hold()` turns it on with the HTTP
cache, and `release()` off again. The token has no public name before 22.0 and
a private one after; it is read off the providers `provideClientHydration()`
returns, as the HTTP cache's is, so 21.2 goes without.

The `id` is the whole key. Angular does not look at `params`, and never takes a
key out of the transfer state. So: a page loaded with `id: 'tip'` keeps that
value; if a later fragment renders the same component and does not bring the
key (its resource failed on the server), the browser's new resource takes the
page's old value. Run below by taking the key out of a fragment on its way.
The docs name it under Limits.

### `transferResources()`

For a route's resources there is a way without ids. `transferResources()`
goes around the route's `resources` function. The function it returns is
marked with a symbol and its options, calls the route's own, and hands what
that returned to `ResourceTransfer` (a root-provided token, like
`PLATFORM_ROUTER`).

**To the browser.** On the server, `PlatformRouter` registers
`TransferState.onSerialize()` under `__ngsResources__`: when the state is
written out, it walks the router's state, and for each marked route takes the
values of its resources that are `resolved` or `local` and survive
`JSON.stringify()`. That is one mechanism for a page and a fragment: a
fragment's `state` is the same transfer state. In the browser, `prepare()`
reads the key from the application's state on the first navigation, and from
the fragment's on later ones, and hands the values to `ResourceTransfer`. The
router then calls the wrapped `resources` function, and each resource is
given its value with `set()` before the function returns.

That is early enough. A `ResourceImpl` loads from an effect, which first runs
after the function has returned; `set()` leaves it in `local`, and the effect
loads only from `loading`. The router's `waitForResource` resolves once the
resource is not loading, so a blocking resource that was set does not hold the
navigation. With an `async` `resources` function the values are set when its
promise resolves, which is still before the effect, as long as the resources
are made after the last `await`.

**To the server**, when the route asks for it (`toServer: true`). Before it
fetches, `prepare()` collects the values of marked routes that stay as they
are: the router reuses them (`shouldReuseRoute`, from the root down), and
their `params` and `queryParams` are what they were. Those are the routes whose
resources hold what the server would load. They go as the JSON body of a
`POST` to the same `/_fragment/…` URL; a request with nothing to send stays a
`GET`. The handler reads at most `maxRequestBytes` (65 536), counted as the body
arrives, and answers `413` beyond that; `fetchFragment` then asks again
without. `renderFragment({ resources })` provides them as `SENT_RESOURCES`,
`PlatformRouter.prepare()` on the server hands them to `ResourceTransfer`, and
the wrapped function sets them as in the browser. Only a route marked
`toServer` takes any, and what the server was given it does not send back.

**How a route on one side is matched to the same route on the other.** By
`<n>:<path>`: its place among the marked routes in the router's state, parents
first, and its `path`. Both sides walk the state the router made for the same
URL from the same routes. The path is there so that two sides that count
differently (a guard that led elsewhere) drop a value instead of giving it to
another route.

### What does not travel

- A route the router keeps with other parameters. Its resources reload in the
  browser when the parameters change, whatever was set before; and the browser
  has nothing for the server that fits the new ones. Both load.
- A value JSON cannot write (`bigint`, `undefined`, a cycle), a resource that
  is loading or failed, and a resource without `set()`.

### Checks

The example app on `ng serve`, headless Chrome, two rounds, console empty
(`transfer-resources-check.mjs`, with its patch applied). The example's own
route loads a trail's conditions with `fetch()`; the patch adds a route
without a component whose resources go to the server too. Requests are what
the browser asked for:

| Step                                                                 | Requests                                     | Resource                                                      |
| -------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------------------- |
| The page `/trail/3`, loaded                                          | none                                         | `local`, loader not run                                       |
| To a trail, from the list                                            | `/_fragment/trail/1`                         | `local`, loader not run                                       |
| To the next trail: the router keeps the route                        | `/api/trails/2/conditions`, `/api/trails/2`  | `resolved`                                                    |
| `reload()`                                                           | `/api/trails/2/conditions`                   |                                                               |
| A trail with `renderOn('browser')`                                   | `/api/trails/1/conditions`, `/api/trails/1`  |                                                               |
| A page with `resource({ id })`                                       | `/_fragment/solo`                            | value shown                                                   |
| The same with `renderOn('browser')`, after its fragment was used     | `/api/trails/3`: nothing was left over       |                                                               |
| Under the route without a component, first time                      | `/_fragment/area/2/a`                        | `local`; the `bigint` one `resolved`; `nonBlocking()` `local` |
| To its other child                                                   | `POST /_fragment/area/2/b`, 6 ms against 310 | the server's count of API requests did not move               |
| To a child with another parameter                                    | `/_fragment/area/3/a`, `/api/trails/3`       | nothing sent                                                  |
| The `POST` answered `413` (made up in the page)                      | `/_fragment/area/3/b`                        | the fragment is used                                          |
| The page `/solo`, then a fragment for it with the `id` key taken out | `/_fragment/solo`                            | the page's old value                                          |

The handler itself, asked with `curl`, twice: a `POST` of 70 kB is answered
`413`, one that is not JSON `400`, a `PUT` `405`. A `POST` with values for
`trail/:id`, which does not say `toServer`, is rendered from what the server
loaded: the values were ignored.

Not run: a route reached through `loadChildren` with resources, two marked
routes in one URL (parent and child), and Angular 22.2 (the run was on
22.3.0-rc.0).

## 13. A fragment from a prerendered page

_2026-12-17, issue 187._

A fragment is rendered when it is asked for. An app that prerenders its pages
has their HTML as files already, and one that is served as files only had no
fragments at all (setup said so). `fetchFragmentFromPage`, as the
`FRAGMENT_LOADER`, fetches the page's own document and cuts the fragment out
of it (`fragmentOfPage()` in `client/page-fragment.ts`). Nothing changes on a
server, and nothing is added to a build.

### The cut

A page's document holds what `renderFragment()` returns:

- **The markup** is the element after `<platform-router-outlet>`: the outlet
  inserts the page as its next sibling, as `RouterOutlet` does. An element
  without `ngh` there, or none, means no server rendered the page: the CLI's
  `index.csr.html`, which a static host sends for routes it has no file for.
- **Hydration data** is in `<script id="ng-state">` under `__nghData__`, for
  the whole page. The `ngh` attributes are positions in that list. The cut
  takes the views its elements refer to, in the order it meets them, and
  rewrites the attributes to the new positions, so the fragment counts from
  zero as one from the server does; `adopt()` then moves them up as ever.
  `@defer` blocks are kept by the anchors (`<!--ngh=dN-->`) and `ngb`
  attributes in the markup, with the blocks they are in.
- **The rest of the transfer state** goes along whole: the HTTP answers, and
  the values of route resources (section 12). It is the page's, so it can hold
  what the root component asked for too.
- **Event types** are read off the `jsaction` attributes in the markup. The
  page lists them in an inline script, for the whole document.
- **Stylesheets** are the `ng-app-id` ones in `<head>`, as on the server.

The page has to have named templates (section 2.5), which it has when the
platform router is in the app: `PlatformRouter` names them for a page Angular
renders, prerendering included.

### Which routes

The loader asks for the page's URL. For a route that is not prerendered, a
server would render a whole page for it, and a static host sends the shell. So
the routes say which they are, with what section 10 added and nothing new:
`providePlatformRouter({ renderOn: 'browser' })`, and
`data: renderOn('server')` on the prerendered routes. `app.routes.server.ts`
has the same list as `RenderMode.Prerender`, but it is the server's file. The
CLI writes `prerendered-routes.json` next to the `browser` folder, where no
host serves it.

### A page of another build

A page carries no build id. What tells builds apart is the scripts a page
starts with (`script[type=module][src]`): the CLI names them by their content,
so two builds share none. A fetched page that shares none with the document is
not used. With `outputHashing` off, and in a dev server, all builds have
`main.js` and nothing is told apart.

### Checks

A development build of the example with `prerender-check.patch` (the packing
list prerendered and marked, the app's `renderOn` `'browser'`, and a
`@defer (hydrate when …)` block on the page), headless Chrome, two rounds,
console empty (`prerender-check.mjs`).

Served by its own server (`node …/server/server.mjs`):

| Step                                | Asked           | Result                                                             |
| ----------------------------------- | --------------- | ------------------------------------------------------------------ |
| From `/trail/1` to the packing list | `/packing-list` | `fragment`, 3 to 6 ms, the host `hydrated`, decided by `route`     |
| A checkbox on it                    |                 | Counts. The `@defer` block is still the server's                   |
| A second checkbox                   |                 | The block hydrates, and its own listener works                     |
| To the list                         | `/api/trails`   | `client`, `browser asked for`, decided by `app`. No document asked |

Served as files (`static-server.mjs`: files, a directory's `index.html`, the
shell for everything else; no API):

| Step                                                           | Result                                              |
| -------------------------------------------------------------- | --------------------------------------------------- |
| The packing list loaded, to the list, back to the packing list | `fragment`, the host `hydrated`, the block as above |
| The same after the file's `main.js` was renamed in its HTML    | `client`, `no fragment`                             |
| The list loaded (the shell), to the packing list               | `client`, `hydration is off`                        |

Before the app was configured that way, the loader alone on `ng serve`, where
every document is rendered when it is asked for: the list, a trail with its
nested outlet and its tab, the packing list and a trail by URL were all
`fragment` and `hydrated`, with no request to the API (the HTTP answers and the
resource's value came out of `ng-state`).

A production build of the same (`main-F4BVY6YX.js`, `PROD=1`), with its server
and as files, two rounds each: the same results, without the `hydrated` mark,
which only a development build has. The page of another build was made there
by renaming that hashed script in the file.

Not run: the loader that takes prerendered pages from their files and the rest
from the fragment handler (each half ran, not the two in one app); a page
NgStream streams, which the docs rule out by what a stream is, not by a run;
and a real static host.

## 14. A fragment in parts

_2026-12-17, on the package (`packages/platform-router`). Names are the current
ones._

A fragment is now streamed the way a page is: the routed component as soon as
the route's structure exists, then each `@defer` block when its request has
been answered. Section 5 was the design; this is what was built, and what
differs.

### 14.1 What was built

**On the server**, `renderFragment({ stream: true })` provides a
`RequestTracker` as `SERVER_REQUEST_TRACKER` on the render's platform. That is
the one switch `provideStreamHydration()` goes by: with a tracker there, it
takes HTTP requests and pending tasks out of `whenStable()`, and
`streamHttpInterceptor` reports each request to it. So:

1. `whenRendered()` resolves when the route's structure is there. If the
   tracker is idle then, the fragment is whole, as before.
2. Otherwise the payload is taken as it is, with `pending`, the requests that
   are out, and `ChunkRenderer.begin()` records what the browser is about to
   get.
3. Each time a request is answered (`tracker.nextCompletion()`), the blocks
   are rendered (`ServerDeferBlocks.render()`), and `ChunkRenderer.flush()`
   cuts the changed ones out of a fresh annotation pass. That is the page
   stream's own loop, with the same classes.

Section 5 expected that `ChunkRenderer` "needs to start from a component's view
and not a document's". It did not: a fragment render has a document too, an
empty one with the component's host in its body, and the renderer reads the
application's views, not the document's structure.

An app without `provideStreamHydration()` never reports to the tracker and
never leaves `whenStable()` to it, so its fragments stay whole without any
check for it. Run on the compat fixture with the two providers taken out: one
JSON value after 2.03 s, hydrated.

**On the wire**, a fragment in parts is `application/x-ndjson`: a line of JSON
for each part, the `FragmentPayload` first, then a `FragmentChunk`
(`{ chunk, markup, styles? }`) per flush. `chunk` is the page stream's
`StreamChunk`, unchanged; the markup is next to it because there is no document
to put `<template>` elements in. A whole fragment is still `application/json`.

The server sends parts only to a request whose `Accept` names
`application/x-ndjson`. `fetchFragment` sends it. A browser tab on
`/_fragment/…`, `curl`, and a `FRAGMENT_LOADER` that reads one JSON value do
not, and get the fragment whole. Without that, a tab would have offered the
response as a download.

`renderFragment()` itself defaults to `stream: false`, the other way round from
the handler. The documented handler of one's own ends in
`Response.json(fragment)`; with parts on by default it would have sent the
first part as if it were all of it. `acceptsFragmentParts()` and
`fragmentResponse()` are exported for such a handler.

The first part's answers go into transfer state when it arrives (section 11),
and are dropped with those of the later parts once the last one is in and the
application is stable.

**In the browser**, `fetchFragment` resolves with the first line and leaves the
rest as `payload.chunks`, an async iterable over the response. The resolver
returns at the first part, so the router shows the page then. The platform
router is the "runtime" for what follows (`PlatformRouter.applyChunk`): it
translates block ids through the fragment's rename map, rebases `ngh`
attributes, puts each block's markup in front of its `<!--ngh=dN-->` anchor,
and hands the chunk to `StreamHydrationClient`.

For that the core has one new method, `StreamHydrationClient.join(views,
pending)`: a stream beside the page's own. It indexes the fragment's views,
holds the browser's requests the server is still making (per stream, so a
fragment that ends does not release the page's), and returns a sink for the
chunks. `leave()` ends one whose markup has gone.

### 14.2 What a browser showed

`apps/demos/platform-router`, dev mode, headless Chrome,
`spike/navigation/streamed-fragment-check.mjs`, two rounds per server process.
The trail page makes two requests, 250 and 600 ms, the slower one inside a
block nested in the other's.

| A click to `/trail/2`         | Whole         | In parts      |
| ----------------------------- | ------------- | ------------- |
| First byte of the response    | 617 to 635 ms | 8 ms          |
| The page is in the outlet     | 636 to 640 ms | 24 to 32 ms   |
| The trail's block is filled   | the same      | 275 to 300 ms |
| The reports' block is filled  | the same      | 630 to 650 ms |
| Elements from the server      | 39 of 39      | 39 of 39      |
| Hydrated, by Angular's status | 39            | 39            |
| API requests from the browser | 0             | 0             |

"Whole" is the same demo with `stream: false` on its handler, two rounds.

The same run covers: `/how`, which has no data and is whole (49/49); `/`, one
request (43/43); leaving `/trail/4` 350 ms in, with its reports still out, and
coming back; and a fragment in parts while the page's own stream of `/trail/2`
is still open (`done: false` at the click, 43/43). Console empty in each. The
"Save" button, a listener inside the outer block, works after every one.

Against the production build (`vp preview`, `DEV=0`), twice: the same counts,
first byte 26 ms, last part at 641 ms.

Movies, dev, `movies-check.mjs`, two rounds: the list's fragment is an 882
character first part and one chunk of 28 kB with four stylesheets. Movie page
360/360 hydrated, genre list 246/246, back 360/360, back again 246/246. Only
`/_fragment/…` requests, none to TMDB, console empty.

The streaming demo (`apps/demos/streaming`), which has no platform router, gives
the same counts on `/`, `/walkthrough`, `/inspect` and `/replay` with the
changed `StreamHydrationClient` as with main's.

The compatibility matrix navigates to a page with a block that waits two
seconds, and checks the parts on the wire and in Chrome. Run here for 21.2.13
with Zone.js, 21.2.27 and 22.3.3 without: 51 checks each, all pass, from a
streamed page, a prerendered one and a page Angular rendered. 19.2 and 20.3,
which have no platform router, pass their 38 with the changed core.

### 14.3 What broke on the way

**A block that hydrated before its part.** In movies, after list to movie, the
later navigations were mostly rendered by the browser: 4 of 246 elements
hydrated on the genre list. The app's store still had the data from the page
before, so `hydrate when` was true the moment the first part was adopted.
Angular hydrated the block's loading state, and the part that arrived later
had nothing to replace. A page stream never meets this, since Angular starts
after the shell. Fix: `join()` holds every block of the fragment out of
Angular's block registry until a chunk brings it, or the stream ends. Angular's
`triggerHydrationFromBlockName` parks its callback when the block is not in
the registry, and runs it when it is added.

**Angular's block registry is not there until a template asks for it.** On a
page with no inline runtime (the buffered fallback, or a page Angular
rendered), `join()` first returned null and the fragment was declined. Reading
`ɵDEHYDRATED_BLOCK_REGISTRY` eagerly made it worse: Angular 22's factory
returns null until a template with a `hydrate` trigger has run
(`ɵɵenableIncrementalHydrationRuntime`), and the injector caches that null. So
`StreamHydrationClient` now goes by whether `provideStreamHydration()` ran, and
looks the registry up when it first needs it.

**A response that fails mid-way.** When the render gave up after the first
part, the handler errored the response body. Behind Vite's dev server that
appended an HTML error page to the lines of JSON. Now the response ends there,
without a last part: the browser reads an early end the same way everywhere.
Run with `timeoutMs: 450` on the demo: the trail's block from the server, the
reports rendered by the browser from its own request, the page still live,
console empty.

**A type, not a bug:** Cloudflare's Worker types declare a global `Comment`
(HTMLRewriter's), which hides the DOM's in a file both bundles compile. The
anchor is typed `ChildNode`.

### 14.4 What a fragment in parts does not do

- **What is outside a block is not sent again.** A request made outside a
  `@defer` block is answered in the last part's transfer state, and the browser
  renders what depends on it. Run on the compat fixture: the text is there, says
  "Answered by the server", and no request leaves the browser. The page stream
  has the same rule.
- **Other triggers than `hydrate when`**: as section 7 has it. Not run again
  with parts.
- **A block is sent again whole** when anything in it changes, and the browser
  declines one it has hydrated already: section 5's last paragraph holds.

- **A route resource that does not block the navigation** (section 11) starts
  in the browser before the outlet takes the fragment, and the requests the
  server is still making are held from then on, in `takeIn()`. If its answer
  is not in the first part, the browser asks for it too. Read from the code,
  not run. Holding them from `prepare()` on would close it, and needs the
  parts read from then on as well: a request that blocks the navigation and
  is held would otherwise wait for a part nobody reads yet.

- **The values of route resources travel with the first part only**
  (`transferResources()`, section 12). Run after the two were rebased onto one
  another, on the demo with a temporary route: three resources on `trail/:id`,
  one that blocks the navigation (40 ms), and two in `nonBlocking()` (20 ms and
  450 ms). The fragment came as `application/x-ndjson`. Its first part had the
  first two under `__ngsResources__`, and the browser's resources started with
  them: status `local`, the server's value, their loaders never called. The
  450 ms one was in no part, and the browser loaded it. Twice, console empty.
  A later part's state is what `ChunkRenderer` cuts out of a new pass, and
  nothing gives it to a resource that has been made already.

Also run after that rebase: main's `transfer-resources-check.mjs` on the example
app, which has no streaming set up, so its fragments are whole. 68 checks, the
`POST` with the browser's values among them, through the loader that also reads
parts.

Not run: a deployed Worker, a proxy or compression between the two, and two
fragments in parts open at once (the router aborts the first when the second
navigation starts, which is the case that was run).

### 14.5 What was wrong after it merged

Found on 2026-12-23, six days after the merge, on the deployed demo, on
deployed movies and in dev. Both are in `platform-router.ts`, and
`streamed-fragment-check.mjs` now fails on either.

**Every fragment in parts ended as a cancelled request.** `follow()` left its
loop at the part with `done`, which returned the generators under it, and
`readLines()` cancels the response's reader when it is returned. The server
closes the response right after that part, but the browser had given it up
first: `net::ERR_ABORTED`. Nothing was lost on the page, 39 of 39 elements from
the server as before. In the developer tools the request was listed as
`(canceled)` and its response could not be opened
(`Network.getResponseBody`: "No data found for resource with given
identifier"), so a fragment looked as if the server had sent nothing. The
server's handler also took it for a reader that had gone, and returned the
render's iterator. Now the response is read to its end, and the last part
does what the end of the loop did before: it releases the transfer state. The
loop is left early only when the page is.

**The browser fetched again what a part had brought**, when the page's own
stream ended between a fragment's first part and a later one. `hold()` turned
the HTTP transfer cache on only where it read as off, and remembered having
done so. While the page's stream is open the core's client makes
`isCacheActive` read as true, so `hold()` did nothing, and when that stream
ended the cache was off with a fragment still arriving. The request the next
part let through missed the response that came with it and went to the
network: in the demo the catalog showed "data from the server" and, 150 ms
later, "data from the browser". Angular's own switch, at the first stable
moment, can land in the same gap. `hold()` now makes both caches' flags read
as true for as long as a fragment is held, whatever they are set to meanwhile
(`keepOn()`), and leaves what they say otherwise to whoever set it.

| `/trail/2` loaded, then "Trails" clicked            | Before                          | After                |
| --------------------------------------------------- | ------------------------------- | -------------------- |
| 300 ms in: both parts before the page's stream ends | from the server                 | from the server      |
| 450 to 550 ms in: the stream ends between the parts | from the server, then refetched | from the server      |
| The fragment's request, any click                   | cancelled, body unreadable      | finished, body shown |

Dev and the production build (`vp preview`, `DEV=0`), two rounds each: no
`FAIL`, console empty; against the code before, 16. `stream-open-check.mjs`
and `demo-check.mjs` on the build print what they did before. The example app,
which has no streaming: its fragments whole, no API request from the browser
on a fragment navigation, as before.

The request of a page that was left while its parts arrived is still
cancelled, on purpose: `/_fragment/trail/4` in the check.

Movies, dev, `movies-check.mjs`, two rounds: 415/415 and 246/246 hydrated as
in 14.2, only `/_fragment/…` requests, console empty; its two fragment
requests finished, three and four lines readable. Deployed movies, before:
both cancelled.

Not run: the compatibility matrix locally; CI runs it.

## 15. Route resources that load on the server only

_2026-12-17, issue 188._

With section 12, a route's resource loads on the server when the server renders
the page, and in the browser every other time: the browser renders the page,
the router keeps the route with another parameter, or the app calls
`reload()`. A loader that reads a database or uses a secret has nowhere to run
then. `transferResources(fn, { loadOn: 'server' })` is for that: the browser
never runs `fn`.

### In the browser: stand-ins

The router still needs a `resources` result for the route. The wrapper returns
one that it makes itself (`ResourceTransfer.standIns()`):

- **One `resource()` for the route**, whose value is the route's whole entry
  as it travels (`TransferredResources`). Its `params` are the route's
  parameters and the query, as text: the router's parameter signals have no
  equality, and hand out a new object on every navigation that keeps the
  route. Its loader asks the server.
- **One resource for each name**, made with `resourceFromSnapshots()` from the
  first: the value under that name, or an error when the server lists the name
  as failed. `reload()` reloads the first. A name the route marked with
  `nonBlocking()` is marked here too.

The names come from the server, since `fn` is not run: an entry for a route
with `loadOn: 'server'` carries `names`, `failed`, `loading` and `nonBlocking` next to
`values`, in a page's transfer state, in a fragment's and in an answer for
values only. When the entry came with the page or the fragment, the first
resource is `set()` with it before effects run, and nothing is asked. When
nothing came (the browser renders the page), the wrapper asks first and
returns a promise, which the router awaits as it does for an async `resources`
function.

`nonBlocking()` is read off `@angular/router`'s module object, and its symbol
off a marked `{}`: the function is not there before 22.2, and a named import
would stop an app on 21.2 from building. esbuild says nothing about a missing
member of a namespace import inside `node_modules`, and still drops what is
unused (tried with esbuild 0.28).

### The request for values

`GET /_fragment/<url>` with `x-fragment-only: resources`. The handler calls
`loadRouteResources()`: the app is created as for a fragment, the router
navigates, the app is waited on until stable, and
`ResourceTransfer.collectLoadedOnServer()` reads the resources. No component
is created. The answer is `{ url, resources }`.

- The URL is the one the navigation in progress leads to, when the request is
  made during one (`PlatformRouter.prepare()` keeps it), and `router.url`
  otherwise.
- Requests for one URL that overlap share an answer: a parent and a child that
  both ask make one request.
- An answer for another URL than was asked is a redirect on the server. The
  loader throws a `RedirectCommand`, which the router follows for a resource
  that blocks; outside a navigation the platform router navigates itself.
- One URL has two answers, told apart by a request header. Both are sent with
  `Cache-Control: no-store` and `Vary: accept, x-fragment-only, x-fragment-build`, and
  the browser takes an answer of the wrong kind for none: a fragment without
  `markup` is not staged, and values without a list are an error.
- The build is not compared, unlike for a fragment: a tab from before a
  deployment has nowhere else to get the values.
- A route that stays while its parameter changes, on a navigation the server
  renders, finds its entry in the fragment: the first resource's loader takes
  what `accept()` put aside, and asks only when there is nothing.

### In an app that streams (section 14)

With `provideStreamHydration()`, a page's transfer state and a fragment's
first part are written while tasks are still out, and a `resource()` loader is
one. A resource in `nonBlocking()` can therefore be `loading` when its route's
entry is written; one that blocks cannot, since the navigation waited for it.
The server has no later place to put its value: a later part carries markup
and HTTP responses.

- `loadedOnServer()` lists such a name in `loading`, not in `failed`.
- The stand-in for it has the status `loading`. The same is in the server's
  markup, so hydration matches.
- The browser asks for values once, beside the route's resource
  (`complete()`), and fills in the names that were loading (`filledIn()`); the
  others keep what they came with, so an input bound to a blocking one is not
  set again. A name that is not settled in that answer either counts as
  failed, and so do all of them when the request fails. The answer is dropped
  when the route's resource has moved on (other parameters, a reload).
- An entry that comes with a fragment for a route that stays takes the same
  path, in the resource's loader.
- `loadRouteResources()` has no request tracker, so `whenStable()` waits for
  every loader there, and its answer has no `loading`.

The cost is a second load on the server of that route's resources. Sending the
value in a later part instead would need the parts to carry values, which they
do not.

### What it costs, and what it cannot do

- One request brings all the resources of a route, and it is made again when
  the query changes, whether or not a loader reads the query.
- The reason for a failure stays on the server. The browser's error names the
  resource.
- The stand-ins have no `set()`.
- `fn` is in the browser's bundle, with the routes. What must not be there
  goes behind a token only the server's config provides; the example does
  that (`RANGER_LOG`).
- A host without a server: the values come with a prerendered page, through
  `fetchFragmentFromPage` too, and a request for new ones fails. Not run.

### Checks

`transfer-resources-check.mjs` with its patch, on `ng serve`, headless Chrome,
two rounds, 68 checks each, console empty. The patch adds `vault/:id`,
`safe/:id` (no component, two children) and `moved`, whose `resources`
functions throw when they run in a browser. `VALUES` is a request for values
only:

| Step                                                              | Asked                                         | Result                                                                |
| ----------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------- |
| The page `/vault/7`, loaded                                       | none                                          | `resolved`; `undefined` arrives as that; the `bigint` one is an error |
| To `/vault/8`: the router keeps the route                         | `VALUES /_fragment/vault/8`                   | shown                                                                 |
| `reload()`                                                        | `VALUES /_fragment/vault/8`                   | the server loaded again                                               |
| To `/vault/half`: a `nonBlocking()` loader throws                 | `VALUES /_fragment/vault/half`                | the page is shown; that one is an error without the loader's message  |
| To `/vault/boom`: a blocking loader throws                        | `VALUES /_fragment/vault/boom` (`500`)        | the navigation rejects, the URL stays; the next navigation works      |
| From the list, the server renders `/vault/3`                      | `/_fragment/vault/3`                          | `fragment`, hydrated, values shown                                    |
| From the list, `/vault/4` with `renderOn('browser')`              | `VALUES /_fragment/vault/4`                   | shown; the `nonBlocking()` one has the server's value                 |
| `/safe/1/a`, then `/safe/2/b`                                     | `/_fragment/safe/1/a`, `/_fragment/safe/2/b`  | the new values, out of the fragment: no request for values            |
| `/safe/2/a`                                                       | `/_fragment/safe/2/a`                         | what the browser held                                                 |
| `/moved` with `renderOn('browser')`: the server's guard redirects | `VALUES /_fragment/moved`                     | the browser ends on `/packing-list`                                   |
| `/moved`, a fragment asked for                                    | `/_fragment/moved`, `VALUES /_fragment/moved` | the same                                                              |

The example as it ships has two marked routes in one URL since this change,
`trail/:id` and its "About" child (keys `0:trail/:id` and `1:`), which section
12 had not run. Its steps passed as before, with one more request where the
router keeps the trail's route: `VALUES /_fragment/trail/2`.

The docs' own handler (`renderFragment()`'s page) was put in the example by
the patch and asked with `curl`: values for `/trail/1`, a fragment for it, and
`500` for `/vault/boom`.

A production build of the example as it ships, served by its own server
(`node …/server/server.mjs`), two rounds, console empty: the page `/trail/1`
asks nothing and shows the note; `/trail/2` and `/trail/3`, where the router
keeps the routes, ask `VALUES /_fragment/trail/…` next to the API; from
"Reviews" back to "About", `VALUES /_fragment/trail/3`; from the list,
`/_fragment/trail/1` only. The text of the notes is in the server's bundle and
in no file of the browser's.

Two more, with the patch changed by hand for the run (two rounds, console
empty):

- `vault/:id` with `RenderMode.Client` in `app.routes.server.ts`, so the
  server sends the shell for it. The page `/vault/7` asks
  `VALUES /_fragment/vault/7` during its first navigation and shows the values;
  the `nonBlocking()` one has the server's.
- `safe/:id` with `toServer: true` as well. From `/safe/1/a` to `/safe/1/b`
  the request is a `POST` that carries `box`, and the server's count of loads
  does not move; to `/safe/2/a` it is a `GET`, and the server loads.

After the rebase onto section 14's change (`fetchResources` has its own time
limit now, `renderFragment()` is main's with `loadRouteResources()` beside it,
the handler answers with `fragmentResponse()`): `transfer-resources-check.mjs`
again on `ng serve`, 68 checks in each of two rounds, console empty; the docs'
handler, which now passes `stream: acceptsFragmentParts(request)`, compiled in
the example and asked with `curl` (values, a whole fragment, `500` for
`/vault/boom`); `streamed-fragment-check.mjs` on the demo, as in section 14,
console empty; and the production build of the example, served by its own
server, with the results above.

`server-only-stream-check.mjs` with its patch, on the demo (`vp dev`), two
rounds, 20 checks each, console empty. The patch adds `withRouterResources()`
and two routes whose `resources` throw in a browser: a blocking `fast` (50 ms)
and a `nonBlocking()` `slow` (900 ms).

| Step                                                   | Asked                                                 | Result                                                                    |
| ------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------- |
| The page `/probe/1`, streamed                          | `VALUES /_fragment/probe/1`                           | `slow` is `loading`, then `resolved`; `fast` keeps the page's value       |
| From "How it works" to `/probe/2`: a fragment in parts | `/_fragment/probe/2`, `VALUES /_fragment/probe/2`     | shown with `slow` loading; the block comes in a later part; then resolved |
| To `/probe/3`: the router keeps the route              | `VALUES /_fragment/probe/3`                           | resolved, one request                                                     |
| To `/probe/bad`: the `slow` loader throws              | `/_fragment/probe/bad`, `VALUES /_fragment/probe/bad` | the page is shown; `slow` is an error without the loader's message        |
| To `/probe/5`, and away after 350 ms                   | `/_fragment/probe/5`, `VALUES …`, `/_fragment/how`    | on "How it works", nothing in the console                                 |
| `/wing/1/a` to `/wing/2/b`: the parent's route stays   | `/_fragment/wing/2/b`, `VALUES /_fragment/wing/2/b`   | the new child, `slow` resolved for 2                                      |

The first page load after the dev server rebuilt is loaded twice by Vite, and
asks twice; a warm server asks once.

Not run: a host without a server, a route reached through `loadChildren`, and
Angular 22.2 (the run was on 22.3.0-rc.0).

## 16. A skeleton before the click, and the content into it

Added on 2026-12-28. A click on a streamed page (section 14) shows the page's
first part after one round trip. That part is the routed component with every
`@defer` block on its `@placeholder`, and for a route whose navigation waits
for no data it is the same for every URL. So the browser can have it before
the click, once for the route, and the server only has to send what follows.
The thinking behind it, and the gateway that tried it first, are in
[`docs/route-pieces/README.md`](../route-pieces/README.md), sections 3.7 and
3.8, where it is called the loading form.

### 16.1 What was built

- **Two halves of a fragment.** `renderFragment({ part })`. With a part, the
  render's `RequestTracker` holds every request (`hold()`, and the interceptor
  waits on `held()`), so the first part never depends on the API's pace.
  `skeleton`: the first part is returned and the requests are never made.
  `content`: the first part is worked out and not sent, the requests are let
  go, and what is returned is a `FragmentContent`: the URL, the fingerprint of
  the skeleton the parts fit, the pending requests, and the chunks. Only for a
  route with `routeSkeleton()` in its `data`, in an app with
  `provideStreamHydration()`.
- **On the wire**: `x-fragment-only: skeleton | content` on the fragment's URL.
  `x-fragment-skeleton` names the skeleton the browser expects. A skeleton is
  JSON; the content is NDJSON, its first line the `FragmentContent`.
- **A name and a fingerprint.** `skeletonKey()` names a skeleton by the routes'
  paths from the root down and the values of `vary` (`/trail/:id`,
  `/list/:type/:identifier?type=search`), the same on both sides. `mark` is
  FNV-1a over the markup and the hydration data; content is put into a
  skeleton only when the marks are equal.
- **In the browser**: `Speculation` keeps skeletons by name, for the tab's
  life, and pages by URL, for `maxAge` (30 s), at most `speculateKept` (20 then; 100 since section 25),
  rendering at most `speculateAtOnce` (4) at a time. `PlatformRouter.prepare()`
  asks it before it fetches. With a skeleton it makes a fragment there and
  then: the skeleton as the markup, `EVERY_REQUEST` as its pending list, so
  every request waits until the content's first line says which ones the
  server makes, and as its parts the ones fetched ahead or those of a request
  that starts with the click.
- **Who asks**: `SpeculateLink` (`[routerLink][speculate]`), with one
  `IntersectionObserver` for the app; `speculate()` in a route's `data`;
  `providePlatformRouter({ speculate })`. `visible`, `hover` or `never`, for
  each half.
- **The handler** can keep skeletons (`skeletonMaxAge`), by host and name.
- Both demos load their pages' data as route `resources`, each in
  `nonBlocking(httpResource(…))`, and their pages show a skeleton component in
  each block's `@placeholder`. The movies app lost its `RxState` stores with
  that (section 4.1 describes one of them).

### 16.2 What a browser showed

The demo, dev mode, headless Chrome through Playwright, a trail whose two
requests take 250 and 600 ms, every request held back for 150 ms on its way to
the server, three runs each:

| Before the click                                 | Page shown | Trail   | Reports |
| ------------------------------------------------ | ---------- | ------- | ------- |
| Nothing                                          | 198–217 ms | 444–460 | 794–795 |
| The skeleton                                     | 49–53 ms   | 428–431 | 777–781 |
| The skeleton, content from a hover 300 ms before | 27–32 ms   | 105–148 | 443–466 |
| The skeleton and the content                     | 44–62 ms   | 44–62   | 44–62   |

On load of the list: one request for a skeleton and six for content. A click
on a page that was fetched: no request, the skeleton never painted on its own,
both blocks hydrated ("data from the server"), no API request from the
browser, and the page's button works.

The movie browser, dev mode: seven posters in view make one skeleton request
and seven content requests, at most three at once; a click shows the whole
movie page 10 to 15 ms later, in one frame. The skeletons of two movies are
equal byte for byte (7,884 characters), as are those of two people and of two
genres; a search has another, by `vary: ['type']`.

### 16.3 What broke on the way

- **`defaultUrlMatcher` does not match `path: ''`.** The router special-cases
  it. Matching a link's URL ahead of a navigation (`route-match.ts`) has the
  same rule now.
- **A page used a second time was rendered by the browser.** Leaving the page
  aborted the one `AbortController` its fetch had, and the next `prepare()`
  saw an aborted signal. Each navigation gets its own now, which aborts the
  request only while the page is incomplete.
- **Route resources are created before the outlet adopts the fragment**, so
  their requests went out before anything held them. `prepare()` now joins the
  stream (`streams.join([], pending)`) as soon as it has a fragment in parts.
- **A link to the route that is up had its page fetched for nothing.** The
  router keeps the component then, and the browser renders. `Speculation`
  skips such a link and asks again after the next navigation.
- **More links in view than pages are kept** started pages only to give them
  up. A page a link still wants is not dropped now; when all that are kept are
  wanted, the next link goes without.
- **A `resources` function that reads `params()` directly** reloads on every
  navigation that keeps the route, a change of the query included. Read each
  parameter through a `computed()`.

### 16.4 What it does not do

- A route whose navigation waits for data has no skeleton: the render of one
  would wait for a request that is never made, and runs out of time.
- It holds only what goes through `HttpClient` and the interceptor.
- Between a click that shows a skeleton and the first line of its content,
  every request in the app waits.
- Guards do not run in the browser for a page that is fetched ahead.
- A page that grew too old while its link stayed in view is not fetched again
  until the link is pointed at or clicked.
- A link whose `routerLink` changes while it is in view keeps what it asked
  for with the old one.
- Nothing with `fetchFragmentFromPage`: a prerendered page has no halves.
- Each page fetched ahead is a render and its API requests. Nothing was
  measured on a deployed Worker; see the Free plan's CPU limit below.

### Checks

- `apps/demos/platform-router-e2e`: 24 tests against the dev server, three
  runs: the two halves read off the wire, one skeleton and six pages for six
  links, a click that asks for nothing, a page used again after going back, a
  link to the route that is up, `never`, `hover`, a route without a skeleton,
  the demo's switch, and Save-Data.
- The movie browser: the delegate's probes in headless Chrome (load of six
  URLs twice, navigation, trailer, back, pagination, search), and after the
  two fixes above: no request for a menu link to the route that is up, and
  with 39 links in view 20 pages started and none given up.

## 17. Pages the server keeps

Added on 2026-12-28. Fetching ahead (section 16) moved a page's render before
the click. It did not make a render cheaper, and it made more of them: on the
movie browser's Worker a content render took 37 to 239 ms of CPU, 94 at the
median, and a page with twenty links in view starts as many. A page that is the
same for every visitor does not have to be rendered for each. This is step 7 of
[`docs/route-pieces/README.md`](../route-pieces/README.md), section 10, built
for the one level the platform router has.

### 17.1 What was built

- **`routeCache({ maxAge })`** (`shared/route-cache.ts`), for a route's `data`.
  A fragment holds for the shortest `maxAge` of the routed components in it. A
  route with a component that says nothing makes it 0: nothing is kept unless
  every component in the fragment said it may be. A route without a component
  speaks for the routes under it, down to the first that has one. The render
  reads it from the router's state and puts `maxAge` on the fragment and on a
  content head; a skeleton has none.
- **A store** (`server/fragment-store.ts`): `get(key)` and `set(key, kept)`,
  sync or async, so it can be a map or a service. `createFragmentStore()` is
  the one in memory: 500 entries, the least recently used dropped, `stats()`
  and `clear()`.
- **The handler** keeps a `GET` answer by build, host, kind and URL. The kinds
  are the whole fragment as JSON, the fragment in parts, and the content after
  a skeleton: three bodies for one URL. A kept answer is sent with `Age` and
  `Cache-Control: public, max-age=<what the route said>`. A render's answer is
  `no-store`, as before. A request that arrives while its answer is being
  rendered follows that render from its first byte. `Cache-Control: no-cache`
  on a request renders, and replaces what was kept.
- **The browser** reads `Age`. `Speculation` holds a page it fetched for what
  is left of the server's time when that is longer than its own `maxAge`, and
  `NavigationReport.kept` says how old the answer was.
- Every answer that is not a fragment (403, 405, 204, 413, 400, 404, 500) is
  now `no-store` with `Vary`, so no cache in front of the app keeps one.

### 17.2 What it measured

On the demo's dev server, one URL asked twice:

| Answer                | Rendered | Kept |
| --------------------- | -------- | ---- |
| Content of `/trail/2` | 711 ms   | 9 ms |
| Whole fragment, JSON  | 622 ms   | 7 ms |

In Chrome, with every fragment request held for 150 ms to stand for a network,
three runs each, click to the page complete:

| Page             | Rendered      | Kept          |
| ---------------- | ------------- | ------------- |
| `/page/2`        | 200 to 220 ms | 190 to 201 ms |
| `/trail/2`       | 448 to 461 ms | 190 to 201 ms |
| `/trail/reports` | 781 to 795 ms | 190 to 201 ms |

A kept page costs the round trip and nothing else, whatever its data takes. The
browser made no API request for it.

### 17.3 What broke on the way

- **A render that outlives its request hangs on workerd.** The first version
  let every request for a URL follow one render, whoever started it. On Node
  that works. On workerd, when the browser gives up the request that started
  the render, the runtime ends that request's work, and the render with it: the
  requests that followed it never got another byte, and the runtime answered
  them after 30 seconds with "the Workers runtime canceled this request because
  it detected that your Worker's code had hung". Ten e2e tests timed out that
  way. Now a render belongs to its first request, and is stopped with it,
  unless the handler was given the Worker's context: with `waitUntil` the
  runtime lets the render finish. Every wait on another request's render is
  bounded by the render's timeout plus a second, and a render that does not
  answer in that time is forgotten.
- **Chrome asks for a fresh answer on a page Playwright routes.** A page with
  any `page.route()` has its HTTP cache off, and Chrome then sends
  `Cache-Control: no-cache` and `Pragma: no-cache` with every request. They are
  not in `request.allHeaders()`. A test of a kept answer in the browser has to
  send the request itself: `route.fulfill({ response: await route.fetch() })`.
- **A kept answer arrives at once**, so the tests that read a fragment's parts
  over time failed as soon as a test before them had asked for the same URL.
  The fixture sends `Cache-Control: no-cache`; the tests of kept answers undo
  that.

### 17.4 Limits

- The store is the memory of one process. On Cloudflare that is one isolate,
  kept for as long as the runtime keeps it. The research for a shared store is
  in section 17.5.
- A page load is rendered every time. Only a navigation inside the app is
  answered from the store.
- The key is the URL as asked: another query string is another page.
- Nothing is dropped when data changes. `clear()` on the store, a new build
  (`FRAGMENT_BUILD`), or the route's `maxAge`.
- A render still makes the whole routed component, skeleton included. That is
  step 2 of the plan in `docs/route-pieces/README.md`.

### 17.5 A shared store on Cloudflare: read, not run

From Cloudflare's docs, on 2026-12-28. Nothing here was run against Cloudflare.

- **Workers Cache** can be the store without code: `cache: { enabled: true }`
  on the Worker. It keeps a response by its `Cache-Control`, honours the
  response's `Vary` for any header, joins requests to a response that is still
  streaming, and works on `*.workers.dev`. Its key is the entrypoint, the path
  and query, the Worker's version and `ctx.props`: not the host and not the
  method. A hit costs no CPU and is billed as a request, and with it on,
  requests for static assets are billed too.
- It keeps a response without `Cache-Control` as well: a 200 or 204 for two
  hours, a 404 for three minutes. That is why every answer of the handler now
  says `no-store` unless it is a kept one.
- A hit does not run the Worker, so the movie browser's crawler check would not
  run for it.
- The Cache API is per data centre and joins nothing. KV on the Free plan
  takes 1,000 writes a day.

What to try on a deployed Worker before it is turned on: that a kept answer's
`Vary` separates the three kinds of one URL; that a render's `no-store` is
obeyed; that two requests at once cost one render; what a hit shows in the
Worker's analytics; that a skeleton with `skeletonMaxAge` is kept per build;
and that static assets stay as fast.

### 17.6 Checks

`apps/demos/platform-router-e2e/src/kept.spec.ts`, seven tests: a page rendered
once and sent again with its age; the three kinds kept apart; a request during
a render answered by it; `no-cache`; a route without `routeCache()` rendered
every time; a click on a kept page, which makes no API request in the browser
and is reported as kept; and a page fetched ahead that came from the store.

## 18. Where a content render's time goes

Added on 2026-12-28. The plan was a content render that does not make the
skeleton again, since the browser already has it. Measured first, and the
measurement says there is nothing to gain there.

### 18.1 How it was measured

A Worker's clock does not move between two waits for I/O, on workerd locally
as on Cloudflare: `performance.now()` around a stage reads 0 or 1 ms. So the
demo's Worker bundle was run in Node, which it can be:
`apps/demos/platform-router/.cloudflare/output/v1/workers/default/bundle/index.js`
after `nx build demo-platform-router`, imported and called as
`worker.fetch(request, {}, { waitUntil() {} })`. (`dist/ssr` beside it is from
an older build setup and is not what is deployed.) Requests carried
`Cache-Control: no-cache`, and for the profile a different query string each,
so every one was rendered. `/trail/2` makes two API requests, answered after
250 and 600 ms.

Two readings, Node 26 on an Apple M-series laptop, production build:

- Each stage's `process.cpuUsage()`, one request at a time, the median of 20
  after 4 to warm up. This counts every thread, the compiler's and the garbage
  collector's too.
- A CPU profile (`node --cpu-prof`, a sample every 0.2 ms) of 400 content
  renders, 40 at a time. This counts the JavaScript thread only, and hot code.

### 18.2 What it found

One request at a time, CPU in ms:

| Stage                                               | Skeleton | Content |
| --------------------------------------------------- | -------- | ------- |
| The application and the navigation                  | 3.4      | 2.0     |
| The component made and rendered, requests held      | 1.2      | 0.8     |
| Annotated, written out, fingerprinted               | 0.4      | 0.24    |
| Requests released; rendered again after each answer | none     | 7.8     |
| The parts cut out after each answer                 | none     | 5.2     |
| While waiting for the API                           | none     | 2.3     |
| In all                                              | 5.4      | 20.3    |

**The skeleton's own work in a content render is 0.24 ms of 20.3, about 1%.**
The rest of what a content render does before it lets its requests go, 2.8 ms,
is the application, the navigation and the component itself, and the content
cannot be rendered without them. A content render that skipped the skeleton
would save the 0.24 ms. It was not built.

The profile, per content render, three runs:

| Where                                         | ms           | Share |
| --------------------------------------------- | ------------ | ----- |
| All of it                                     | 2.0 to 2.6   |       |
| Up to the first part                          | 0.66 to 0.82 | 32%   |
| Change detection after the answers            | 0.32 to 0.46 | 18%   |
| `ChunkRenderer.flush()`, once per answer      | 0.61 to 0.85 | 33%   |
| in it, each block cut out (`extract`)         | 0.46 to 0.65 |       |
| in that, compared with what was sent (`sign`) | 0.19 to 0.29 |       |
| in it, Angular's annotation pass              | 0.11 to 0.14 |       |

A third of a content render is the flush, and four fifths of the flush is not
Angular's pass over the page but what comes after: every block the browser has
is copied out of the document, renumbered and written out, and then copied and
written out a second time to tell whether it changed. Most of it is the server
DOM: clones, walks and `innerHTML`.

### 18.3 What was changed

`sign()` took a second copy of the block's copy before it rewrote it. Nothing
reads the first copy after its markup has been taken, so it is rewritten in
place. `sign` went from 0.19 to 0.29 ms down to 0.10, the flush to 0.59 to
0.63, and a content render to 2.06 to 2.18 ms: about 5% less. It is in
`packages/core`, so a streamed page load gets it too.

### 18.4 What was not

- **A block that did not change is still cut out to find that out.** A first
  comparison on the live nodes would skip the copy for most of them. It has to
  hold when a pass renumbers the views around a block, which is where a wrong
  answer would send a block the browser has already hydrated. Worth about 7%
  of a content render by the numbers above. Not done.
- **One flush per answer.** A page with ten requests is annotated ten times.
  Answers that arrive in the same task are already one flush.
- The numbers are a laptop's. On the movie browser's Worker a content render
  was 37 to 239 ms of CPU, 94 at the median, on bigger pages. The shares were
  not measured there, for the reason in 18.1.

A page that is kept (section 17) costs none of this after its first visitor,
and that is where the larger saving is.

## 19. A page load from a kept shell

Added on 2026-12-28. Section 17 keeps a route's page, and only a navigation in
the app was answered from it: a page load still rendered the root component,
everything around the outlet and the page, each time. This is step 2 of what
was left in [`docs/route-pieces/README.md`](../route-pieces/README.md): the
document as a kept shell with the page's fragment switched in.

### 19.1 What was built

- **A hook in the core's handler** (`packages/core/src/server/handler.ts`):
  `assemble(request, render, context)`. It is handed the render the handler
  would have run, and answers. `render()` takes a URL of its own, platform
  providers, `settle` (wait for the app's requests before the first part) and
  `onCommit`, which gets the pieces of the document's first part: the markup
  up to the scripts, the event contract, the runtime's first state, the entry
  scripts and the tail. Every adapter on `createStreamingHandler()` passes it
  through. The Cloudflare adapter's `fetch` takes the Worker's `ctx`.
- **The shell** is a settled render of the app with the platform provider
  `PLATFORM_SHELL`. `platformRoutes()` puts a `**` route in front of the app's
  whose `canMatch` reads it and whose component is `<platform-router-slot>`,
  empty. No route of the app is entered, so no guard, resolver or resource of
  a page runs, and nothing of a page is in the shell. `route-match.ts` skips
  that route, since it asks no guards.
- **The assembler** (`server/page-assembler.ts`) cuts the shell's text at the
  slot element and at the transfer state's script, and finds the slot's entry
  in the shell's serialized views by the slot component's id: a component in a
  view container is written as `{"i": "<component id>", "r": 1}`, and found by
  that id in the browser. A page load is then text:
  the shell's head with the page's title and tags, the shell up to the slot,
  the page's markup with every `ngh` position raised by the shell's count of
  views, the rest of the shell, one transfer state (the shell's views with the
  slot's entry renamed to the page's component, then the page's views, and
  both sets of `@defer` records), the runtime's first state, and the page's
  later parts as the frames a streamed page has.
- **The page is the fragment handler's own answer** to `/_fragment/<url>` in
  parts, asked for inside the process. The store, the renders that requests
  join and `no-cache` are the ones of section 17, so a click, a link in view
  and a page load share one kept answer. A fragment now says which component
  it is of (`component`), what its render put in the head (`head`) and which
  events it listens for in the capture phase (`capture`).
- **Shell-first numbering.** The shell's views keep their positions and the
  page's follow, so the shell's text is final before the page is known and
  can be sent ahead of it. The other order would have kept a fragment's
  positions as they are, and made the shell's depend on the page.
- **`@defer` blocks of the shell.** A fragment counts its blocks from `d0`, and
  so does the shell. A page's block ids are raised past the shell's highest:
  in its markup's `ngh=dN` comments and `ngb` attributes, in its views'
  `di`, in the `@defer` records and their parents, and in every later part.
  The movie browser's shell has such a block.
- **When the shell goes first.** A document for a URL that had a page before
  races the fragment's answer against a timer of 0 ms. A kept answer is there,
  and all of it goes as one piece. Otherwise the whole shell goes out, with a
  `<template data-ngs-page="at">` where the slot was, and the page follows in
  a `<template data-ngs-page="in">` with a script that puts it in place and
  removes all three. It runs before the entry scripts, so Angular hydrates the
  document a page load in one piece would have been. The first document for a
  URL waits for its page: whether the URL has one is not known before.
- **`Server-Timing`** says what a response was made of: `shell` and `page`,
  each `rendered` or `kept; age=N`, or `after-shell` for a page that was not
  there when the headers went. The demo's log reads it off the navigation
  entry.

### 19.2 What it measured

The demo, `curl` against `vp preview`, first byte and last, medians of five:

| Page load                                | Rendered whole | Assembled  |
| ---------------------------------------- | -------------- | ---------- |
| `/today`, a navigation that waits 400 ms | 425 / 430 ms   | 5 / 420 ms |
| `/trail/2`, kept                         | 9 / 620 ms     | 4 / 5 ms   |
| `/trail/2`, rendered                     | 9 / 620 ms     | 9 / 620 ms |
| `/how`                                   | 9 / 11 ms      | 6 / 8 ms   |

The shell's render took 22 to 27 ms. The movie browser on its dev server:
`/list/category/popular` 237 ms the first time and 10 ms from what was kept.

### 19.3 What broke on the way

- **The shell kept one page's mark in the menu.** It was first rendered at the
  URL of the request that needed it, and `routerLinkActive` set
  `aria-current="page"` on that page's link. In the browser the directive
  starts as not active and only writes when that changes, so on every other
  page the wrong link stayed marked. A test that compared two documents for
  one URL found it, when two shells differed in that attribute. The shell is
  now rendered at `/_shell`, where no link is active, and the browser marks
  the right one. A shell that is named with `vary` is still rendered at the
  first URL that asks, which is the point of naming it.
- **The shell went first only down to the outlet.** The first version sent
  the document's text in order, so what is below the page in the document, the
  demo's log and footer, waited for the page. The page now goes behind the
  whole shell and is moved.
- **A `**` route with `canMatch` matched every URL in `matchRoutes()`**, which
  asks no guards, so the browser took every URL for the shell's. It is skipped
  by its component.
- **`providePlatformRouter()` is optional**, so it could not carry what a
  shell render needs. `platformRoutes()` does.
- **A page's preload link was lost.** Angular writes a `<link rel="preload">`
  for an image marked as the priority into the head of the fragment's own
  document. It is now one of the tags a fragment brings.
- **The fragment was asked for without the visitor's headers.** No render gets
  the request today, so nothing depended on it; the page load's headers are
  passed on now, without the ones that ask for a part or a condition.

### 19.4 Limits

- The shell is the same for every visitor, and for every URL unless `vary`
  names more than one. What it shows by the URL is set after hydration.
- The shell goes first only for a URL in the last 1000 that had a page, and a
  changed `<meta>` is then one page load late. A changed title is set by a
  script.
- Shells are in one process's memory and not in the fragment store.
- A redirect, a URL without a fragment, a request that is not a `GET` and an
  app without hydration are rendered whole.
- Inline scripts have no nonce.
- Only run on workerd: both demos. The Node, Fastify, Lambda and Nitro
  adapters pass `assemble` through and were not run with it.

### 19.5 Checks

- `apps/demos/platform-router-e2e/src/shell.spec.ts`, 12 tests: the kept
  shell, a kept page with the same document twice, a fragment's answer reused
  by a page load, `no-cache`, a redirect, the title per page, the menu's mark,
  the shell ahead of `/today` read as it arrives, the page moved into a shell
  that is on screen, and hydration after it. The whole suite, 43 tests, three
  runs.
- Dev servers of both demos in headless Chrome, twice per page, in one piece
  and with the shell first: every element hydrated, none mismatched, no
  dehydrated view removed, the console empty apart from a preconnect hint the
  movie browser had before. The movie browser's pages have a shell block `d0`
  and a page block `d1` in one document.

## 20. A fragment for one route level

Added on 2026-12-28. Until here a fragment was what the root outlet shows, and
a click that changed only a page inside a page got none: the router kept the
outer component, and the browser rendered the inner one. This is step 3 of
what was left in [`docs/route-pieces/README.md`](../route-pieces/README.md):
an outlet below the root that takes a fragment, and a key, a lifetime and a
skeleton per level.

### 20.1 The choice

A level is one outlet of the primary chain, counted in routed components: 0
is the root outlet, 1 the outlet in the page it shows. Routes without a
component are no level. Two ways to render level 1 on the server were weighed:

- **A. The level's component alone.** The router runs for the whole URL, and
  the component is created from the route and the injector the router has for
  that level. Nothing above it is constructed.
- **B. The pages above it constructed, and the level's markup cut out.** An
  inner page could then inject the page around it. It costs the outer
  component's render each time, the outer page's requests run again, and its
  views take part in the numbering of the level's hydration data, which the
  browser's outer component, hydrated long ago, does not expect.

A was built. It is what the root outlet's fragment already is, one level up:
the root component does not exist there either. Its limit is the same too: a
level cannot inject what is around it.

### 20.2 What was built

- **The request** says the level in `x-fragment-level`, which is in `Vary`. A
  value that is no whole number from 0 to 16 is answered with `400`, a URL
  that does not lead that deep with `404`. The answer has `level`, and no
  `component` or `head`: those are for a document.
- **The server** (`render-fragment.ts`) walks `ChildrenOutletContexts` down
  `level` steps. The router fills those contexts for every level of the URL
  whether or not an outlet exists, with the route and its environment
  injector, so a route's `providers` reach the level. A component that cannot
  be created is reported with the level and the URL, with the original error
  as its cause, and the handler answers `500`.
- **The store's key** has the level. `lifetimeOf()` skips the components above
  the level, so an inner page is kept by its own `routeCache()`.
- **The browser** has a registry of outlets (`client/fragment-outlets.ts`):
  each `<platform-router-outlet />` adds its `ChildrenOutletContexts`. The
  router's resolver finds the first level whose component changes, asks for a
  fragment only if that level's outlet is registered, and stages it for those
  contexts alone, so the root outlet does not take an inner page's fragment.
  A `<router-outlet />` at that level is reported as `route reused`, as it
  was.
- **A route that gave no fragment for a level is not asked again for a
  minute.** An inner page that injects its parent would otherwise cost a
  failed render on every click.
- **Fetching ahead** goes by level: a link's page is fetched for the level its
  click would change from where the visitor is, pages are held by URL and
  level, and after each navigation the links in view are looked at again.
- **Skeletons.** `routeSkeleton()` now speaks for its route's component and
  what is inside it, and not for a component above it. Before, the nearest
  route to the page decided for the whole page, which let an inner route's
  word stand for a layout that shows the URL. A skeleton exists when a route
  says it that is the outermost component of what is rendered, or above it,
  and `vary` is the sum of what the routes from there down name. A level's
  skeleton is named `#1/region/:slug`.

### 20.3 What it measured

The demo's region page, `vp preview`, Chrome, nothing fetched ahead:

| Click                             | Level | Answer     | Shown after | Server CPU, Node |
| --------------------------------- | ----- | ---------- | ----------- | ---------------- |
| `/today` to a region's huts       | 0     | 4851 bytes | 370–380 ms  | 14.3 ms          |
| The region's trails to its huts   | 1     | 1858 bytes | 376–383 ms  | 9.7 ms           |
| Back to the trails, kept          | 1     | 1506 bytes | 7 ms        | none             |
| Back to the trails, not kept      | 1     | 1506 bytes | 320 ms      | 10.3 ms          |
| The trails from outside, not kept | 0     | 4469 bytes | 330 ms      | 15.8 ms          |

The API's delay (350 and 300 ms) is most of every render, so a level is no
faster to arrive. It is a third of the bytes and about a third less CPU, the
outer component is not created again, and it can be kept where the page
around it cannot.

### 20.4 What broke on the way

- **The example app's tabs inject their page** (`inject(TrailPage)`), which a
  level render cannot give. The example keeps `<router-outlet />`, and the
  guide quotes the demo's region page.
- **A child route read its parent's `:slug` as undefined** in its resources:
  `paramsInheritanceStrategy: 'always'` is needed for that.
- **A skeleton at level 0 for the region's page** would have shown one
  region's name for another, by the old rule. Found while writing the guide's
  section on skeletons, and the reason for the rule above.
- **A click on a tab scrolled the window to the top**, reported after the
  merge. The demo has `scrollPositionRestoration: 'enabled'`, and Angular's
  router then scrolls after every navigation, also one that keeps the page.
  The two links say `scroll="manual"` now (issue 222). Nothing in the package
  scrolls.
- **The window still moved on a tab click**, reported after issue 222. Two
  causes, neither in the package. The huts page is up to 252 px taller than the
  trails page, so a click from huts to trails made the document shorter and the
  browser moved the window up: from 316 to 64 at 1440x900, to 0 at 1728x1000,
  where the trails page fits the window. And the links to the other regions
  still scrolled to the top. The place of the inner page now has the height of
  the taller one (26rem, 37rem up to 600 px wide), the links to the other
  regions say `scroll="manual"` and sit above the inner page. Measured with
  real mouse clicks at 1728x1000, 1440x900, 1280x720 and 390x780: `scrollY`
  is the same before and after each of the six clicks. A click to another
  region may still change `scrollY` by a line, where the region's own text
  wraps differently (the CI machine's font did that, 754 to 726): the links
  stay where they are in the window, and that is what the test asks.
- **A loader that drops arguments** (the demo's switch) got the root outlet's
  fragment for a level. The browser now takes only an answer of the level it
  asked for.

### 20.5 Limits

- An inner page cannot inject the component around it, or what that component
  provides.
- The routes above a level run on the server for each of its renders: guards,
  resolvers, resources. A blocking resource above holds the level up.
- A page load takes the root outlet's fragment. It is not put together by
  level.
- Named outlets are not levels.

### 20.6 Checks

- `apps/demos/platform-router-e2e/src/levels.spec.ts`, 18 tests: the level's
  component alone, `404` and `400`, a level kept by itself, the skeleton of a
  level and none for the page around it, the page around staying with what it
  holds, an inner page in parts, kept and fetched ahead, an answer for another
  level, a page load, back and forward, and a page's own `<router-outlet />`.
  The scroll position on a tab click was added with issue 222. The whole
  suite, 61 tests.
- The demo's dev server in headless Chrome, twice: every click on the region
  pages with no element mismatched, the inner page hydrated, no dehydrated
  view removed, the console empty. The older pages and the movie browser the
  same.
- A service in the `providers` of the region's route reaches an inner page
  that is rendered alone, and `inject(RegionPage)` in it gives the `500`, the
  log line and a browser render, with no second request. Both tried and taken
  out again.

## 21. Route levels in the movie browser

Asked for on 2026-12-28: the movie browser had every piece of the platform
router but levels, since its routes were flat.

### 21.1 What was built

- `detail/movie/:identifier` has three routes under it: the cast (`''`), the
  reviews (`reviews`, new: TMDB's `/movie/:id/reviews`, six of them, 600
  characters each, the rest on TMDB) and "More like this" (`similar`). The
  movie's page keeps the hero and the synopsis and has a
  `<platform-router-outlet />` under three links.
- The movie's route loads the movie alone. Cast, reviews and recommendations
  are resources of their own routes, each with `routeSkeleton()` and
  `routeCache()`.
- `paramsInheritanceStrategy: 'always'`, for the movie's id in the routes below.
- The links say `speculate="hover"` and `scroll="manual"`. A film in "More like
  this" says `hover` too: it leads to another movie's cast at level 1.
- The place of the inner page is at least a window tall (less the toolbar), in
  one grid column of `minmax(0, 1fr)`.

### 21.2 What it measured

One movie (389), a local build, uncompressed: the movie's page as it was
89,221 bytes (the live Worker, before); now 44,382 with the cast, 25,338 for the
reviews at level 1, 50,406 for "More like this" at level 1, 28,803 for the cast
at level 1. A level's answer is about 15.6 kB smaller than the same URL at
level 0: the hero's markup and styles.

A level's `state` has the movie's own TMDB answer in it (3,396 bytes), because
the movie's route ran on the server. From "More like this" to another movie the
browser made no TMDB request: the kept movie page read the next movie from the
answer for the cast. On a click between two pages of one movie those bytes are
sent for nothing.

### 21.3 What broke on the way

- **The page grew to 2081 px wide at 1440.** The cast is a row that scrolls
  sideways, and outside the old `section` with its `max-width` its twenty faces
  set the least width of the shell's grid column. The place of the inner page
  is a grid with one `minmax(0, 1fr)` column now.
- **The movie route's skeleton stopped fitting**, found by a click from a list
  with the console open: "the skeleton of /detail/movie/:identifier does not
  fit /detail/movie/1170608". The three links stood outside the movie's
  `@defer` block, and their addresses have the movie's id in them, so the
  markup outside the blocks was no longer the same for every movie. The links
  are in the block now, and its placeholder has their names without addresses.
  A walk that starts on the movie's page does not see this: it takes a click
  from another page.
- **The title lost the movie on a click between inner pages.** The app's
  `TitleStrategy` sets the bare site name for a route without a `title`, on
  every navigation, and the movie's page had set its title once, from an
  effect on its data. The effect reads the URL after each `NavigationEnd` now,
  and names the inner page: "12 Angry Men · Reviews".
- **A link pointed at and clicked within the same moment is asked for three
  times**: its skeleton and its content when the pointer arrives, and the whole
  again with the click, since the fetch that had started is not waited for.
  Seen here, true of every `hover` link; not changed.

### 21.4 Checks

- Headless Chrome against `vp preview`, real mouse clicks, 1440x900: each of
  the three links asks for its page at level 1 (skeleton and content when
  pointed at first, then nothing with the click), the movie page's element is
  the same after every click, the title names the inner page, back and forward
  show kept pages without a request, a cast member leads to a level 0 page.
  A click from a list to a movie, with and without fetching ahead: the
  skeleton fits, the console is empty.
- The dev server, twice per page and click: no element mismatched, every inner
  page hydrated, no dehydrated view removed, the console empty.
- The movie browser has no test suite of its own: it needs TMDB.

## 22. No layout shift during navigations in the movie browser

Asked for on 2026-12-28, with section 21: "make sure there is no cls during
navigations".

### 22.1 What was there

Measured in headless Chrome against `vp preview`, with real mouse clicks, on a
walk of fourteen navigations: a list, a movie, the three pages inside it, a
person, Back, a genre's list, another list from the menu, a movie from a
scrolled list, another movie from "More like this", and Back three times.

- **No page started at its top.** The app had no scroll setting, so a movie
  opened from a list scrolled to 1,400 px was shown from 1,400 px, and Back
  kept whatever the page before had.
- **The buttons in a movie's hero moved 7 to 8 px sideways** on every load:
  `fast-svg` draws an icon once the browser has its file, and the button grew
  with it.
- **What is under a movie's hero moved 25 to 84 px** when a movie took the
  place of its skeleton or of another movie: a title of one line or two, a
  tagline or none, a synopsis of one line or nine, a poster file that is not
  quite 2:3. The same on a person's page, 84 px.
- Lists did not shift.
- Layout shift score: up to 0.0264 for one navigation, on Back and when content
  arrived late. Shifts within 500 ms of a click are not counted by Chrome, and
  most of these were, so the score said less than the screen did.

### 22.2 What was done

- `withInMemoryScrolling({ scrollPositionRestoration: 'enabled' })`. The links
  to the pages inside a movie's page had `scroll="manual"` already (section 21).
- **One height for each part of the top of a detail page**, said once in
  `ui/pattern/detail-hero/_detail-measures.scss` and used by the pages and by
  their skeleton: the title is cut at two lines, the tagline at two, the line of
  facts at two (three for a person); genres and buttons are one row each that
  scrolls sideways and is there for every movie, also one with no genre or no
  trailer; the poster is 2:3 whatever its file is; the hero is as tall with a
  backdrop as without; synopsis and biography show five lines (seven on a
  phone) with the rest behind "Read more" (`ui-clamped-text`, which replaces
  the person page's own toggle).
- An icon's place in a button has a fixed size.
- **Back to a list that had grown.** `pagedList()` remembers the pages after
  the first of the last eight lists, by the request of their first page, and a
  list that is opened again starts with them. The router scrolls before those
  rows are rendered, so `provideScrollBackWhenLongEnough()` scrolls once more
  when the document is long enough, and gives up after three seconds, when
  somebody scrolls, or at the next navigation.

### 22.3 What it measures now

The same walk, at 1440x900, 1728x1000 and 390x780, with pages fetched ahead,
with nothing fetched ahead, and with every fragment 700 ms late: no layout
shift entry at all, counted or not, and an empty console. What is under the
hero is at one height in every frame of every run: 1,005 px for a movie and
906 px for a person at 1440, 903 and 707 on the phone, 1,079 and 975 at 1728.

27 movies and 14 people loaded one by one, among them titles of two lines,
movies with no tagline, no backdrop, no genre, no trailer and a one-line
synopsis: the same height for all, at 390, 820, 1440 and 1728 px.

Back to a list left at 600, 1,100 and 2,000 px (the last is in its third page
of results) returns to that position at the three sizes, with and without
fetching ahead.

### 22.4 What broke on the way

- **The skeleton was 11 px shorter than the page** after everything had one
  height. Its last line reserved the "Read more" row as a bottom margin, which
  ran into the margin of the section around it. Padding does not.
- **`PerformanceObserver` saw nothing of that.** It reports nodes that were
  there before and after. A skeleton that is replaced is not one, and the part
  under it had moved within 500 ms of the click. What found it was a sampler
  that reads, every frame, where the part under the hero is.
- **A walk with nothing fetched ahead shows no skeleton.** With Save-Data the
  click asks for the whole page. To see the skeleton take the content's place,
  fetch ahead and hold the content back.
- **`body` is as high as the window in this app**, so a `ResizeObserver` on it
  never fires when the page grows. The second scroll looks at the document's
  length once a frame instead.
- **Two stylesheets went over the 4 kB budget.** The skeleton's had the bone
  mixin in nine rules, now in one. The movie page's has the styles of the pages
  inside it in a file of their own.
- **A `vp preview` that was not stopped keeps serving.** `pkill -f` did not
  match it, the new one refused to start, and the old one answered 500 for the
  new build's script: the page looked right and nothing in it ran. Stop it by
  its port (`lsof -tiTCP:4761 -sTCP:LISTEN | xargs kill`).

### 22.5 Checks

- The walk and the two loads above, in headless Chrome against `vp preview`.
- The dev server, twice: a movie, the pages inside it, another movie, a person
  and Back, and Back to a list with three pages of results: no element
  mismatched, no dehydrated view removed, the console empty. A list that comes
  back longer than the server rendered it has its first 19 cards hydrated and
  the rest created.
- Not run: a browser other than Chrome, and a real phone.

### 22.6 Broken once since, and why

The same day the skeletons got one band of light over all their bones in
place of a moving background in each (commit 25673dc). The band is an
element over the skeleton, clipped with `overflow: hidden` on the skeleton.
`hidden` makes an element a formatting context of its own, so the margins
inside it stopped collapsing with the margins around it: the list's skeleton
put its grid 18 px lower than the list does (the grid's top margin, which runs
into the billboard's bottom margin in the page), and the person's skeleton put
the filmography 11 px lower. No `layout-shift` entry, since the skeleton is
replaced; the frame sampler of 22.3 showed `727>709` and `917>906`.

`overflow: clip` clips the same and leaves the margins alone. With it the
walk has one position for each page type again, in six modes: 709, 1005 and
906 at 1440x900, 454, 903 and 707 at 390x780, 764, 1079 and 975 at 1728x1000.

## 23. Fetching ahead where nothing can hover

Asked on 2026-12-28: the movie browser's menu should fetch its pages when it
is opened, and on a phone everything should be fetched when it is in view.

### 23.1 What was there

A walk through the live movie browser at 390x780 with touch events, and at
1440x900 with a mouse that rests on a link for 150 ms before the click:

| Link                                            | Says      | Mouse                    | Touch                                                            |
| ----------------------------------------------- | --------- | ------------------------ | ---------------------------------------------------------------- |
| A poster on a list, a cast member, a genre chip | `visible` | here before the click    | here before the click                                            |
| The menu, from a movie's page                   | `hover`   | asked for at the hover   | asked for at the touch, 90 ms before the click                   |
| A movie's tabs, a "More like this" poster       | `hover`   | asked for at the hover   | asked for at the touch, given up, asked for again with the click |
| The menu, from a list                           | `hover`   | never: the route is kept | never: the route is kept                                         |

Opening the menu on a phone asked for nothing. A page that was fetched ahead
was still used 45 s and 120 s later: the server keeps a movie for 30 minutes
and says so, and the browser keeps it as long.

The request that was given up is `pointerenter` and `pointerleave`: a finger
fires the first when it comes down and the second when it is lifted, before
the click. A scroll that starts on a link did the same.

### 23.2 What was done

- Where the media query `(hover: none), (pointer: coarse)` matches, what is
  due at `hover` is due when the link is seen. `speculateWithoutHover: 'never'`
  in `providePlatformRouter()` leaves it at the click.
- `pointerenter` from a touch is not a hover any more.
- The movie browser keeps 40 pages (`speculateKept`), not 20: a phone's open
  menu shows about thirteen links over the posters of the list behind it.
  (Still far too few: section 25.)

The closed menu is moved off the screen (`translateX(-100%)`) and its content
is skipped (`content-visibility: auto`), so its links are out of view until it
opens, and nothing else was needed for "when the menu opens".

### 23.3 What it measures now

The same walk against `vp preview`, 390x780 with touch: opening the menu on a
movie's page asks for the list's skeleton and, three at a time, the lists
behind the links in view; a tap on one asks for nothing more. The tabs and the
"More like this" posters are here before the tap. No request is given up.

The last row of the table is section 24.

## 24. A page for each URL of a route

The last row of the table in section 23: from a list, the movie browser's menu
fetched nothing ahead on any device, and a click on it never reached the
server. Every list is one route, `list/:type/:identifier`, and Angular's
router keeps a route's component when only its parameters change. The home
page is a list, so that was every menu click from the home page.

### 24.1 What was done

- `pagePerUrl()` for a route's `data` (`shared/page-per-url.ts`): the router
  does not keep the component when the route's own part of the URL changes.
  The query alone, a page inside the route's page, and a link to the page that
  is up keep it as before.
- `providePlatformRouter()` provides `PlatformRouteReuseStrategy`, which is
  `BaseRouteReuseStrategy` with that one exception. `keepsPage()` is the rule,
  for a strategy of the app's own. The navigation already asked the router's
  reuse strategy which level changes, so nothing changed there.
- `Speculation.changedLevel()` goes by the same rule. `matchRoutes()` now also
  says which segments each route took, to compare them with the page that is
  up.
- A route that says it and is kept all the same, because the strategy is not
  provided, is named in a warning, once.
- The movie browser's list route says it. The demo has the trail's page a
  second time under `/walk/:id`, which says it, for the tests.

### 24.2 What it measures

The movie browser's production build, headless Chrome, 390x780 with touch
events, the menu opened 2.5 s before the tap:

| From a list, by the menu | Before                                                                              | After                                                |
| ------------------------ | ----------------------------------------------------------------------------------- | ---------------------------------------------------- |
| When the menu opens      | Nothing asked                                                                       | Two skeletons and the lists in view, three at a time |
| The tap                  | The browser asks TMDB twice                                                         | Nothing asked                                        |
| The list is on screen    | 163 and 583 ms after the click, behind a skeleton (183 and 265 ms on the live site) | 16 ms after the click                                |

With a mouse at 1440x900, resting 150 ms on the link: the list is asked for at
the hover and on screen 10 to 13 ms after the click.

### 24.3 Checks

- The demo's suite, 64 tests: the next trail under `/walk` is fetched ahead,
  shown without a request and in a new component; a change of the query alone
  keeps the component; under `/trail` the router keeps the page as before.
- The movie browser on the dev server, twice: three clicks from list to list
  and Back twice, each a new component with its 245 elements hydrated, none
  mismatched, no dehydrated view removed.
- The walk of section 22 in five modes: no layout shift entry.
- Not run: a real phone, and a browser other than Chrome.

### 24.4 Seen on the way, not from this

The frame sampler of section 22 showed the list's skeleton 18 px and the
person's 11 px taller than their pages. The live site showed the same before
this change. Section 22.6 has the cause and the fix.

## 25. Pages that are fetched once in a visit

Reported from the movie browser on 2026-12-28: clicking around, every page is
asked for again, so having it fetched ahead made no difference.

### 25.1 What was there

A browse of 100 s in headless Chrome, 1440x900, with a real mouse: sixteen
movies opened from two lists and left with Back, four list changes.

- 352 requests for fragments, 222 of them for something the browser had
  already been sent in that visit. The same movie was asked for up to six
  times.
- Two clicks on the same thing a second apart asked once. What was asked again
  had arrived, and was neither given up nor out of time: it had been pushed
  out.
- The browser kept 40 pages (20 by default), counted with the ones the links
  in view hold. A list shows about twenty posters, and a movie's page about
  twenty people and twenty more posters. So each page pushed out what the page
  before it had fetched, and Back asked for the list's twenty movies again.
- A page fetched with a click and nothing else, such as Back to the page the
  visit began on, was not kept at all: five such Backs asked five times.
- On the live Worker 11 to 72 of the repeats were rendered again: an answer that is
  being rendered is `no-store`, and each instance of the Worker keeps its own.

### 25.2 What was done

- `speculateKept` is 100 by default, and 300 in the movie browser.
- Room is made by taking the page that was wanted longest ago, by a link or a
  navigation, not the one that was fetched first.
- With nothing there for a click, `Speculation.take()` fetches the whole
  fragment itself and keeps it, for as long as the server keeps its own answer
  (`maxAge` of `routeCache()`, less `age`). Not for the 30 s of a page that was
  fetched ahead: a route that says nothing has its page asked for on every
  click, as before. A link that would ask for the parts of such a page takes
  the whole one.
- The report says `speculated: 'page'` for a whole fragment that was there:
  it said `'content'`, which the demo's log read as "the skeleton was here".

### 25.3 What it measures now

| The same browse                          | Before | After |
| ---------------------------------------- | ------ | ----- |
| Requests for fragments, 1440x900, mouse  | 352    | 129   |
| Of those, for something asked before     | 222    | 0     |
| The same on a phone's window, with touch | —      | 88, 0 |
| JS heap in use at the end                | 34.6   | 17.0  |

The heap is in MB after a collection; the "before" figure is the live site's.
A movie's content is about 100 kB as sent, a list's about 50 kB.

### 25.4 Checks

- Movies, dev server: a list left for a movie and come back to three times;
  the second and third time nothing is asked for and 245 elements hydrate
  each time, none mismatched; console empty.
- Movies, build: no layout shift on the walk of section 22 at 1440x900 and
  390x780; Back restores the list at 600, 1100 and 2000.
- Demo: `pnpm nx e2e demo-platform-router-e2e`, with a page a click brought
  that Back does not ask for again, and an inner page likewise.

### 25.5 Still open

- A reload starts with nothing: the pages are in memory. The browser's own
  cache has the answers the server had kept, not the ones it rendered.
- Each instance of the Worker keeps its own answers, so the same URL is
  rendered once per instance.

## Not verified / open

- A redirect on the server that the browser's router does not make, a Trusted
  Types policy, a leave animation on a page, and the browser's ten-second
  limit on a fragment fetch: section 8.7 says which of the review's fixes were
  read and not run.

- A navigation while the page's stream is open, to a page whose fragment needs
  a request the page's stream is still waiting on. The two cases run in
  section 8.1 do not overlap that way.
- Page and fragment from two different server processes, in this
  implementation. The spike showed stable template names make it work
  ([fragment-rendering.md §4.2](./fragment-rendering.md#42-results)); here both
  came from one `workerd` process each time.
- A `@defer` block whose deferred dependencies bring their own providers,
  inside a fragment. Angular treats `RouterOutlet`'s injector specially there
  (`__ngOutletInjector`), and `FragmentOutlet`'s is a plain `Injector.create`.
- A custom `RouteReuseStrategy` that detaches and re-attaches views. `detach`
  and `attach` are implemented and were never called.
- Zone.js, in the two apps: both are zoneless. The compatibility matrix runs
  its navigation with and without it.
- **A server with Zone.js that gets a fragment request before any page**
  answers it with `500` (`NG0908: In this configuration Angular requires
  Zone.js`). Seen on 2026-12-17 with the compat fixture on Angular 21.2.13:
  `@angular/ssr` loads the polyfills with the first page it serves, a
  prerendered one included, and `createPlatformRouterHandler()` does not. The
  browser renders the page itself then, so nothing breaks, and the next
  fragment is served. It predates the streamed fragments and is not fixed.
- Deployed Workers. Everything ran in local `workerd`; nothing was deployed.
  The movies Worker runs on the Free plan's 10 ms CPU limit, and a fragment
  render's CPU time there is not measured.
- Whether the duplicated TMDB requests on a movie-to-movie navigation (each
  URL twice) predate this work. They are made by the app when the router
  reuses the component, where no fragment code runs.

## Running it

```bash
pnpm dev:fragments   # the demo, apps/demos/fragments
pnpm dev             # movies, with fragment navigation
```

Open a fragment by itself: `/_fragment/trail/2` in the demo,
`/_fragment/detail/movie/<id>` in movies.

The browser checks are in [`spike/navigation/`](./spike/navigation/), on a
small DevTools-protocol driver (`cdp.mjs`). They need Chrome, and print what
each step left on the page; each file's first lines say what to start.

What CI runs is not these but the demo's Playwright tests, in
`apps/demos/platform-router-e2e` (`pnpm nx e2e demo-platform-router-e2e`): the
steps of `streamed-fragment-check.mjs`, as tests that fail by themselves. The
scripts here stay as the record of what each section measured.

| Script                         | What it drives                                                                                               | Section |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------- |
| `demo-check.mjs`               | The demo: every kind of navigation, twice. Dev, or `DEV=0` for a build.                                      | 3.3     |
| `movies-check.mjs`             | Movies: list, movie, genre, back, back, twice. Dev.                                                          | 3.1     |
| `stream-open-check.mjs`        | The demo's build: a fragment while the stream is open; a replaced navigation                                 | 8.1     |
| `movies-stream-open-check.mjs` | Movies, dev, with the shell's genre list held back by a temporary patch                                      | 8.1     |
| `deploy-skew-check.mjs`        | The demo built twice, with one tab open across the two builds                                                | 8.3     |
| `styles-check.mjs`             | Movies' build: are a fragment's elements styled as they land                                                 | 8.7     |
| `render-on-check.mjs`          | The demo: `renderOn` on links, and back. Dev or a build; `DEFAULT=browser`                                   | 9       |
| `transfer-resources-check.mjs` | The example app with its patch: route resources to the browser and the server, and loaded on the server only | 12, 15  |
| `prerender-check.mjs`          | A build of the example with its patch: fragments cut out of prerendered pages                                | 13      |
| `streamed-fragment-check.mjs`  | The demo: a fragment in parts, leaving mid-stream, the page stream open or ending meanwhile; fails by itself | 14      |
| `server-only-stream-check.mjs` | The demo with its patch: a server-only resource that is loading when a streamed part is written              | 15      |

Judge hydration in dev mode: only there does Angular validate node matches and
mark each element (`element.__ngDebugHydrationInfo__.status`). Repeat every
request at least twice per server process: Angular's server-side `hydrate when`
problem (NG0600) only shows from the second request on.

## Sources

Code in this repository, at the paths given above. Angular behaviour is from
the 22.3.0-rc.0 bundles in `node_modules` (`@angular/core`, `@angular/router`,
`@angular/platform-server`), and from what the runs above showed; the earlier
records in this folder hold the line references.
