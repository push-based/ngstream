import { Location } from '@angular/common';
import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FastSvgComponent } from '@push-based/ngx-fast-svg';
import { W300H450 } from '../../data-access/images/image-sizes';
import { moviePage } from '../../data-access/api/movie-page';
import { type MoviesSortValue, SORT_VALUES } from '../../data-access/api/sort/sort.data';
import { pagedList } from '../../shared/cdk/paged-list';
import { PageTitle } from '../../shared/router/page-title';
import { routeParams, routeQueryParams, routeResources } from '../../shared/router/route-resources';
import { DetailHeroComponent } from '../../ui/pattern/detail-hero/detail-hero.component';
import { DetailSkeletonComponent } from '../../ui/pattern/detail-hero/detail-skeleton.component';
import { MovieListSkeletonComponent } from '../../ui/pattern/movie-list/movie-list-skeleton.component';
import { MovieListComponent } from '../../ui/pattern/movie-list/movie-list.component';
import {
  filmographyRequest,
  type personDetailResources,
  sortingOf,
} from './person-detail-page.resources';

/**
 * Biographies longer than this many characters start clamped to a few lines
 * behind a "Read more" toggle; shorter ones show in full with no toggle.
 */
const LONG_BIOGRAPHY_LENGTH = 600;

/**
 * One person. Their data is the route's: the person and the first page of
 * their filmography (see `personDetailResources`), a `@defer` block each.
 *
 * How the filmography is sorted is in the URL (`?sort_by=`), so that the
 * route's resource can load it in that order: choosing another order is a
 * navigation to the same page, and the list block shows its skeleton while the
 * browser loads it.
 */
@Component({
  imports: [
    DetailHeroComponent,
    DetailSkeletonComponent,
    MovieListComponent,
    MovieListSkeletonComponent,
    FastSvgComponent,
  ],
  selector: 'ct-person',
  templateUrl: './person-detail-page.component.html',
  styleUrl: './person-detail-page.component.scss',
})
export default class PersonDetailPageComponent {
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly pageTitle = inject(PageTitle);
  private readonly resources = routeResources<typeof personDetailResources>();
  private readonly params = routeParams();
  private readonly queryParams = routeQueryParams();

  protected readonly person = this.resources.person;
  protected readonly movies = this.resources.movies;

  protected readonly sortOptions = SORT_VALUES;
  protected readonly activeSorting = computed(() => sortingOf(this.queryParams()));
  protected readonly sortingOpen = signal(false);

  /** The filmography: the first page from the route, the next ones as it is scrolled. */
  protected readonly filmography = pagedList(
    this.movies,
    (page) => filmographyRequest(this.params()['identifier'] as string, this.activeSorting(), page),
    moviePage(W300H450),
  );

  private readonly biography = computed(() =>
    this.person.hasValue() ? this.person.value().biography : '',
  );

  /** Whether the biography is long enough to need the "Read more" toggle. */
  protected readonly biographyIsLong = computed(
    () => (this.biography()?.length ?? 0) > LONG_BIOGRAPHY_LENGTH,
  );

  /** Collapses again whenever another person loads into the page. */
  protected readonly biographyExpanded = linkedSignal({
    source: () => this.params()['identifier'] as string,
    computation: () => false,
  });

  protected readonly biographyClamped = computed(
    () => this.biographyIsLong() && !this.biographyExpanded(),
  );

  constructor() {
    effect(() => {
      const name = this.person.hasValue() ? this.person.value().name : undefined;
      if (name) {
        this.pageTitle.set(name);
      }
    });
  }

  /** Puts the order in the URL; the route's resource loads the list for it. */
  protected sortBy(option: MoviesSortValue): void {
    this.sortingOpen.set(false);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { sort_by: option.value },
      queryParamsHandling: 'merge',
      // The same page in another order: Back leaves the page, as before.
      replaceUrl: true,
    });
  }

  protected back(): void {
    this.location.back();
  }
}
