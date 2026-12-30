```bash
npm install @push-based/ngstream-platform-router@next
```

It brings [`@push-based/ngstream-core`](core.md) with it, and needs Angular 21.2.13
or later, or 22. It needs none of this project's adapters.

> [!WARNING]
> Experimental: this API may change. New here? Start with
> [What it does](../platform-router/overview.md) and
> [Setting it up](../platform-router/setup.md).

## In the browser

From `@push-based/ngstream-platform-router`:

| API                                                            | Description                                                                                                  | Where it goes                           |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------- |
| [`platformRoutes()`](../api/platform-routes.md)                | Wraps the routes, so that a navigation can be rendered by the server                                         | `provideRouter()`, in the app config    |
| [`PlatformRouterOutlet`](../api/platform-router-outlet.md)     | Marks where pages are shown                                                                                  | The root component's template           |
| [`providePlatformRouter()`](../api/provide-platform-router.md) | Configures it for the app: who renders a page by default                                                     | The app config's providers              |
| [`renderOn()`](../api/render-on.md)                            | Says who renders a route's page, or one navigation's                                                         | A route's `data`, a navigation's `info` |
| [`RenderOnLink`](../api/render-on-link.md)                     | Says who renders the page a link leads to                                                                    | On a `routerLink`                       |
| [`RenderOnRule`](../api/render-on-rule.md)                     | A function that decides who renders, for each navigation                                                     | Wherever `renderOn` takes a value       |
| [`serverUntilLoaded`](../api/server-until-loaded.md)           | A rule: the server, until the browser has the route's code                                                   | Wherever `renderOn` takes a value       |
| [`transferResources()`](../api/transfer-resources.md)          | Sends the values of a route's resources between server and browser                                           | A route's `resources`                   |
| [`RESOURCES_LOADER`](../api/resources-loader.md)               | Replaces how the values of server-only resources are fetched                                                 | The app config's providers              |
| [`routeSkeleton()`](../api/route-skeleton.md)                  | Says that a route's loading state is the same for every URL, so it can be kept                               | A route's `data`                        |
| [`routeCache()`](../api/route-cache.md)                        | Says for how long a route's rendered page holds, so the server renders it once                               | A route's `data`                        |
| [`pagePerUrl()`](../api/page-per-url.md)                       | Says that each URL of a route is a page of its own, so a click between two of them is rendered on the server | A route's `data`                        |
| [`speculate()`](../api/speculate.md)                           | Says when the links to a route have their page fetched ahead                                                 | A route's `data`                        |
| [`SpeculateLink`](../api/speculate-link.md)                    | Has the page a link leads to fetched ahead of the click                                                      | On a `routerLink`                       |
| [`SPECULATION`](../api/speculation.md)                         | Fetches a page ahead from code, and drops what is out of date                                                | `inject()`, anywhere                    |
| [`PLATFORM_ROUTER`](../api/platform-router.md)                 | Tells what became of the latest navigation                                                                   | `inject()`, anywhere                    |
| [`FRAGMENT_LOADER`](../api/fragment-loader.md)                 | Replaces how fragments are fetched                                                                           | The app config's providers              |
| [`FRAGMENT_PARTS_LOADER`](../api/fragment-parts-loader.md)     | Replaces how a fragment's two halves are fetched                                                             | The app config's providers              |
| [`fetchFragmentFromPage`](../api/fetch-fragment-from-page.md)  | A loader that takes a fragment out of the page's own HTML                                                    | The value of `FRAGMENT_LOADER`          |

## On the server

From `@push-based/ngstream-platform-router/server`:

