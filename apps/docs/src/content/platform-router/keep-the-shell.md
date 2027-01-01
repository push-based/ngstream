A page load renders the whole app: the root component, the header and the menu
around the page, and the page. Most of that is the same on every page and for
every visitor. The handler can keep it, and put a page load together from two
pieces:

- **The shell** is the root component with nothing in its outlet. The server
  renders it once and keeps it.
- **The page** is the [fragment](overview.md) a click would get: rendered alone,
  or [kept](keep-pages.md) from an earlier request.
- **What is kept is sent at once.** A page load of a kept page costs no render,
  and a page that has to wait for its data no longer holds the shell back.

<!-- figure kept-shell -->

[The example app](../../../../demos/platform-router-full/src/worker.ts), measured
with `curl` against a local build, from the request to the first byte and to the
last:

| Page load                                 | Rendered whole    | With the shell kept |
| ----------------------------------------- | ----------------- | ------------------- |
| `/today`, which waits 400 ms for its data | 425 ms and 430 ms | 5 ms and 420 ms     |
| `/trail/2`, kept by its route             | 9 ms and 620 ms   | 4 ms and 5 ms       |
| `/trail/2`, the first request for it      | 9 ms and 620 ms   | 9 ms and 620 ms     |
| `/how`, a page without data               | 9 ms and 11 ms    | 6 ms and 8 ms       |

The browser gets the same document either way, and Angular hydrates it the same.

## What it needs

- **The platform router, set up.** The routes are in
  [`platformRoutes()`](../api/platform-routes.md) and the root component has
  [`<platform-router-outlet />`](../api/platform-router-outlet.md); see
  [Set it up](setup.md).
- **Pages that NgStream streams**: `createStreamingWorker()`,
  `createNodeHandler()` or another adapter on
  [`createStreamingHandler()`](../api/create-streaming-handler.md). A server
  that renders its pages with Angular's own engine has nowhere to put this.
- **[`createPlatformRouterHandler()`](../api/create-platform-router-handler.md)**
  as the fragment handler.

Nothing changes in the routes, in the components or in the browser. It has been
run on Cloudflare Workers, in the example app and in Angular Movies.

## Hand the page requests to the handler

The fragment handler has an `assemble` function. Give it to what renders your
pages:

<!-- code ../../../../demos/platform-router-full/src/worker.ts -->

A page request still goes to `pages`. It asks `assemble` first, and renders the
page itself when `assemble` has no shell or no page to give.

