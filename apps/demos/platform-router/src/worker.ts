import eventDispatchContract from '@angular/core/event-dispatch-contract.min.js?raw';
import { createPlatformRouterHandler } from '@push-based/ngstream-platform-router/server';
import { createStreamingWorker } from '@push-based/ngstream-cloudflare';
import { DATA_URL, answer } from './app/api';
import { App } from './app/app';
import { config } from './app/app.config.server';

const allowedHosts = ['localhost', 'ngstream-fragments-demo.chris-holder.workers.dev'];

/** A click: one page's component, alone. */
const fragments = createPlatformRouterHandler({ config, allowedHosts });

/** A page load: the whole document. */
const pages = createStreamingWorker({
  rootComponent: App,
  config,
  // Hydration replays clicks made before it: Angular wants this in the page for that.
  eventDispatchContract,
  allowedHosts,
});

export default {
  fetch: async (request, env, ctx) =>
    new URL(request.url).pathname === DATA_URL
      ? Response.json(await answer('browser'), { headers: { 'cache-control': 'no-store' } })
      : (fragments(request, ctx) ?? pages.fetch(request, env, ctx)),
} satisfies ExportedHandler<Env>;
