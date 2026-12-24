import { bindings, defineConfig } from 'cf/config';

/**
 * The demo Worker. Same setup as apps/demos/movies: `htmlHandling: 'none'` sends
 * every navigation to the Worker, which renders it into `/index.html`.
 */
export default defineConfig({
  worker: {
    name: 'ngstream-demo',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-09-07',
    assets: { htmlHandling: 'none' },
    env: { ASSETS: bindings.assets() },
    observability: { enabled: true },
  },
});
