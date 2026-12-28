import { httpResource, type HttpResourceRequest } from '@angular/common/http';
import { computed } from '@angular/core';
import { nonBlocking, type ResourceContext } from '@angular/router';
import type { TMDBMovieCastModel } from '../../data-access/api/model/movie-credits.model';
import type { TMDBMovieDetailsModel } from '../../data-access/api/model/movie-details.model';
import { type MoviePage, moviePage } from '../../data-access/api/movie-page';
import { baseUrlApiV3 } from '../../data-access/api/resources/internal/base-urls.constant';
import {
  CAST_PHOTO_SIZES,
  CAST_PHOTO_SRCSET,
  DETAIL_POSTER_SIZES,
  DETAIL_POSTER_SRCSET,
  W185H278,
  W300H450,
} from '../../data-access/images/image-sizes';
import { formatRating, formatRuntime, formatYear } from '../../shared/cdk/format/format';
import type { ImageTag } from '../../shared/cdk/image/image-tag.interface';
import { addImageTag } from '../../shared/cdk/image/image-tag.transform';

/** The facts in the hero's meta line. Each is empty when TMDB has no value. */
export interface MovieMeta {
  /** Average vote out of 10, to one decimal. */
  rating: string;
  year: string;
  /** e.g. "2h 19m". */
  runtime: string;
  /** The first spoken language, in English, e.g. "English". */
  language: string;
}

/** A movie as its page shows it. */
export type MovieDetail = TMDBMovieDetailsModel &
  ImageTag & {
    meta: MovieMeta;
    /** The first trailer's embed URL, or `false` when TMDB lists none. */
    videoUrl: string | false;
    /** The movie's IMDb page. */
    imdbUrl: string;
  };

export type MovieCast = TMDBMovieCastModel & ImageTag;

/**
 * How many cast members the cast row shows: the top-billed ones, in TMDB's
 * billing order. Long ensembles list 70+ people, most of them uncredited
 * extras nobody scrolls to.
 */
const TOP_BILLED_CAST = 20;

const movieUrl = (id: string): string => `${baseUrlApiV3}/movie/${id}`;

/** The request for one page of "More like this". */
export function recommendationsRequest(id: string, page: number): HttpResourceRequest {
  return {
    url: `${movieUrl(id)}/recommendations`,
    params: { page, sort_by: 'popularity.desc' },
  };
}

/**
 * What the `detail/movie/:identifier` route loads: the movie, its cast and
 * the first page of "More like this". Three requests of their own speed, and
 * a `@defer` block of the page for each.
 *
 * None of them holds the navigation up (`nonBlocking()`), so the route has a
 * skeleton: what its page shows before any of them has answered is the same
 * for every movie.
 */
export function movieDetailResources({ params }: ResourceContext) {
  // A `computed`, so that a navigation that keeps the movie loads nothing again.
  const id = computed(() => params()['identifier'] as string);
  return {
    movie: nonBlocking(
      httpResource<MovieDetail>(
        () => ({ url: movieUrl(id()), params: { append_to_response: 'videos' } }),
        { parse: toMovieDetail },
      ),
    ),
    cast: nonBlocking(
      httpResource<MovieCast[]>(() => `${movieUrl(id())}/credits`, { parse: toTopBilledCast }),
    ),
    recommendations: nonBlocking(
      httpResource<MoviePage>(() => recommendationsRequest(id(), 1), { parse: moviePage() }),
    ),
  };
}

function toMovieDetail(raw: unknown): MovieDetail {
  const movie = raw as TMDBMovieDetailsModel;
  const trailer = movie.videos?.results?.[0]?.key;
  return addImageTag(
    {
      ...movie,
      meta: {
        rating: formatRating(movie.vote_average, movie.vote_count),
        year: formatYear(movie.release_date),
        runtime: formatRuntime(movie.runtime),
        language: movie.spoken_languages?.[0]?.english_name ?? '',
      },
      videoUrl: trailer ? `https://www.youtube.com/embed/${trailer}` : false,
      imdbUrl: `https://www.imdb.com/title/${movie.imdb_id}`,
    },
    {
      pathProp: 'poster_path',
      dims: W300H450,
      sizes: DETAIL_POSTER_SIZES,
      srcset: DETAIL_POSTER_SRCSET,
    },
  );
}

function toTopBilledCast(raw: unknown): MovieCast[] {
  const { cast } = raw as { cast: TMDBMovieCastModel[] };
  return cast.slice(0, TOP_BILLED_CAST).map((member) =>
    addImageTag(
      { ...member },
      {
        pathProp: 'profile_path',
        dims: W185H278,
        sizes: CAST_PHOTO_SIZES,
        srcset: CAST_PHOTO_SRCSET,
      },
    ),
  );
}
