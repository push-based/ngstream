import { httpResource, type HttpResourceRequest } from '@angular/common/http';
import { computed, linkedSignal, type Resource, type Signal } from '@angular/core';

/** One page of a list, as TMDB sends it. */
interface Page<T> {
  results: T[];
  total_pages: number;
}

/** A list that grows as it is scrolled. */
export interface PagedList<T> {
  /** Everything that is here, in order. */
  items: Signal<T[]>;
  /** Whether the next page is on its way. */
  loadingMore: Signal<boolean>;
  /** Asks for the next page, if there is one and none is on its way. */
  loadNext(): void;
}

/**
 * A list whose first page is somebody else's and whose next pages are loaded
 * here, one each time `loadNext()` is called:
 *
 * ```ts
 * protected readonly list = pagedList(
 *   this.resources.movies,
 *   (page) => movieListRequest(this.type(), this.identifier(), page),
 *   moviePage(),
 * );
 * ```
 *
 * The first page is the route's resource, so the server renders it and the
 * browser gets it with the HTML. The pages after it are only ever wanted in
 * the browser, once somebody scrolls.
 *
 * When the first page changes (another genre, another movie), the list starts
 * over with it.
 *
 * Call it where `inject()` works: it creates an `httpResource`.
 */
export function pagedList<T extends { id: number }>(
  first: Resource<Page<T> | undefined>,
  requestFor: (page: number) => HttpResourceRequest | undefined,
  parse: (raw: unknown) => Page<T>,
): PagedList<T> {
  const firstPage = computed(() => (first.hasValue() ? first.value() : undefined));

  // The request for the page that is wanted next. None until somebody asks,
  // and none again when the first page changes.
  const request = linkedSignal<Page<T> | undefined, HttpResourceRequest | undefined>({
    source: firstPage,
    computation: () => undefined,
  });
  const next = httpResource<Page<T>>(() => request(), { parse });

  // The pages after the first that have arrived, in order.
  const later = linkedSignal<{ first?: Page<T>; arrived?: Page<T> }, Page<T>[]>({
    source: () => ({ first: firstPage(), arrived: next.hasValue() ? next.value() : undefined }),
    computation: ({ first, arrived }, previous) => {
      if (previous === undefined || previous.source.first !== first) {
        return [];
      }
      return arrived === undefined || previous.value.includes(arrived)
        ? previous.value
        : [...previous.value, arrived];
    },
  });

  const items = computed(() => {
    const seen = new Set<number>();
    return [firstPage(), ...later()]
      .flatMap((page) => page?.results ?? [])
      .filter((item) => {
        // TMDB's pages overlap when a list changes between two requests.
        const isNew = !seen.has(item.id);
        seen.add(item.id);
        return isNew;
      });
  });

  return {
    items,
    loadingMore: next.isLoading,
    loadNext: () => {
      const start = firstPage();
      if (start === undefined || next.isLoading()) {
        return;
      }
      // Reading `later` takes in a page that has just arrived, so the count is right.
      const loaded = 1 + later().length;
      if (loaded < start.total_pages) {
        request.set(requestFor(loaded + 1));
      }
    },
  };
}
