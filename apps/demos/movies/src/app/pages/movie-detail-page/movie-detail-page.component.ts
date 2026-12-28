import { Location } from '@angular/common';
import { Component, effect, ElementRef, inject, linkedSignal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SpeculateLink } from '@push-based/ngstream-platform-router';
import { FastSvgComponent } from '@push-based/ngx-fast-svg';
import { moviePage } from '../../data-access/api/movie-page';
import { BypassSrcDirective } from '../../shared/cdk/bypass-src.directive';
import { pagedList } from '../../shared/cdk/paged-list';
import { PageTitle } from '../../shared/router/page-title';
import { routeParams, routeResources } from '../../shared/router/route-resources';
import { CastListSkeletonComponent } from '../../ui/pattern/cast-list/cast-list-skeleton.component';
import { CastListComponent } from '../../ui/pattern/cast-list/cast-list.component';
import { DetailHeroComponent } from '../../ui/pattern/detail-hero/detail-hero.component';
import { DetailSkeletonComponent } from '../../ui/pattern/detail-hero/detail-skeleton.component';
import { MovieListSkeletonComponent } from '../../ui/pattern/movie-list/movie-list-skeleton.component';
import { MovieListComponent } from '../../ui/pattern/movie-list/movie-list.component';
import { type movieDetailResources, recommendationsRequest } from './movie-detail-page.resources';

/**
 * One movie. Its data is the route's: three resources of different speed (see
 * `movieDetailResources`), and a `@defer` block for each. A block's
 * `@placeholder` is what the server sends while its resource loads, and the
 * three placeholders together are the route's skeleton, the same for every
 * movie.
 *
 * A link to another movie ("More like this") keeps the component: the router
 * reuses the route and the resources load the next movie in the browser, so
 * each block also shows a skeleton itself while it has no value.
 */
@Component({
  imports: [
    RouterLink,
    SpeculateLink,
    DetailHeroComponent,
    DetailSkeletonComponent,
    CastListComponent,
    CastListSkeletonComponent,
    MovieListComponent,
    MovieListSkeletonComponent,
    BypassSrcDirective,
    FastSvgComponent,
  ],
  selector: 'ct-movie',
  templateUrl: './movie-detail-page.component.html',
  styleUrl: './movie-detail-page.component.scss',
})
export default class MovieDetailPageComponent {
  private readonly location = inject(Location);
  private readonly pageTitle = inject(PageTitle);
  private readonly resources = routeResources<typeof movieDetailResources>();
  private readonly params = routeParams();

  protected readonly movie = this.resources.movie;
  protected readonly cast = this.resources.cast;
  protected readonly recommendations = this.resources.recommendations;

  /** "More like this": the first page from the route, the next ones as it is scrolled. */
  protected readonly moreLikeThis = pagedList(
    this.recommendations,
    (page) => recommendationsRequest(this.params()['identifier'] as string, page),
    moviePage(),
  );

  /**
   * Whether the trailer's iframe is in the page. It is put there when somebody
   * reaches for the trailer button, and taken out when the dialog closes,
   * which stops playback. Another movie starts without it.
   */
  protected readonly trailerLoaded = linkedSignal({
    source: () => this.params()['identifier'] as string,
    computation: () => false,
  });

  private readonly trailerDialog = viewChild<ElementRef<HTMLDialogElement>>('trailerDialog');

  constructor() {
    effect(() => {
      const title = this.movie.hasValue() ? this.movie.value().title : undefined;
      if (title) {
        this.pageTitle.set(title);
      }
    });
  }

  protected showTrailer(): void {
    this.trailerLoaded.set(true);
    this.trailerDialog()?.nativeElement.showModal();
  }

  protected closeTrailer(): void {
    this.trailerDialog()?.nativeElement.close();
  }

  protected back(): void {
    this.location.back();
  }
}
