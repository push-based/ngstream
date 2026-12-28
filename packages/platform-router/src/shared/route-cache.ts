import type { ActivatedRouteSnapshot, Route } from '@angular/router';

/** What a route says about how long its rendered page holds. */
export interface RouteCacheOptions {
  /**
   * For how many seconds what the server rendered for a URL of this route may
   * be sent again, to anyone who asks for that URL. `0` keeps nothing.
   */
  maxAge: number;
}

/** Under a symbol, so it is in nobody's way in a route's `data`. */
const CACHE = Symbol('routeCache');

/**
 * Says of a route, in its `data`, that what the server renders for one of its
 * URLs is the same for everyone who asks, and for how long it holds.
 *
 * ```ts
 * {
 *   path: 'movie/:id',
 *   component: MoviePage,
 *   resources: movieResources,
 *   data: routeCache({ maxAge: 300 }),
 * }
 * ```
 *
 * The server's fragment handler then keeps its answer for a URL that long: the
 * next request for it is answered from what was kept, and no application is
 * started. Requests that arrive while the first render is still going are
 * answered by that render.
 *
 * One thing has to hold for the route, and it cannot be checked for you: the
 * page shows nothing of who is asking. No name, no basket, nothing read from
 * a cookie.
 *
 * On a route without a component it speaks for the routes under it, down to
 * the first that has one. A fragment that holds several routed components,
 * one inside the other's outlet, is kept when each of them says so, for the
 * shortest of their times.
 *
 * Spread it to have `data` of your own next to it, or `routeSkeleton()`.
 */
export function routeCache(options: RouteCacheOptions): Record<symbol, RouteCacheOptions> {
  return { [CACHE]: options };
}

function cacheOf(route: Route | null | undefined): RouteCacheOptions | undefined {
  const data: unknown = route?.data;
  return typeof data === 'object' && data !== null
    ? (data as Record<symbol, RouteCacheOptions | undefined>)[CACHE]
    : undefined;
}

/**
 * For how many seconds the page a router state leads to may be kept, in the
 * primary outlet from below the root: the shortest time its routed components
 * give, and 0 when one of them gives none.
 *
 * For a `level` below the root outlet's, only the components from that level
 * down are asked: what is above them is not in the fragment.
 */
export function lifetimeOf(root: ActivatedRouteSnapshot, level = 0): number {
  let lifetime: number | null = null;
  // What a route without a component said for the ones under it.
  let inherited: RouteCacheOptions | undefined;
  let above = level;
  for (
    let route = root.children.find((child) => child.outlet === 'primary');
    route !== undefined;
    route = route.children.find((child) => child.outlet === 'primary')
  ) {
    const own = cacheOf(route.routeConfig) ?? inherited;
    if (route.component === null) {
      inherited = own;
      continue;
    }
    inherited = undefined;
    if (above > 0) {
      // A component the fragment does not hold has no say in how long it is kept.
      above--;
      continue;
    }
    const maxAge = Number(own?.maxAge);
    if (!(maxAge > 0)) {
      return 0;
    }
    lifetime = lifetime === null ? maxAge : Math.min(lifetime, maxAge);
  }
  return lifetime ?? 0;
}
