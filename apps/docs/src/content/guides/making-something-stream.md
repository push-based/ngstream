A part of a page streams when three things are true:

- it is a `@defer` block with a `hydrate` trigger;
- the block sits directly inside an element;
- its data comes through `HttpClient` or a resource.

Everything else on the page is the shell, which the server sends at once.

## The least code

Three steps. The first two are per part; the third is once per app.

### 1. Put the slow part in a `@defer` block

```angular-html title="page.html"
<section>
  @defer (when widget(); hydrate when widget()) {
    <app-widget [data]="widget()!" />
  } @placeholder {
    <p>Loading…</p>
  }
</section>
```

The block is what the server can send later. Give it a `hydrate when` trigger
that turns true when its data is there, and a `@placeholder` for the time
before that. The placeholder goes out with the shell, so it is what paints
first. The content takes its place once the condition is true.

`when widget()` is the same condition again, for a page the browser renders by
itself: one reached by a click on a link. Nothing came from the server then,
and this trigger is the one that shows the block.

The content is only rendered once the condition is true, so it can count on
its data. The template's type checker cannot know that, hence the `!`.

Angular leaves such a block's markup alone until the trigger fires, which is
what lets the server replace it underneath a running application.

### 2. Load its data

```ts title="page.ts"
export class Page {
  // An ordinary request. Nothing here knows about streaming.
  readonly widget = toSignal(inject(HttpClient).get<WidgetData>('/api/widget'));
}
```

The server makes the request and streams the block when the response is in. The
browser asks for the same data, but its request is held back and answered from
the stream. Nothing is fetched twice.

An `httpResource()` streams the same way, since its request goes through
`HttpClient` too. The trigger then asks the resource:

```ts title="page.ts"
export class Page {
  readonly widget = httpResource<WidgetData>(() => '/api/widget');
}
```

```angular-html title="page.html"
<section>
  @defer (when widget.hasValue(); hydrate when widget.hasValue()) {
    <app-widget [data]="widget.value()!" />
  } @placeholder {
    <p>Loading…</p>
  }
</section>
```

### 3. Switch streaming on

