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
 * It speaks for the route's component and for the pages inside it, and not
 * for a page around it: a child route that says it has a skeleton where its
 * own outlet changes, and the page as a whole has one when its outermost
 * route says it.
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

/** Whether a route puts a component in an outlet, loaded or still to load. */
function hasComponent(route: Route | null): boolean {
  return route != null && (route.component !== undefined || route.loadComponent !== undefined);
}

/**
 * Where a route level starts in a list of routes from the root down: the
 * place of the route whose component the outlet at `level` shows. 0 for the
 * root outlet's, whatever is above its route; -1 when the routes do not go
 * that deep.
 */
export function levelStart(routes: ReadonlyArray<Route | null>, level: number): number {
  if (level <= 0) {
    return 0;
  }
  let above = level;
  for (let index = 0; index < routes.length; index++) {
    if (hasComponent(routes[index] ?? null) && above-- === 0) {
      return index;
    }
  }
  return -1;
}

/**
 * Names the skeleton of the page a list of routes leads to: the routes' paths,
 * from the root down, and the values of the parameters the skeleton varies by.
 * Null when it has none.
 *
 * A route's `routeSkeleton()` speaks for its own component and for everything
 * inside it, and for nothing above it. So there is a skeleton when a route
 * says it that is the first with a component, or above that one: what is
 * rendered is then covered as a whole. A route further down that says it too
 * adds the parameters its own component varies by.
 *
 * For a `level` below the root outlet's, the skeleton is of that level alone:
 * only the routes from it down are asked, and the name says which level. A
 * page inside another can so have a skeleton where the page around it has
 * none.
 *
 * The browser and the server both work it out, from the same routes, and a
 * skeleton is only used where they agree.
 */
export function skeletonKey(
  routes: ReadonlyArray<Route | null>,
  params: Params,
  queryParams: Params,
  level = 0,
): string | null {
  const from = levelStart(routes, level);
  if (from < 0) {
    return null;
  }
  // The outermost component of what is rendered: the level's own, and for the
  // root outlet the first on the way down.
  const outermost = level > 0 ? from : routes.findIndex((route) => hasComponent(route));
  // A route without a component speaks for the ones under it, so those right
  // above the level's component are asked with it.
  let first = from;
  while (
    level > 0 &&
    first > 0 &&
    routes[first - 1] != null &&
    !hasComponent(routes[first - 1] ?? null)
  ) {
    first--;
  }
  let covered = false;
  const vary = new Set<string>();
  for (let index = first; index < routes.length; index++) {
    const options = skeletonOf(routes[index]);
    if (options === undefined) {
      continue;
    }
    covered ||= outermost < 0 || index <= outermost;
    for (const name of options.vary ?? []) {
      vary.add(name);
    }
  }
  if (!covered) {
    return null;
  }

  const path = routes
    // A route with a `matcher` has no path to go by.
    .map((route) => (route === null ? '' : (route.path ?? '*')))
    .filter((part) => part !== '')
    .join('/');
  const varied = [...vary]
    .sort()
    .map((name) => {
      const value: unknown = params[name] ?? queryParams[name];
      return `${encodeURIComponent(name)}=${encodeURIComponent(value === undefined || value === null ? '' : String(value as string))}`;
    })
    .join('&');
  // No path has a `#` in it, so no page's name is taken for a level's.
  const name = level > 0 ? `#${level}/${path}` : `/${path}`;
  return varied === '' ? name : `${name}?${varied}`;
}

/** The same, for the page a router state leads to in the primary outlet. */
export function skeletonKeyOf(root: ActivatedRouteSnapshot, level = 0): string | null {
  const routes: Array<Route | null> = [];
  let params: Params = {};
  let last = root;
  for (let route: ActivatedRouteSnapshot | undefined = root; route !== undefined;) {
    routes.push(route.routeConfig);
    params = { ...params, ...route.params };
    last = route;
    route = route.children.find((child) => child.outlet === 'primary');
  }
  return skeletonKey(routes, params, last.queryParams, level);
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
