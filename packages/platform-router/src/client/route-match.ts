import {
  PRIMARY_OUTLET,
  type Params,
  type Route,
  type Routes,
  type UrlSegment,
  type UrlSegmentGroup,
  type UrlTree,
  defaultUrlMatcher,
} from '@angular/router';
import { PlatformRouterSlot } from '../shared/shell';

/** The routes a URL leads to in the primary outlet, as far as they can be told ahead of a navigation. */
export interface MatchedRoutes {
  /** From the root down. */
  routes: Route[];
  /** The parameters their paths took from the URL. */
  params: Params;
  /** The part of the URL each of them took, in the same order. */
  segments: UrlSegment[][];
  /**
   * False when the last of them loads its children lazily and they are not
   * here yet: the routes below it are not known.
   */
  complete: boolean;
}

/**
 * Finds the routes a URL leads to without navigating to it: what the router's
 * own recognition does for the primary outlet, as far as it can be done from
 * the outside. Guards are not asked, so a route with `canMatch` counts as
 * matching; a navigation may still go elsewhere, and whoever goes by this has
 * to check again when it does.
 *
 * Null for a URL no route matches, and for one a `redirectTo` takes over:
 * where that leads is the router's to say.
 *
 * `childrenOf` gives the routes a `loadChildren` has brought, when they are
 * known.
 */
export function matchRoutes(
  config: Routes,
  tree: UrlTree,
  childrenOf: (route: Route) => Routes | undefined,
): MatchedRoutes | null {
  const group: UrlSegmentGroup = tree.root.children[PRIMARY_OUTLET] ?? tree.root;
  return matchIn(config, group.segments, group, childrenOf);
}

function matchIn(
  routes: Routes,
  segments: UrlSegment[],
  group: UrlSegmentGroup,
  childrenOf: (route: Route) => Routes | undefined,
): MatchedRoutes | null {
  for (const route of routes) {
    if ((route.outlet ?? PRIMARY_OUTLET) !== PRIMARY_OUTLET) {
      continue;
    }
    if (route.component === PlatformRouterSlot) {
      // Only a server's render of the shell takes it: see `platformRoutes()`.
      continue;
    }
    const consumed = consume(route, segments, group);
    if (consumed === null) {
      continue;
    }
    if (route.redirectTo !== undefined) {
      return null;
    }

    const own = segments.slice(0, consumed.count);
    const rest = segments.slice(consumed.count);
    const children = route.children ?? childrenOf(route);
    if (children === undefined) {
      if (route.loadChildren !== undefined) {
        return { routes: [route], params: consumed.params, segments: [own], complete: false };
      }
      if (rest.length === 0) {
        return { routes: [route], params: consumed.params, segments: [own], complete: true };
      }
      continue;
    }

    const below = matchIn(children, rest, group, childrenOf);
    if (below !== null) {
      return {
        routes: [route, ...below.routes],
        params: { ...consumed.params, ...below.params },
        segments: [own, ...below.segments],
        complete: below.complete,
      };
    }
    if (rest.length === 0 && (route.component ?? route.loadComponent) !== undefined) {
      return { routes: [route], params: consumed.params, segments: [own], complete: true };
    }
    // As the router does: on to the next route that may match.
  }
  return null;
}

/** How much of the URL a route takes, and the parameters it reads from that. */
function consume(
  route: Route,
  segments: UrlSegment[],
  group: UrlSegmentGroup,
): { count: number; params: Params } | null {
  if (route.path === '**') {
    return { count: segments.length, params: {} };
  }
  if (route.path === '') {
    // The router's own rule for a route without a path: it takes nothing, and
    // with `pathMatch: 'full'` there must be nothing left to take.
    return route.pathMatch === 'full' && (group.hasChildren() || segments.length > 0)
      ? null
      : { count: 0, params: {} };
  }
  const result = (route.matcher ?? defaultUrlMatcher)(segments, group, route);
  if (result === null) {
    return null;
  }
  const params: Params = {};
  for (const [name, segment] of Object.entries(result.posParams ?? {})) {
    params[name] = segment.path;
  }
  // Matrix parameters, which the router reads off the last segment a route took.
  Object.assign(params, result.consumed[result.consumed.length - 1]?.parameters);
  return { count: result.consumed.length, params };
}
