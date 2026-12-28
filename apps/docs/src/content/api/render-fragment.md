```ts
import {
  acceptsFragmentParts,
  fragmentResponse,
  renderFragment,
} from '@push-based/ngstream-platform-router/server';
```

```ts title="Signature"
function renderFragment(options: RenderFragmentOptions): Promise<FragmentPayload | null>;
function renderFragment(
  options: RenderFragmentOptions & { part: 'content' },
): Promise<FragmentContent | null>;

interface RenderFragmentOptions {
  config: ApplicationConfig;
  url: string;
  platformProviders?: StaticProvider[];
  timeoutMs?: number;
  resources?: readonly TransferredResources[];
  stream?: boolean;
  part?: 'skeleton' | 'content';
  level?: number;
}

function acceptsFragmentParts(request: Request): boolean;

function fragmentResponse(
  fragment: FragmentPayload | FragmentContent,
  options?: { maxAge?: number },
): Response;
```

## Options

| Option              | Type                      | Default  | Description                                                                                                                                                                                 |
| ------------------- | ------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config`            | `ApplicationConfig`       | Required | The app's server config, the one its pages are rendered with                                                                                                                                |
| `url`               | `string`                  | Required | The page's URL, absolute and without `/_fragment`                                                                                                                                           |
| `platformProviders` | `StaticProvider[]`        | None     | Providers for this render only, such as the request                                                                                                                                         |
| `timeoutMs`         | `number`                  | `10_000` | How long the render may take, in milliseconds, before it is given up                                                                                                                        |
| `resources`         | `TransferredResources[]`  | None     | The values a browser sent with its request: the `resources` of the `POST`'s JSON body. Only routes with [`transferResources(…, { toServer: true })`](transfer-resources.md) take any        |
| `stream`            | `boolean`                 | `false`  | Whether the fragment may come in parts, in an app set up for streaming                                                                                                                      |
| `part`              | `'skeleton' \| 'content'` | None     | One half of the fragment, for a route with [`routeSkeleton()`](route-skeleton.md); see [below](#one-half-of-a-fragment)                                                                     |
| `level`             | `number`                  | `0`      | Which [route level](../platform-router/nested-routes.md) to render: `1` for what the outlet in the root outlet's page shows. Only that level's component is created, with what is inside it |

## Returns

A promise of the fragment, or of `null` when the URL leads to no component, does not
lead as deep as `level`, or a guard refused it. It rejects when the render fails or
takes too long, and when a level's component asks for something of the page around it.

Without `stream`, the fragment is whole: the promise resolves when the page's last
request has been answered. With it, and in an app that has `provideStreamHydration()`
and `streamHttpInterceptor`, the promise resolves as soon as the route's structure is
there. If requests are still out then, the fragment has two more fields:

| Field     | Type                           | Description                                                              |
| --------- | ------------------------------ | ------------------------------------------------------------------------ |
| `pending` | `string[]`                     | The requests the server is still making, as `METHOD url`                 |
| `chunks`  | `AsyncIterable<FragmentChunk>` | The parts that follow, one each time a request is answered. Read it once |

The render goes on until `chunks` has been read to its end, or until reading stops.
`chunks` is not a field to send as it is: write each part on a line of its own, which
is what `fragmentResponse()` does.

A fragment, and the content of one, has `maxAge` when every route in it says
[`routeCache()`](route-cache.md): for how many seconds the answer may be sent
again. `renderFragment()` keeps nothing itself.
[`createPlatformRouterHandler()`](create-platform-router-handler.md) does, and a
handler of your own that keeps answers has to go by the request too, when it
passes the request to the render.

## One half of a fragment

With `part`, the render holds every request back until the page's first part has
been taken, so that part is the same whatever the API's pace:

- **`'skeleton'`** resolves with that first part, as a `FragmentPayload` with two
  more fields: `skeleton`, the skeleton's name, and `mark`, a fingerprint of it.
  The requests are never made.
- **`'content'`** takes the first part, does not send it, and lets the requests
  go. It resolves with a `FragmentContent`: the `mark` of the skeleton, the
  `pending` requests, and the `chunks` that follow.

Both resolve with `null` for a route without `routeSkeleton()`, and in an app
without `provideStreamHydration()`. A route whose navigation waits for a request
makes the render run out of time, and it rejects.

`createPlatformRouterHandler()` passes `part` from the request's
`x-fragment-only` header.

## The two helpers

- **`acceptsFragmentParts(request)`** says whether whoever asks can read a fragment
  in parts, which is what to pass as `stream`. The browser's `fetchFragment` can, and
  says so in its `Accept` header. A browser tab and `curl` cannot.
- **`fragmentResponse(fragment)`** makes the response for either kind: JSON for a
  whole fragment and for a skeleton, a line of JSON per part for one in parts and
  for content, all with `Cache-Control: no-store`. With `{ maxAge }`, a skeleton is
  sent with `Cache-Control: public, max-age` instead.

## Usage

### Pass the request to the app

This handler does what `createPlatformRouterHandler()` does, and provides `REQUEST`, so
that guards and services can read cookies and headers. It answers both of the
browser's requests: for a fragment, and for the values of route resources that
[load on the server only](../platform-router/data.md#load-on-the-server-only):

```ts title="src/fragments.ts"
import { REQUEST } from '@angular/core';
import {
  FRAGMENT_ONLY_HEADER,
  FRAGMENT_PREFIX,
  acceptsFragmentParts,
  fragmentResponse,
  loadRouteResources,
  renderFragment,
} from '@push-based/ngstream-platform-router/server';
import { config } from './app/app.config.server';

