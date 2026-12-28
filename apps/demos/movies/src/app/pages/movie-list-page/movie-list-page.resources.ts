import { httpResource, type HttpResourceRequest } from '@angular/common/http';
import { computed } from '@angular/core';
import { nonBlocking, type ResourceContext } from '@angular/router';
import { type MoviePage, moviePage } from '../../data-access/api/movie-page';
import { baseUrlApiV3 } from '../../data-access/api/resources/internal/base-urls.constant';

/**
 * The request for one page of the list a `list/:type/:identifier` URL names:
 * a TMDB category (`popular`), a genre by its id, or a search.
 */
export function movieListRequest(
  type: string,
  identifier: string,
  page: number,
): HttpResourceRequest | undefined {
  switch (type) {
    case 'category':
      return {
        url: `${baseUrlApiV3}/movie/${identifier}`,
        params: { page, sort_by: 'popularity.desc' },
      };
    case 'genre':
      return {
        url: `${baseUrlApiV3}/discover/movie`,
        params: { page, sort_by: 'popularity.desc', with_genres: identifier },
      };
    case 'search':
      return { url: `${baseUrlApiV3}/search/movie`, params: { query: identifier, page } };
    default:
      return undefined;
  }
}

/**
 * What the `list/:type/:identifier` route loads: the first page of its list.
 * `nonBlocking()`, so the router shows the page without waiting and the page
 * shows its skeleton until the movies are here. The pages after the first are
 * the page component's: see `pagedList()`.
 */
export function movieListResources({ params }: ResourceContext) {
  // Each a `computed`, so that a navigation that keeps the list loads nothing again.
  const type = computed(() => params()['type'] as string);
  const identifier = computed(() => params()['identifier'] as string);
  return {
    movies: nonBlocking(
      httpResource<MoviePage>(() => movieListRequest(type(), identifier(), 1), {
        parse: moviePage(),
      }),
    ),
  };
}
