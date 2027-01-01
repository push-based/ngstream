import { bindings, defineConfig } from 'cf/config';

/**
 * The Worker of the app that uses every feature of the platform router, for
 * `apps/demos/platform-router-full-e2e` and the docs. It is not deployed. Same setup as apps/demos/streaming:
 * `htmlHandling: 'none'` sends every navigation to the Worker, which renders
 * it into `/index.html`. Requests under `/_fragment/` get one page's component
 * as JSON instead.
 */
export default defineConfig({
  worker: {
    name: 'ngstream-platform-router-full',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-09-07',
    assets: { htmlHandling: 'none' },
    env: { ASSETS: bindings.assets() },
    observability: { enabled: true },
  },
});
