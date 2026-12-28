import { type StreamingAppOptions, createStreamingHandler } from '@push-based/ngstream-core/server';

export type { StreamingAppOptions } from '@push-based/ngstream-core/server';

/** The part of the Workers `ASSETS` binding the handler uses. */
export interface AssetsBinding {
  fetch(input: URL | string): Promise<Response>;
}

/** The part of a Worker's `ctx` the handler uses. */
export interface StreamingWorkerContext {
  waitUntil(promise: Promise<unknown>): void;
}

/** The bindings `createStreamingWorker()` needs from the Worker's `env`. */
export interface StreamingWorkerEnv {
  ASSETS: AssetsBinding;
}

/**
 * A Cloudflare Worker `fetch` handler that streams the application.
 *
 * Set `assets.htmlHandling` to `'none'` in `cloudflare.config.ts`
 * (`html_handling` in a `wrangler.jsonc`): static assets are then served by the asset worker before a request reaches here, and every
 * navigation falls through to it. The built `index.html` is fetched through
 * the `ASSETS` binding and the route is rendered into it.
 *
 * In `vite dev` the binding is backed by the Vite dev server, so the template
 * already carries Vite's dev transforms.
 *
 * `fetch` takes the Worker's `ctx` as its third argument. It is only needed
 * with `assemble`: the platform router's handler then finishes the render of a
 * page it keeps when the visitor has left.
 */
export function createStreamingWorker(options: StreamingAppOptions): {
  fetch(request: Request, env: StreamingWorkerEnv, ctx?: StreamingWorkerContext): Promise<Response>;
} {
  const handle = createStreamingHandler<{
    env: StreamingWorkerEnv;
    waitUntil?: (promise: Promise<unknown>) => void;
  }>({
    ...options,
    loadTemplate: (request, { env }) => env.ASSETS.fetch(new URL('/index.html', request.url)),
  });

  return {
    fetch: (request, env, ctx) =>
      handle(request, {
        env,
        // For `assemble`: a page that is to be kept is rendered to its end
        // when its visitor has left.
        ...(ctx === undefined ? {} : { waitUntil: (promise) => ctx.waitUntil(promise) }),
      }),
  };
}
