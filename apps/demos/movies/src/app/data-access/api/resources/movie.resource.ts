import { map, Observable } from 'rxjs';
import { TMDBMovieModel } from '../model/movie.model';
import { baseUrlApiV3 } from './internal/base-urls.constant';
import { inject, Service } from '@angular/core';
import { HttpClient } from '@angular/common/http';

const URL_MOVIE_QUERY = (query: string) => `${baseUrlApiV3}/search/movie?query=${query}`;

export type MovieResponse = TMDBMovieModel;

/**
 * The movie search of the "edit my list" page. What the pages show of a movie
 * is loaded by their routes: see the `*.resources.ts` files next to them.
 */
@Service()
export class MovieResource {
  private readonly http: HttpClient = inject(HttpClient);

  queryMovie = (query: string): Observable<MovieResponse[]> =>
    this.http
      .get<{ results: MovieResponse[] }>(URL_MOVIE_QUERY(query))
      .pipe(map((res) => res.results));
}
