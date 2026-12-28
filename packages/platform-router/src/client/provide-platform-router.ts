import { type EnvironmentProviders, InjectionToken, makeEnvironmentProviders } from '@angular/core';
import { RouteReuseStrategy } from '@angular/router';
import { PlatformRouteReuseStrategy } from './route-reuse';
import type { RenderOnChoice } from './render-on';
import type { SpeculateChoice } from './speculate';

export interface PlatformRouterOptions {
  /**
   * Who renders the next page when nothing more specific says: not the
   * navigation, the route, the outlet or `platformRoutes()`. Default:
   * `server`, a fragment for every navigation.
   */
  renderOn?: RenderOnChoice;
  /**
   * When the links with the `speculate` attribute have their page fetched
   * ahead of a click, when neither the link nor its route says: `visible`,
   * `hover` or `never`, for the route's skeleton and for the page each or for
   * both. Default: `visible`.
   */
  speculate?: SpeculateChoice;
  /**
   * What `hover` comes to where nothing can hover, as on a phone or a tablet:
   * `visible` fetches for such a link when it is in view, `never` leaves it
   * at the click. A touch is not a hover: it comes with the click, or with a
   * scroll. Default: `visible`.
   */
  speculateWithoutHover?: 'visible' | 'never';
  /**
   * How many pages are rendered ahead at once. A link that asks while that
   * many are on their way waits for one of them to finish. A skeleton does not
   * count: there is one for a route. Default: 4.
   */
  speculateAtOnce?: number;
  /**
   * How many pages that were rendered ahead are kept, each until its time is
   * up. With one more, the one that was wanted longest ago and that no link in
   * view wants now goes; when every one is still wanted, the next link goes
   * without. A page that went is asked for again when a link to it is seen
   * again, so this is best a few times what one page has links for. They are
   * held in memory: a page is as large as its fragment. Default: 100.
   */
  speculateKept?: number;
}

/** What `providePlatformRouter()` was given; nothing, without it. */
export const PLATFORM_ROUTER_OPTIONS = new InjectionToken<PlatformRouterOptions>(
  'PLATFORM_ROUTER_OPTIONS',
  { providedIn: 'root', factory: () => ({}) },
);

/**
 * Configures the platform router for the app:
 *
 * ```ts
 * providers: [
 *   provideRouter(platformRoutes(routes)),
 *   providePlatformRouter({ renderOn: serverUntilLoaded }),
 * ]
 * ```
 *
 * The platform router works without it, with the defaults, except for routes
 * that say `pagePerUrl()`: this is where the router is told not to keep their
 * component from one URL to the next (`PlatformRouteReuseStrategy`). An app
 * with a `RouteReuseStrategy` of its own provides that after this, and asks
 * `keepsPage()` in it.
 */
export function providePlatformRouter(options: PlatformRouterOptions = {}): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: PLATFORM_ROUTER_OPTIONS, useValue: options },
    { provide: RouteReuseStrategy, useClass: PlatformRouteReuseStrategy },
  ]);
}
