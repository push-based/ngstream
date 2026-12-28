<p align="center">
  <img
    src="https://raw.githubusercontent.com/push-based/ngstream/main/press-kit/logo/png/ngstream-logo.png"
    alt="NgStream"
    width="500"
  />
</p>

# @push-based/ngstream-platform-router

The platform router for Angular: for each navigation, the server or the browser
renders the next page. On a navigation inside the running app, the
server renders the component the router is about to show, alone, and the
browser hydrates that markup instead of rendering the page itself. It builds on
[`@push-based/ngstream-core`](https://www.npmjs.com/package/@push-based/ngstream-core),
whose renderer the page itself has to come from.

**Experimental.** The API may change. It needs Angular 21.2.13 or later, or 22.

```bash
npm install @push-based/ngstream-core@next @push-based/ngstream-platform-router@next
```

```ts
// src/app/app.config.ts: every route goes through the platform router
import { platformRoutes } from '@push-based/ngstream-platform-router';

provideRouter(platformRoutes(routes));
```

```ts
// src/app/app.ts: the root outlet, in place of <router-outlet />
import { PlatformRouterOutlet } from '@push-based/ngstream-platform-router';

@Component({
  selector: 'app-root',
  imports: [PlatformRouterOutlet],
  template: `<platform-router-outlet />`,
})
export class App {}
```

```ts
// The server entry, in front of the page handler
import { createPlatformRouterHandler } from '@push-based/ngstream-platform-router/server';

const fragments = createPlatformRouterHandler({ config, allowedHosts });

export default {
  fetch: (request, env) => fragments(request) ?? page.fetch(request, env),
};
```

With `provideStreamHydration()` and `streamHttpInterceptor` from
`@push-based/ngstream-core` in the app config, a page that waits for data
arrives in parts: its component at once, with its loading states, and each
`@defer` block when its request has been answered. Without them a fragment is
sent whole.

`renderOn` says who renders a page: `'server'`, `'browser'`, or a rule that
decides when the navigation starts. A link, a route, the outlet and the app's
config all take it, and the most specific one wins:

```html
<!-- With RenderOnLink in the component's imports -->
<a routerLink="/trail/3" renderOn="browser">Larch Saddle</a>
```

```ts
// A route, in its data
{ path: 'packing-list', component: PackingList, data: renderOn('browser') }

// The app: the server, until the browser has a route's code
providePlatformRouter({ renderOn: serverUntilLoaded });
```

What the server loaded to render a page, the browser does not load again:
`HttpClient` requests are answered from the fragment, and `transferResources()`
sends the values of a route's resources, in either direction:

```ts
// A route's resources (Angular 22.2, withRouterResources())
{
  path: 'trail/:id',
  component: TrailPage,
  resources: transferResources((ctx) => ({
    conditions: resource({
      params: () => ctx.params()['id'],
      loader: ({ params }) => loadConditions(params),
    }),
  })),
}
```

With `{ loadOn: 'server' }` as its second argument, the route's resources load
on the server only: the browser never runs the function, and asks the server for
the values when it needs new ones. That is for a loader that reads a database or
uses a secret.

A click does not have to wait for the server. A route whose data does not hold
the navigation up says that its loading state is the same for every URL, and a
link says that its page may be fetched ahead:

```ts
// The route: its resources are nonBlocking(), its page shows @placeholder blocks
{ path: 'trail/:id', component: TrailPage, resources: trailResources, data: routeSkeleton() }
```

```html
<!-- With SpeculateLink in the component's imports -->
<a routerLink="/trail/3" speculate>Larch Saddle</a>
```

While the link is in view, the browser fetches the route's skeleton, once for
all its links, and has the server render the page for the link's URL. A click
shows the page without a request. `speculate="hover"`, `speculate="never"` and
`speculate()` in a route's `data` say when each half is fetched.

A page that is the same for every visitor does not have to be rendered for each.
A route says for how long its page holds, and the server sends what it rendered
for the first visitor to the ones after:

```ts
{ path: 'trail/:id', component: TrailPage, data: { ...routeSkeleton(), ...routeCache({ maxAge: 60 }) } }
```

On a Cloudflare Worker, pass the Worker's context to the handler as its second
argument, so a render is finished and kept when its visitor leaves:
`fragments(request, ctx)`.

A page load can be answered from what the server keeps too. Give the handler's
`assemble` to what renders your pages, and the server renders the app's shell
once, keeps it, and puts each page load together from it and the page's
fragment:

```ts
const fragments = createPlatformRouterHandler({ config, allowedHosts });
const pages = createStreamingWorker({
  rootComponent: App,
  config,
  allowedHosts,
  assemble: fragments.assemble,
});
```

A page load of a kept page then costs no render, and a page that waits for its
data no longer holds the shell back.

A page with child routes can have a `<platform-router-outlet />` of its own. A
click that changes only the page inside it is then answered with that page
alone: the page around it is neither rendered nor created again, and the inner
page is kept by its own `routeCache()`. The inner page is rendered without the
page around it, so it cannot inject that component.

An app that prerenders its pages needs no server for a click: with
`fetchFragmentFromPage` as its `FRAGMENT_LOADER`, the fragment is cut out of the
page's own file.

- [The docs](https://push-based.github.io/ngstream/docs/platform-router/overview):
  the whole setup, what happens on a navigation, the API and the limits.
- [The live demo](https://ngstream-fragments-demo.chris-holder.workers.dev/),
  and [its source](https://github.com/push-based/ngstream/tree/main/apps/demos/platform-router).
