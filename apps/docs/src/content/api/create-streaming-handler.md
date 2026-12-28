```ts
import { createStreamingHandler } from '@push-based/ngstream-core/server';
```

```ts title="Signature"
function createStreamingHandler<Context = void>(
  options: StreamingHandlerOptions<Context>,
): (request: Request, context: Context) => Promise<Response>;

interface StreamingHandlerOptions<Context = void> {
  rootComponent: Type<unknown>;
  config: ApplicationConfig;
  allowedHosts: readonly string[];
  eventDispatchContract?: string;
  loadTemplate(request: Request, context: Context): Promise<Response>;
  assemble?: PageAssembler;
}

type PageAssembler = (request: Request, render: PageRender, context?: unknown) => Promise<Response>;
type PageRender = (options?: PageRenderOptions) => Promise<Response>;
```

## Options

| Option                  | Type                                      | Default  | Description                                                                                                |
| ----------------------- | ----------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `rootComponent`         | `Type<unknown>`                           | Required | The app's root component                                                                                   |
| `config`                | `ApplicationConfig`                       | Required | The app's server config, with `provideServerRendering()` in it                                             |
| `allowedHosts`          | `readonly string[]`                       | Required | Every hostname the server answers for                                                                      |
| `loadTemplate`          | `(request, context) => Promise<Response>` | Required | Fetches the built `index.html`                                                                             |
| `eventDispatchContract` | `string`                                  | None     | Angular's script that keeps the clicks made before the page hydrates. [How to pass it](#keep-early-clicks) |
| `assemble`              | `PageAssembler`                           | None     | Answers page requests in place of the handler. [What it is handed](#answer-a-page-request-yourself)        |

## Returns

A function that takes a request and answers with the page, streamed:

| Status | When                                                       |
| ------ | ---------------------------------------------------------- |
| `200`  | The page. Its first part is sent at once, the rest follows |
| `403`  | The host is not in `allowedHosts`                          |
| `404`  | `loadTemplate` answered with a response that is not `ok`   |

If the render fails before anything is sent, the page is rendered whole instead.

## Usage

### On a server that speaks `Request` and `Response`

Read the template once, and render every page into it:

```ts title="src/server.ts"
import { readFile } from 'node:fs/promises';
import eventDispatchContract from '@angular/core/event-dispatch-contract.min.js?raw';
import { createStreamingHandler } from '@push-based/ngstream-core/server';
import { App } from './app/app';
import { config } from './app/app.config.server';

const template = await readFile(new URL('../client/index.html', import.meta.url), 'utf8');

export const handlePage = createStreamingHandler({
  rootComponent: App,
  config,
  eventDispatchContract,
  allowedHosts: ['localhost', 'my-app.example.com'],
  loadTemplate: async () => new Response(template),
});
```

Then give it to your server: `Bun.serve({ fetch: (request) => handlePage(request) })`,
for instance.

### Use what the runtime hands each request

Some runtimes pass more than the request, such as a Worker's bindings. Name the type,
and it reaches `loadTemplate`:

```ts title="src/worker.ts"
const handlePage = createStreamingHandler<Env>({
  rootComponent: App,
  config,
  eventDispatchContract,
  allowedHosts: ['localhost'],
  loadTemplate: (request, env) => env.ASSETS.fetch(new URL('/index.html', request.url)),
});

export default {
  fetch: (request, env) => handlePage(request, env),
} satisfies ExportedHandler<Env>;
```

### Keep early clicks

With `withEventReplay()`, Angular keeps the clicks made before the page hydrates. It
needs a script in the template for that, and the built `index.html` does not have it.
With Vite, import its text and pass it on:

```ts
import eventDispatchContract from '@angular/core/event-dispatch-contract.min.js?raw';
```

Without it those clicks are lost, and the server logs a warning once.

### Answer a page request yourself

`assemble` is called for every page request that passed the host check and has
a template. It gets the request, a function that renders the page as the
handler would have, and what the runtime handed the handler. It answers:

```ts
const handlePage = createStreamingHandler({
  // …
  assemble: async (request, render) => {
    const response = await render();
    response.headers.set('x-rendered-at', new Date().toISOString());
    return response;
  },
});
```

`render()` takes options for a render that is not the page as it is:

| Option              | Type                                     | Description                                                                |
| ------------------- | ---------------------------------------- | -------------------------------------------------------------------------- |
| `url`               | `string`                                 | The URL the app is rendered at, in place of the request's                  |
| `platformProviders` | `StaticProvider[]`                       | More providers for the server platform of this render                      |
| `settle`            | `boolean`                                | Wait for every request the app makes before the first part is sent         |
| `onCommit`          | `(parts: StreamedDocumentParts) => void` | Called with the pieces the document's first part is made of, as it is sent |
| `signal`            | `AbortSignal`                            | Ends the render                                                            |

With `onCommit` or `url`, a render that fails before its first part rejects,
where a plain `render()` answers with the page rendered whole.

The platform router's handler has an `assemble` that uses all of it:
[Keep the shell](../platform-router/keep-the-shell.md).

## Good to know

- **Look for an adapter first.** [The one for your server](../getting-started/runtimes.md)
  serves files and converts requests too. Use this where there is none.
- **Every request becomes a page.** Serve scripts, styles and images before it.
- **It does not provide `REQUEST`.** If your app reads the request, use
  [`renderStreamingAngular()`](render-streaming-angular.md).

## See also

- [Find your server](../getting-started/runtimes.md), for complete setups
- [Going to production](../guides/production.md)
