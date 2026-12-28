import eventDispatchContract from '@angular/core/event-dispatch-contract.min.js?raw';
import { createPlatformRouterHandler } from '@push-based/ngstream-platform-router/server';
import { createStreamingWorker } from '@push-based/ngstream-cloudflare';
import { App } from './app/app';
import { config } from './app/app.config.server';

const allowedHosts = ['localhost', 'ngstream-fragments-demo.chris-holder.workers.dev'];

/**
 * A navigation inside the running app: `/_fragment/trail/3` is the component
 * the router shows at `/trail/3`, rendered without the document, the root
 * component or the navigation log around it.
 */
const fragments = createPlatformRouterHandler({ config, allowedHosts });

/**
 * A page load: a streamed document. With `assemble` it is put together from the
 * app's shell, which is rendered once and kept, and the page's fragment: the
 * shell goes out before anything is rendered, and a page the server has kept
 * costs no render at all.
 */
const pages = createStreamingWorker({
  rootComponent: App,
  config,
  // withEventReplay() needs Angular's event dispatch contract in the template,
  // and the built index.html the Worker renders into doesn't have it.
  eventDispatchContract,
  allowedHosts,
  assemble: fragments.assemble,
});

/** Cloudflare Worker entry. Static assets are served before a request gets here. */
export default {
  // `ctx` for its `waitUntil`: a page the server keeps is rendered to its end
  // when the browser that asked has gone on, as a link that leaves the view does.
  fetch: (request, env, ctx) => fragments(request, ctx) ?? pages.fetch(request, env, ctx),
} satisfies ExportedHandler<Env>;
