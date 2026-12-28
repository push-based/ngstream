import { Component, computed, effect, inject } from '@angular/core';
import { Genres } from '../../data-access/api/genres';
import { moviePage } from '../../data-access/api/movie-page';
import { pagedList } from '../../shared/cdk/paged-list';
import { PageTitle } from '../../shared/router/page-title';
import { routeParams, routeResources } from '../../shared/router/route-resources';
import { BillboardComponent } from '../../ui/pattern/billboard/billboard.component';
import { MovieListComponent } from '../../ui/pattern/movie-list/movie-list.component';
import { MovieListSkeletonComponent } from '../../ui/pattern/movie-list/movie-list-skeleton.component';
import { MovieListPageSkeletonComponent } from './movie-list-page-skeleton.component';
import { movieListRequest, type movieListResources } from './movie-list-page.resources';

/**
 * A list of movies: a category, a genre or the results of a search. Its first
 * page is the route's resource (`movieListResources`), and the whole page is
 * one `@defer` block that waits for it. Until then the block shows its
 * `@placeholder`, which is the route's skeleton.
 *
 * A link to another list keeps the component: the router reuses the route, the
 * resource loads the next list in the browser, and the block shows the
 * skeleton itself in between.
 */
@Component({
  imports: [
    MovieListComponent,
    MovieListSkeletonComponent,
    MovieListPageSkeletonComponent,
    BillboardComponent,
  ],
  selector: 'ct-movies-list',
  templateUrl: './movie-list-page.component.html',
  styleUrl: './movie-list-page.component.scss',
})
export default class MovieListPageComponent {
  private readonly movies = routeResources<typeof movieListResources>().movies;
  private readonly params = routeParams();
  private readonly type = computed(() => this.params()['type'] as string);
  private readonly identifier = computed(() => this.params()['identifier'] as string);
  private readonly genres = inject(Genres).list;
  private readonly pageTitle = inject(PageTitle);

  /** The first page from the route, and the next ones as the list is scrolled. */
  protected readonly list = pagedList(
    this.movies,
    (page) => movieListRequest(this.type(), this.identifier(), page),
    moviePage(),
  );

  /**
   * The page heading and tab title, e.g. "Popular" or "Science Fiction".
   * Categories and searches take it from the URL. A genre needs its name from
   * TMDB, so it is empty until the genres are here.
   */
  protected readonly heading = computed(() => {
    const type = this.type();
    const identifier = this.identifier();
    if (type === 'genre') {
      if (!this.genres.hasValue()) {
        return '';
      }
      return this.genres.value().find((genre) => `${genre.id}` === identifier)?.name ?? 'Genre';
    }
    if (type === 'search') {
      return `Results for “${identifier}”`;
    }
    return capitalize(identifier.replace(/[-_]/g, ' '));
  });

  /**
   * True once the page can be shown: its movies are here, and its name. This
   * is what the block waits for, on the server and to hydrate.
   */
  protected readonly ready = computed(() => this.movies.hasValue() && this.heading() !== '');

  /**
   * Categories and genres open with the top movie as a billboard. Search
   * results don't: a "#1 result" isn't a pick worth featuring. The skeleton
   * follows, which is why the route's skeleton varies by `type`.
   */
  protected readonly withBillboard = computed(() => this.type() !== 'search');
  protected readonly featured = computed(() =>
    this.withBillboard() ? this.list.items()[0] : undefined,
  );

  /** The grid skips the featured movie so it isn't shown twice. */
  protected readonly gridMovies = computed(() => {
    const movies = this.list.items();
    return this.featured() ? movies.slice(1) : movies;
  });

  protected readonly featuredKicker = computed(() => `#1 in ${this.heading()}`);

  constructor() {
    effect(() => {
      const heading = this.heading();
      if (heading) {
        this.pageTitle.set(heading);
      }
    });
  }
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
