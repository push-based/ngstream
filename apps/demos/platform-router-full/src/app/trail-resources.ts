import { httpResource } from '@angular/common/http';
import { computed, inject } from '@angular/core';
import { ActivatedRoute, type ResourceContext, nonBlocking } from '@angular/router';
import { transferResources } from '@push-based/ngstream-platform-router';
import type {
  HutsResponse,
  RegionTrailsResponse,
  ReportsResponse,
  TodayResponse,
  TrailResponse,
  TrailsResponse,
} from './demo-backend';

/**
 * What the catalogue's route loads. `nonBlocking()`: the router shows the page
 * without waiting for it, and the page shows a skeleton until it is here.
 */
export function catalogResources() {
  return {
    trails: nonBlocking(httpResource<TrailsResponse>(() => '/api/trails')),
  };
}

/**
 * What the `trail/:id` route loads: the trail, and what walkers said about it,
 * which takes longer. Neither holds the navigation up, so the route has a
 * skeleton: what its page shows before either has answered is the same for
 * every trail.
 */
export function trailResources({ params }: ResourceContext) {
  // `computed()`, so a navigation that changes something else in the URL, the
  // query for one, does not load the trail again.
  const id = computed(() => params()['id'] as string);
  return {
    // `null` is the API's answer for an id there is no trail for.
    trail: nonBlocking(httpResource<TrailResponse | null>(() => `/api/trails/${id()}`)),
    reports: nonBlocking(httpResource<ReportsResponse | null>(() => `/api/trails/${id()}/reports`)),
  };
}

/**
 * What the `today` route loads. Not `nonBlocking()`: the router waits for it,
 * so the page is never shown without it, and needs no skeleton. The server
 * waits for it too before it sends the page, and `transferResources()` sends
 * its value along, so the browser's resource starts with it and does not load.
 */
export const todayResources = transferResources(() => ({
  today: httpResource<TodayResponse>(() => '/api/today'),
}));

/**
 * What the page inside a region's page loads when it lists the trails. It does
 * not hold the navigation up, so this route has a skeleton too. `slug` is the
 * parameter of the route above: the router passes it down (see
 * `paramsInheritanceStrategy` in `app.config.ts`).
 */
export function regionTrailsResources({ params }: ResourceContext) {
  const slug = computed(() => params()['slug'] as string);
  return {
    trails: nonBlocking(httpResource<RegionTrailsResponse>(() => `/api/regions/${slug()}/trails`)),
  };
}

/**
 * What the page inside a region's page loads when it lists the huts. The
 * router waits for it, as it does for `todayResources`.
 */
export const regionHutsResources = transferResources(({ params }: ResourceContext) => {
  const slug = computed(() => params()['slug'] as string);
  return {
    huts: httpResource<HutsResponse>(() => `/api/regions/${slug()}/huts`),
  };
});

/**
 * A route's resources, for its page. The router binds the ones it waits for to
 * the page's inputs; one that is `nonBlocking()` is read off the route.
 */
export function routeResources<T extends (...args: never[]) => object>(): ReturnType<T> {
  return inject(ActivatedRoute).resources as unknown as ReturnType<T>;
}