const allowedHosts = ['localhost', 'my-app.example.com'];

/** In place of createPlatformRouterHandler(), for an app that reads the request. */
export function fragments(request: Request): Promise<Response> | null {
  return new URL(request.url).pathname.startsWith(`${FRAGMENT_PREFIX}/`) ? respond(request) : null;
}

async function respond(request: Request): Promise<Response> {
  const page = new URL(request.url);
  // renderFragment() does not check the host, so check it here.
  if (!allowedHosts.includes(page.hostname)) {
    return new Response('Forbidden.', { status: 403 });
  }
  page.pathname = page.pathname.slice(FRAGMENT_PREFIX.length);

  const options = {
    config,
    url: page.href,
    platformProviders: [{ provide: REQUEST, useValue: request }],
  };

  try {
    if (request.headers.get(FRAGMENT_ONLY_HEADER) === 'resources') {
      // Values only, for routes with loadOn: 'server'. Nothing is rendered.
      const values = await loadRouteResources(options);
      return values === null
        ? new Response('No values.', { status: 404 })
        : Response.json(values, { headers: { 'cache-control': 'no-store' } });
    }

    const fragment = await renderFragment({
      ...options,
      // In parts for the browser's loader, whole for anyone else.
      stream: acceptsFragmentParts(request),
    });
    return fragment === null
      ? new Response('No fragment.', { status: 404 })
      : fragmentResponse(fragment);
  } catch (error) {
    console.error('The request failed, the browser renders the page', error);
    return new Response('Failed.', { status: 500 });
  }
}
```

Call `fragments()` in your server entry, where the other handler would be.

## Good to know

- **`stream` is off unless you turn it on**, so that a handler that sends what
  resolves as one JSON value sends all of it. Leave `stream` out and
  `Response.json(fragment)` is still right.
- **`timeoutMs` is for the whole render.** A fragment in parts that is still going
  then ends without its last part: `chunks` throws, and `fragmentResponse()` logs it
  and ends the response there, so that the browser fetches what is missing.
- **It does not check the host.** Angular makes relative API URLs absolute with it, so
  check it yourself before you render.
- **It does not compare builds.** Without that, a tab from before a deployment can get
  a fragment that does not fit it. The browser sends its build in the
  `x-fragment-build` header; `FRAGMENT_BUILD` is the server's.

## See also

- [Pages that arrive in parts](../platform-router/streaming.md)
- [Guards run on both sides](../platform-router/routes.md#guards-run-on-both-sides)
- [`loadRouteResources()`](load-route-resources.md), for the values of route
  resources without a render
- [The wire format](../reference/platform-router.md#the-wire-format), for what it
  returns
