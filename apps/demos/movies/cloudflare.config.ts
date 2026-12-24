import { bindings, defineConfig } from 'cf/config';

/**
 * `htmlHandling: 'none'` is what makes SSR work. By default the asset server
 * answers `/` with the unrendered `index.html` and the Worker never runs. With
 * it off, only exact file paths match an asset, so every navigation falls
 * through to the Worker, while `/assets/*` and `/favicon.ico` are still served
 * directly. The binding lets the Worker read `/index.html` as the template to
 * render into.
 *
 * What else can be set: https://developers.cloudflare.com/workers/
 */
export default defineConfig({
  worker: {
    name: 'ngstream-movies',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-09-07',
    assets: { htmlHandling: 'none' },
    env: { ASSETS: bindings.assets() },
    observability: { enabled: true },
  },
});
