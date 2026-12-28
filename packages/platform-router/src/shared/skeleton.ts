import type { ActivatedRouteSnapshot, Params, Route } from '@angular/router';

/** What a route says about its skeleton. */
export interface RouteSkeletonOptions {
  /**
   * The parameters the skeleton is not the same for: of the route's path, or
   * of the query. One skeleton is kept for each set of their values. Without
   * it there is one for the route, whatever its URL.
   *
   * ```ts
   * // `/list/category/popular` has a billboard, `/list/search/alien` has none.
   * { path: 'list/:type/:identifier', data: routeSkeleton({ vary: ['type'] }) }
   * ```
   */
  vary?: readonly string[];
}

/** Under a symbol, so it is in nobody's way in a route's `data`. */
const SKELETON = Symbol('routeSkeleton');

/**
 * Says of a route, in its `data`, that its page has a skeleton: what it shows
 * while its data loads is the same for every URL that leads to the route.
 *
 * ```ts
 * {
 *   path: 'movie/:id',
 *   component: MoviePage,
 *   resources: movieResources,
 *   data: routeSkeleton(),
 * }
 * ```
 *
 * The server can then render the page in two halves. The skeleton is the
 * routed component as it is before any request has been answered, with each
 * `@defer` block showing its `@placeholder`: one is enough for the route, so
 * it is rendered once and kept. The content is the blocks, for one URL. A
 * browser that has the skeleton shows it the moment a link is clicked, and
 * the content is streamed into it.
 *
 * Two things have to hold for the route, and the second cannot be checked for
 * you:
 *
 *  - its navigation does not wait for data. A guard, a `resolve` or a resource
 *    that is not `nonBlocking()` would wait for a request the skeleton's
 *    render never makes;
 *  - nothing outside its `@defer` blocks shows the URL: no id in a heading,
 *    no class by a parameter. What does differ by a parameter goes in `vary`.
 *
 * Spread it to have `data` of your own next to it.
 */
export function routeSkeleton(
  options: RouteSkeletonOptions = {},
): Record<symbol, RouteSkeletonOptions> {
  return { [SKELETON]: options };
}

function skeletonOf(route: Route | null | undefined): RouteSkeletonOptions | undefined {
  const data: unknown = route?.data;
  return typeof data === 'object' && data !== null
    ? (data as Record<symbol, RouteSkeletonOptions | undefined>)[SKELETON]
    : undefined;
}

/**
 * Names the skeleton of the page a list of routes leads to: the routes' paths,
 * from the root down, and the values of the parameters the skeleton varies by.
 * Null when none of them says it has one. The nearest to the page decides.
 *
 * The browser and the server both work it out, from the same routes, and a
 * skeleton is only used where they agree.
 */
export function skeletonKey(
  routes: ReadonlyArray<Route | null>,
  params: Params,
  queryParams: Params,
): string | null {
  let options: RouteSkeletonOptions | undefined;
  for (let index = routes.length - 1; index >= 0 && options === undefined; index--) {
    options = skeletonOf(routes[index]);
  }
  if (options === undefined) {
    return null;
  }

  const path = routes
    // A route with a `matcher` has no path to go by.
    .map((route) => (route === null ? '' : (route.path ?? '*')))
    .filter((part) => part !== '')
    .join('/');
  const varied = [...(options.vary ?? [])]
    .sort()
    .map((name) => {
      const value: unknown = params[name] ?? queryParams[name];
      return `${encodeURIComponent(name)}=${encodeURIComponent(value === undefined || value === null ? '' : String(value as string))}`;
    })
    .join('&');
  return varied === '' ? `/${path}` : `/${path}?${varied}`;
}

/** The same, for the page a router state leads to in the primary outlet. */
export function skeletonKeyOf(root: ActivatedRouteSnapshot): string | null {
  const routes: Array<Route | null> = [];
  let params: Params = {};
  let last = root;
  for (let route: ActivatedRouteSnapshot | undefined = root; route !== undefined;) {
    routes.push(route.routeConfig);
    params = { ...params, ...route.params };
    last = route;
    route = route.children.find((child) => child.outlet === 'primary');
  }
  return skeletonKey(routes, params, last.queryParams);
}

/**
 * A short name for a text, the same wherever it is worked out: FNV-1a, in 32
 * bits. It tells two skeletons apart; it keeps no secret.
 */
export function fingerprint(...texts: string[]): string {
  let hash = 0x811c9dc5;
  for (const text of texts) {
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    // So that ['ab', 'c'] and ['a', 'bc'] differ.
    hash ^= 0xff;
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}
