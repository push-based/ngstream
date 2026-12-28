import { inject, type Signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, type Params } from '@angular/router';

/**
 * A route's resources, for its page:
 *
 * ```ts
 * private readonly resources = routeResources<typeof movieDetailResources>();
 * protected readonly movie = this.resources.movie;
 * ```
 *
 * The router binds the resources it waits for to the page's inputs. One that
 * is `nonBlocking()`, as all of this app's are, is read off the route.
 */
export function routeResources<T extends (...args: never[]) => object>(): ReturnType<T> {
  return inject(ActivatedRoute).resources as unknown as ReturnType<T>;
}

/** The parameters of the page's route, as they are now. */
export function routeParams(): Signal<Params> {
  const route = inject(ActivatedRoute);
  return toSignal(route.params, { initialValue: route.snapshot.params });
}

/** The same for the query: `?sort_by=…`. */
export function routeQueryParams(): Signal<Params> {
  const route = inject(ActivatedRoute);
  return toSignal(route.queryParams, { initialValue: route.snapshot.queryParams });
}
