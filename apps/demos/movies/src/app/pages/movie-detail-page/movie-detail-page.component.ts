import { Location, NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  linkedSignal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { PlatformRouterOutlet, SpeculateLink } from '@push-based/ngstream-platform-router';
import { filter, map } from 'rxjs';
import { FastSvgComponent } from '@push-based/ngx-fast-svg';
import { BypassSrcDirective } from '../../shared/cdk/bypass-src.directive';
import { PageTitle } from '../../shared/router/page-title';
import { ClampedTextComponent } from '../../ui/component/clamped-text/clamped-text.component';
import { routeParams, routeResources } from '../../shared/router/route-resources';
import { DetailHeroComponent } from '../../ui/pattern/detail-hero/detail-hero.component';
import { DetailSkeletonComponent } from '../../ui/pattern/detail-hero/detail-skeleton.component';
import type { movieDetailResources } from './movie-detail-page.resources';

/** What the tab's title says after the movie's, by the last part of the URL. */
const PAGE_INSIDE: Record<string, string | undefined> = {
  reviews: 'Reviews',
  similar: 'More like this',
};

/**
 * One movie: its hero and its synopsis, and under them a page inside this one,
 * in an outlet of its own: the cast, the reviews or "More like this". Those
 * are routes under this one (see `routes.ts`).
 *
 * The movie is the route's resource, in a `@defer` block whose `@placeholder`
 * is what the server sends while it loads: the route's skeleton, the same for
 * every movie.
 *
 * The three links are in that block too: their addresses have the movie's id
 * in them, and a skeleton has nothing of one movie.
 *
 * A click on one of the three links keeps this component. The server is asked
 * for the page inside alone, and this one is not rendered again. A link to
 * another movie keeps it too: the router reuses the route and the resource
 * loads the next movie in the browser, so the block also shows a skeleton
 * itself while it has no value.
 */
@Component({
  imports: [
    NgTemplateOutlet,
    RouterLink,
    RouterLinkActive,
    SpeculateLink,
    PlatformRouterOutlet,
    ClampedTextComponent,
    DetailHeroComponent,
    DetailSkeletonComponent,
    BypassSrcDirective,
    FastSvgComponent,
  ],
  selector: 'ct-movie',
  templateUrl: './movie-detail-page.component.html',
  styleUrls: ['./movie-detail-page.component.scss', './movie-detail-pages.scss'],
})
export default class MovieDetailPageComponent {
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly pageTitle = inject(PageTitle);
  private readonly resources = routeResources<typeof movieDetailResources>();
  private readonly params = routeParams();

  protected readonly movie = this.resources.movie;

  /** The URL, read again after each navigation: a click on a tab changes it. */
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  /** Which page is inside this one: `reviews`, `similar`, or empty for the cast. */
  protected readonly inside = computed(() => {
    const last = this.url().split(/[?#]/)[0].split('/').at(-1) ?? '';
    return PAGE_INSIDE[last] === undefined ? '' : last;
  });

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
    // "12 Angry Men", and "12 Angry Men · Reviews" on the reviews. The router
    // sets the title anew with every navigation, also one that keeps this
    // page, so it is said again whenever the URL changes.
    effect(() => {
      const title = this.movie.hasValue() ? this.movie.value().title : undefined;
      const inside = PAGE_INSIDE[this.inside()];
      if (title) {
        this.pageTitle.set(inside ? `${title} · ${inside}` : title);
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
