```ts
import { SPECULATION } from '@push-based/ngstream-platform-router';
```

```ts title="Signature"
const SPECULATION: InjectionToken<Speculation>;

class Speculation {
  readonly held: Signal<SpeculationState>;
  prerender(url: string | UrlTree, options?: PrerenderOptions): Prerendering;
  forget(url?: string | UrlTree): void;
}

interface PrerenderOptions {
  skeleton?: boolean;
  content?: boolean;
  maxAge?: number;
}

interface Prerendering {
  cancel(): void;
}

interface SpeculationState {
  skeletons: string[];
  pages: Array<{ url: string; state: 'waiting' | 'arriving' | 'ready' }>;
}
```

It holds what was fetched ahead of a click: the skeletons, and the pages that
were rendered for a URL. It is provided in root: inject it, and provide nothing.
[`SpeculateLink`](speculate-link.md) calls it for the links, and the platform
router asks it first on every navigation.

## Methods

### `prerender()`

Fetches what the page at `url` needs: the skeleton of its route, when the route
has one and it is not there yet, and the page itself. It also asks for the code
of the lazy routes on the way.

| Parameter          | Type                | Default            | Description                                                 |
| ------------------ | ------------------- | ------------------ | ----------------------------------------------------------- |
| `url`              | `string \| UrlTree` |                    | The page's path and query, as the router has it: `/trail/1` |
| `options.skeleton` | `boolean`           | `true`             | Whether the skeleton is fetched                             |
| `options.content`  | `boolean`           | `true`             | Whether the page is rendered                                |
| `options.maxAge`   | `number`            | The route's, or 30 | For how many seconds the page may be shown for a click      |

It returns a `Prerendering`. Call its `cancel()` when the page is not wanted
after all: a page that is still on its way is given up, and the server stops
rendering it. One that has arrived is kept.

### `forget()`

Drops the pages that were fetched ahead: the one for `url`, or all of them
without an argument. Skeletons stay, since they have no data in them.

## Properties

`held` is a signal with what is there for the next click:

| Field       | Type       | Description                                                                                                                                                                                |
| ----------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `skeletons` | `string[]` | The skeletons, each by its name: `/trail/:id`, or `#1/region/:slug` for one of a [route level](../platform-router/nested-routes.md) below the root outlet's                                |
| `pages`     | `object[]` | The pages, by `url`. `state` is `'waiting'` for the server, `'arriving'` in parts, or `'ready'`, all there. `level` is there when the page was fetched for a level below the root outlet's |

## Usage

### Fetch a page no link leads to

The next step of a form, or the first result of a search:

```ts title="src/app/pages/checkout-address.ts"
import { Component, inject } from '@angular/core';
import { SPECULATION } from '@push-based/ngstream-platform-router';

@Component({
  selector: 'app-checkout-address',
  template: `<input aria-label="Postcode" (input)="almostDone()" />`,
})
export class CheckoutAddress {
  private readonly speculation = inject(SPECULATION);

  protected almostDone(): void {
    this.speculation.prerender('/checkout/payment');
  }
}
```

Asking twice for one URL fetches it once.

### Drop what is out of date

After the visitor changed something that other pages show:

```ts
this.http.post('/api/saved', { trail: 6 }).subscribe(() => {
  this.speculation.forget('/saved');
});
```

### Show what is held

The demo lists it under "Here for the next click":

```ts
protected readonly held = inject(SPECULATION).held;
```

```angular-html
@for (page of held().pages; track page.url) {
  <li>{{ page.url }}: {{ page.state }}</li>
}
```

## Limits

| What                             | How many                                                                                       | Set with                                                                                                             |
| -------------------------------- | ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Pages the server renders at once | 4                                                                                              | [`speculateAtOnce`](provide-platform-router.md)                                                                      |
| Pages that are kept              | 100. Of those no link in view wants, the one that was wanted longest ago goes first            | [`speculateKept`](provide-platform-router.md)                                                                        |
| How long a page is kept          | 30 seconds from its arrival, or for as long as the server keeps its answer when that is longer | `maxAge`: on the link, the route, the app, or `prerender()`'s options; [`routeCache()`](route-cache.md) on the route |
| How long a skeleton is kept      | Until the tab is closed                                                                        |                                                                                                                      |

A click does not wait for a turn: its page is asked for at once. When every
page that is kept is still wanted by a link in view, `prerender()` fetches no
further page.

## Good to know

- **Guards do not run for `prerender()`** in the browser. They run for the
  navigation, and on the server as they do for any fragment.
- **Nothing is fetched on the server**, in an app that does not hydrate, for a
  page the browser renders by `renderOn`, or for a visitor with Save-Data or a 2G
  connection. `prerender()` then does nothing.
- **The page a visit starts on is fetched by itself**, one second after it was
  left, when its route or the app says [`speculate`](speculate.md). It came as a
  document, and Back to it would ask the server.
- **Nothing is fetched for the route that is on the screen.** The router would
  keep its component. What was asked for is fetched after the next navigation,
  unless it was cancelled.
- **A page is kept by its URL, query included**, in the order the router writes
  it.

## See also

- [Fetch pages ahead](../platform-router/fetch-ahead.md)
- [`PLATFORM_ROUTER`](platform-router.md), whose report says what a navigation
  found here
