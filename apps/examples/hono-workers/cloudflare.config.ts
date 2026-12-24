import { bindings, defineConfig } from 'cf/config';

/**
 * The Hono on Cloudflare Workers example. Not deployed. `htmlHandling: 'none'`
 * sends every navigation to the Worker, where Hono passes it to the renderer.
 */
export default defineConfig({
  worker: {
    name: 'ngstream-example-hono-workers',
    entrypoint: './src/worker.ts',
    compatibilityDate: '2026-09-07',
    assets: { htmlHandling: 'none' },
    env: { ASSETS: bindings.assets() },
  },
});
