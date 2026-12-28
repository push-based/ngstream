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
import {
  formatDate,
  formatRating,
  formatRuntime,
  formatYear,
} from '../../shared/cdk/format/format';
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

/** A review as the reviews page shows it. */
export interface MovieReview {
  id: string;
  author: string;
  /** The author's own vote out of 10, or empty when they gave none. */
  rating: string;
  /** "18 December 1963", or empty. */
  date: string;
  /** The day it was written, `YYYY-MM-DD`, for `<time datetime>`. */
  day: string;
  /** The first lines of the review. The whole of it is at `url`. */
  excerpt: string;
  /** Whether `excerpt` is the whole review. */
  whole: boolean;
  /** The review on TMDB. */
  url: string;
}

/**
 * How many cast members the cast row shows: the top-billed ones, in TMDB's
 * billing order. Long ensembles list 70+ people, most of them uncredited
 * extras nobody scrolls to.
 */
const TOP_BILLED_CAST = 20;

/** How many reviews the page shows, and how much of each. The rest is on TMDB. */
const REVIEWS_SHOWN = 6;
const REVIEW_EXCERPT = 600;

const movieUrl = (id: string): string => `${baseUrlApiV3}/movie/${id}`;

/** The request for one page of "More like this". */
export function recommendationsRequest(id: string, page: number): HttpResourceRequest {
  return {
    url: `${movieUrl(id)}/recommendations`,
    params: { page, sort_by: 'popularity.desc' },
  };
}

/**
 * What the `detail/movie/:identifier` route loads: the movie. The pages inside
 * the movie's page, its cast, its reviews and the films like it, are routes of
 * their own below this one, each with what it shows (see the functions below).
 *
 * None of them holds the navigation up (`nonBlocking()`), so each route has a
 * skeleton: what its page shows before the answer is here is the same for
 * every movie.
 */
export function movieDetailResources({ params }: ResourceContext) {
  // A `computed`, so that a navigation that keeps the movie loads nothing again:
  // a click from its cast to its reviews, for one.
  const id = computed(() => params()['identifier'] as string);
  return {
    movie: nonBlocking(
      httpResource<MovieDetail>(
        () => ({ url: movieUrl(id()), params: { append_to_response: 'videos' } }),
        { parse: toMovieDetail },
      ),
    ),
  };
}

/** The cast of a movie: the page inside the movie's page that is shown first. */
export function movieCastResources({ params }: ResourceContext) {
  // The movie is the route's above this one: `paramsInheritanceStrategy: 'always'`.
  const id = computed(() => params()['identifier'] as string);
  return {
    cast: nonBlocking(
      httpResource<MovieCast[]>(() => `${movieUrl(id())}/credits`, { parse: toTopBilledCast }),
    ),
  };
}

/** What people wrote about a movie: `detail/movie/:identifier/reviews`. */
export function movieReviewsResources({ params }: ResourceContext) {
  const id = computed(() => params()['identifier'] as string);
  return {
    reviews: nonBlocking(
      httpResource<MovieReview[]>(() => `${movieUrl(id())}/reviews`, { parse: toReviews }),
    ),
  };
}

/** The first page of "More like this": `detail/movie/:identifier/similar`. */
export function movieSimilarResources({ params }: ResourceContext) {
  const id = computed(() => params()['identifier'] as string);
  return {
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

/** A review as TMDB sends it: the fields the page uses. */
interface TMDBReview {
  id: string;
  author: string;
  author_details?: { rating?: number | null };
  content: string;
  created_at: string;
  url: string;
}

function toReviews(raw: unknown): MovieReview[] {
  const { results } = raw as { results?: TMDBReview[] };
  return (results ?? []).slice(0, REVIEWS_SHOWN).map((review) => {
    // TMDB's reviews are Markdown with the odd tag in it. The page shows text.
    const text = review.content
      .replace(/<[^>]+>/g, '')
      .replace(/[*_#>`]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const whole = text.length <= REVIEW_EXCERPT;
    const day = review.created_at?.slice(0, 10) ?? '';
    const rating = review.author_details?.rating;
    return {
      id: review.id,
      author: review.author,
      rating: typeof rating === 'number' && rating > 0 ? String(rating) : '',
      date: formatDate(day),
      day,
      excerpt: whole ? text : `${cutAtAWord(text, REVIEW_EXCERPT)}…`,
      whole,
      url: review.url,
    };
  });
}

/** The first `length` characters, without the word that would be cut in two. */
function cutAtAWord(text: string, length: number): string {
  const end = text.lastIndexOf(' ', length);
  return text.slice(0, end > 0 ? end : length);
}