| API                                                                         | Description                                                           | Where it goes                                       |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------- |
| [`createPlatformRouterHandler()`](../api/create-platform-router-handler.md) | Answers the browser's requests for fragments                          | The server entry, in front of what renders pages    |
| [`createFragmentStore()`](../api/create-fragment-store.md)                  | Keeps the answers for routes with `routeCache()`, in memory           | The handler's `store` option                        |
| [`.assemble`](../api/create-platform-router-handler.md#assemble)            | Answers a page load with the app's kept shell and the page's fragment | The page handler's `assemble` option                |
| [`renderFragment()`](../api/render-fragment.md)                             | Renders one fragment                                                  | A handler of your own                               |
| [`acceptsFragmentParts()`](../api/render-fragment.md#the-two-helpers)       | Says whether a request can read a fragment in parts                   | The same, as `renderFragment()`'s `stream`          |
| [`fragmentResponse()`](../api/render-fragment.md#the-two-helpers)           | Makes the response for a fragment, whole or in parts                  | The same, for what `renderFragment()` resolved with |
| [`loadRouteResources()`](../api/load-route-resources.md)                    | Loads a URL's server-only route resources                             | A handler of your own                               |

## In the build

From `@push-based/ngstream-platform-router/vite`:

| API                                                        | Description                          | Where it goes    |
| ---------------------------------------------------------- | ------------------------------------ | ---------------- |
| [`platformRouterBuild()`](../api/platform-router-build.md) | Gives both bundles the same build id | `vite.config.ts` |

## The wire format

```ts
const FRAGMENT_PREFIX = '/_fragment';
const FRAGMENT_BUILD_HEADER = 'x-fragment-build';
const FRAGMENT_ONLY_HEADER = 'x-fragment-only'; // 'resources', 'skeleton' or 'content'
const FRAGMENT_SKELETON_HEADER = 'x-fragment-skeleton';
const FRAGMENT_LEVEL_HEADER = 'x-fragment-level'; // 1 for the outlet in the root outlet's page
const FRAGMENT_BUILD: string | null;
const FRAGMENT_STREAM_TYPE = 'application/x-ndjson';

function fragmentUrl(url: string): string;

interface FragmentPayload {
  /** The URL the server's router ended up on: path and query. */
  url: string;
  /** The build of the server that rendered it. */
  build?: string;
  /** The route level it is for, when not the root outlet's. */
  level?: number;
  /** The routed component's host element and everything in it. */
  markup: string;
  /** The render's transfer state: hydration data, HTTP responses, resources' values. */
  state: Record<string, unknown>;
  /** Event types the markup listens for, for event replay. */
  events: string[];
  /** The stylesheets of the components in the markup. */
  styles?: string[];
  /** In parts only: the requests the server was still making, as `METHOD url`. */
  pending?: string[];
  /** In parts only, and not sent as a field: the parts that follow. Read once. */
  chunks?: AsyncIterable<FragmentChunk>;
  /** On a skeleton only: its name, the route's path and what it varies by. */
  skeleton?: string;
  /** On a skeleton only: a fingerprint of its markup and hydration data. */
  mark?: string;
  /** With routeCache() on its routes: for how many seconds the server may send it again. */
  maxAge?: number;
  /** Not sent as a field: how old a kept answer was, from the response's Age header. */
  age?: number;
  /** The name hydration knows the routed component by, for a page load put together on the server. Not on a half. */
  component?: string;
  /** What the render put in the document's head: its title, and its meta, canonical and preload tags. */
  head?: { title?: string; tags?: string[] };
  /** Event types the markup listens for in the capture phase. */
  capture?: string[];
}

interface FragmentContent {
  /** The URL the server's router ended up on: path and query. */
  url: string;
  /** The build of the server that rendered it. */
  build?: string;
  /** The route level it is for, when not the root outlet's. */
  level?: number;
  /** The fingerprint of the skeleton the parts were rendered after. */
  mark: string;
  /** The requests the server was making when it took the skeleton. */
  pending: string[];
  /** As on a fragment. */
  maxAge?: number;
  /** As on a fragment: not sent as a field. */
  age?: number;
  /** Not sent as a field: the parts that follow. Read once. */
  chunks?: AsyncIterable<FragmentChunk>;
}

interface FragmentChunk {
  /** The blocks that changed, their hydration data, the responses, what is pending. */
  chunk: StreamChunk;
  /** The new markup of each block in `chunk`, by the block's id. */
  markup: Record<string, string>;
  /** Stylesheets of components that are new to the page with this part. */
  styles?: string[];
  /** The `<link rel="preload">` of images with `priority` that are new with this part. */
  preloads?: string[];
}

const RESOURCES_KEY = '__ngsResources__';

interface TransferredResources {
  /** Which route: its place among the routes with transferResources(), and its path. */
  route: string;
  /** The resources' values by name, as JSON. */
  values: Record<string, unknown>;
  /** For a route with loadOn: 'server': the names of all its resources. */
  names?: string[];
  /** Of those: the ones the server could not load, or whose value has no JSON. */
  failed?: string[];
  /** Of those: the ones still loading when a page or a fragment in parts was written. */
  loading?: string[];
  /** Of those: the ones the route marked with nonBlocking(). */
  nonBlocking?: string[];
}

interface ResourcesPayload {
  /** The URL the server's router ended up on: path and query. */
  url: string;
  /** One entry for each route with loadOn: 'server' that the URL leads to. */
  resources: TransferredResources[];
}

interface FragmentRequest {
  /** What the browser holds for the routes that stay on the page and send theirs. */
  resources?: TransferredResources[];
}
```

`FragmentPayload` is what the server sends, as JSON. A fragment that is whole is
one JSON value, `application/json`. One that
[comes in parts](../platform-router/streaming.md) is `FRAGMENT_STREAM_TYPE`: a line
of JSON for each part, the `FragmentPayload` first and a `FragmentChunk` for each
time a request was answered. `StreamChunk` is
[the chunk of a streamed page](../concepts/internals.md#the-wire-format), from
`@push-based/ngstream-core`. The server sends parts only to a request whose
`Accept` header names `FRAGMENT_STREAM_TYPE`.

`fragmentUrl(url)` is where a
page URL's fragment is served: `fragmentUrl('/trail/3')` is
`/_fragment/trail/3`. `FRAGMENT_BUILD` is the id the code was built with, `null`
without the plugin, and `FRAGMENT_BUILD_HEADER` the request header it's sent in.
All but `fragmentUrl()` are exported by both the browser and the server entry
point; `fragmentUrl()` by the browser's.

The values of route resources with
[`transferResources()`](../api/transfer-resources.md) are in `state` under
`RESOURCES_KEY`, as a list of `TransferredResources`; a page's transfer state has
them under the same key. `FragmentRequest` is what a browser sends when it has
values for the server: the JSON body of a `POST`. A request without is a `GET`.

A request with the header `FRAGMENT_ONLY_HEADER: resources` asks for values and
no markup, and is answered with a `ResourcesPayload`. A route with
[`loadOn: 'server'`](../platform-router/data.md#load-on-the-server-only) has
`names` in its entry, in a fragment and a page as well: the browser does not run
that route's `resources` function, and makes its resources from the names.

A route with [`routeSkeleton()`](../api/route-skeleton.md) answers two more
values of that header. `skeleton` asks for the route's skeleton: a
`FragmentPayload` with `skeleton` and `mark`, as JSON, and without `pending` or
`chunks`. The browser says which skeleton it expects in
`FRAGMENT_SKELETON_HEADER`. `content` asks for what goes into that skeleton for
the URL: `FRAGMENT_STREAM_TYPE`, a `FragmentContent` on the first line and a
`FragmentChunk` on each line after it. A route without a skeleton answers both
with `404`.

A request with `FRAGMENT_LEVEL_HEADER` asks for one
[route level](../platform-router/nested-routes.md): the component an outlet
below the root outlet shows, alone. The answer has the same `level`, and no
`component` or `head`. It goes with every value of `FRAGMENT_ONLY_HEADER` but
`resources`. A URL that does not lead that deep is answered with `404`, and a
value that is no whole number from 0 to 16 with `400`.

A route with [`routeCache()`](../api/route-cache.md) has its answers kept by the
handler. One that was kept is sent with `Age`, the seconds since its render
ended, and `Cache-Control: public, max-age`; a render's answer has neither, and
is `no-store`. A request with `Cache-Control: no-cache` is always rendered.
