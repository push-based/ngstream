import { Component } from '@angular/core';
import { routeResources } from '../../shared/router/route-resources';
import type { movieReviewsResources } from './movie-detail-page.resources';

/** The reviews while they load: three of them, as bones. */
@Component({
  selector: 'ct-movie-reviews-skeleton',
  template: `
    <ul class="reviews reviews--skeleton" aria-hidden="true">
      @for (review of reviews; track review) {
        <li class="review">
          <span class="bone author"></span>
          <span class="bone line"></span>
          <span class="bone line"></span>
          <span class="bone line line--short"></span>
        </li>
      }
    </ul>
    <span class="sr-only">Loading the reviews</span>
  `,
  styleUrl: './movie-reviews.component.scss',
  host: { role: 'status' },
})
export class MovieReviewsSkeletonComponent {
  protected readonly reviews = [0, 1, 2];
}

/**
 * What people wrote about a movie, as a page inside the movie's page
 * (`detail/movie/:identifier/reviews`): the first lines of each review, and a
 * link to the whole of it on TMDB.
 *
 * The movie's page asks the server for it when its link is clicked or pointed
 * at, and gets this component alone.
 */
@Component({
  imports: [MovieReviewsSkeletonComponent],
  selector: 'ct-movie-reviews',
  template: `
    <h2 class="sr-only">Reviews</h2>
    @defer (on immediate; hydrate when reviews.hasValue()) {
      @if (reviews.hasValue() ? reviews.value() : undefined; as list) {
        @if (list.length) {
          <ul class="reviews">
            @for (review of list; track review.id) {
              <li class="review">
                <p class="review-head">
                  <span class="review-author">{{ review.author }}</span>
                  @if (review.rating) {
                    <span class="review-rating">
                      <span aria-hidden="true">★</span>
                      {{ review.rating }}
                      <span class="sr-only">out of 10</span>
                    </span>
                  }
                  @if (review.date) {
                    <time [attr.datetime]="review.day">{{ review.date }}</time>
                  }
                </p>
                <p class="review-text">{{ review.excerpt }}</p>
                @if (!review.whole) {
                  <a
                    class="review-more"
                    target="_blank"
                    rel="noopener noreferrer"
                    [href]="review.url"
                  >
                    Read all of it on TMDB
                    <span class="sr-only">: the review by {{ review.author }}</span>
                  </a>
                }
              </li>
            }
          </ul>
        } @else {
          <p>Nobody has reviewed this movie yet.</p>
        }
      } @else {
        <!-- Between two movies: the route is kept, and the browser loads the next reviews. -->
        <ct-movie-reviews-skeleton />
      }
    } @placeholder {
      <ct-movie-reviews-skeleton />
    }
  `,
  styleUrl: './movie-reviews.component.scss',
})
export default class MovieReviewsComponent {
  protected readonly reviews = routeResources<typeof movieReviewsResources>().reviews;
}
