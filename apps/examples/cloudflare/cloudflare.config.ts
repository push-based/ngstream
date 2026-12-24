import { bindings, defineConfig } from 'cf/config';

/**
 * The Cloudflare Workers example. Not deployed: it's the reference the other
 * apps/examples/* follow. `htmlHandling: 'none'` sends every navigation to the
 * Worker, which renders it into `/index.html`.
 */
export default defineConfig({
  worker: {
    name: 'ngstream-example',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-09-07',
    assets: { htmlHandling: 'none' },
    env: { ASSETS: bindings.assets() },
  },
});
