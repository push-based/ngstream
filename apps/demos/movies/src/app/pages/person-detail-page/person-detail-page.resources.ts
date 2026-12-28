import { httpResource, type HttpResourceRequest } from '@angular/common/http';
import { computed } from '@angular/core';
import { nonBlocking, type Params, type ResourceContext } from '@angular/router';
import type { TMDBPersonModel } from '../../data-access/api/model/person.model';
import { type MoviePage, moviePage } from '../../data-access/api/movie-page';
import { baseUrlApiV3 } from '../../data-access/api/resources/internal/base-urls.constant';
import { type MoviesSortValue, SORT_VALUES } from '../../data-access/api/sort/sort.data';
import {
  DETAIL_POSTER_SIZES,
  DETAIL_POSTER_SRCSET,
  W300H450,
} from '../../data-access/images/image-sizes';
import { formatDate } from '../../shared/cdk/format/format';
import type { ImageTag } from '../../shared/cdk/image/image-tag.interface';
import { addImageTag } from '../../shared/cdk/image/image-tag.transform';

/** The facts in the hero's meta line. Each is empty when TMDB has no value. */
export interface PersonMeta {
  /** e.g. "Acting". */
  department: string;
  /** e.g. "Born 18 December 1963". */
  born: string;
  /** e.g. "Died 4 April 2023"; empty for living people. */
  died: string;
  /** e.g. "Shawnee, Oklahoma, USA". */
  birthplace: string;
}

/** A person as their page shows them. */
export type PersonDetail = TMDBPersonModel & ImageTag & { meta: PersonMeta };

/**
 * How the filmography is sorted: what `?sort_by=` names, or the first option.
 * The order is in the URL, so the route's resource can load the list for it.
 */
export function sortingOf(queryParams: Params): MoviesSortValue {
  return SORT_VALUES.find((option) => option.value === queryParams['sort_by']) ?? SORT_VALUES[0];
}

/** The request for one page of a person's filmography, in one order. */
export function filmographyRequest(
  id: string,
  sorting: MoviesSortValue,
  page: number,
): HttpResourceRequest {
  return {
    url: `${baseUrlApiV3}/discover/movie`,
    params: { page, sort_by: sorting.value, with_cast: id },
  };
}

/**
 * What the `detail/person/:identifier` route loads: the person, and the first
 * page of their filmography. Neither holds the navigation up, so the route
 * has a skeleton.
 */
export function personDetailResources({ params, queryParams }: ResourceContext) {
  // Each a `computed`, so that another order loads the list again and not the person.
  const id = computed(() => params()['identifier'] as string);
  const sorting = computed(() => sortingOf(queryParams()));
  return {
    person: nonBlocking(
      httpResource<PersonDetail>(() => `${baseUrlApiV3}/person/${id()}`, {
        parse: toPersonDetail,
      }),
    ),
    movies: nonBlocking(
      httpResource<MoviePage>(() => filmographyRequest(id(), sorting(), 1), {
        parse: moviePage(W300H450),
      }),
    ),
  };
}

function toPersonDetail(raw: unknown): PersonDetail {
  const person = raw as TMDBPersonModel;
  const born = formatDate(person.birthday);
  const died = formatDate(person.deathday);
  return addImageTag(
    {
      ...person,
      meta: {
        department: person.known_for_department ?? '',
        born: born && `Born ${born}`,
        died: died && `Died ${died}`,
        birthplace: person.place_of_birth ?? '',
      },
    },
    {
      pathProp: 'profile_path',
      dims: W300H450,
      sizes: DETAIL_POSTER_SIZES,
      srcset: DETAIL_POSTER_SRCSET,
    },
  );
}
