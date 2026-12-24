This is the setup both apps in the repository use: Angular compiled by ngp
through Vite, the server bundle running directly in workerd, static assets
served by Cloudflare's `ASSETS` binding, and every navigation falling through
to the rendering Worker.

## Before you start

<!-- include ../_shared/before-you-start.md -->

## 1. Install

```bash
npm install @push-based/ngstream-core@next @push-based/ngstream-cloudflare@next
npm install -D @cloudflare/vite-plugin@2 cf
```

`cf` is Cloudflare's command line, and has the types of the Worker's
configuration.

<!-- include ../_shared/not-released.md app=cloudflare task=dev -->

## 2. The browser config

<!-- include ../_shared/browser-config.md -->

## 3. The server config

<!-- include ../_shared/server-config.md -->

## 4. A page that streams

<!-- include ../_shared/stream-something.md -->

## 5. The Worker

```ts title="src/worker.ts"
import eventDispatchContract from '@angular/core/event-dispatch-contract.min.js?raw';
import { createStreamingWorker } from '@push-based/ngstream-cloudflare';
import { App } from './app/app';
import { config } from './app/app.config.server';

export default createStreamingWorker({
  rootComponent: App,
  config,
  eventDispatchContract,
  allowedHosts: ['localhost', 'my-app.example.workers.dev'],
}) satisfies ExportedHandler<Env>;
```

<!-- include ../_shared/allowed-hosts.md -->

<!-- include ../_shared/event-replay.md -->

The Worker fetches that `index.html` through the `ASSETS` binding.

## 6. The Worker's configuration

```ts title="cloudflare.config.ts"
import { bindings, defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'my-app',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-09-07',
    assets: { htmlHandling: 'none' },
    env: { ASSETS: bindings.assets() },
  },
});
```

It goes next to `vite.config.ts`. An app with a `wrangler.jsonc` gets this file
from `npx cf migrate`: version 2 of the Vite plugin doesn't read the old one.

`htmlHandling: 'none'` makes the asset server match exact file paths only.
`/assets/*` and `/favicon.ico` are served directly, and every navigation falls
through to the Worker, which fetches `/index.html` through `ASSETS` and renders
the route into it. `index.html` is the template, not the page.

## 7. Vite

```ts title="vite.config.ts"
import { cloudflare } from '@cloudflare/vite-plugin';
import { ngp } from '@push-based/vite-plugin-ngp';
import { defineConfig } from 'vite';

export default defineConfig({
  optimizeDeps: { entries: ['index.html'] },
  plugins: [ngp({ entries: ['src/main.ts', 'src/worker.ts'] }), cloudflare()],
});
```

The Cloudflare plugin owns the `ssr` environment and runs it in workerd, so
ngp's own `ssr` option stays off. ngp still compiles the Worker with its server
compiler.

The plugin also writes the Worker's types, `Env` and `ExportedHandler` among
them, to `.cloudflare/types/`, from the configuration and at each `vite dev` or
`vite build`. Add them to the TypeScript config, and `.cloudflare/` to
`.gitignore`:

```json title="tsconfig.json"
"include": ["src", "cloudflare.config.ts", ".cloudflare/types"]
```

## 8. Develop

```bash
vite dev   # http://localhost:5173
```

The Worker runs in workerd, and the `ASSETS` binding is backed by the dev
server, so the template already carries Vite's transforms and pages stream as
they do in production.

## 9. Build and deploy

```bash
vite build            # client and Worker to .cloudflare/output
vite preview          # the built Worker in workerd, http://localhost:4173
cf deploy --prebuilt  # deploys the built Worker
```

`--prebuilt` uploads what `vite build` wrote. Without it, `cf deploy` builds
first.

## 10. Check that it streams

With `vite preview` running:

<!-- include ../_shared/check-it-streams.md url=http://localhost:4173/ -->

After the deploy, run the same command against the Worker's address.
