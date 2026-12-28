import { httpResource } from '@angular/common/http';
import { Service } from '@angular/core';
import type { TMDBMovieGenreModel } from './model/movie-genre.model';
import { baseUrlApiV3 } from './resources/internal/base-urls.constant';

/**
 * TMDB's movie genres. They belong to no route: the navigation lists them on
 * every page, and a genre's list page takes its name from them. So they are
 * loaded once, here, by whoever asks first.
 */
@Service()
export class Genres {
  readonly list = httpResource<TMDBMovieGenreModel[]>(() => `${baseUrlApiV3}/genre/movie/list`, {
    parse: (raw) => (raw as { genres: TMDBMovieGenreModel[] }).genres,
  });
}
