import eventDispatchContract from '@angular/core/event-dispatch-contract.min.js?raw';
import { createPlatformRouterHandler } from '@push-based/ngstream-platform-router/server';
import { createStreamingWorker } from '@push-based/ngstream-cloudflare';
import { App } from './app/app';
import { config } from './app/app.config.server';
import { crawlerRefused, isCrawler, isDisguisedCrawler, unrenderedPage } from './crawlers';

const allowedHosts = ['localhost', 'ngstream-movies.chris-holder.workers.dev'];

/**
 * Renders the routed component alone, for a navigation inside the running
 * application: `/_fragment/detail/movie/7` is the page of `/detail/movie/7`
 * without the shell around it. See `packages/platform-router`.
 */
const fragments = createPlatformRouterHandler({
  config,
  allowedHosts,
  // The shell is the menu with TMDB's genres in it, which hardly ever change.
  // A render of it is one more render in the request that needs it, so it is
  // made as seldom as the films' own pages are.
  shell: { maxAge: 30 * 60 },
});

/**
 * A page load: a streamed document; see `packages/core` for how. With
 * `assemble` it is put together from the app's shell, the menu and the header,
 * which is rendered once and kept, and the page's fragment. A list or a film
 * the server has kept is then a page load without a render.
 */
const page = createStreamingWorker({
  rootComponent: App,
  config,
  // withEventReplay() needs Angular's event dispatch contract in the template,
  // and the built index.html the Worker renders into doesn't have it.
  eventDispatchContract,
  allowedHosts,
  assemble: fragments.assemble,
});

/**
 * Cloudflare Worker entry. A crawler gets a `403` instead of a page or a
 * fragment, and one that passes for a browser gets the page unrendered: see
 * `./crawlers`.
 */
export default {
  fetch(request, env, ctx) {
    if (isCrawler(request.headers.get('user-agent'))) {
      return crawlerRefused();
    }
    return (
      // `ctx` for its `waitUntil`: a page that is to be kept is rendered to
      // its end when the link that asked for it has left the view.
      fragments(request, ctx) ??
      (isDisguisedCrawler(request)
        ? unrenderedPage(request, env.ASSETS)
        : page.fetch(request, env, ctx))
    );
  },
} satisfies ExportedHandler<Env>;
