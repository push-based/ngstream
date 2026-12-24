import { bindings, defineConfig } from 'cf/config';

/**
 * The server render cache demo's Worker. Same setup as apps/demos/streaming:
 * `htmlHandling: 'none'` sends every navigation to the Worker, which renders
 * it into `/index.html`. `/stats` says what the cache did so far.
 */
export default defineConfig({
  worker: {
    name: 'ngstream-ssr-cache-demo',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-09-07',
    assets: { htmlHandling: 'none' },
    env: { ASSETS: bindings.assets() },
    observability: { enabled: true },
  },
});