On Cloudflare Workers, pass `ctx` to both: a page that is to be kept is then
rendered to its end when the visitor has left. See
[Keep rendered pages](keep-pages.md#2-on-cloudflare-workers-pass-the-context).

## What is in the shell

The shell is one render of the app with a placeholder in the root outlet. It is
the root component's template and everything that template shows: the header,
the menu, a footer, and the data they load.

- **No route is entered.** The render matches a route of the platform router's
  own in front of yours, so no guard, resolver or route resource runs for it.
- **It is rendered at no page's URL**, at `/_shell`. A menu link with
  `routerLinkActive` is not marked in it, and the browser marks the right one
  when it hydrates.
- **Its data is kept with it.** A menu that is loaded from your API is loaded
  once per shell, and the response travels to every visitor with the document.
- **It is kept for five minutes**, in the memory of the process. Say another
  time with [`shell.maxAge`](#options).

With it you say one thing about your root component, and it cannot be checked
for you:

- **The shell shows nothing of who is asking.** What the server rendered for
  the first visitor is sent to the next one. A name or a basket in the header
  has to be loaded in the browser.

## What is in the page

The page is the answer the fragment handler gives a click on a link to the same
URL: the routed component, its hydration data, the responses it was rendered
from and its stylesheets. `assemble` asks the handler for it, so everything a
fragment does holds for a page load too:

- **A route with [`routeCache()`](../api/route-cache.md) is answered from what
  was kept.** A click, a link in view and a page load share one kept answer.
- **A page load during a render joins that render.**
- **A page with `@defer` blocks comes [in parts](streaming.md)**: the component
  at once, and each block when its data is in.

The server puts the two together as text. The page's markup goes where the
placeholder was, its hydration data goes behind the shell's, and its title
replaces the shell's.

## When the shell goes first

A kept page is there at once, and goes out with the shell as one piece. A page
that is being rendered can take a while before its first part, when the
navigation waits: a `resolve`, a guard that asks the server, or a route
resource that is not `nonBlocking()`. Then the shell is sent ahead of it:

- **The whole shell is sent**, with what is below the page in the document, so
  the footer is on screen too.
- **The page arrives in the same response** when its first part is rendered. A
  short inline script puts it where it goes, before the app starts.
- **Only for a URL that had a page the last time.** The first page load of a
  URL waits for its page, because a URL can turn out to have none: it
  redirects, or no route matches. After that the server knows.

In the example app, `/today` is such a page. Its route's resource holds the navigation
up for 400 ms:

<!-- code ../../../../demos/platform-router-full/src/app/trail-resources.ts -->

## The head

The shell's `<head>` is no page's. The page's own goes into it:

| From the page's render                   | In the document                                               |
| ---------------------------------------- | ------------------------------------------------------------- |
| The title                                | Replaces the shell's `<title>`                                |
| A `<meta>` with a `name` or a `property` | Replaces the shell's of the same name, or is added            |
| The canonical `<link>`                   | Replaces the shell's, or is added                             |
| A `<link rel="preload">`                 | Added: Angular writes one for an image marked as the priority |
| The components' stylesheets              | Added, unless the shell has them                              |

An image in a `@defer` block that waits for data is only known once the block is
rendered. Its preload is then sent right in front of the block. A page that the
server [has kept](keep-pages.md) is known to its end, so its document has every
preload in the head.

When the shell goes first, the head is sent before the page is rendered. The
server remembers what the URL's page put there the last time and sends that. If
the title has changed since, a script sets the new one. The preloads of the last
time are sent only for a page with [`routeCache()`](../api/route-cache.md),
which is the same for every visitor. A changed `<meta>` is
sent with the next page load.

## Options

`shell` on [`createPlatformRouterHandler()`](../api/create-platform-router-handler.md#options):

| Option      | Type                   | Default   | Description                                                          |
| ----------- | ---------------------- | --------- | -------------------------------------------------------------------- |
| `maxAge`    | `number`               | `300`     | For how many seconds a shell is kept before it is rendered again     |
| `vary`      | `(url: URL) => string` | One shell | Names the shell a URL is shown in; see [below](#a-shell-per-section) |
| `maxShells` | `number`               | `20`      | How many shells are kept. With one more, the oldest goes             |

`shell: false` switches it off: `assemble` then renders every page load whole.

```ts
const fragments = createPlatformRouterHandler({
  config,
  allowedHosts,
  shell: { maxAge: 3600 },
});
```

### A shell per section

One shell fits an app whose root component looks the same on every page. When a
part of the app has its own, say a second menu under `/admin`, name the shells:

```ts
const fragments = createPlatformRouterHandler({
  config,
  allowedHosts,
  shell: { vary: (url) => (url.pathname.startsWith('/admin') ? 'admin' : 'site') },
});
```

A named shell is rendered at the first URL that asks for it, not at `/_shell`.
So whatever the root component shows by the URL has to be the same for every
URL of one name. A `routerLinkActive` mark is not: with `vary`, keep it to links
that are active on all of a name's URLs, or on none.

## Ask for a new render

A page load with `Cache-Control: no-cache` has its shell and its page rendered,
and both take the place of what was kept. A browser sends it for a reload that
skips the cache, and with "Disable cache" on in the developer tools.

```bash
curl -H 'cache-control: no-cache' http://localhost:4200/trail/2
```

A new deployment starts with nothing kept: a shell is kept by the
[build](setup.md#4-give-the-build-an-id).

## See what happened

The response says what it was made of in a `Server-Timing` header. The same
page load three times, on a server that had just started:

```bash
curl -sD - -o /dev/null http://localhost:4200/trail/2 | grep -i server-timing
```

```text
server-timing: shell;desc="rendered";dur=23, page;desc="rendered";dur=6
server-timing: shell;desc="kept; age=2";dur=0, page;desc="kept; age=2";dur=1
server-timing: shell;desc="kept; age=7";dur=0, page;desc="kept; age=7";dur=0
```

| Entry   | `desc`        | Meaning                                                                               |
| ------- | ------------- | ------------------------------------------------------------------------------------- |
| `shell` | `rendered`    | The shell was rendered for this request, and is kept now                              |
| `shell` | `kept; age=N` | It was rendered `N` seconds ago                                                       |
| `page`  | `rendered`    | The page's first part was rendered for this request                                   |
| `page`  | `kept; age=N` | The fragment handler had the page, `N` seconds old                                    |
| `page`  | `after-shell` | The shell went out before the page was there; see [above](#when-the-shell-goes-first) |

`dur` is how long the server waited for that piece before it sent the
response's headers, in milliseconds. On Cloudflare Workers it is 0 or 1 unless
the server waited for a request: a Worker's clock stands still while it
computes.

The developer tools show the entries under the request's Timing tab, and the
page can read them. The example app's log does:

```ts
const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
const shell = entry?.serverTiming.find((timing) => timing.name === 'shell')?.description;
// 'kept; age=7'
```

A page load without the header was rendered whole.

## When a page load is rendered whole

`assemble` hands the request back, and the page is rendered as it was before, when:

- **The URL has no fragment.** No route matches, a guard refused it, or its
  route is outside `platformRoutes()`.
- **The server's router ends up at another URL**: a redirect.
- **The request is not a `GET`**, or its host is not in `allowedHosts`.
- **No shell could be cut out of the render.** The app does not hydrate, or the
  root outlet is not `<platform-router-outlet />`. The server logs it once a
  minute, after `[platform-router]`.
- **The handler has `shell: false`.**

When the shell has gone out and then no page comes, the document ends with an
empty outlet, and the browser renders the route when it hydrates.

## Good to know

- **Shells are in the memory of one process**, not in the
  [fragment store](keep-pages.md#choose-the-store). Several processes render
  one each, and a Cloudflare Worker keeps its shell for as long as the runtime
  keeps that Worker. A Worker runs as several instances, so a page load can say
  `rendered` after others said `kept`.
- **The page is the root outlet's fragment**, with the pages inside it. A page
  load is not put together from [route levels](nested-routes.md).
- **A document is `no-store`.** It is put together for each request. What is
  kept is its two pieces.
- **A page load with nothing kept is two renders**, the shell and the page,
  where it was one. In the example app the shell takes about 20 ms, once every five
  minutes.
- **The shell's render gets no request.** Like every render of
  `createPlatformRouterHandler()`, it cannot read a cookie or a header.
- **The page is moved by an inline script** when the shell went first, and a
  changed title is set by one. Both run without a nonce, as the scripts of a
  streamed page do.
- **Fragments stay as they were.** A click is answered the same with and
  without `assemble`.
- **It remembers the head of 1000 URLs**, to send the shell first. With one
  more, the oldest goes, and that URL's next page load waits for its page.

## Where to go next

- [Keep rendered pages](keep-pages.md), which is what makes a page load cost no
  render.
- [Stream a page that waits](streaming.md), for the parts a page comes in.
- [`createPlatformRouterHandler()`](../api/create-platform-router-handler.md#assemble)
  in the API.
- [Fallbacks and limits](limits.md#a-kept-shell).
