import type { ImageDimensions } from '../images/image-dimensions.interface';
import { POSTER_GRID_SIZES, POSTER_GRID_SRCSET, W154H205 } from '../images/image-sizes';
import type { ImageTag } from '../../shared/cdk/image/image-tag.interface';
import { addImageTag } from '../../shared/cdk/image/image-tag.transform';
import type { TMDBMovieModel } from './model/movie.model';
import type { TMDBPaginateResult } from './paginate/paginate.interface';

/** A movie as a poster grid shows it: TMDB's movie with what its `<img>` needs. */
export type Movie = TMDBMovieModel & ImageTag;

/** One page of a list of movies: a category, a genre, a search, recommendations, a filmography. */
export type MoviePage = TMDBPaginateResult<Movie>;

/**
 * Turns TMDB's answer for a page of movies into what `ui-movie-list` shows.
 * It is the `parse` of every `httpResource` that loads such a page.
 *
 * The answer itself is left as it came: on the server it is also what travels
 * to the browser with the HTML.
 */
export function moviePage(dims: ImageDimensions = W154H205): (raw: unknown) => MoviePage {
  return (raw) => {
    const page = raw as TMDBPaginateResult<TMDBMovieModel>;
    return {
      ...page,
      results: page.results.map((movie) =>
        addImageTag(
          { ...movie },
          {
            pathProp: 'poster_path',
            dims,
            sizes: POSTER_GRID_SIZES,
            srcset: POSTER_GRID_SRCSET,
          },
        ),
      ),
    };
  };
}
