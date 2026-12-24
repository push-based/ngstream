import { bindings, defineConfig } from 'cf/config';

/**
 * The platform router demo's Worker. Its name is its address, so it keeps the
 * feature's old name. Same setup as apps/demos/streaming:
 * `htmlHandling: 'none'` sends every navigation to the Worker, which renders
 * it into `/index.html`. Requests under `/_fragment/` get one page's component
 * as JSON instead.
 */
export default defineConfig({
  worker: {
    name: 'ngstream-fragments-demo',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-09-07',
    assets: { htmlHandling: 'none' },
    env: { ASSETS: bindings.assets() },
    observability: { enabled: true },
  },
});