This is the setup, and your runtime's page has all of it: pick it from
[the table in Installation](../getting-started/installation.md#install). It
comes to two additions to the app's providers and a server entry that renders
with the streaming renderer.

<!-- include ../_shared/browser-config.md -->

The server entry is where runtimes differ. On Cloudflare Workers it is this:

```ts title="src/worker.ts"
import { createStreamingWorker } from '@push-based/ngstream-cloudflare';
import { App } from './app/app';
import { config } from './app/app.config.server';

// config is appConfig plus provideServerRendering().
export default createStreamingWorker({
  rootComponent: App,
  config,
  allowedHosts: ['localhost'],
});
```

With the Angular CLI, it is `withStreaming()` around `@angular/ssr`'s engine;
see [Angular CLI](../getting-started/angular-cli.md).

[The demo](https://ngstream-demo.chris-holder.workers.dev/) is a page
built this way: one widget whose data takes five seconds, timed as its HTML
arrives and as it hydrates.

## The loading state

A block's `@placeholder` is its loading state wherever the block is rendered:
in the shell the server sends, and on a page the browser renders by itself.

Angular alone does not do the first of those. On the server it renders the
content of a block with a `hydrate` trigger at once, whatever the condition
says. The streaming renderer goes by the condition:

| The block has                         | The server sends                                             |
| ------------------------------------- | ------------------------------------------------------------ |
| A `hydrate when` and a `@placeholder` | The placeholder, then the content once the condition is true |
| A `hydrate when` and no placeholder   | The content at once, and again when what it renders changes  |
| Another `hydrate` trigger             | The content at once                                          |

So a block without a placeholder has to render its own loading state, from
inside its content:

```angular-html title="page.html"
<section>
  @defer (on immediate; hydrate when widget()) {
    <div>
      @if (widget(); as data) {
        <app-widget [data]="data" />
      } @else {
        <p>Loading…</p>
      }
    </div>
  }
</section>
```

Both ways stream the same. This one is for a block that should hydrate on
something other than its data: a placeholder is only followed for `hydrate
when`, so with `hydrate on idle` or `hydrate on interaction` the loading state
has to be the content's. Its `on immediate` shows the block at once on a page
the browser renders, since the content can render without its data.

### What the condition has to say

- **True for every outcome.** The placeholder stays for as long as the
  condition is false. One that only turns true when a request succeeds leaves
  it up when the request fails;
  [When a request fails](../streaming/data.md#when-a-request-fails) has a
  condition that covers both.
- **False until then.** If the condition is true when the page is first
  rendered, there is nothing to wait for, and the content is in the shell.

### Where the server cannot read the condition

Angular does not tell the server what a condition's value is. The renderer
reads it from where Angular keeps it, and in some templates it cannot tell
which of the values kept there is the condition's.

It can always read a condition that is the only binding of its template. It
can read one in a template without a pure pipe (`| date`, `| uppercase`, most
pipes of your own), unless its value is an object or an array from the first
render on. And in a template with several blocks, it can read all but the last.

Where it cannot, it goes by what it does know: that the condition changed. The
placeholder stays until the condition's value changes, and the content follows
then. For a condition that waits for data that is the same moment, so most
pages never show the difference. Two kinds of condition do:

- **One that is true from the first render.** It never changes, so the server
  cannot know it is true. It leaves the placeholder, the browser renders the
  content, and the server logs `[ssr] A @defer block was left as its
  @placeholder`.
- **One that changes more than once before it is true.** The content may be
  rendered at the first change.

A block in a component of its own, whose template holds nothing but the block,
is read: its condition is that template's only binding.
[How a block's placeholder is sent](../concepts/internals.md#the-placeholder-of-a-block)
has the reasons.

### Where Angular renders the page

All of this is what the streaming renderer does. A page Angular renders by
itself still gets a block's content at once: a prerendered route in an
[Angular CLI](../getting-started/angular-cli.md) app
(`RenderMode.Prerender`), for one. Content that cannot render without its data
needs a guard of its own there.

## Rules

- **A block sits directly inside an element.** Angular finds nodes by counting,
  and a block at the root of an `@if`, in an `<ng-container>` or in projected
  content is part of its parent's count. The server logs a warning for such a
  block and leaves it to the client. Wrap it in a `<div>`.
- **Blocks nest.** A block that changes inside an unchanged one is sent by
  itself, and can still be swapped in after the outer block has hydrated.
- **The shell is sent once.** Anything outside a block that changes after the
  shell is taken is rendered by the client, and never appears in the server
  HTML. Text that depends on data, a heading named after what loads, say,
  belongs inside a block, or must not depend on that data. That matters most
  for what crawlers and the first paint see.
- **The placeholder is what paints first.** It is part of the shell, so make it
  a proper loading state, not an empty state: "No results" shown until the
  results arrive reads as an answer. The same goes for what a block without a
  placeholder renders with no data.
- **Chunks follow the network, not the document.** They go out in the order
  requests finish, and a request that finishes before the shell is taken lands
  in the shell, with no chunk at all. So a fast API makes a page that doesn't
  seem to stream, and tests must not expect a fixed sequence of chunks. Nothing
  coordinates the order sibling blocks appear in, the way React's experimental
  [`SuspenseList`](https://17.reactjs.org/docs/concurrent-mode-reference.html#suspenselist)
  does: each block appears when its own chunk arrives.
- **Everything in transfer state ships.** A chunk carries the full response of
  each request that finished, whether the page uses all of it or not.

## Choosing the trigger

The trigger decides when a block becomes interactive, and on a streamed page it
also decides whether the block has to wait for the others:

| Trigger                                 | On a streamed page                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------------------- |
| `hydrate when <its data is there>`      | Hydrates as soon as its own chunk has landed. **The one to use**                        |
| `hydrate on idle`, `immediate`, `timer` | Say nothing about the data, so they are held until the stream ends                      |
| `hydrate on viewport`                   | The same, and it only takes markup that arrives before Angular starts or after it fires |
| `hydrate on hover`, `interaction`       | Need Angular's event dispatch contract in the template, which the handler adds          |

The `when` in the examples is the block's other trigger, for when there is no
server markup: on a navigation the browser renders itself, it shows the
placeholder until the data is there, and the block after that.

## Where to go next

- [Data and failures](../streaming/data.md): timeouts, error states, and data
  that does not come through `HttpClient`.
- [Troubleshooting](debugging.md), for a page that arrives all at once or a
  block that stays inert.
- [React Suspense streaming, in Angular](coming-from-react-suspense.md), if you
  know `<Suspense>` from React or Next.js.
- [Analog's streaming SSR, compared](analog-streaming-ssr.md), if you know
  Analog's `renderStream()`.
