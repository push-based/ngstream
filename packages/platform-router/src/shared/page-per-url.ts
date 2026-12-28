import type { ActivatedRouteSnapshot, Route, UrlSegment } from '@angular/router';

/** Under a symbol, so it is in nobody's way in a route's `data`. */
const PAGE_PER_URL = Symbol('pagePerUrl');

/**
 * Says of a route, in its `data`, that each of its URLs is a page of its own:
 *
 * ```ts
 * {
 *   path: 'list/:type/:identifier',
 *   component: ListPage,
 *   resources: listResources,
 *   data: { ...routeSkeleton(), ...pagePerUrl() },
 * }
 * ```
 *
 * Angular's router keeps a route's component when a navigation leads to the
 * same route with other parameters, as from `/list/genre/18` to
 * `/list/genre/35`. The component takes the new parameters, and the browser
 * loads the new data: there is no new component for the server to render, so
 * nothing can be fetched ahead for such a link either.
 *
 * With `pagePerUrl()` the router does not keep it. The navigation puts a new
 * component in the outlet, as it does between two routes, so the server
 * renders the page, a link to it can have it fetched ahead, and the route's
 * skeleton is shown the moment it is clicked.
 *
 * What counts is the part of the URL the route's own path takes, with its
 * matrix parameters. A navigation that changes only the query, or only a page
 * inside this one, keeps the component as before.
 *
 * It needs `providePlatformRouter()` in the app's providers: that is where the
 * router is told. An app with a `RouteReuseStrategy` of its own asks
 * `keepsPage()` there.
 *
 * Spread it to have `data` of your own next to it.
 */
export function pagePerUrl(): Record<symbol, true> {
  return { [PAGE_PER_URL]: true };
}

/** Whether a route says that each of its URLs is a page of its own. */
export function isPagePerUrl(route: Route | null | undefined): boolean {
  const data: unknown = route?.data;
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as Record<symbol, unknown>)[PAGE_PER_URL] === true
  );
}

/** Whether two routes took the same part of the URL: the same paths, with the same matrix parameters. */
export function sameSegments(one: readonly UrlSegment[], other: readonly UrlSegment[]): boolean {
  return (
    one.length === other.length &&
    one.every((segment, index) => {
      const against = other[index] as UrlSegment;
      const names = Object.keys(segment.parameters);
      return (
        segment.path === against.path &&
        names.length === Object.keys(against.parameters).length &&
        names.every((name) => segment.parameters[name] === against.parameters[name])
      );
    })
  );
}

/**
 * Whether the router may keep the component of a route a navigation leads to,
 * as far as `pagePerUrl()` goes: true for a route that does not say it, and
 * for one that does when its part of the URL is what it was.
 *
 * For a `RouteReuseStrategy` of your own:
 *
 * ```ts
 * override shouldReuseRoute(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot) {
 *   return super.shouldReuseRoute(future, curr) && keepsPage(future, curr);
 * }
 * ```
 */
export function keepsPage(future: ActivatedRouteSnapshot, curr: ActivatedRouteSnapshot): boolean {
  return !isPagePerUrl(future.routeConfig) || sameSegments(future.url, curr.url);
}
