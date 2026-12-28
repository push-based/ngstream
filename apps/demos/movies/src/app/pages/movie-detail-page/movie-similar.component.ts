import { Component } from '@angular/core';
import { moviePage } from '../../data-access/api/movie-page';
import { pagedList } from '../../shared/cdk/paged-list';
import { routeParams, routeResources } from '../../shared/router/route-resources';
import { MovieListSkeletonComponent } from '../../ui/pattern/movie-list/movie-list-skeleton.component';
import { MovieListComponent } from '../../ui/pattern/movie-list/movie-list.component';
import { type movieSimilarResources, recommendationsRequest } from './movie-detail-page.resources';

/**
 * "More like this": the films TMDB recommends with a movie, as a page inside
 * the movie's page (`detail/movie/:identifier/similar`).
 *
 * A poster here leads to another movie. That keeps the movie's page, which
 * loads the next movie in the browser, and changes the page inside it to that
 * movie's cast: the server is asked for the cast alone.
 */
@Component({
  imports: [MovieListComponent, MovieListSkeletonComponent],
  selector: 'ct-movie-similar',
  template: `
    <h2 class="sr-only">More like this</h2>
    @defer (on immediate; hydrate when recommendations.hasValue()) {
      @if (recommendations.hasValue()) {
        <!--
          \`speculate="hover"\`: twenty posters are in view at once, and each
          leads to a page the server would render. One is fetched when its
          poster is pointed at. A phone shows a few at a time and nothing
          can hover there: those are fetched while they are in view.
        -->
        <ui-movie-list
          (paginate)="moreLikeThis.loadNext()"
          [movies]="moreLikeThis.items()"
          [withImgPriority]="0"
          speculate="hover"
        />
        @if (moreLikeThis.loadingMore()) {
          <ui-movie-list-skeleton more [count]="6" />
        }
      } @else {
        <ui-movie-list-skeleton />
      }
    } @placeholder {
      <ui-movie-list-skeleton />
    }
  `,
  styles: `
    :host {
      display: block;
      contain: content;
    }
  `,
})
export default class MovieSimilarComponent {
  private readonly params = routeParams();

  protected readonly recommendations =
    routeResources<typeof movieSimilarResources>().recommendations;

  /** The first page from the route, the next ones as the list is scrolled. */
  protected readonly moreLikeThis = pagedList(
    this.recommendations,
    (page) => recommendationsRequest(this.params()['identifier'] as string, page),
    moviePage(),
  );
}
