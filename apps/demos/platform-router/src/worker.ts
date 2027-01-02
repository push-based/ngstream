import eventDispatchContract from '@angular/core/event-dispatch-contract.min.js?raw';
import { fragmentUrl } from '@push-based/ngstream-platform-router';
import { createPlatformRouterHandler } from '@push-based/ngstream-platform-router/server';
import { createStreamingWorker } from '@push-based/ngstream-cloudflare';
import { DATA_URL, answer } from './app/api';
import { App } from './app/app';
import { config } from './app/app.config.server';

const allowedHosts = ['localhost', 'ngstream-fragments-demo.chris-holder.workers.dev'];

/** A click: one page's component, alone, sent when all of it is there. */
const whole = createPlatformRouterHandler({
  config,
  allowedHosts,
  stream: false,
  // Nothing is kept here: each click shows what a render takes.
  store: false,
});

/**
 * The same, sent as it is before its data is there, and the data when it is.
 * An app needs one of the two, and this is the default: the demo compares them.
 */
const inParts = createPlatformRouterHandler({ config, allowedHosts, store: false });

/** With a store, which is the default: it keeps the pages of routes with `routeCache()`. */
const kept = createPlatformRouterHandler({ config, allowedHosts, stream: false });

/** The cases that are about parts. A skeleton is the first of them, and the data follows. */
const IN_PARTS = [fragmentUrl('/parts/'), fragmentUrl('/skeleton/')];

function fragmentsFor(pathname: string) {
  if (pathname.startsWith(fragmentUrl('/kept/'))) {
    return kept;
  }
  return IN_PARTS.some((path) => pathname.startsWith(path)) ? inParts : whole;
}

/** A page load: the whole document. */
const pages = createStreamingWorker({
  rootComponent: App,
  config,
  // Hydration replays clicks made before it: Angular wants this in the page for that.
  eventDispatchContract,
  allowedHosts,
});

export default {
  fetch: async (request, env, ctx) => {
    const { pathname } = new URL(request.url);
    if (pathname === DATA_URL) {
      return Response.json(await answer('browser', request.url), {
        headers: { 'cache-control': 'no-store' },
      });
    }
    if (pathname.startsWith(fragmentUrl('/fails/'))) {
      // What the handler answers with when a render fails.
      return new Response('Made to fail, for the demo.', { status: 500 });
    }
    return fragmentsFor(pathname)(request, ctx) ?? pages.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
